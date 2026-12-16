import type { OffersQuery, RoundTripOffer, Segment } from '@rocio/shared';
import type { AppConfig } from '../config.ts';
import { fetchJson } from '../lib/http.ts';
import { legFromSegments, unique } from '../lib/legs.ts';
import { isoDurationToMinutes, toLocalMinute } from '../lib/time.ts';
import type { FlightProvider, ProviderContext } from './types.ts';
import { ProviderError } from './types.ts';

/**
 * Duffel — búsqueda en vivo (NDC/GDS). Cubre Iberia, Vueling y muchas
 * aerolíneas tradicionales; NO incluye Ryanair. Está pensado para vender
 * billetes dentro de la app (no da enlace de reserva externo), por eso está
 * DESACTIVADO por defecto (DUFFEL_ENABLED=true para activarlo).
 * Con un token de pruebas (duffel_test_…) solo devuelve "Duffel Airways",
 * una aerolínea ficticia: en ese caso el proveedor NO se activa.
 * Docs: https://duffel.com/docs/api/v2/offer-requests
 */
const ENDPOINT = 'https://api.duffel.com/air/offer_requests?return_offers=true&supplier_timeout=10000';

interface DuffelSegment {
  origin: { iata_code: string };
  destination: { iata_code: string };
  departing_at: string;
  arriving_at: string;
  duration?: string | null;
  marketing_carrier: { iata_code: string; name: string };
  marketing_carrier_flight_number: string;
  operating_carrier?: { iata_code: string; name: string };
  passengers?: Array<{ baggages?: Array<{ type: 'checked' | 'carry_on'; quantity: number }> }>;
}

interface DuffelOffer {
  id: string;
  total_amount: string;
  total_currency: string;
  slices: Array<{ duration?: string | null; segments: DuffelSegment[] }>;
}

interface DuffelResponse {
  data?: { offers?: DuffelOffer[] };
}

export class DuffelProvider implements FlightProvider {
  readonly id = 'duffel';
  readonly label = 'Duffel';
  readonly priceKind = 'live' as const;
  readonly notes = 'Búsqueda en vivo NDC/GDS (Iberia, Vueling…; sin Ryanair). Sin enlace de reserva externo.';
  readonly capabilities = { calendar: false, offers: true };
  private readonly cfg: AppConfig['duffel'];
  private readonly timeoutMs: number;

  constructor(cfg: AppConfig['duffel'], timeoutMs: number) {
    this.cfg = cfg;
    this.timeoutMs = timeoutMs;
  }

  /**
   * Un token de pruebas (duffel_test_…) solo devuelve la aerolínea ficticia
   * "Duffel Airways": NO cuenta como fuente real, para no mezclar datos
   * ficticios con precios reales.
   */
  isConfigured() {
    return Boolean(this.cfg.token) && this.cfg.enabled && !this.isTestToken;
  }

  private get isTestToken() {
    return this.cfg.token?.startsWith('duffel_test_') ?? false;
  }

  async searchOffers(q: OffersQuery, ctx: ProviderContext): Promise<RoundTripOffer[]> {
    const body = {
      data: {
        slices: [
          { origin: q.origin, destination: q.destination, departure_date: q.departDate },
          { origin: q.destination, destination: q.origin, departure_date: q.returnDate },
        ],
        passengers: Array.from({ length: q.adults }, () => ({ type: 'adult' })),
        cabin_class: q.cabin,
      },
    };
    const json = await fetchJson<DuffelResponse>(ENDPOINT, {
      provider: this.id,
      method: 'POST',
      body,
      headers: { Authorization: `Bearer ${this.cfg.token}`, 'Duffel-Version': 'v2' },
      timeoutMs: this.timeoutMs + 5_000,
      signal: ctx.signal,
      retries: 0,
    });
    if (!json.data) throw new ProviderError(this.id, 'Respuesta no válida');
    const fetchedAt = new Date().toISOString();
    return (json.data.offers ?? [])
      .filter((o) => o.slices.length === 2 && o.total_currency.toUpperCase() === q.currency)
      .map((o) => this.toOffer(o, q, fetchedAt));
  }

  toOffer(o: DuffelOffer, q: OffersQuery, fetchedAt: string): RoundTripOffer {
    const [outS, inS] = o.slices;
    const outbound = legFromSegments(outS.segments.map(toSegment), isoDurationToMinutes(outS.duration));
    const inbound = legFromSegments(inS.segments.map(toSegment), isoDurationToMinutes(inS.duration));
    const bags = o.slices.flatMap((s) => s.segments[0]?.passengers?.[0]?.baggages ?? []);
    const checked = bags.filter((b) => b.type === 'checked').map((b) => b.quantity);
    const cabin = bags.filter((b) => b.type === 'carry_on').map((b) => b.quantity);
    return {
      id: `duffel-${o.id}`,
      provider: this.id,
      alsoFoundIn: [],
      outbound,
      inbound,
      price: { amount: Number(o.total_amount), currency: o.total_currency.toUpperCase() },
      passengers: q.adults,
      priceKind: this.isTestToken ? 'demo' : 'live',
      baggage: bags.length ? { checkedBags: checked.length ? Math.min(...checked) : 0, cabinBags: cabin.length ? Math.min(...cabin) : 0 } : null,
      bookingUrl: null,
      separateTickets: false,
      inboundBookingUrl: null,
      mixedCarriers: outbound.carriers.join() !== inbound.carriers.join(),
      carriers: unique([...outbound.carriers, ...inbound.carriers]),
      fetchedAt,
    };
  }
}

function toSegment(s: DuffelSegment): Segment {
  const carrier = s.operating_carrier ?? s.marketing_carrier;
  return {
    carrier: carrier.iata_code,
    // Duffel exige mostrar la aerolínea operadora.
    carrierName: carrier.name,
    flightNumber: `${s.marketing_carrier.iata_code}${s.marketing_carrier_flight_number}`,
    from: s.origin.iata_code,
    to: s.destination.iata_code,
    departAt: toLocalMinute(s.departing_at),
    arriveAt: toLocalMinute(s.arriving_at),
    durationMin: isoDurationToMinutes(s.duration),
  };
}
