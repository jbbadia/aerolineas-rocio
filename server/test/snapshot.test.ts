import { describe, expect, it } from 'vitest';
import { cheapestPair, fillBudget, pruneSnapshot, refreshSnapshot } from '../src/snapshot/build.ts';
import { emptyDir, parseSnapshot, snapshotPricesAt, type Snapshot } from '../src/snapshot/format.ts';
import type { SerpApiProvider } from '../src/providers/serpapi.ts';

const NOW = Date.parse('2027-01-05T06:00:00Z'); // hoy = 2027-01-05 en Madrid

/** SerpApi falso: cuenta las búsquedas y devuelve calendarios/vuelos fijos. */
function fakeSerp(opts: { quota?: number | null; calendarFails?: boolean; cal?: Record<string, Record<string, number>> } = {}) {
  const calls: string[] = [];
  const cal = opts.cal ?? {
    'VLC-IBZ': { '2027-01-05': 5, '2027-01-10': 20, '2027-01-11': 40 },
    'IBZ-VLC': { '2027-01-12': 15, '2027-01-13': 50 },
  };
  const serp = {
    isConfigured: () => true,
    refreshQuota: async () => (opts.quota === undefined ? 200 : opts.quota),
    calendarDays: async (from: string, to: string) => {
      calls.push(`cal ${from}-${to}`);
      if (opts.calendarFails) throw new Error('sin respuesta');
      return { prices: new Map(Object.entries(cal[`${from}-${to}`] ?? {})), savedAt: new Map(), was: new Map() };
    },
    legFlights: async (from: string, to: string, date: string) => {
      calls.push(`vuelos ${from}-${to} ${date}`);
      const price = cal[`${from}-${to}`]?.[date] ?? 99;
      return {
        at: NOW,
        stale: false,
        url: 'https://www.google.com/travel/flights?x',
        insight: null,
        list: [
          {
            price,
            booking_token: 'NO-SE-PUBLICA',
            airline_logo: 'https://x/logo.png',
            flights: [
              {
                departure_airport: { id: from, name: 'Aeropuerto', time: `${date} 10:00` },
                arrival_airport: { id: to, time: `${date} 11:00` },
                airline: 'Ryanair',
                flight_number: 'FR 1',
                airplane: 'Boeing',
              },
            ],
          },
        ],
      };
    },
  };
  return { serp: serp as unknown as SerpApiProvider, calls };
}

const opts = { routes: ['VLC-IBZ'], minQuotaLeft: 40, monthlyMax: 100, tpMonths: 0, now: () => NOW };

describe('Copia diaria de la web', () => {
  it('gasta como mucho 4 búsquedas: 2 calendarios + los vuelos de la combinación ida+vuelta más barata', async () => {
    const { serp, calls } = fakeSerp();
    const snap = await refreshSnapshot(null, { serp, tp: null }, opts);
    expect(calls).toEqual(['cal VLC-IBZ', 'cal IBZ-VLC', 'vuelos VLC-IBZ 2027-01-10', 'vuelos IBZ-VLC 2027-01-12']);
    expect(snap.serp).toEqual({ month: '2027-01', used: 4 });
    // Hoy no se guarda (sus precios ya no sirven).
    expect(snap.dirs['VLC-IBZ'].days['2027-01-05']).toBeUndefined();
    expect(snap.dirs['VLC-IBZ'].googleAt).toBe(NOW);
    // Solo los campos que usa la web: nada de tokens de reserva ni logos.
    const json = JSON.stringify(snap);
    expect(json).not.toContain('NO-SE-PUBLICA');
    expect(json).not.toContain('logo');
    expect(snap.dirs['VLC-IBZ'].legs['2027-01-10'].list[0].flights[0]).toEqual({
      departure_airport: { id: 'VLC', time: '2027-01-10 10:00' },
      arrival_airport: { id: 'IBZ', time: '2027-01-10 11:00' },
      airline: 'Ryanair',
      flight_number: 'FR 1',
    });
  });

  it('al día siguiente no vuelve a pagar vuelos que siguen coincidiendo con el calendario', async () => {
    const first = await refreshSnapshot(null, { serp: fakeSerp().serp, tp: null }, opts);
    const { serp, calls } = fakeSerp();
    const next = await refreshSnapshot(first, { serp, tp: null }, { ...opts, now: () => NOW + 86_400_000 });
    expect(calls).toEqual(['cal VLC-IBZ', 'cal IBZ-VLC']);
    expect(next.serp!.used).toBe(6);
  });

  it('las bajadas salen solo del calendario (el precio de un vuelo no cuenta como «antes»)', async () => {
    const first = await refreshSnapshot(null, { serp: fakeSerp().serp, tp: null }, opts);
    // El vuelo del día 10 costó lo mismo; al día siguiente el calendario baja de 20 a 12.
    const { serp } = fakeSerp({ cal: { 'VLC-IBZ': { '2027-01-10': 12 }, 'IBZ-VLC': { '2027-01-12': 15 } } });
    const next = await refreshSnapshot(first, { serp, tp: null }, { ...opts, now: () => NOW + 86_400_000 });
    expect(next.dirs['VLC-IBZ'].days['2027-01-10']).toEqual([12, NOW + 86_400_000, 20, NOW + 86_400_000]);
    expect(next.dirs['IBZ-VLC'].days['2027-01-12']).toEqual([15, NOW + 86_400_000]);
  });

  it('protege el cupo: no gasta si quedarían menos de 40, si no se sabe el cupo o si se pasa del tope mensual', async () => {
    for (const [quota, prev] of [
      [42, null],
      [null, null],
      [200, { ...emptySnap(), serp: { month: '2027-01', used: 98 } }],
    ] as const) {
      const { serp, calls } = fakeSerp({ quota });
      await refreshSnapshot(prev as Snapshot | null, { serp, tp: null }, opts);
      expect(calls).toEqual([]);
    }
    // El tope mensual se reinicia al cambiar de mes.
    const { serp, calls } = fakeSerp();
    await refreshSnapshot({ ...emptySnap(), serp: { month: '2026-12', used: 100 } }, { serp, tp: null }, opts);
    expect(calls.length).toBe(4);
  });

  it('si Google no responde se conservan los precios anteriores con SU fecha', async () => {
    const first = await refreshSnapshot(null, { serp: fakeSerp().serp, tp: null }, opts);
    const later = NOW + 86_400_000;
    const next = await refreshSnapshot(first, { serp: fakeSerp({ calendarFails: true }).serp, tp: null }, { ...opts, now: () => later });
    expect(next.generatedAt).toBe(new Date(later).toISOString());
    // La fecha que ve el usuario es la de los precios, no la de la ejecución.
    expect(snapshotPricesAt(next)).toBe(NOW);
  });

  it('poda: fuera días pasados y datos de más de 7 días; valida el formato', () => {
    const s = emptySnap();
    s.dirs['VLC-IBZ'] = emptyDir();
    s.dirs['VLC-IBZ'].days = { '2027-01-04': [10, NOW], '2027-01-20': [10, NOW - 8 * 86_400_000], '2027-01-21': [11, NOW] };
    const p = pruneSnapshot(s, '2027-01-05', NOW, { currency: 'EUR', routes: ['VLC-IBZ'] });
    expect(Object.keys(p.dirs['VLC-IBZ'].days)).toEqual(['2027-01-21']);
    expect(parseSnapshot({ ...p, version: 2 })).toBeNull();
    expect(parseSnapshot({ ...p, dirs: { 'VLC-IBZ': { ...p.dirs['VLC-IBZ'], days: { '2027-01-21': ['x', 1] } } } })).toBeNull();
    expect(parseSnapshot(p)).not.toBeNull();
  });

  it('cheapestPair elige el total más barato dentro de la estancia', () => {
    const out = { ...emptyDir(), days: { '2027-01-10': [20, NOW], '2027-01-11': [5, NOW] } } as ReturnType<typeof emptyDir>;
    const back = { ...emptyDir(), days: { '2027-01-12': [15, NOW], '2027-01-30': [1, NOW] } } as ReturnType<typeof emptyDir>;
    expect(cheapestPair(out, back, '2027-01-05', 1, 14)).toEqual({ depart: '2027-01-11', ret: '2027-01-12', out: 5, back: 15 });
  });
});

describe('Copia diaria: relleno de aerolíneas', () => {
  const cal = {
    'VLC-IBZ': { '2027-01-10': 20, '2027-01-11': 40, '2027-01-15': 30, '2027-01-20': 25 },
    'IBZ-VLC': { '2027-01-12': 15, '2027-01-13': 50, '2027-01-16': 22 },
  };

  it('rellena los días sin vuelos, alternando sentidos y empezando por los más próximos', async () => {
    const { serp, calls } = fakeSerp({ cal });
    const snap = await refreshSnapshot(null, { serp, tp: null }, { ...opts, monthlyMax: 200, fillMaxPerRun: 3 });
    expect(calls.slice(4)).toEqual(['vuelos VLC-IBZ 2027-01-11', 'vuelos IBZ-VLC 2027-01-13', 'vuelos VLC-IBZ 2027-01-15']);
    expect(snap.serp?.used).toBe(7);
    expect(Object.keys(snap.dirs['VLC-IBZ'].legs).sort()).toEqual(['2027-01-10', '2027-01-11', '2027-01-15']);
  });

  it('si Google no devuelve vuelos de un día, no lo reintenta hasta pasados 3 días', async () => {
    const { serp, calls } = fakeSerp({ cal });
    const orig = (serp as unknown as { legFlights: (...a: unknown[]) => Promise<{ list: unknown[] }> }).legFlights;
    (serp as unknown as { legFlights: unknown }).legFlights = async (...a: unknown[]) => {
      const r = await orig(...a);
      return a[2] === '2027-01-11' ? { ...r, list: [] } : r;
    };
    const o = { ...opts, monthlyMax: 200, fillMaxPerRun: 10, spread: false };
    const first = await refreshSnapshot(null, { serp, tp: null }, o);
    expect(calls.filter((c) => c.endsWith('2027-01-11'))).toHaveLength(1);
    expect(first.dirs['VLC-IBZ'].miss?.['2027-01-11']).toBe(NOW);
    // Al día siguiente no se gasta en él.
    const next = await refreshSnapshot(first, { serp, tp: null }, { ...o, now: () => NOW + 86_400_000 });
    expect(calls.filter((c) => c.endsWith('2027-01-11'))).toHaveLength(1);
    // A los 3 días, sí.
    await refreshSnapshot(next, { serp, tp: null }, { ...o, now: () => NOW + 3 * 86_400_000 + 1 });
    expect(calls.filter((c) => c.endsWith('2027-01-11'))).toHaveLength(2);
  });

  it('sin fillMaxPerRun no rellena nada', async () => {
    const { serp, calls } = fakeSerp({ cal });
    await refreshSnapshot(null, { serp, tp: null }, { ...opts, monthlyMax: 200 });
    expect(calls).toHaveLength(4);
  });

  it('reparte el tope mensual entre los días que quedan y nunca baja del mínimo de la cuenta', () => {
    const o = { ...opts, monthlyMax: 200, fillMaxPerRun: 8 };
    // 5 de enero: quedan 27 días → 200/27 = 7 por día; ya gastadas 4 hoy → 3 de relleno.
    expect(fillBudget(o, 4, 0, 200, '2027-01-05')).toBe(3);
    // A fin de mes con cupo sin gastar, el máximo por ejecución manda.
    expect(fillBudget(o, 104, 100, 200, '2027-01-31')).toBe(8);
    // Tope mensual alcanzado.
    expect(fillBudget(o, 200, 196, 200, '2027-01-31')).toBe(0);
    // La cuenta se queda en 40: 46 al empezar − 4 gastadas − 40 = 2.
    expect(fillBudget(o, 104, 100, 46, '2027-01-31')).toBe(2);
    // Relleno completo: sin reparto, hasta el tope mensual y el mínimo de la cuenta.
    expect(fillBudget({ ...o, fillMaxPerRun: 150, spread: false }, 18, 14, 175, '2026-12-17')).toBe(131);
    expect(fillBudget({ ...o, fillMaxPerRun: 150, spread: false }, 18, 14, 100, '2026-12-17')).toBe(56);
    // Sin saber el cupo de la cuenta, nada.
    expect(fillBudget(o, 4, 0, null, '2027-01-05')).toBe(0);
  });

  it('los vuelos se guardan 35 días (aerolínea y horario); los precios, 7', () => {
    const s = emptySnap();
    s.dirs['VLC-IBZ'] = emptyDir();
    const list = [{ price: 10, flights: [{ departure_airport: { id: 'VLC', time: '2027-01-20 10:00' }, arrival_airport: { id: 'IBZ', time: '2027-01-20 11:00' } }] }];
    s.dirs['VLC-IBZ'].legs = {
      '2027-01-20': { at: NOW - 30 * 86_400_000, list, url: null, insight: null },
      '2027-01-21': { at: NOW - 36 * 86_400_000, list, url: null, insight: null },
    };
    const p = pruneSnapshot(s, '2027-01-05', NOW, { currency: 'EUR', routes: ['VLC-IBZ'] });
    expect(Object.keys(p.dirs['VLC-IBZ'].legs)).toEqual(['2027-01-20']);
  });
});

function emptySnap(): Snapshot {
  return { version: 1, generatedAt: new Date(NOW).toISOString(), currency: 'EUR', routes: ['VLC-IBZ'], dirs: {} };
}
