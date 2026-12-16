import type { PriceKind, RoundTripOffer } from '@rocio/shared';
import type { AppConfig } from '../src/config.ts';
import { legFromSegments } from '../src/lib/legs.ts';

export function makeOffer(o: {
  provider: string;
  price: number;
  priceKind?: PriceKind;
  bookingUrl?: string | null;
  outFlight?: string;
  outDepart?: string;
}): RoundTripOffer {
  const outbound = legFromSegments([
    {
      carrier: 'VY',
      carrierName: 'Vueling',
      flightNumber: o.outFlight ?? 'VY1234',
      from: 'VLC',
      to: 'IBZ',
      departAt: o.outDepart ?? '2027-06-10T07:35',
      arriveAt: '2027-06-10T08:30',
      durationMin: 55,
    },
  ]);
  const inbound = legFromSegments([
    {
      carrier: 'FR',
      carrierName: 'Ryanair',
      flightNumber: 'FR5678',
      from: 'IBZ',
      to: 'VLC',
      departAt: '2027-06-13T20:00',
      arriveAt: '2027-06-13T20:50',
      durationMin: 50,
    },
  ]);
  return {
    id: `${o.provider}-${o.price}`,
    provider: o.provider,
    alsoFoundIn: [],
    outbound,
    inbound,
    price: { amount: o.price, currency: 'EUR' },
    passengers: 1,
    priceKind: o.priceKind ?? 'live',
    baggage: null,
    bookingUrl: o.bookingUrl === undefined ? `https://example.com/${o.provider}` : o.bookingUrl,
    separateTickets: false,
    inboundBookingUrl: null,
    mixedCarriers: true,
    carriers: ['VY', 'FR'],
    fetchedAt: new Date().toISOString(),
  };
}

export function testConfig(over: Partial<AppConfig> = {}): AppConfig {
  return {
    port: 0,
    host: '127.0.0.1',
    nodeEnv: 'test',
    corsOrigin: null,
    rateLimitPerMinute: 1000,
    offersRateLimitPerMinute: 1000,
    trustProxy: false,
    timeZone: 'Europe/Madrid',
    demoMode: 'auto',
    travelpayouts: { token: null, marker: null, market: 'es' },
    serpapi: { key: null, maxPerLeg: 8, hl: 'es', gl: 'es', dailyBudget: 100 },
    duffel: { token: null, enabled: false },
    ttl: { calendarMs: 60_000, offersMs: 60_000, emptyMs: 1_000 },
    providerTimeoutMs: 2_000,
    allowedHosts: [],
    ...over,
  };
}

/** Sustituye global.fetch por un router de respuestas simuladas. */
export function mockFetch(route: (url: URL, init?: RequestInit) => unknown | Response) {
  const calls: URL[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    calls.push(url);
    const out = route(url, init);
    if (out instanceof Response) return out;
    return new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = original) };
}
