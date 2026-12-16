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
    const pairs = await new SnapshotProvider(snap()).getDatePairs(req);
    const g = pairs.find((p) => p.provider === 'serpapi')!;
    expect(g).toMatchObject({ departDate: '2027-01-10', returnDate: '2027-01-12', priceKind: 'cached', outboundPerPax: 20, inboundPerPax: 30 });
    expect(g.pricePerPax.amount).toBe(50);
    // La fecha es la del dato más antiguo de los dos.
    expect(g.savedAt).toBe(new Date(AT - 3_600_000).toISOString());
    expect(pairs.find((p) => p.provider === 'travelpayouts')?.pricePerPax.amount).toBe(70);
  });

  it('no inventa precios para rutas, monedas o estancias que no están en la copia', async () => {
    const p = new SnapshotProvider(snap());
    expect(await p.getDatePairs({ ...req, origin: 'MAD' })).toEqual([]);
    expect(await p.getDatePairs({ ...req, currency: 'USD' })).toEqual([]);
    expect(await p.getDatePairs({ ...req, stayMin: 4, stayMax: 5 })).toEqual([]);
    expect(await new SnapshotProvider(null).getDatePairs(req)).toEqual([]);
  });

  it('sin vuelos concretos guardados para esas fechas, avisa en vez de mostrar nada', async () => {
    const q = { origin: 'VLC', destination: 'IBZ', departDate: '2027-01-10', returnDate: '2027-01-12', adults: 1, cabin: 'economy', currency: 'EUR' } as const;
    await expect(new SnapshotProvider(snap()).searchOffers(q as never)).rejects.toThrow(/solo hay vuelos concretos/);
  });
});
