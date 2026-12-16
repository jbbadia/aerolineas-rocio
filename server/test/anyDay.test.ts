import { describe, expect, it } from 'vitest';
import { CalendarQuery } from '@rocio/shared';
import { ProviderRegistry } from '../src/providers/registry.ts';
import type { DatePairQuote, FlightProvider } from '../src/providers/types.ts';
import { SearchService } from '../src/services/search.ts';
import { testConfig } from './helpers.ts';

const pair = (d: string, r: string, out: number | null, back: number | null, total?: number, provider = 'serpapi'): DatePairQuote => ({
  departDate: d,
  returnDate: r,
  pricePerPax: { amount: total ?? out! + back!, currency: 'EUR' },
  priceKind: 'live',
  provider,
  ...(out != null ? { outboundPerPax: out, inboundPerPax: back! } : {}),
});

const fake: FlightProvider = {
  id: 'serpapi',
  label: 'Falso',
  priceKind: 'live',
  notes: '',
  capabilities: { calendar: true, offers: false },
  isConfigured: () => true,
  getDatePairs: async () => [
    pair('2027-06-10', '2027-06-12', 15, 40),
    pair('2027-06-10', '2027-06-14', 15, 13), // total 28
    pair('2027-06-11', '2027-06-13', 30, 10),
    pair('2027-06-12', '2027-06-15', null, null, 50, 'travelpayouts'), // sin desglose
  ],
};

async function calendar(flex: 'any' | 'stay_2_3') {
  const cfg = testConfig();
  const svc = new SearchService(new ProviderRegistry([fake], 'off'), cfg, { today: () => '2027-06-01' });
  return svc.calendar(CalendarQuery.parse({ origin: 'VLC', destination: 'IBZ', month: '2027-06', flex }));
}

describe('«Cualquier día» sin ida elegida', () => {
  it('cada círculo es el precio de la ida más barata del día; el total queda aparte', async () => {
    const days = new Map((await calendar('any')).days.map((d) => [d.date, d]));
    expect(days.get('2027-06-10')).toMatchObject({ price: { amount: 15 }, shows: 'outbound', total: { amount: 28 }, bestReturnDate: '2027-06-14' });
    expect(days.get('2027-06-11')).toMatchObject({ price: { amount: 30 }, shows: 'outbound', total: { amount: 40 } });
    // Fuente sin desglose: no se inventa la ida, se muestra el total y se dice.
    expect(days.get('2027-06-12')).toMatchObject({ price: { amount: 50 }, shows: 'total' });
    // El más barato del mes es el de menor precio de ida (verde oscuro).
    expect(days.get('2027-06-10')!.tier).toBe(0);
  });

  it('con una estancia concreta sigue mostrando el total ida y vuelta', async () => {
    const d = (await calendar('stay_2_3')).days.find((x) => x.date === '2027-06-10')!;
    expect(d).toMatchObject({ price: { amount: 55 }, shows: 'total' });
  });
});
