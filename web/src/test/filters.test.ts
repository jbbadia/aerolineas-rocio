import type { Leg, RoundTripOffer } from '@rocio/shared';
import { describe, expect, it } from 'vitest';
import { airlinesIn, applyFilters, DEFAULT_FILTERS, sortOffers } from '../lib/filters';

function leg(from: string, to: string, dep: string, arr: string | null, dur: number | null, carriers: string[], stops = 0): Leg {
  return {
    from,
    to,
    segments: carriers.map((c, i) => ({
      carrier: c,
      carrierName: c === 'VY' ? 'Vueling' : c === 'FR' ? 'Ryanair' : 'Air Nostrum',
      flightNumber: `${c}${100 + i}`,
      from,
      to,
      departAt: dep,
      arriveAt: arr,
      durationMin: dur,
    })),
    departAt: dep,
    arriveAt: arr,
    durationMin: dur,
    stops,
    carriers: [...new Set(carriers)],
    detail: 'full',
  };
}

function offer(id: string, price: number, o: Partial<{ out: Leg; inb: Leg; bags: number | null }> = {}): RoundTripOffer {
  const out = o.out ?? leg('VLC', 'IBZ', '2027-06-10T08:00', '2027-06-10T08:55', 55, ['VY']);
  const inb = o.inb ?? leg('IBZ', 'VLC', '2027-06-13T20:00', '2027-06-13T20:50', 50, ['VY']);
  return {
    id,
    provider: 'serpapi',
    alsoFoundIn: [],
    outbound: out,
    inbound: inb,
    price: { amount: price, currency: 'EUR' },
    passengers: 1,
    priceKind: 'live',
    baggage: o.bags === undefined ? null : o.bags === null ? null : { checkedBags: o.bags, cabinBags: 1 },
    bookingUrl: null,
    separateTickets: false,
    inboundBookingUrl: null,
    mixedCarriers: false,
    carriers: [...new Set([...out.carriers, ...inb.carriers])],
    fetchedAt: '2027-01-01T00:00:00Z',
  };
}

const cheapSlow = offer('a', 40, {
  out: leg('VLC', 'IBZ', '2027-06-10T06:00', '2027-06-10T10:00', 240, ['FR', 'FR'], 1),
  inb: leg('IBZ', 'VLC', '2027-06-13T21:00', '2027-06-14T01:00', 240, ['FR', 'FR'], 1),
});
const midFast = offer('b', 70, { bags: 1 });
const pricey = offer('c', 120, {
  out: leg('VLC', 'IBZ', '2027-06-10T13:00', '2027-06-10T13:50', 50, ['YW']),
  inb: leg('IBZ', 'VLC', '2027-06-13T19:00', '2027-06-13T19:45', 45, ['YW']),
});
const all = [pricey, cheapSlow, midFast];

describe('ordenación', () => {
  it('más barato / más rápido / menos escalas', () => {
    expect(sortOffers(all, 'cheapest').map((o) => o.id)).toEqual(['a', 'b', 'c']);
    expect(sortOffers(all, 'fastest').map((o) => o.id)).toEqual(['c', 'b', 'a']);
    expect(sortOffers(all, 'fewest_stops').map((o) => o.id)).toEqual(['b', 'c', 'a']);
  });
  it('mejor calidad-precio penaliza 8 h de viaje con escalas', () => {
    expect(sortOffers(all, 'best')[0].id).toBe('b');
  });
  it('no muta el array original', () => {
    const copy = [...all];
    sortOffers(all, 'cheapest');
    expect(all).toEqual(copy);
  });
});

describe('filtros', () => {
  it('precio máximo', () => {
    expect(applyFilters(all, { ...DEFAULT_FILTERS, maxPrice: 80 }).map((o) => o.id).sort()).toEqual(['a', 'b']);
  });
  it('solo directos / con escalas', () => {
    expect(applyFilters(all, { ...DEFAULT_FILTERS, stops: 'direct' }).map((o) => o.id).sort()).toEqual(['b', 'c']);
    expect(applyFilters(all, { ...DEFAULT_FILTERS, stops: 'with_stops' }).map((o) => o.id)).toEqual(['a']);
  });
  it('aerolíneas', () => {
    expect(applyFilters(all, { ...DEFAULT_FILTERS, airlines: ['YW'] }).map((o) => o.id)).toEqual(['c']);
  });
  it('hora de salida (ida y vuelta)', () => {
    // Mañana 6-12: solo la ida cumple en "a" y "b", pero sus vueltas son de noche ⇒ nadie cumple
    expect(applyFilters(all, { ...DEFAULT_FILTERS, departWindow: [6, 12] })).toEqual([]);
    expect(applyFilters(all, { ...DEFAULT_FILTERS, departWindow: [12, 24] }).map((o) => o.id)).toEqual(['c']);
  });
  it('hora de llegada desconocida no cumple un filtro horario', () => {
    const noArr = offer('x', 50, { out: leg('VLC', 'IBZ', '2027-06-10T08:00', null, 55, ['VY']) });
    expect(applyFilters([noArr], { ...DEFAULT_FILTERS, arriveWindow: [6, 12] })).toEqual([]);
    expect(applyFilters([noArr], DEFAULT_FILTERS)).toHaveLength(1);
  });
  it('duración máxima por trayecto', () => {
    expect(applyFilters(all, { ...DEFAULT_FILTERS, maxLegDuration: 60 }).map((o) => o.id).sort()).toEqual(['b', 'c']);
  });
  it('equipaje: solo si la fuente lo confirma', () => {
    expect(applyFilters(all, { ...DEFAULT_FILTERS, baggageIncluded: true }).map((o) => o.id)).toEqual(['b']);
  });
  it('lista de aerolíneas presentes', () => {
    expect(airlinesIn(all).map((a) => a.code).sort()).toEqual(['FR', 'VY', 'YW']);
  });
});
