import type { CabinClass, OffersQuery, RoundTripOffer, Segment } from '@rocio/shared';
import { addDays, todayISO } from '@rocio/shared';
import type { AppConfig } from '../config.ts';
import { airlineName } from '../data/airlines.ts';
import { fetchJson } from '../lib/http.ts';
import type { JsonStore } from '../lib/store.ts';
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
}

export interface SerpCalendarResponse {
  error?: string;
  prices?: Array<{ outbound_date: string; return_date?: string; price?: number; low_price?: boolean }>;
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

  constructor(cfg: AppConfig['serpapi'], timeoutMs: number, opts: { today?: () => string; store?: JsonStore } = {}) {
    this.cfg = cfg;
    this.timeoutMs = timeoutMs;
    this.today = opts.today ?? (() => todayISO(new Date(), 'Europe/Madrid'));
    this.store = opts.store ?? null;
    const saved = this.store?.get<number[]>('serpapi:usage')?.value;
    if (Array.isArray(saved)) this.usage.push(...saved.filter((t) => typeof t === 'number').sort((a, b) => a - b));
    // Se olvidan vuelos de fechas pasadas y calendarios de hace más de 14 días.
    const today = this.today();
    this.store?.prune((k, e) =>
      (k.startsWith('serp:leg:') && k.slice(-10) < today) || (k.startsWith('serp:cal:') && Date.now() - e.at > 14 * 86_400_000),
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

  /** Estado del cupo gratuito (para mostrarlo en la web). */
  quota() {
    return { monthlyLeft: this.monthlyLeft, dailyLeft: this.remainingBudget(), dailyBudget: this.cfg.dailyBudget };
  }

  /** Búsquedas restantes hoy (ventana móvil de 24 h). */
  remainingBudget(now = Date.now()): number {
    while (this.usage.length && this.usage[0] <= now - 86_400_000) this.usage.shift();
    return Math.max(0, this.cfg.dailyBudget - this.usage.length);
  }

  private async call<T extends { error?: string }>(engine: string, params: Record<string, string>, ctx: ProviderContext): Promise<T> {
    if (this.monthlyLeft !== null && this.monthlyLeft <= 0) {
      throw new ProviderError(this.id, 'Cupo mensual gratuito de SerpApi agotado. Se renueva el mes que viene.');
    }
    if (this.remainingBudget() <= 0) {
      throw new ProviderError(this.id, 'Cupo diario de búsquedas gratuitas agotado (SERPAPI_DAILY_BUDGET). Vuelve mañana.');
    }
    this.usage.push(Date.now());
    if (this.monthlyLeft !== null) this.monthlyLeft--;
    this.store?.set('serpapi:usage', this.usage);
    const qs = new URLSearchParams({ engine, api_key: this.cfg.key ?? '', hl: this.cfg.hl, gl: this.cfg.gl, ...params });
    const json = await fetchJson<T>(`${ENDPOINT}?${qs}`, {
      provider: this.id,
      timeoutMs: this.timeoutMs * 3, // Google Flights puede tardar 20-40 s
      signal: ctx.signal,
      // Cada intento gasta cuota: sin reintentos automáticos.
      retries: 0,
    });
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
   * Si Google devuelve un "sin resultados" esporádico se reintenta una vez sin caché.
   */
  private oneWayWindow(from: string, to: string, cabin: CabinClass, currency: string, ctx: ProviderContext): Promise<Map<string, number>> {
    const { start, end } = this.calendarWindow();
    const key = `${from}-${to}-${cabin}-${currency}-${start}`;
    const hit = this.windows.get(key);
    if (hit && Date.now() - hit.at < WINDOW_TTL_MS) return hit.data;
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
    // Tras un reinicio: si el calendario guardado en disco es reciente, se reutiliza sin gastar cupo.
    const recent = this.store?.get<Record<string, number>>(`serp:cal:${from}-${to}-${cabin}-${currency}`);
    if (recent && Date.now() - recent.at < WINDOW_TTL_MS && Object.keys(recent.value).length) {
      const data = Promise.resolve(new Map(Object.entries(recent.value).filter(([d]) => d >= start)));
      this.windows.set(key, { at: recent.at, data });
      return data;
    }
    const data = (async () => {
      let json = await this.call<SerpCalendarResponse>('google_flights_calendar', params, ctx);
      if (!json.prices?.length && this.remainingBudget() > 0) {
        json = await this.call<SerpCalendarResponse>('google_flights_calendar', { ...params, no_cache: 'true' }, ctx);
      }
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
      this.store?.set(`serp:cal:${from}-${to}-${cabin}-${currency}`, Object.fromEntries(map));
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

  async getDatePairs(req: DatePairRequest, ctx: ProviderContext): Promise<DatePairQuote[]> {
    // Fuera de la ventana de Google no hay calendario: no se gasta ninguna búsqueda.
    if (req.departFrom > this.calendarWindow().end) return [];
    const [o, i] = await Promise.all([
      this.windowOrSaved(req.origin, req.destination, req.cabin, req.currency, ctx),
      this.windowOrSaved(req.destination, req.origin, req.cabin, req.currency, ctx),
    ]);
    const outs = o.map;
    const ins = i.map;
    const savedAt = o.savedAt ?? i.savedAt;
    const stale = o.savedAt != null || i.savedAt != null;
    const pairs: DatePairQuote[] = [];
    for (const [d, out] of outs) {
      if (d < req.departFrom || d > req.departTo) continue;
      for (let n = req.stayMin; n <= req.stayMax; n++) {
        const r = addDays(d, n);
        const back = ins.get(r);
        if (back == null) continue;
        pairs.push({
          departDate: d,
          returnDate: r,
          pricePerPax: { amount: Math.round((out + back) * 100) / 100, currency: req.currency },
          priceKind: stale ? 'cached' : this.priceKind,
          provider: this.id,
          outboundPerPax: out,
          inboundPerPax: back,
          ...(stale && savedAt ? { savedAt: new Date(Math.min(o.savedAt ?? Infinity, i.savedAt ?? Infinity)).toISOString() } : {}),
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
    try {
      return { map: await this.oneWayWindow(from, to, cabin, currency, ctx), savedAt: null as number | null };
    } catch (err) {
      const saved = this.store?.get<Record<string, number>>(`serp:cal:${from}-${to}-${cabin}-${currency}`);
      const tomorrow = addDays(this.today(), 1);
      const map = new Map(Object.entries(saved?.value ?? {}).filter(([d, p]) => d >= tomorrow && typeof p === 'number'));
      if (!saved || map.size === 0) throw err;
      return { map, savedAt: saved.at };
    }
  }

  /** Vuelos solo ida de un día; si Google no está disponible, los últimos guardados. */
  private async legOrSaved(from: string, to: string, date: string, q: OffersQuery, ctx: ProviderContext) {
    const key = `serp:leg:${from}-${to}-${q.cabin}-${q.currency}-${date}`;
    try {
      const r = await this.oneWayFlights(from, to, date, q, ctx);
      this.store?.set(key, r);
      return { ...r, savedAt: null as number | null };
    } catch (err) {
      const saved = this.store?.get<{ list: SerpItinerary[]; url: string | null }>(key);
      if (!saved?.value?.list?.length) throw err;
      return { list: saved.value.list, url: safeGoogleUrl(saved.value.url), savedAt: saved.at };
    }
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
    return { list, url };
  }

  async searchOffers(q: OffersQuery, ctx: ProviderContext): Promise<RoundTripOffer[]> {
    const [out, back] = await Promise.all([
      this.legOrSaved(q.origin, q.destination, q.departDate, q, ctx),
      this.legOrSaved(q.destination, q.origin, q.returnDate, q, ctx),
    ]);
    const stale = out.savedAt != null || back.savedAt != null;
    const fetchedAt = new Date(stale ? Math.min(out.savedAt ?? Infinity, back.savedAt ?? Infinity) : Date.now()).toISOString();
    const offers: RoundTripOffer[] = [];
    for (const o of out.list) {
      for (const r of back.list) {
        const offer = this.toOffer(o, r, q, out.url, back.url, fetchedAt);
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
