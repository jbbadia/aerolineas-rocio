import type { RoundTripOffer } from '@rocio/shared';

export type SortKey = 'cheapest' | 'fastest' | 'best' | 'fewest_stops';
export type StopsFilter = 'any' | 'direct' | 'with_stops';

export interface OfferFilters {
  maxPrice: number | null;
  /** Aerolíneas permitidas (código IATA). Vacío = todas. */
  airlines: string[];
  /** Rango de hora de salida (0-24) aplicado a ida y vuelta. */
  departWindow: [number, number];
  /** Rango de hora de llegada (0-24) aplicado a ida y vuelta. */
  arriveWindow: [number, number];
  stops: StopsFilter;
  /** Duración máxima por trayecto, en minutos. */
  maxLegDuration: number | null;
  baggageIncluded: boolean;
}

export const DEFAULT_FILTERS: OfferFilters = {
  maxPrice: null,
  airlines: [],
  departWindow: [0, 24],
  arriveWindow: [0, 24],
  stops: 'any',
  maxLegDuration: null,
  baggageIncluded: false,
};

export function hourOf(localIso: string | null): number | null {
  if (!localIso) return null;
  const m = /T(\d{2}):(\d{2})/.exec(localIso);
  return m ? Number(m[1]) + Number(m[2]) / 60 : null;
}

function inWindow(h: number | null, [a, b]: [number, number]) {
  if (a === 0 && b === 24) return true;
  // Sin dato de hora ⇒ no se puede garantizar que cumpla el filtro ⇒ se excluye.
  if (h == null) return false;
  return h >= a && h <= b;
}

export function applyFilters(offers: RoundTripOffer[], f: OfferFilters): RoundTripOffer[] {
  return offers.filter((o) => {
    if (f.maxPrice != null && o.price.amount > f.maxPrice) return false;
    if (f.airlines.length && !o.carriers.every((c) => f.airlines.includes(c))) return false;
    const legs = [o.outbound, o.inbound];
    if (!legs.every((l) => inWindow(hourOf(l.departAt), f.departWindow))) return false;
    if (!legs.every((l) => inWindow(hourOf(l.arriveAt), f.arriveWindow))) return false;
    if (f.stops === 'direct' && legs.some((l) => l.stops > 0)) return false;
    if (f.stops === 'with_stops' && legs.every((l) => l.stops === 0)) return false;
    if (f.maxLegDuration != null && legs.some((l) => l.durationMin == null || l.durationMin > f.maxLegDuration!)) return false;
    if (f.baggageIncluded && !((o.baggage?.checkedBags ?? 0) > 0)) return false;
    return true;
  });
}

export function totalMinutes(o: RoundTripOffer): number | null {
  const a = o.outbound.durationMin;
  const b = o.inbound.durationMin;
  return a == null || b == null ? null : a + b;
}

/**
 * Mejor relación calidad-precio: combina precio (60 %), duración (25 %) y
 * escalas (15 %), normalizados respecto al conjunto de resultados.
 */
export function valueScore(o: RoundTripOffer, all: RoundTripOffer[]): number {
  const prices = all.map((x) => x.price.amount);
  const durs = all.map(totalMinutes).filter((x): x is number => x != null);
  const norm = (v: number, xs: number[]) => {
    const min = Math.min(...xs);
    const max = Math.max(...xs);
    return max === min ? 0 : (v - min) / (max - min);
  };
  const d = totalMinutes(o);
  const stops = o.outbound.stops + o.inbound.stops;
  return 0.6 * norm(o.price.amount, prices) + 0.25 * (d == null || durs.length === 0 ? 1 : norm(d, durs)) + 0.15 * Math.min(stops, 2) / 2;
}

export function sortOffers(offers: RoundTripOffer[], key: SortKey): RoundTripOffer[] {
  const arr = [...offers];
  const price = (o: RoundTripOffer) => o.price.amount;
  const dur = (o: RoundTripOffer) => totalMinutes(o) ?? Number.POSITIVE_INFINITY;
  const stops = (o: RoundTripOffer) => o.outbound.stops + o.inbound.stops;
  switch (key) {
    case 'cheapest':
      return arr.sort((a, b) => price(a) - price(b) || dur(a) - dur(b));
    case 'fastest':
      return arr.sort((a, b) => dur(a) - dur(b) || price(a) - price(b));
    case 'fewest_stops':
      return arr.sort((a, b) => stops(a) - stops(b) || price(a) - price(b));
    case 'best': {
      const scores = new Map(arr.map((o) => [o.id, valueScore(o, offers)]));
      return arr.sort((a, b) => scores.get(a.id)! - scores.get(b.id)! || price(a) - price(b));
    }
  }
}

/** Aerolíneas presentes en los resultados, para el filtro. */
export function airlinesIn(offers: RoundTripOffer[]): Array<{ code: string; name: string; count: number }> {
  const map = new Map<string, { code: string; name: string; count: number }>();
  for (const o of offers) {
    for (const s of [...o.outbound.segments, ...o.inbound.segments]) {
      if (!s.carrier) continue;
      const cur = map.get(s.carrier) ?? { code: s.carrier, name: s.carrierName, count: 0 };
      map.set(s.carrier, cur);
    }
    for (const c of o.carriers) {
      const cur = map.get(c);
      if (cur) cur.count++;
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}
