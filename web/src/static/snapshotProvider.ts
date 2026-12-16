import type { OffersQuery, RoundTripOffer } from '@rocio/shared';
import { addDays } from '@rocio/shared';
import { snapshotPricesAt, type Snapshot } from '@rocio/shared/snapshot';
import { recentDrop } from '../../../server/src/lib/priceHistory.ts';
import { flightHint, SerpApiProvider, withInsights } from '../../../server/src/providers/serpapi.ts';
import type { DatePairQuote, DatePairRequest, FlightProvider } from '../../../server/src/providers/types.ts';
import { ProviderError } from '../../../server/src/providers/types.ts';

/** Solo para construir ofertas a partir de los vuelos guardados (nunca llama a SerpApi: no hay clave). */
const combiner = new SerpApiProvider({ key: null, maxPerLeg: 8, hl: 'es', gl: 'es', dailyBudget: null }, 15_000);

/** Precios más antiguos que esto ya no se muestran (podrían inducir a error). */
export const MAX_PRICE_AGE_MS = 7 * 86_400_000;

/**
 * Proveedor de la web pública: lee la copia diaria (snapshot.json). Todos sus
 * precios son "guardados" (≈) y llevan la fecha en que se obtuvieron. Solo tiene
 * clase turista y las rutas de la copia.
 */
export class SnapshotProvider implements FlightProvider {
  readonly id = 'copia';
  readonly label: string;
  readonly priceKind = 'cached' as const;
  readonly notes = 'Copia diaria de precios de Google Flights y Aviasales (clase turista). Los precios pueden haber cambiado desde entonces.';
  readonly capabilities = { calendar: true, offers: true };
  private readonly snap: Snapshot | null;
  private readonly now: () => number;

  constructor(snap: Snapshot | null, opts: { now?: () => number } = {}) {
    this.snap = snap;
    this.now = opts.now ?? Date.now;
    const at = snap ? snapshotPricesAt(snap) : null;
    this.label = at != null ? `Copia de precios (${formatWhen(at)})` : 'Copia de precios (sin datos)';
  }

  isConfigured() {
    return true;
  }

  /** ¿Los precios de la copia son demasiado viejos para enseñarlos? */
  tooOld() {
    const at = this.snap ? snapshotPricesAt(this.snap) : null;
    return at == null || this.now() - at > MAX_PRICE_AGE_MS;
  }

  async getDatePairs(req: DatePairRequest): Promise<DatePairQuote[]> {
    // La copia solo tiene clase turista: para otras clases no se muestra nada (no se hacen pasar por ellas).
    if (!this.snap || req.cabin !== 'economy' || req.currency !== this.snap.currency || this.tooOld()) return [];
    const out = this.snap.dirs[`${req.origin}-${req.destination}`];
    const back = this.snap.dirs[`${req.destination}-${req.origin}`];
    const pairs: DatePairQuote[] = [];
    const now = this.now();
    // Google Flights: dos billetes solo ida (ida del día d + vuelta del día d+n).
    if (out && back) {
      for (const [d, e] of Object.entries(out.days)) {
        const [o, oAt] = e;
        if (d < req.departFrom || d > req.departTo) continue;
        for (let n = req.stayMin; n <= req.stayMax; n++) {
          const r = addDays(d, n);
          const b = back.days[r];
          if (!b) continue;
          // Bajada entre copias diarias (solo del calendario): total visto antes con el precio anterior de la parte que bajó.
          const wo = recentDrop(e, now);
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
            hasFlights: Boolean(out.legs[d]?.list.length && back.legs[r]?.list.length),
            savedAt: new Date(Math.min(oAt, b[1])).toISOString(),
          });
        }
      }
    }
    // Aviasales: billete de ida y vuelta (sin desglose). La fecha es la de descarga.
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
        hasFlights: false,
        savedAt: new Date(out!.tpAt).toISOString(),
      });
    }
    return pairs;
  }

  async searchOffers(q: OffersQuery): Promise<RoundTripOffer[]> {
    if (q.cabin !== 'economy') {
      throw new ProviderError(this.id, 'La web solo tiene precios de clase turista. Para otras clases usa Google Flights o Skyscanner.');
    }
    const out = this.snap?.dirs[`${q.origin}-${q.destination}`]?.legs[q.departDate];
    const back = this.snap?.dirs[`${q.destination}-${q.origin}`]?.legs[q.returnDate];
    if (!out?.list.length || !back?.list.length || q.currency !== this.snap?.currency || this.tooOld()) {
      throw new ProviderError(
        this.id,
        'En la web solo hay vuelos concretos de la combinación más barata (marcada con ✈). Para estas fechas usa Google Flights, Ryanair o Skyscanner.',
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
}

function hint(key: 'outboundFlight' | 'inboundFlight', list: Parameters<typeof flightHint>[0], price: number) {
  const h = flightHint(list, price);
  return h ? { [key]: h } : {};
}

/** "16 dic, 22:28" en hora de España. Nunca lanza (una fecha inválida no tumba la web). */
export function formatWhen(at: string | number) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return 'fecha desconocida';
  return new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d);
}
