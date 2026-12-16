import type { OffersQuery, RoundTripOffer } from '@rocio/shared';
import { addDays } from '@rocio/shared';
import { recentDrop } from '../../../server/src/lib/priceHistory.ts';
import { flightHint, SerpApiProvider, withInsights } from '../../../server/src/providers/serpapi.ts';
import type { DatePairQuote, DatePairRequest, FlightProvider } from '../../../server/src/providers/types.ts';
import { ProviderError } from '../../../server/src/providers/types.ts';
import type { Snapshot } from '../../../server/src/snapshot/format.ts';

/** Solo para construir ofertas a partir de los vuelos guardados (nunca llama a SerpApi: no hay clave). */
const combiner = new SerpApiProvider({ key: null, maxPerLeg: 8, hl: 'es', gl: 'es', dailyBudget: null }, 15_000);

/**
 * Proveedor de la web pública: lee la copia diaria (snapshot.json). Todos sus
 * precios son "guardados" (≈) y llevan la fecha en que se obtuvieron.
 */
export class SnapshotProvider implements FlightProvider {
  readonly id = 'copia';
  readonly label: string;
  readonly priceKind = 'cached' as const;
  readonly notes = 'Copia diaria de precios de Google Flights y Aviasales. Los precios pueden haber cambiado desde entonces.';
  readonly capabilities = { calendar: true, offers: true };
  private readonly snap: Snapshot | null;

  constructor(snap: Snapshot | null) {
    this.snap = snap;
    const when = snap ? formatWhen(snap.generatedAt) : 'sin datos';
    this.label = `Copia diaria (${when})`;
  }

  isConfigured() {
    return true;
  }

  async getDatePairs(req: DatePairRequest): Promise<DatePairQuote[]> {
    const out = this.snap?.dirs[`${req.origin}-${req.destination}`];
    const back = this.snap?.dirs[`${req.destination}-${req.origin}`];
    if (!this.snap || req.currency !== this.snap.currency) return [];
    const pairs: DatePairQuote[] = [];
    const now = Date.now();
    // Google Flights: dos billetes solo ida (ida del día d + vuelta del día d+n).
    if (out && back) {
      for (const [d, [o, oAt]] of Object.entries(out.days)) {
        if (d < req.departFrom || d > req.departTo) continue;
        for (let n = req.stayMin; n <= req.stayMax; n++) {
          const r = addDays(d, n);
          const b = back.days[r];
          if (!b) continue;
          // Bajada entre copias diarias: total visto antes con el precio anterior de la parte que bajó.
          const wo = recentDrop(out.days[d], now);
          const wb = recentDrop(b, now);
          const was = wo != null || wb != null ? (wo ?? o) + (wb ?? b[0]) : undefined;
          pairs.push({
            departDate: d,
            returnDate: r,
            pricePerPax: { amount: Math.round((o + b[0]) * 100) / 100, currency: req.currency },
            priceKind: 'cached',
            provider: 'serpapi',
            outboundPerPax: o,
            inboundPerPax: b[0],
            ...(was != null ? { wasPerPax: Math.round(was * 100) / 100 } : {}),
            ...hint('outboundFlight', out.legs[d]?.list, o),
            ...hint('inboundFlight', back.legs[r]?.list, b[0]),
            savedAt: new Date(Math.min(oAt, b[1])).toISOString(),
          });
        }
      }
    }
    // Aviasales: billete de ida y vuelta (sin desglose).
    for (const [d, r, p] of out?.tp ?? []) {
      if (d < req.departFrom || d > req.departTo) continue;
      const n = Math.round((Date.parse(r) - Date.parse(d)) / 86_400_000);
      if (n < req.stayMin || n > req.stayMax) continue;
      pairs.push({
        departDate: d,
        returnDate: r,
        pricePerPax: { amount: p, currency: req.currency },
        priceKind: 'cached',
        provider: 'travelpayouts',
        savedAt: new Date(out!.tpAt).toISOString(),
      });
    }
    return pairs;
  }

  async searchOffers(q: OffersQuery): Promise<RoundTripOffer[]> {
    const out = this.snap?.dirs[`${q.origin}-${q.destination}`]?.legs[q.departDate];
    const back = this.snap?.dirs[`${q.destination}-${q.origin}`]?.legs[q.returnDate];
    if (!out?.list.length || !back?.list.length || q.cabin !== 'economy' || q.currency !== this.snap?.currency) {
      throw new ProviderError(
        this.id,
        'En la versión web solo hay vuelos concretos de los días más baratos (se actualizan una vez al día). Para estas fechas usa los botones de Ryanair, Google Flights o Skyscanner.',
      );
    }
    const fetchedAt = new Date(Math.min(out.at, back.at)).toISOString();
    const offers: RoundTripOffer[] = [];
    for (const o of out.list) {
      for (const r of back.list) {
        const offer = withInsights(combiner.toOffer(o, r, q, out.url, back.url, fetchedAt), out.insight, back.insight, q.currency);
        offers.push({ ...offer, provider: this.id, priceKind: 'cached' });
      }
    }
    return offers;
  }

  /** Días con vuelos concretos guardados (para avisar en la web). */
  legDays(origin: string, destination: string): string[] {
    return Object.keys(this.snap?.dirs[`${origin}-${destination}`]?.legs ?? {}).sort();
  }
}

function hint(key: 'outboundFlight' | 'inboundFlight', list: Parameters<typeof flightHint>[0], price: number) {
  const h = flightHint(list, price);
  return h ? { [key]: h } : {};
}

export function formatWhen(iso: string) {
  return new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(
    new Date(iso),
  );
}
