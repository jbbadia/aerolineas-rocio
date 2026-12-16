import type { CabinClass, FlightHint, OffersQuery, PriceInsight, RoundTripOffer, Segment } from '@rocio/shared';
import { addDays, todayISO } from '@rocio/shared';
import type { AppConfig } from '../config.ts';
import { airlineName } from '../data/airlines.ts';
import { fetchJson } from '../lib/http.ts';
import type { JsonStore } from '../lib/store.ts';
import { isEntry, mergeDay, recentDrop } from '../lib/priceHistory.ts';
import { legFromSegments, unique } from '../lib/legs.ts';
import { toLocalMinute } from '../lib/time.ts';
import type { DatePairQuote, DatePairRequest, FlightProvider, ProviderContext } from './types.ts';
import { ProviderError } from './types.ts';

/**
 * SerpApi — datos de Google Flights (cubre Ryanair, Vueling, Iberia/Air
 * Nostrum, Air Europa…). Plan gratuito: 250 búsquedas/mes.
 *
 * Estrategia de "dos billetes solo ida" (lo habitual en low-cost):
 *  - CALENDARIO: engine=google_flights_calendar, type=2 (solo ida), una
 *    búsqueda por sentido ⇒ con 2 búsquedas se obtiene el precio de cada día
 *    del mes en ambos sentidos, y se combinan para CUALQUIER duración de
 *    estancia (ida del día d + vuelta del día d+n).
 *  - VUELOS: engine=google_flights, type=2 para la ida y otra para la vuelta
 *    (2 búsquedas) ⇒ se combinan las mejores opciones de cada sentido. El
 *    precio total es la suma de ambos billetes, igual que en el calendario.
 * Docs: https://serpapi.com/google-flights-api · https://serpapi.com/google-flights-calendar-api
 */
const ENDPOINT = 'https://serpapi.com/search.json';
/** Días que cubre el calendario de Google desde mañana (verificado con la API real). */
export const CALENDAR_WINDOW_DAYS = 59;
/** Tiempo que se reutiliza una ventana de calendario descargada. */
const WINDOW_TTL_MS = 12 * 60 * 60 * 1000;

export interface SerpFlight {
  departure_airport: { id: string; name?: string; time: string };
  arrival_airport: { id: string; name?: string; time: string };
  duration?: number;
  airline?: string;
  flight_number?: string;
  extensions?: string[];
}

export interface SerpItinerary {
  flights: SerpFlight[];
  total_duration?: number;
  price?: number;
  departure_token?: string;
  booking_token?: string;
  extensions?: string[];
}

export interface SerpResponse {
  error?: string;
  search_metadata?: { status?: string; google_flights_url?: string };
  best_flights?: SerpItinerary[];
  other_flights?: SerpItinerary[];
  /** Valoración de Google del precio de esa búsqueda (no siempre viene). */
  price_insights?: { lowest_price?: number; price_level?: string; typical_price_range?: number[] };
}

export interface SerpCalendarResponse {
  error?: string;
  prices?: Array<{ outbound_date: string; return_date?: string; price?: number; low_price?: boolean }>;
}

export interface LegResult {
  list: SerpItinerary[];
  url: string | null;
  /** Valoración de Google del precio de ese día y sentido, si la dio. */
  insight?: Omit<PriceInsight, 'currency'> | null;
  /** Cuándo se obtuvo (ms). */
  at: number;
  /** true = Google no respondía y es el último guardado. */
  stale: boolean;
}

const TRAVEL_CLASS: Record<CabinClass, string> = { economy: '1', premium_economy: '2', business: '3', first: '4' };

export class SerpApiProvider implements FlightProvider {
  readonly id = 'serpapi';
  readonly label = 'Google Flights (SerpApi)';
  readonly priceKind = 'live' as const;
  readonly notes =
    'Precios de Google Flights (incluye Ryanair, Vueling, Iberia…). Ida y vuelta como dos billetes solo ida. Consume cuota gratuita de SerpApi.';
  readonly capabilities = { calendar: true, offers: true };
  private readonly cfg: AppConfig['serpapi'];
  private readonly timeoutMs: number;
  private readonly today: () => string;
  /** Últimos precios conocidos (persistidos en disco): respaldo si se agota el cupo o falla Google. */
  private readonly store: JsonStore | null;
  /** Un tramo buscado hace menos de esto se reutiliza gratis. */
  private readonly legFreshMs: number;
  /** Ajustar el cupo mensual con account.json (gratis) tras cada búsqueda. */
  private readonly syncQuota: boolean;
  /**
   * Tiempo máximo que puede tardar una operación completa. El servicio debe
   * esperar AL MENOS esto: si cortara antes, la búsqueda ya estaría pagada y el
   * resultado se perdería.
   */
  readonly maxDurationMs: number;

  constructor(
    cfg: AppConfig['serpapi'],
    timeoutMs: number,
    opts: { today?: () => string; store?: JsonStore; legFreshMs?: number; syncQuota?: boolean } = {},
  ) {
    this.cfg = cfg;
    this.timeoutMs = timeoutMs;
    this.today = opts.today ?? (() => todayISO(new Date(), 'Europe/Madrid'));
    this.store = opts.store ?? null;
    this.legFreshMs = opts.legFreshMs ?? 30 * 60_000;
    this.syncQuota = opts.syncQuota ?? false;
    // Las búsquedas de los dos sentidos van en paralelo: una operación dura lo que una búsqueda.
    this.maxDurationMs = this.searchTimeoutMs() + 5_000;
    const saved = this.store?.get<number[]>('serpapi:usage')?.value;
    if (Array.isArray(saved)) this.usage.push(...saved.filter((t) => typeof t === 'number').sort((a, b) => a - b));
    // Se olvidan vuelos de fechas pasadas y calendarios de hace más de 14 días.
    const today = this.today();
    this.store?.prune((k, e) =>
      (k.startsWith('serp:leg:') && k.slice(-10) < today) ||
      ((k.startsWith('serp:cal:') || k.startsWith('serp:days:') || k.startsWith('serp:legdays:')) && Date.now() - e.at > 30 * 86_400_000),
    );
  }

  isConfigured() {
    return Boolean(this.cfg.key);
  }

  /** Marcas de tiempo de las búsquedas de las últimas 24 h (presupuesto diario de cuota). */
  private readonly usage: number[] = [];
  /** Búsquedas que quedan este mes según SerpApi (null = aún no se sabe). */
  private monthlyLeft: number | null = null;

  /**
   * Consulta a SerpApi cuántas búsquedas quedan este mes. Esta llamada
   * (account.json) es GRATIS: no gasta cupo. Se hace al arrancar y cada 30 min.
   */
  async refreshQuota(signal?: AbortSignal): Promise<number | null> {
    if (!this.cfg.key) return null;
    try {
      const qs = new URLSearchParams({ api_key: this.cfg.key });
      const j = await fetchJson<{ plan_searches_left?: number; total_searches_left?: number }>(
        `https://serpapi.com/account.json?${qs}`,
        { provider: this.id, timeoutMs: this.timeoutMs, signal, retries: 1 },
      );
      const left = j.plan_searches_left ?? j.total_searches_left;
      if (typeof left === 'number') this.monthlyLeft = left;
    } catch {
      // Sin conexión: se mantiene el último valor conocido.
    }
    return this.monthlyLeft;
  }

  private quotaTimer: ReturnType<typeof setTimeout> | null = null;
  /** Tras una búsqueda, consulta el cupo real (SerpApi no cobra lo que sirve de su caché). */
  private scheduleQuotaSync() {
    if (!this.syncQuota || this.quotaTimer) return;
    this.quotaTimer = setTimeout(() => {
      this.quotaTimer = null;
      void this.refreshQuota();
    }, 3_000);
    (this.quotaTimer as { unref?: () => void }).unref?.();
  }

  private searchTimeoutMs() {
    return this.timeoutMs * 3; // Google Flights puede tardar 20-40 s
  }

  /** Estado del cupo gratuito (para mostrarlo en la web). */
  quota() {
    const daily = this.cfg.dailyBudget == null ? null : this.remainingBudget();
    return { monthlyLeft: this.monthlyLeft, dailyLeft: daily, dailyBudget: this.cfg.dailyBudget };
  }

  /** Búsquedas restantes hoy (ventana móvil de 24 h). Infinity = sin límite diario. */
  remainingBudget(now = Date.now()): number {
    while (this.usage.length && this.usage[0] <= now - 86_400_000) this.usage.shift();
    if (this.cfg.dailyBudget == null) return Infinity;
    return Math.max(0, this.cfg.dailyBudget - this.usage.length);
  }

  private async call<T extends { error?: string }>(engine: string, params: Record<string, string>, ctx: ProviderContext): Promise<T> {
    if (this.monthlyLeft !== null && this.monthlyLeft <= 0) {
      throw new ProviderError(this.id, 'Cupo mensual gratuito de SerpApi agotado. Se renueva el mes que viene.');
    }
    if (this.remainingBudget() <= 0) {
      throw new ProviderError(this.id, 'Hoy ya no quedan búsquedas gratis (se renuevan en 24 h).');
    }
    this.usage.push(Date.now());
    if (this.monthlyLeft !== null) this.monthlyLeft--;
    // Se escribe en disco al momento: si el servidor se cierra de golpe, el contador no se pierde.
    this.store?.set('serpapi:usage', this.usage, Date.now(), { now: true });
    const qs = new URLSearchParams({ engine, api_key: this.cfg.key ?? '', hl: this.cfg.hl, gl: this.cfg.gl, ...params });
    const json = await fetchJson<T>(`${ENDPOINT}?${qs}`, {
      provider: this.id,
      timeoutMs: this.searchTimeoutMs(),
      signal: ctx.signal,
      // Cada intento gasta cuota: sin reintentos automáticos.
      retries: 0,
    });
    this.scheduleQuotaSync();
    if (json.error) {
      // "Google Flights hasn't returned any results for this query." no es un fallo: es "sin vuelos".
      if (/no results|hasn't returned any results/i.test(json.error)) return {} as T;
      if (/run out of searches|plan.*limit|searches left/i.test(json.error)) {
        this.monthlyLeft = 0;
        throw new ProviderError(this.id, 'Cupo mensual gratuito de SerpApi agotado. Se renueva el mes que viene.');
      }
      throw new ProviderError(this.id, json.error);
    }
    return json;
  }

  /** Ventanas de calendario ya descargadas (por sentido), compartidas entre meses. */
  private readonly windows = new Map<string, { at: number; data: Promise<Map<string, number>> }>();
  /** Tramos (ida o vuelta de un día) que se están buscando ahora: dos peticiones a la vez pagan una sola búsqueda. */
  private readonly legsInFlight = new Map<string, Promise<LegResult>>();

  /** Primer y último día que cubre el calendario de Google (desde mañana, CALENDAR_WINDOW_DAYS días). */
  calendarWindow(): { start: string; end: string } {
    const start = addDays(this.today(), 1);
    return { start, end: addDays(start, CALENDAR_WINDOW_DAYS) };
  }

  /**
   * Precio solo ida por día (1 pasajero) para TODA la ventana disponible.
   * Comprobado con la API real (dic-2026): Google solo responde de forma fiable
   * al rango "mañana → +59 días"; rangos que empiezan más tarde o terminan más
   * allá devuelven "sin resultados" (y gastan cuota). Por eso se pide siempre la
   * ventana completa UNA vez por sentido y se reutiliza para todos los meses.
   * Si Google falla (a veces dice "sin resultados" sin motivo) NO se reintenta al
   * momento (gastaría otra búsqueda): se usan los precios guardados y el fallo se
   * recuerda 60 s.
   */
  private oneWayWindow(from: string, to: string, cabin: CabinClass, currency: string, ctx: ProviderContext): Promise<Map<string, number>> {
    const { start, end } = this.calendarWindow();
    const dir = `${from}-${to}-${cabin}-${currency}`;
    const key = `${dir}-${start}`;
    const hit = this.windows.get(key);
    if (hit && Date.now() - hit.at < WINDOW_TTL_MS) return hit.data;
    // Tras un reinicio: si el calendario guardado en disco es reciente, se reutiliza sin gastar cupo.
    const recent = this.store?.get<Record<string, number>>(`serp:cal:${dir}`);
    if (recent && Date.now() - recent.at < WINDOW_TTL_MS && Object.keys(recent.value).length) {
      const data = Promise.resolve(new Map(Object.entries(recent.value).filter(([d]) => d >= start)));
      this.windows.set(key, { at: recent.at, data });
      return data;
    }
    const params = {
      departure_id: from,
      arrival_id: to,
      type: '2',
      date_range_start: start,
      date_range_end: end,
      currency,
      adults: '1',
      travel_class: TRAVEL_CLASS[cabin],
    };
    const data = (async () => {
      const json = await this.call<SerpCalendarResponse>('google_flights_calendar', params, ctx);
      const map = new Map<string, number>();
      for (const p of json.prices ?? []) {
        if (typeof p.price === 'number' && p.price > 0 && /^\d{4}-\d{2}-\d{2}$/.test(p.outbound_date)) map.set(p.outbound_date, p.price);
      }
      // Google responde "sin resultados" de forma intermitente incluso en rutas con vuelos.
      // Se informa como fallo (reintentable) y no como "no hay precios".
      if (map.size === 0) {
        throw new ProviderError(this.id, `Google Flights no devolvió el calendario ${from}→${to} ahora mismo. Reintenta en un minuto.`, {
          retryable: true,
        });
      }
      this.store?.set(`serp:cal:${dir}`, Object.fromEntries(map));
      this.mergeDays(dir, map, Date.now());
      return map;
    })();
    this.windows.set(key, { at: Date.now(), data });
    // Un fallo no se queda guardado: la próxima vez se vuelve a intentar.
    data.then(
      (m) => m.size === 0 && this.windows.delete(key),
      () => this.windows.delete(key),
    );
    if (this.windows.size > 200) this.windows.delete(this.windows.keys().next().value!);
    return data;
  }

  /**
   * Histórico "último precio conocido por día" de un sentido, con la fecha de
   * cada precio. Se FUSIONA (no se sobrescribe): una respuesta parcial de Google
   * no borra días que ya se conocían. También lo alimentan las búsquedas de vuelos.
   */
  private mergeDays(dir: string, prices: Iterable<[string, number]>, at: number, source: 'calendar' | 'flights' = 'calendar') {
    if (!this.store) return;
    // Los precios de vuelos concretos se guardan APARTE: el historial de bajadas solo
    // compara precios del calendario entre sí (el más barato de una búsqueda de vuelos
    // puede no coincidir con el del calendario y eso no es una bajada).
    if (source === 'flights') {
      const key = `serp:legdays:${dir}`;
      const today = this.today();
      const days: Record<string, [number, number]> = {};
      for (const [d, v] of Object.entries(this.store.get<Record<string, unknown>>(key)?.value ?? {})) {
        if (d > today && isEntry(v)) days[d] = [v[0], v[1]];
      }
      for (const [d, p] of prices) if (d > today && p > 0) days[d] = [p, at];
      this.store.set(key, days);
      return;
    }
    const key = `serp:days:${dir}`;
    const today = this.today();
    const days: Record<string, unknown> = {};
    for (const [d, v] of Object.entries(this.store.get<Record<string, unknown>>(key)?.value ?? {})) {
      if (d > today && isEntry(v)) days[d] = v;
    }
    // Se conserva el precio anterior si cambió: así se detectan las bajadas reales.
    for (const [d, p] of prices) if (d > today && p > 0) days[d] = mergeDay(days[d], p, at);
    this.store.set(key, days);
  }

  /** Últimos precios guardados de un sentido (día → precio y fecha del precio). */
  private savedDays(dir: string): Map<string, { price: number; at: number }> {
    const tomorrow = addDays(this.today(), 1);
    const out = new Map<string, { price: number; at: number }>();
    // Formato anterior (solo la última ventana completa), por compatibilidad.
    const legacy = this.store?.get<Record<string, number>>(`serp:cal:${dir}`);
    for (const [d, p] of Object.entries(legacy?.value ?? {})) {
      if (d >= tomorrow && typeof p === 'number') out.set(d, { price: p, at: legacy!.at });
    }
    // Calendario y, encima, los precios más recientes de búsquedas de vuelos.
    for (const key of [`serp:days:${dir}`, `serp:legdays:${dir}`]) {
      for (const [d, v] of Object.entries(this.store?.get<Record<string, unknown>>(key)?.value ?? {})) {
        if (d >= tomorrow && isEntry(v)) {
          const cur = out.get(d);
          if (!cur || v[1] >= cur.at) out.set(d, { price: v[0], at: v[1] });
        }
      }
    }
    return out;
  }

  /** Bajadas recientes vistas EN EL CALENDARIO: día → { precio actual, precio anterior }. */
  private calendarDrops(dir: string): Map<string, { price: number; was: number }> {
    const out = new Map<string, { price: number; was: number }>();
    for (const [d, v] of Object.entries(this.store?.get<Record<string, unknown>>(`serp:days:${dir}`)?.value ?? {})) {
      const was = recentDrop(v, Date.now());
      if (was != null && isEntry(v)) out.set(d, { price: v[0], was });
    }
    return out;
  }

  async getDatePairs(req: DatePairRequest, ctx: ProviderContext): Promise<DatePairQuote[]> {
    // Fuera de la ventana de Google no hay calendario: no se gasta ninguna búsqueda.
    if (req.departFrom > this.calendarWindow().end) return [];
    const [o, i] = await Promise.all([
      this.windowOrSaved(req.origin, req.destination, req.cabin, req.currency, ctx),
      this.windowOrSaved(req.destination, req.origin, req.cabin, req.currency, ctx),
    ]);
    const pairs: DatePairQuote[] = [];
    for (const [d, out] of o.prices) {
      if (d < req.departFrom || d > req.departTo) continue;
      for (let n = req.stayMin; n <= req.stayMax; n++) {
        const r = addDays(d, n);
        const back = i.prices.get(r);
        if (back == null) continue;
        // Precio guardado (la fuente no respondía): se marca y se indica de cuándo es.
        const savedAts = [o.savedAt.get(d), i.savedAt.get(r)].filter((x): x is number => x != null);
        // Bajada: el total que se vio antes (con el precio anterior de la parte que bajó).
        const was = o.was.has(d) || i.was.has(r) ? (o.was.get(d) ?? out) + (i.was.get(r) ?? back) : undefined;
        const outFlight = this.savedFlight(req.origin, req.destination, d, out, req);
        const inFlight = this.savedFlight(req.destination, req.origin, r, back, req);
        pairs.push({
          departDate: d,
          returnDate: r,
          pricePerPax: { amount: Math.round((out + back) * 100) / 100, currency: req.currency },
          priceKind: savedAts.length ? 'cached' : this.priceKind,
          provider: this.id,
          outboundPerPax: out,
          inboundPerPax: back,
          ...(was != null ? { wasPerPax: Math.round(was * 100) / 100 } : {}),
          ...(outFlight ? { outboundFlight: outFlight } : {}),
          ...(inFlight ? { inboundFlight: inFlight } : {}),
          ...(savedAts.length ? { savedAt: new Date(Math.min(...savedAts)).toISOString() } : {}),
        });
      }
    }
    return pairs;
  }

  /**
   * Calendario en vivo; si Google no está disponible (cupo agotado, fallo…) se
   * usan los últimos precios guardados, que se marcan como "guardados" (cached).
   */
  private async windowOrSaved(from: string, to: string, cabin: CabinClass, currency: string, ctx: ProviderContext) {
    const dir = `${from}-${to}-${cabin}-${currency}`;
    // Precio anterior (más alto) de los días que han bajado hace poco.
    const drops = (prices: Map<string, number>) => {
      const was = new Map<string, number>();
      for (const [d, v] of this.calendarDrops(dir)) if (prices.get(d) === v.price) was.set(d, v.was);
      return was;
    };
    try {
      const prices = await this.oneWayWindow(from, to, cabin, currency, ctx);
      return { prices, savedAt: new Map<string, number>(), was: drops(prices) };
    } catch (err) {
      const saved = this.savedDays(dir);
      if (saved.size === 0) throw err;
      const prices = new Map([...saved].map(([d, v]) => [d, v.price]));
      return { prices, savedAt: new Map([...saved].map(([d, v]) => [d, v.at])), was: drops(prices) };
    }
  }

  /**
   * Precio solo ida por día de un sentido (ventana de ~59 días), en vivo o, si
   * Google falla, el último guardado. Lo usa la copia diaria de la web pública.
   */
  async calendarDays(from: string, to: string, cabin: CabinClass, currency: string, ctx: ProviderContext) {
    return this.windowOrSaved(from, to, cabin, currency, ctx);
  }

  /** Vuelos solo ida de un día (para la copia diaria de la web pública). */
  async legFlights(from: string, to: string, date: string, cabin: CabinClass, currency: string, ctx: ProviderContext) {
    const q = { origin: from, destination: to, departDate: date, returnDate: date, adults: 1, cabin, currency } as OffersQuery;
    return this.legOrSaved(from, to, date, q, ctx);
  }

  private legKey(from: string, to: string, date: string, q: Pick<OffersQuery, 'cabin' | 'currency'>) {
    return `serp:leg:${from}-${to}-${q.cabin}-${q.currency}-${date}`;
  }

  /** Vuelo del precio de un día si ya se buscaron sus vuelos y el más barato coincide (sin gastar búsquedas). */
  private savedFlight(from: string, to: string, date: string, price: number, q: Pick<OffersQuery, 'cabin' | 'currency'>) {
    const saved = this.store?.get<{ list: SerpItinerary[] }>(this.legKey(from, to, date, q));
    return flightHint(saved?.value?.list, price);
  }

  /** ¿Hay un tramo guardado lo bastante reciente como para no volver a pagarlo? */
  private freshLeg(key: string) {
    const saved = this.store?.get<{ list: SerpItinerary[]; url: string | null; insight?: LegResult['insight'] }>(key);
    // Un tramo vacío nunca se reutiliza: Google a veces dice "sin resultados" aunque haya vuelos.
    return saved && saved.value?.list?.length && Date.now() - saved.at < this.legFreshMs ? saved : null;
  }

  /**
   * Búsquedas que gastaría "Ver vuelos" para estas fechas (0, 1 o 2). Un tramo
   * ya buscado hace poco es gratis; sin cupo no se gasta nada (se usa lo guardado).
   */
  offerCost(q: OffersQuery): number {
    if ((this.monthlyLeft !== null && this.monthlyLeft <= 0) || this.remainingBudget() <= 0) return 0;
    const legs = [this.legKey(q.origin, q.destination, q.departDate, q), this.legKey(q.destination, q.origin, q.returnDate, q)];
    return legs.filter((k) => !this.freshLeg(k) && !this.legsInFlight.has(k)).length;
  }

  /**
   * Vuelos solo ida de un día. Orden: (1) tramo guardado reciente → gratis;
   * (2) búsqueda en vivo (compartida si ya hay una en curso); (3) si falla, el
   * último guardado, marcado como tal. Así cambiar solo la fecha de vuelta no
   * vuelve a pagar la ida.
   */
  private legOrSaved(from: string, to: string, date: string, q: OffersQuery, ctx: ProviderContext): Promise<LegResult> {
    const key = this.legKey(from, to, date, q);
    const fresh = this.freshLeg(key);
    if (fresh) {
      const v = fresh.value;
      return Promise.resolve({ list: v.list, url: safeGoogleUrl(v.url), insight: v.insight ?? null, at: fresh.at, stale: false });
    }
    const pending = this.legsInFlight.get(key);
    if (pending) return pending;
    const p = (async (): Promise<LegResult> => {
      try {
        const r = await this.oneWayFlights(from, to, date, q, ctx);
        const at = Date.now();
        this.store?.set(key, r, at);
        // El vuelo más barato del día es un precio real y reciente: actualiza el calendario guardado.
        if (r.list.length) this.mergeDays(`${from}-${to}-${q.cabin}-${q.currency}`, [[date, r.list[0].price!]], at, 'flights');
        return { ...r, at, stale: false };
      } catch (err) {
        const saved = this.store?.get<{ list: SerpItinerary[]; url: string | null; insight?: LegResult['insight'] }>(key);
        if (!saved?.value?.list?.length) throw err;
        const v = saved.value;
        return { list: v.list, url: safeGoogleUrl(v.url), insight: v.insight ?? null, at: saved.at, stale: true };
      } finally {
        this.legsInFlight.delete(key);
      }
    })();
    this.legsInFlight.set(key, p);
    return p;
  }

  /** Vuelos solo ida de un día, los más baratos primero. 1 búsqueda. */
  private async oneWayFlights(from: string, to: string, date: string, q: OffersQuery, ctx: ProviderContext) {
    const res = await this.call<SerpResponse>(
      'google_flights',
      {
        departure_id: from,
        arrival_id: to,
        outbound_date: date,
        type: '2',
        currency: q.currency,
        // Siempre 1 adulto: el precio por persona se multiplica después (igual que en el calendario).
        adults: '1',
        travel_class: TRAVEL_CLASS[q.cabin],
        sort_by: '2', // precio
      },
      ctx,
    );
    const url = safeGoogleUrl(res.search_metadata?.google_flights_url ?? null);
    const list = allItineraries(res)
      .filter((it) => typeof it.price === 'number' && it.price > 0 && it.flights?.length)
      .sort((a, b) => a.price! - b.price!)
      .slice(0, this.cfg.maxPerLeg);
    // Google responde "sin resultados" de forma intermitente incluso en días con vuelos
    // (comprobado: VLC→IBZ 15-ene dio 8 vuelos y una hora después 0). Se trata como fallo
    // reintentable: no se guarda y se usan los últimos vuelos guardados si los hay.
    if (list.length === 0) {
      throw new ProviderError(this.id, `Google Flights no devolvió vuelos ${from}→${to} del ${date} ahora mismo. Reintenta en un minuto.`, {
        retryable: true,
      });
    }
    return { list, url, insight: parseInsight(res.price_insights) };
  }

  async searchOffers(q: OffersQuery, ctx: ProviderContext): Promise<RoundTripOffer[]> {
    // Cada tramo se guarda en cuanto llega: si el otro falla, el ya pagado no se pierde
    // (la próxima vez se reutiliza gratis).
    const [out, back] = await Promise.all([
      this.legOrSaved(q.origin, q.destination, q.departDate, q, ctx),
      this.legOrSaved(q.destination, q.origin, q.returnDate, q, ctx),
    ]);
    const stale = out.stale || back.stale;
    const fetchedAt = new Date(Math.min(out.at, back.at)).toISOString();
    const offers: RoundTripOffer[] = [];
    for (const o of out.list) {
      for (const r of back.list) {
        const offer = withInsights(this.toOffer(o, r, q, out.url, back.url, fetchedAt), out.insight, back.insight, q.currency);
        offers.push(stale ? { ...offer, priceKind: 'cached' } : offer);
      }
    }
    return offers;
  }

  toOffer(out: SerpItinerary, ret: SerpItinerary, q: OffersQuery, outUrl: string | null, inUrl: string | null, fetchedAt: string): RoundTripOffer {
    const outbound = legFromSegments(out.flights.map(toSegment), out.total_duration ?? null);
    const inbound = legFromSegments(ret.flights.map(toSegment), ret.total_duration ?? null);
    const carriers = unique([...outbound.carriers, ...inbound.carriers]);
    return {
      id: `serp-${outbound.segments.map((s) => s.flightNumber).join('_')}@${outbound.departAt}-${inbound.segments.map((s) => s.flightNumber).join('_')}@${inbound.departAt}`,
      provider: this.id,
      alsoFoundIn: [],
      outbound,
      inbound,
      // Dos billetes solo ida: el total es la suma de ambos.
      // Precio por persona (búsqueda con 1 adulto) × pasajeros.
      price: { amount: Math.round((out.price! + ret.price!) * q.adults * 100) / 100, currency: q.currency },
      passengers: q.adults,
      priceKind: this.priceKind,
      baggage: parseBaggage([...(out.extensions ?? []), ...(ret.extensions ?? [])]),
      bookingUrl: outUrl,
      separateTickets: true,
      inboundBookingUrl: inUrl,
      mixedCarriers: !sameSet(outbound.carriers, inbound.carriers),
      carriers,
      fetchedAt,
    };
  }
}

/**
 * Valoración de Google del precio (price_insights): nivel bajo/normal/alto y rango
 * habitual de la ruta. Es la opinión de Google, no un descuento de la aerolínea.
 */
export function parseInsight(p: SerpResponse['price_insights']): LegResult['insight'] {
  const level = p?.price_level;
  const range = p?.typical_price_range;
  if (level !== 'low' && level !== 'typical' && level !== 'high') return null;
  const ok = Array.isArray(range) && range.length === 2 && range.every((x) => typeof x === 'number' && x > 0);
  return { level, typicalLow: ok ? range[0] : null, typicalHigh: ok ? range[1] : null };
}

/**
 * Aerolínea del precio de un día: el vuelo más barato de una búsqueda de vuelos
 * guardada, SOLO si su precio coincide con el mostrado (si no, no se sabe).
 */
export function flightHint(list: SerpItinerary[] | undefined, price: number): FlightHint | undefined {
  const it = list?.[0];
  if (!it?.flights?.length || typeof it.price !== 'number' || Math.round(it.price) !== Math.round(price)) return undefined;
  const segs = it.flights.map(toSegment);
  const airline = unique(segs.map((s) => s.carrierName)).join(' + ');
  const t = segs[0].departAt;
  return {
    airline,
    flightNumber: segs.length === 1 ? segs[0].flightNumber : null,
    departTime: t && t.length >= 16 ? t.slice(11, 16) : null,
  };
}

/** Añade a una oferta la valoración de Google de cada sentido (si la hay). */
export function withInsights(
  offer: RoundTripOffer,
  out: LegResult['insight'],
  back: LegResult['insight'],
  currency: string,
): RoundTripOffer {
  if (!out && !back) return offer;
  return {
    ...offer,
    insights: {
      outbound: out ? { ...out, currency } : null,
      inbound: back ? { ...back, currency } : null,
    },
  };
}

function allItineraries(r: SerpResponse): SerpItinerary[] {
  return [...(r.best_flights ?? []), ...(r.other_flights ?? [])];
}

export function toSegment(f: SerpFlight): Segment {
  const fn = (f.flight_number ?? '').replace(/\s+/g, ' ').trim();
  const code = /^([A-Z0-9]{2,3})\s?\d+/.exec(fn)?.[1] ?? '';
  return {
    carrier: code,
    carrierName: f.airline ?? airlineName(code),
    flightNumber: fn ? fn.replace(' ', '') : null,
    from: f.departure_airport.id,
    to: f.arrival_airport.id,
    departAt: toLocalMinute(f.departure_airport.time),
    arriveAt: f.arrival_airport.time ? toLocalMinute(f.arrival_airport.time) : null,
    durationMin: f.duration ?? null,
  };
}

/**
 * Solo se informa del equipaje si Google lo indica explícitamente; en caso
 * contrario se devuelve null ("sin información"), nunca se presupone.
 */
export function parseBaggage(ext: string[]) {
  const text = ext.join(' | ').toLowerCase();
  if (!text) return null;
  const checked = /(\d+)\s*(checked bag|maleta facturada|equipaje facturado)/.exec(text);
  const carry = /(carry-on bag included|equipaje de mano incluido|1 carry-on)/.test(text);
  if (!checked && !carry) return null;
  return { cabinBags: carry ? 1 : null, checkedBags: checked ? Number(checked[1]) : null };
}

function sameSet(a: string[], b: string[]) {
  return a.length === b.length && a.every((x) => b.includes(x));
}

function safeGoogleUrl(u: string | null): string | null {
  if (!u) return null;
  try {
    const url = new URL(u);
    // Lista blanca exacta: www.google.<tld> o www.google.com.<cc>/co.<cc> (p.ej. google.es, google.co.uk).
    const okHost = /^www\.google\.(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(url.hostname);
    return url.protocol === 'https:' && okHost && url.pathname.startsWith('/travel/') ? url.toString() : null;
  } catch {
    return null;
  }
}
