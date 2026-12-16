import type { CabinClass, OffersQuery, RoundTripOffer, Segment } from '@rocio/shared';
import { addDays, diffDays } from '@rocio/shared';
import type { AppConfig } from '../config.ts';
import { airlineName } from '../data/airlines.ts';
import { airportByCode } from '../data/airports.ts';
import { fetchJson } from '../lib/http.ts';
import { arrivalLocal, toLocalMinute } from '../lib/time.ts';
import type { DatePairQuote, DatePairRequest, FlightProvider, ProviderContext } from './types.ts';
import { ProviderError } from './types.ts';

/**
 * Travelpayouts / Aviasales Data API.
 * Precios en CACHÉ: búsquedas reales de usuarios de Aviasales en los últimos
 * días. Gratuito, pensado para afiliados. Ideal para el calendario.
 * Docs: https://support.travelpayouts.com/hc/en-us/articles/203956163
 */
const BASE = 'https://api.travelpayouts.com';

export interface TPTicket {
  origin: string;
  destination: string;
  origin_airport?: string;
  destination_airport?: string;
  price: number;
  airline?: string;
  flight_number?: string | number;
  departure_at: string;
  return_at?: string | null;
  transfers?: number;
  return_transfers?: number;
  duration?: number;
  duration_to?: number;
  duration_back?: number;
  link?: string;
}

interface TPPricesForDates {
  success: boolean;
  currency?: string;
  data?: TPTicket[];
  error?: string;
}

export class TravelpayoutsProvider implements FlightProvider {
  readonly id = 'travelpayouts';
  readonly label = 'Aviasales (Travelpayouts)';
  readonly priceKind = 'cached' as const;
  readonly notes = 'Precios encontrados por usuarios de Aviasales en los últimos días (solo clase turista). Orientativos: pueden haber cambiado.';
  readonly capabilities = { calendar: true, offers: true };
  private readonly cfg: AppConfig['travelpayouts'];
  private readonly timeoutMs: number;

  constructor(cfg: AppConfig['travelpayouts'], timeoutMs: number) {
    this.cfg = cfg;
    this.timeoutMs = timeoutMs;
  }

  isConfigured() {
    return Boolean(this.cfg.token);
  }

  /** La caché de Aviasales solo contiene tarifas en clase turista. */
  supportsCabin(cabin: CabinClass) {
    return cabin === 'economy';
  }

  private headers() {
    return { 'X-Access-Token': this.cfg.token ?? '', 'Accept-Encoding': 'gzip, deflate' };
  }

  /** Llama a prices_for_dates (ida y vuelta, one_way=false). */
  async pricesForDates(
    p: { origin: string; destination: string; departureAt: string; returnAt: string; currency: string; direct?: boolean },
    ctx: ProviderContext,
  ): Promise<TPTicket[]> {
    const qs = new URLSearchParams({
      origin: p.origin,
      destination: p.destination,
      departure_at: p.departureAt,
      return_at: p.returnAt,
      one_way: 'false',
      direct: String(p.direct ?? false),
      currency: p.currency.toLowerCase(),
      market: this.cfg.market,
      sorting: 'price',
      unique: 'false',
      limit: '1000',
      page: '1',
    });
    const json = await fetchJson<TPPricesForDates>(`${BASE}/aviasales/v3/prices_for_dates?${qs}`, {
      provider: this.id,
      headers: this.headers(),
      timeoutMs: this.timeoutMs,
      signal: ctx.signal,
    });
    if (!json.success) throw new ProviderError(this.id, json.error ?? 'Respuesta no válida');
    // Nunca etiquetar importes con una moneda distinta de la que realmente devuelve la API.
    if (json.currency && json.currency.toUpperCase() !== p.currency.toUpperCase()) {
      throw new ProviderError(this.id, `La fuente devolvió precios en ${json.currency.toUpperCase()} en lugar de ${p.currency}`);
    }
    return (json.data ?? []).filter((t) => t.return_at && Number.isFinite(t.price) && t.price > 0);
  }

  /**
   * Pares de fechas para el calendario. Se usa SOLO prices_for_dates (el mismo
   * endpoint que las ofertas) para que cada precio del calendario se pueda
   * consultar después en "Ver vuelos".
   */
  async getDatePairs(req: DatePairRequest, ctx: ProviderContext): Promise<DatePairQuote[]> {
    if (!this.supportsCabin(req.cabin)) return [];
    const departMonths = monthsBetween(req.departFrom, req.departTo);
    const returnMonths = monthsBetween(addDays(req.departFrom, req.stayMin), addDays(req.departTo, req.stayMax));
    const calls: Promise<DatePairQuote[]>[] = [];

    // Una llamada por cada (mes ida × mes vuelta). Normalmente 1-2.
    for (const dm of departMonths) {
      for (const rm of returnMonths) {
        if (rm < dm) continue;
        calls.push(
          this.pricesForDates(
            { origin: req.origin, destination: req.destination, departureAt: dm, returnAt: rm, currency: req.currency },
            ctx,
          ).then((tickets) =>
            tickets.map((t) => ({
              departDate: t.departure_at.slice(0, 10),
              returnDate: t.return_at!.slice(0, 10),
              pricePerPax: { amount: t.price, currency: req.currency },
              priceKind: this.priceKind,
              provider: this.id,
            })),
          ),
        );
      }
    }

    const settled = await Promise.allSettled(calls);
    const ok = settled.filter((s): s is PromiseFulfilledResult<DatePairQuote[]> => s.status === 'fulfilled');
    if (ok.length === 0) {
      const first = settled.find((s) => s.status === 'rejected') as PromiseRejectedResult | undefined;
      throw first?.reason ?? new ProviderError(this.id, 'Sin respuesta');
    }
    return ok
      .flatMap((s) => s.value)
      .filter((q) => {
        const n = diffDays(q.departDate, q.returnDate);
        return q.departDate >= req.departFrom && q.departDate <= req.departTo && n >= req.stayMin && n <= req.stayMax;
      });
  }

  async searchOffers(q: OffersQuery, ctx: ProviderContext): Promise<RoundTripOffer[]> {
    if (!this.supportsCabin(q.cabin)) return [];
    const tickets = await this.pricesForDates(
      {
        origin: q.origin,
        destination: q.destination,
        departureAt: q.departDate,
        returnAt: q.returnDate,
        currency: q.currency,
      },
      ctx,
    );
    const fetchedAt = new Date().toISOString();
    return tickets
      .filter((t) => t.departure_at.slice(0, 10) === q.departDate && t.return_at!.slice(0, 10) === q.returnDate)
      .map((t, i) => this.toOffer(t, q, fetchedAt, i));
  }

  toOffer(t: TPTicket, q: OffersQuery, fetchedAt: string, i: number): RoundTripOffer {
    const carrier = (t.airline ?? '').toUpperCase();
    const from = t.origin_airport ?? t.origin;
    const to = t.destination_airport ?? t.destination;
    const outDuration = t.duration_to ?? null;
    const backDuration = t.duration_back ?? null;
    const outTransfers = t.transfers ?? 0;
    const backTransfers = t.return_transfers ?? 0;

    const outSeg: Segment = {
      carrier,
      carrierName: airlineName(carrier),
      flightNumber: t.flight_number != null && outTransfers === 0 ? `${carrier}${t.flight_number}` : null,
      from,
      to,
      departAt: toLocalMinute(t.departure_at),
      arriveAt: arrivalLocal(t.departure_at, outDuration, airportByCode(to)?.tz),
      durationMin: outDuration,
    };
    const inSeg: Segment = {
      carrier,
      carrierName: airlineName(carrier),
      flightNumber: null, // la API no da el número de vuelo de la vuelta
      from: to,
      to: from,
      departAt: toLocalMinute(t.return_at!),
      arriveAt: arrivalLocal(t.return_at!, backDuration, airportByCode(from)?.tz),
      durationMin: backDuration,
    };

    let link: string | null = null;
    try {
      link = t.link ? buildLink(t.link, this.cfg.marker) : null;
    } catch {
      link = null; // enlace inesperado: mejor no mostrarlo que enviar al usuario a otro dominio
    }
    return {
      id: `tp-${t.departure_at}-${t.return_at}-${carrier}-${t.price}-${i}`,
      provider: this.id,
      alsoFoundIn: [],
      outbound: {
        from,
        to,
        segments: [outSeg],
        departAt: outSeg.departAt,
        arriveAt: outSeg.arriveAt,
        durationMin: outDuration,
        stops: outTransfers,
        carriers: carrier ? [carrier] : [],
        detail: outTransfers === 0 ? 'full' : 'summary',
      },
      inbound: {
        from: to,
        to: from,
        segments: [inSeg],
        departAt: inSeg.departAt,
        arriveAt: inSeg.arriveAt,
        durationMin: backDuration,
        stops: backTransfers,
        carriers: carrier ? [carrier] : [],
        detail: 'summary',
      },
      price: { amount: round2(t.price * q.adults), currency: q.currency },
      passengers: q.adults,
      priceKind: this.priceKind,
      baggage: null,
      bookingUrl: link,
      separateTickets: false,
      inboundBookingUrl: null,
      // La API solo informa de la aerolínea "validadora" del billete.
      mixedCarriers: false,
      carriers: carrier ? [carrier] : [],
      fetchedAt,
    };
  }
}

export function buildLink(path: string, marker: string | null): string {
  const url = new URL(path.startsWith('http') ? path : `https://www.aviasales.com${path.startsWith('/') ? '' : '/'}${path}`);
  if (url.protocol !== 'https:' || (url.hostname !== 'www.aviasales.com' && !url.hostname.endsWith('.aviasales.com'))) {
    throw new Error('Enlace de Aviasales no válido');
  }
  if (marker) url.searchParams.set('marker', marker);
  return url.toString();
}

/** Lista de meses "YYYY-MM" que cubre el rango [from, to]. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  const end = to.slice(0, 7);
  for (let guard = 0; guard < 24; guard++) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    out.push(key);
    if (key >= end) break;
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
