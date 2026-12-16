import { isDrop } from '../lib/priceHistory.ts';
import type {
  CalendarDay,
  FlightHint,
  CalendarQuery,
  CalendarResponse,
  OffersCostResponse,
  OffersQuery,
  OffersResponse,
  PriceKind,
  ReturnOption,
  ReturnsQuery,
  ReturnsResponse,
  RoundTripOffer,
  SourceReport,
} from '@rocio/shared';
import {
  addDays,
  computeThresholds,
  daysInMonth,
  diffDays,
  matchesStay,
  resolveStay,
  tierFor,
  todayISO,
} from '@rocio/shared';
import type { AppConfig } from '../config.ts';
import { TTLCache } from '../lib/cache.ts';
import { itineraryKey } from '../lib/legs.ts';
import type { ProviderRegistry } from '../providers/registry.ts';
import type { DatePairQuote, FlightProvider } from '../providers/types.ts';
import { ProviderError } from '../providers/types.ts';

type Cached = DatePairQuote[] | RoundTripOffer[];

/** Estancia máxima que se pide a los proveedores (el filtrado fino se hace después). */
const MAX_STAY = 30;
/** Horizonte de búsqueda: ~1 año. */
const MAX_DAYS_AHEAD = 360;
/** Tiempo que se recuerda un fallo de proveedor antes de reintentar. */
const FAILURE_TTL_MS = 60_000;

/** Mejor precio por par de fechas tras combinar todos los proveedores. */
interface PairBest {
  departDate: string;
  returnDate: string;
  amountPerPax: number;
  priceKind: PriceKind;
  provider: string;
  outboundPerPax?: number;
  inboundPerPax?: number;
  wasPerPax?: number;
  outboundFlight?: FlightHint;
  inboundFlight?: FlightHint;
  hasFlights?: boolean;
}

export class SearchService {
  private readonly cache: TTLCache<Cached>;
  private readonly registry: ProviderRegistry;
  private readonly cfg: AppConfig;
  private readonly today: () => string;

  constructor(registry: ProviderRegistry, cfg: AppConfig, opts: { cache?: TTLCache<Cached>; today?: () => string } = {}) {
    this.registry = registry;
    this.cfg = cfg;
    this.cache = opts.cache ?? new TTLCache<Cached>(1000);
    this.today = opts.today ?? (() => todayISO(new Date(), cfg.timeZone));
  }

  /** Errores recientes por clave: un proveedor caído no se vuelve a consultar en cada petición. */
  private readonly failures = new Map<string, { error: string; until: number }>();

  /** Fecha más lejana que se permite consultar (las aerolíneas venden ~1 año vista). */
  private horizon(): string {
    return addDays(this.today(), MAX_DAYS_AHEAD);
  }

  cacheStats() {
    return this.cache.stats();
  }

  // ------------------------------------------------------------------------
  // Calendario
  // ------------------------------------------------------------------------
  async calendar(q: CalendarQuery): Promise<CalendarResponse> {
    const stay = resolveStay(q.flex, q.stayMin, q.stayMax);
    const { pairs, sources, warnings } = await this.datePairs(q, q.month);
    const today = this.today();

    const bestByDay = new Map<string, PairBest>();
    // Días con vuelos concretos disponibles (solo lo informa la web pública; en el PC siempre se pueden buscar).
    const flightsDays = new Set<string>();
    for (const p of pairs) {
      if (!matchesStay(p.departDate, p.returnDate, q.flex, stay)) continue;
      if (p.hasFlights) flightsDays.add(p.departDate);
      const cur = bestByDay.get(p.departDate);
      if (!cur || p.amountPerPax < cur.amountPerPax) bestByDay.set(p.departDate, p);
    }

    // «Cualquier día»: el círculo muestra el precio de la IDA más barata de ese día (la vuelta
    // se elige después). Si la fuente no separa ida y vuelta, se muestra el total.
    const outboundMode = q.flex === 'any' && q.stayMin == null && q.stayMax == null;
    const idaByDay = new Map<string, PairBest>();
    if (outboundMode) {
      for (const p of pairs) {
        if (p.outboundPerPax == null || !matchesStay(p.departDate, p.returnDate, q.flex, stay)) continue;
        const cur = idaByDay.get(p.departDate);
        if (!cur || p.outboundPerPax < cur.outboundPerPax!) idaByDay.set(p.departDate, p);
      }
    }
    const shownPerPax = (date: string) => {
      const ida = idaByDay.get(date);
      return ida ? ida.outboundPerPax! : bestByDay.get(date)?.amountPerPax;
    };

    const prices = [...bestByDay.keys()].map((d) => shownPerPax(d)! * q.adults);
    const thresholds = computeThresholds(prices);
    const days: CalendarDay[] = daysInMonth(q.month).map((date) => {
      // Hoy no: los precios guardados de hoy ya no sirven (y el calendario de Google empieza mañana).
      const b = date > today ? bestByDay.get(date) : undefined;
      if (!b) return { date, price: null, bestReturnDate: null, priceKind: null, provider: null, tier: null };
      const total = { amount: round2(b.amountPerPax * q.adults), currency: q.currency };
      const ida = idaByDay.get(date);
      if (ida) {
        const amount = round2(ida.outboundPerPax! * q.adults);
        return {
          date,
          price: { amount, currency: q.currency },
          shows: 'outbound' as const,
          total,
          bestReturnDate: b.returnDate,
          priceKind: ida.priceKind,
          provider: ida.provider,
          tier: tierFor(amount, thresholds),
          outbound: { amount, currency: q.currency },
          was: null,
          outboundFlight: ida.outboundFlight ?? null,
          ...(flightsDays.has(date) ? { hasFlights: true } : {}),
        };
      }
      return {
        date,
        price: total,
        shows: 'total' as const,
        total,
        bestReturnDate: b.returnDate,
        priceKind: b.priceKind,
        provider: b.provider,
        tier: tierFor(total.amount, thresholds),
        outbound: legMoney(b.outboundPerPax, q.adults, q.currency),
        was: dropMoney(b, q.adults, q.currency),
        outboundFlight: b.outboundFlight ?? null,
        ...(flightsDays.has(date) ? { hasFlights: true } : {}),
      };
    });

    if (q.adults > 1 && pairs.some((p) => p.priceKind === 'cached')) {
      warnings.push(`Los precios del calendario se calculan como ${q.adults} × precio por persona: son una estimación.`);
    }
    if (days.every((d) => d.price == null) && sources.some((s) => s.ok)) {
      warnings.push('Las fuentes no tienen precios para esta ruta y mes. Prueba otro mes u otra duración de estancia.');
    }

    return { query: q, stay, days, thresholds, ...this.meta(sources, warnings) };
  }

  // ------------------------------------------------------------------------
  // Fechas de vuelta para una ida concreta
  // ------------------------------------------------------------------------
  async returns(q: ReturnsQuery): Promise<ReturnsResponse> {
    const stay = resolveStay(q.flex, q.stayMin, q.stayMax);
    const month = q.departDate.slice(0, 7);
    const { pairs, sources, warnings } = await this.datePairs(q, month);

    const byReturn = new Map<string, PairBest>();
    for (const p of pairs) {
      if (p.departDate !== q.departDate) continue;
      const cur = byReturn.get(p.returnDate);
      if (!cur || p.amountPerPax < cur.amountPerPax) byReturn.set(p.returnDate, p);
    }

    const candidates: string[] = [];
    for (let n = Math.max(stay.min, 0); n <= stay.max; n++) {
      const r = addDays(q.departDate, n);
      if (matchesStay(q.departDate, r, q.flex, stay)) candidates.push(r);
    }
    // Los colores se calculan sobre el precio que se PINTA en cada círculo de vuelta:
    // el de la vuelta si la fuente da el desglose; si no, el total ida y vuelta.
    const shown = (b: PairBest | undefined) => (b ? (b.inboundPerPax ?? b.amountPerPax) * q.adults : null);
    const prices = candidates.map((r) => shown(byReturn.get(r))).filter((x): x is number => x != null);
    const thresholds = computeThresholds(prices);
    const options: ReturnOption[] = candidates.map((r) => {
      const b = byReturn.get(r);
      const amount = b ? round2(b.amountPerPax * q.adults) : null;
      return {
        returnDate: r,
        nights: diffDays(q.departDate, r),
        price: amount == null ? null : { amount, currency: q.currency },
        priceKind: b?.priceKind ?? null,
        provider: b?.provider ?? null,
        tier: tierFor(shown(b), thresholds),
        outbound: legMoney(b?.outboundPerPax, q.adults, q.currency),
        inbound: legMoney(b?.inboundPerPax, q.adults, q.currency),
        was: b ? dropMoney(b, q.adults, q.currency) : null,
        outboundFlight: b?.outboundFlight ?? null,
        inboundFlight: b?.inboundFlight ?? null,
        ...(b?.hasFlights != null ? { hasFlights: b.hasFlights } : {}),
      };
    });
    return { query: q, options, thresholds, ...this.meta(sources, warnings) };
  }

  // ------------------------------------------------------------------------
  // Ofertas concretas (itinerarios) para un par de fechas
  // ------------------------------------------------------------------------
  async offers(q: OffersQuery): Promise<OffersResponse> {
    if (q.departDate < this.today()) {
      return { query: q, offers: [], ...this.meta([], ['La fecha de ida ya ha pasado.']) };
    }
    if (q.returnDate > this.horizon()) {
      return { query: q, offers: [], ...this.meta([], ['Solo se pueden consultar fechas de hasta un año vista.']) };
    }
    const providers = this.registry.offerProviders();
    const warnings: string[] = [];
    if (providers.length === 0) warnings.push('No hay proveedores de vuelos configurados.');

    const key = (p: FlightProvider) => this.offersKey(p, q);

    const runs = await Promise.all(
      providers.map((p) =>
        this.runProvider<RoundTripOffer[]>(p, key(p), (signal) => p.searchOffers!(q, { signal }), this.cfg.ttl.offersMs),
      ),
    );
    const sources = runs.map((r) => r.report);
    // Defensa en profundidad: fuera del modo DEMO jamás se muestra un precio ficticio.
    const all = runs.flatMap((r) => r.value ?? []).filter((o) => this.registry.demoActive || o.priceKind !== 'demo');
    const merged = dedupeOffers(all);
    merged.sort(byPrice);

    if (merged.some((o) => o.priceKind === 'cached') && q.adults > 1) {
      warnings.push(`Los precios orientativos de Aviasales se calculan como ${q.adults} × precio por persona.`);
    }
    if (merged.some((o) => o.provider === 'serpapi') && q.adults > 1) {
      warnings.push(
        `Google Flights: total = ${q.adults} × precio por persona. Puede que no queden ${q.adults} plazas a ese precio; compruébalo al reservar.`,
      );
    }
    const live = providers.filter((p) => p.priceKind === 'live').map((p) => p.id);
    const saved = merged.filter((o) => live.includes(o.provider) && o.priceKind === 'cached').map((o) => o.fetchedAt);
    if (saved.length) warnings.push(savedWarning(saved, this.cfg.timeZone));
    const hasTP = providers.some((p) => p.id === 'travelpayouts');
    if (live.length === 0 && hasTP) {
      warnings.push('Sin búsqueda en vivo configurada: se muestran solo precios orientativos encontrados recientemente.');
    } else if (live.length > 0 && !sources.some((s) => s.ok && live.includes(s.provider))) {
      warnings.push('La búsqueda en vivo no está disponible ahora mismo (ver fuentes).');
    }
    if (q.cabin !== 'economy' && hasTP) {
      warnings.push('Aviasales solo dispone de precios en clase turista: para la clase elegida se usan únicamente las fuentes en vivo.');
    }
    return { query: q, offers: merged, ...this.meta(sources, warnings) };
  }

  // ------------------------------------------------------------------------
  // Internos
  // ------------------------------------------------------------------------
  /**
   * Precios por par de fechas para un mes de salida. Se consulta SIEMPRE con el
   * rango de estancias más amplio (0-MAX_STAY noches) y la caché se indexa solo
   * por ruta + mes: cambiar de "2-3 días" a "fin de semana" no vuelve a llamar
   * al proveedor; la estancia se filtra después.
   */
  private async datePairs(
    q: Pick<CalendarQuery, 'origin' | 'destination' | 'currency' | 'adults' | 'cabin'>,
    month: string,
  ): Promise<{ pairs: PairBest[]; sources: SourceReport[]; warnings: string[] }> {
    const warnings: string[] = [];
    const days = daysInMonth(month);
    const today = this.today();
    const departFrom = days[0] <= today ? addDays(today, 1) : days[0];
    const departTo = days[days.length - 1] > this.horizon() ? this.horizon() : days[days.length - 1];
    if (departTo <= today) return { pairs: [], sources: [], warnings: ['Ese mes ya ha pasado.'] };
    if (departFrom > departTo) return { pairs: [], sources: [], warnings: ['Solo se pueden consultar fechas de hasta un año vista.'] };

    const providers = this.registry.calendarProviders();
    if (providers.length === 0) {
      warnings.push('Ningún proveedor configurado ofrece calendario de precios (configura TRAVELPAYOUTS_TOKEN).');
    }
    if (q.cabin !== 'economy' && providers.some((p) => p.id === 'travelpayouts')) {
      warnings.push('El calendario de Aviasales solo tiene precios en clase turista, así que no se muestra para la clase elegida. Puedes buscar vuelos concretos igualmente.');
    }

    const req = {
      origin: q.origin,
      destination: q.destination,
      departFrom,
      departTo,
      stayMin: 0,
      stayMax: MAX_STAY,
      currency: q.currency,
      adults: q.adults,
      cabin: q.cabin,
    };
    const runs = await Promise.all(
      providers.map((p) =>
        this.runProvider<DatePairQuote[]>(
          p,
          `pairs:${p.id}:${q.origin}:${q.destination}:${departFrom}:${departTo}:${q.currency}:${q.cabin}`,
          (signal) => p.getDatePairs!(req, { signal }),
          this.cfg.ttl.calendarMs,
        ),
      ),
    );

    const savedAts = runs.flatMap((r) => (r.value ?? []).map((x) => x.savedAt).filter((x): x is string => Boolean(x)));
    if (savedAts.length) warnings.push(savedWarning(savedAts, this.cfg.timeZone));

    const best = new Map<string, PairBest>();
    for (const r of runs) {
      for (const qt of r.value ?? []) {
        if (qt.pricePerPax.currency !== q.currency) continue;
        if (!this.registry.demoActive && qt.priceKind === 'demo') continue;
        const k = `${qt.departDate}|${qt.returnDate}`;
        const cur = best.get(k);
        // Hay vuelos concretos para el par si CUALQUIER fuente los tiene.
        if (cur && qt.hasFlights) cur.hasFlights = true;
        if (!cur || qt.pricePerPax.amount < cur.amountPerPax) {
          best.set(k, {
            departDate: qt.departDate,
            returnDate: qt.returnDate,
            amountPerPax: qt.pricePerPax.amount,
            priceKind: qt.priceKind,
            provider: qt.provider,
            outboundPerPax: qt.outboundPerPax,
            inboundPerPax: qt.inboundPerPax,
            wasPerPax: qt.wasPerPax,
            outboundFlight: qt.outboundFlight,
            inboundFlight: qt.inboundFlight,
            hasFlights: qt.hasFlights || cur?.hasFlights,
          });
        }
      }
    }
    return { pairs: [...best.values()], sources: runs.map((r) => r.report), warnings };
  }

  /**
   * Ejecuta un proveedor con caché, timeout y captura de errores (un proveedor
   * caído no tumba la búsqueda). Los errores se recuerdan FAILURE_TTL_MS para no
   * martillear a un proveedor caído ni gastar cuota en reintentos.
   */
  private async runProvider<T extends Cached>(
    p: FlightProvider,
    key: string,
    fn: (signal: AbortSignal) => Promise<T>,
    ttlMs: number,
  ): Promise<{ value: T | null; report: SourceReport }> {
    const t0 = performance.now();
    const failed = this.failures.get(key);
    if (failed && failed.until > Date.now()) {
      return { value: null, report: { provider: p.id, label: p.label, ok: false, count: 0, ms: 0, error: failed.error, fromCache: true } };
    }
    try {
      const { value, fromCache } = await this.cache.wrap(
        key,
        // Vacío o con precios GUARDADOS (la fuente en vivo no respondía): se reintenta pronto.
        (v) =>
          v.length === 0 || (p.priceKind === 'live' && v.some((x) => x.priceKind === 'cached'))
            ? Math.min(ttlMs, this.cfg.ttl.emptyMs)
            : ttlMs,
        // Nunca cortar antes que el propio proveedor: la búsqueda ya estaría pagada y se perdería.
        () => fn(AbortSignal.timeout(Math.max(this.cfg.providerTimeoutMs * 2, p.maxDurationMs ?? 0))),
      );
      this.failures.delete(key);
      return {
        value: value as T,
        report: { provider: p.id, label: p.label, ok: true, count: value.length, ms: Math.round(performance.now() - t0), fromCache },
      };
    } catch (err) {
      const isKnown = err instanceof ProviderError;
      if (!isKnown) {
        // Fallo de parseo u otro error imprevisto: se registra (sin URL, que puede llevar claves).
        console.error(`[${p.id}] error inesperado:`, (err as Error)?.message ?? err);
      }
      const msg = isKnown ? err.message : 'Error inesperado del proveedor';
      this.failures.set(key, { error: msg, until: Date.now() + FAILURE_TTL_MS });
      if (this.failures.size > 500) this.failures.delete(this.failures.keys().next().value!);
      return {
        value: null,
        report: { provider: p.id, label: p.label, ok: false, count: 0, ms: Math.round(performance.now() - t0), error: msg },
      };
    }
  }
  private meta(sources: SourceReport[], warnings: string[]) {
    const quota = this.quota();
    return {
      sources,
      warnings,
      demo: this.registry.demoActive,
      generatedAt: new Date().toISOString(),
      ...(quota ? { quota } : {}),
    };
  }

  /** Cupo de la fuente en vivo con cupo (SerpApi), si está activa. */
  private quota() {
    return this.registry.active().find((p) => p.quota)?.quota?.();
  }

  /**
   * Cuántas búsquedas de cupo gastaría "Ver vuelos" para estas fechas, sin
   * hacer ninguna: 0 si ya está en caché o los tramos se buscaron hace poco.
   */
  offersCost(q: OffersQuery): OffersCostResponse {
    let cost = 0;
    for (const p of this.registry.offerProviders()) {
      if (!p.offerCost || this.cache.get(this.offersKey(p, q))) continue;
      cost += p.offerCost(q);
    }
    const quota = this.quota();
    return { cost, ...(quota ? { quota } : {}) };
  }

  private offersKey(p: FlightProvider, q: OffersQuery) {
    return `offers:${p.id}:${q.origin}:${q.destination}:${q.departDate}:${q.returnDate}:${q.adults}:${q.cabin}:${q.currency}`;
  }
}

/**
 * Elimina duplicados: el mismo itinerario (mismos vuelos en ida y vuelta)
 * devuelto por varios proveedores se queda con el precio más bajo, y el resto
 * de proveedores se anota en `alsoFoundIn`. A igualdad de precio se prefiere
 * un precio en vivo frente a uno en caché.
 */
export function dedupeOffers(offers: RoundTripOffer[]): RoundTripOffer[] {
  const byKey = new Map<string, RoundTripOffer>();
  const rank: Record<PriceKind, number> = { live: 0, cached: 1, demo: 2 };
  for (const o of offers) {
    const k = itineraryKey(o);
    const cur = byKey.get(k);
    if (!cur) {
      byKey.set(k, { ...o, alsoFoundIn: [...o.alsoFoundIn] });
      continue;
    }
    const better =
      o.price.amount < cur.price.amount ||
      (o.price.amount === cur.price.amount && rank[o.priceKind] < rank[cur.priceKind]);
    const providers = new Set([cur.provider, ...cur.alsoFoundIn, o.provider, ...o.alsoFoundIn]);
    const winner = better ? o : cur;
    providers.delete(winner.provider);
    // Equipaje y enlace se conservan SOLO del ganador: pertenecen a esa tarifa concreta.
    byKey.set(k, { ...winner, alsoFoundIn: [...providers] });
  }
  return [...byKey.values()];
}

function byPrice(a: RoundTripOffer, b: RoundTripOffer) {
  return a.price.amount - b.price.amount;
}

/** Aviso cuando se muestran precios guardados porque la fuente en vivo no respondía. */
function savedWarning(isoDates: string[], timeZone: string) {
  const oldest = isoDates.reduce((a, b) => (a < b ? a : b));
  const when = new Intl.DateTimeFormat('es-ES', { timeZone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(
    new Date(oldest),
  );
  return `Google Flights no responde ahora (cupo gratuito agotado o fallo puntual): se muestran los últimos precios guardados, del ${when}. Pueden haber cambiado; compruébalos al reservar.`;
}

function legMoney(perPax: number | undefined, adults: number, currency: string) {
  return perPax == null ? null : { amount: round2(perPax * adults), currency };
}

/** Total que se vio antes, solo si de verdad era más alto que el actual. */
function dropMoney(b: PairBest, adults: number, currency: string) {
  return b.wasPerPax != null && isDrop(b.wasPerPax, b.amountPerPax) ? { amount: round2(b.wasPerPax * adults), currency } : null;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
