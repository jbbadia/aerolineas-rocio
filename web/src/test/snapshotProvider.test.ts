import { describe, expect, it } from 'vitest';
import { SnapshotProvider } from '../static/snapshotProvider.ts';
import { emptyDir, type Snapshot } from '../../../server/src/snapshot/format.ts';

const AT = Date.parse('2026-12-16T05:00:00Z');

function snap(): Snapshot {
  const out = emptyDir();
  const back = emptyDir();
  out.days['2027-01-10'] = [20, AT];
  back.days['2027-01-12'] = [30, AT - 3_600_000];
  out.tp = [['2027-01-10', '2027-01-13', 70]];
  out.tpAt = AT;
  return {
    version: 1,
    generatedAt: new Date(AT).toISOString(),
    currency: 'EUR',
    routes: ['VLC-IBZ'],
    dirs: { 'VLC-IBZ': out, 'IBZ-VLC': back },
  };
}

const req = {
  origin: 'VLC',
  destination: 'IBZ',
  departFrom: '2027-01-01',
  departTo: '2027-01-31',
  stayMin: 1,
  stayMax: 5,
  currency: 'EUR',
  adults: 1,
  cabin: 'economy' as const,
};

describe('SnapshotProvider (versión web)', () => {
  it('combina ida y vuelta guardadas, marcadas como guardadas y con su fecha', async () => {
    const pairs = await new SnapshotProvider(snap(), { now: () => AT + 3_600_000 }).getDatePairs(req);
    const g = pairs.find((p) => p.provider === 'serpapi')!;
    expect(g).toMatchObject({ departDate: '2027-01-10', returnDate: '2027-01-12', priceKind: 'cached', outboundPerPax: 20, inboundPerPax: 30 });
    expect(g.pricePerPax.amount).toBe(50);
    // La fecha es la del dato más antiguo de los dos.
    expect(g.savedAt).toBe(new Date(AT - 3_600_000).toISOString());
    expect(pairs.find((p) => p.provider === 'travelpayouts')?.pricePerPax.amount).toBe(70);
  });

  it('no inventa precios para rutas, monedas o estancias que no están en la copia', async () => {
    const p = new SnapshotProvider(snap(), { now: () => AT + 3_600_000 });
    expect(await p.getDatePairs({ ...req, origin: 'MAD' })).toEqual([]);
    expect(await p.getDatePairs({ ...req, currency: 'USD' })).toEqual([]);
    expect(await p.getDatePairs({ ...req, stayMin: 4, stayMax: 5 })).toEqual([]);
    expect(await new SnapshotProvider(null, { now: () => AT }).getDatePairs(req)).toEqual([]);
  });

  it('sin vuelos concretos guardados para esas fechas, avisa en vez de mostrar nada', async () => {
    const q = { origin: 'VLC', destination: 'IBZ', departDate: '2027-01-10', returnDate: '2027-01-12', adults: 1, cabin: 'economy', currency: 'EUR' } as const;
    await expect(new SnapshotProvider(snap(), { now: () => AT + 3_600_000 }).searchOffers(q as never)).rejects.toThrow(/aún no tiene vuelos guardados/);
  });
});

describe('SnapshotProvider: honestidad', () => {
  it('con business o primera no muestra precios (la copia solo tiene turista)', async () => {
    const p = new SnapshotProvider(snap(), { now: () => AT + 3_600_000 });
    expect(await p.getDatePairs({ ...req, cabin: 'business' })).toEqual([]);
    const q = { origin: 'VLC', destination: 'IBZ', departDate: '2027-01-10', returnDate: '2027-01-12', adults: 1, cabin: 'business', currency: 'EUR' };
    await expect(p.searchOffers(q as never)).rejects.toThrow(/clase turista/);
  });

  it('precios de hace más de 7 días ya no se muestran', async () => {
    const p = new SnapshotProvider(snap(), { now: () => AT + 8 * 86_400_000 });
    expect(p.tooOld()).toBe(true);
    expect(await p.getDatePairs(req)).toEqual([]);
  });

  it('marca los pares que tienen vuelos concretos guardados en los dos sentidos', async () => {
    const s = snap();
    const leg = (from: string, to: string, d: string, price: number) => ({
      at: AT,
      url: null,
      list: [{ price, flights: [{ departure_airport: { id: from, time: `${d} 10:00` }, arrival_airport: { id: to, time: `${d} 11:00` }, airline: 'Ryanair', flight_number: 'FR 1' }] }],
    });
    s.dirs['VLC-IBZ'].legs['2027-01-10'] = leg('VLC', 'IBZ', '2027-01-10', 20);
    let pairs = await new SnapshotProvider(s, { now: () => AT }).getDatePairs(req);
    expect(pairs.find((p) => p.provider === 'serpapi')!.hasFlights).toBe(false); // falta la vuelta
    s.dirs['IBZ-VLC'].legs['2027-01-12'] = leg('IBZ', 'VLC', '2027-01-12', 30);
    pairs = await new SnapshotProvider(s, { now: () => AT }).getDatePairs(req);
    const g = pairs.find((p) => p.provider === 'serpapi')!;
    expect(g.hasFlights).toBe(true);
    expect(g.outboundFlight).toMatchObject({ airline: 'Ryanair' });
  });
});

describe('SnapshotProvider: aerolínea de cada día', () => {
  const leg = (at: number, price: number, airline: string, num: string, time: string) => ({
    at,
    url: null,
    insight: null,
    list: [
      {
        price,
        flights: [
          {
            departure_airport: { id: 'IBZ', time: `2027-01-12 ${time}` },
            arrival_airport: { id: 'VLC', time: '2027-01-12 23:00' },
            airline,
            flight_number: num,
          },
        ],
      },
    ],
  });

  it('si el precio coincide y es reciente, es ese vuelo y se puede ver', async () => {
    const s = snap();
    s.dirs['IBZ-VLC'].legs['2027-01-12'] = leg(AT, 30, 'Vueling', 'VY 3566', '09:00');
    s.dirs['VLC-IBZ'].legs['2027-01-10'] = leg(AT, 20, 'Ryanair', 'FR 615', '15:50');
    const g = (await new SnapshotProvider(s, { now: () => AT + 3_600_000 }).getDatePairs(req)).find((p) => p.provider === 'serpapi')!;
    expect(g.inboundFlight).toMatchObject({ airline: 'Vueling', departTime: '09:00' });
    expect(g.inboundFlight?.seenAt).toBeUndefined();
    expect(g.hasFlights).toBe(true);
  });

  it('si el precio cambió o los vuelos son viejos, dice cuál ERA el más barato y cuándo; «Ver vuelos» no', async () => {
    const s = snap();
    const old = AT - 10 * 86_400_000;
    s.dirs['IBZ-VLC'].legs['2027-01-12'] = leg(old, 30, 'Vueling', 'VY 3566', '09:00');
    s.dirs['VLC-IBZ'].legs['2027-01-10'] = leg(AT, 18, 'Ryanair', 'FR 615', '15:50');
    const g = (await new SnapshotProvider(s, { now: () => AT + 3_600_000 }).getDatePairs(req)).find((p) => p.provider === 'serpapi')!;
    expect(g.inboundFlight).toMatchObject({ airline: 'Vueling', seenAt: new Date(old).toISOString(), seenPrice: 30 });
    // Reciente pero 18 € ≠ 20 € del calendario: también con fecha y precio de entonces.
    expect(g.outboundFlight).toMatchObject({ airline: 'Ryanair', seenPrice: 18 });
    expect(g.hasFlights).toBe(false);
  });
});
