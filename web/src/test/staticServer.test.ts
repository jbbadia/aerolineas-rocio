import type { CalendarResponse, ProvidersResponse } from '@rocio/shared';
import { describe, expect, it } from 'vitest';
import { __setStaticTestHooks, staticGet } from '../static/staticServer';

const NOW = Date.parse('2027-01-05T10:00:00Z');

function snapshot(pricesAt: number) {
  return {
    version: 1,
    generatedAt: new Date(NOW).toISOString(),
    currency: 'EUR',
    routes: ['VLC-IBZ'],
    dirs: {
      'VLC-IBZ': { days: { '2027-01-10': [20, pricesAt] }, legs: {}, tp: [], tpAt: 0, googleAt: pricesAt },
      'IBZ-VLC': { days: { '2027-01-12': [30, pricesAt] }, legs: {}, tp: [], tpAt: 0, googleAt: pricesAt },
    },
  };
}

const json = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });
const cal = (extra: Record<string, string> = {}) =>
  staticGet('/calendar', { origin: 'VLC', destination: 'IBZ', month: '2027-01', flex: 'stay_2_3', ...extra }) as Promise<CalendarResponse>;

describe('Web pública: carga de la copia', () => {
  it('precios de hoy: sin avisos de antigüedad y con la fecha REAL de los precios', async () => {
    const at = NOW - 3_600_000;
    __setStaticTestHooks({ fetch: json(snapshot(at)) as typeof fetch, now: () => NOW });
    const p = (await staticGet('/providers', {})) as ProvidersResponse;
    expect(p.snapshotState).toBe('fresh');
    expect(p.snapshotAt).toBe(new Date(at).toISOString());
    const c = await cal();
    expect(c.days.find((d) => d.date === '2027-01-10')!.price!.amount).toBe(50);
    expect(c.warnings.join()).not.toMatch(/Ojo/);
  });

  it('precios de hace 2 días: se avisa con su fecha', async () => {
    __setStaticTestHooks({ fetch: json(snapshot(NOW - 48 * 3_600_000)) as typeof fetch, now: () => NOW });
    expect(((await staticGet('/providers', {})) as ProvidersResponse).snapshotState).toBe('old');
    expect((await cal()).warnings.join()).toMatch(/Ojo: estos precios son del 3 ene/);
  });

  it('precios de hace más de 7 días: no se muestran', async () => {
    __setStaticTestHooks({ fetch: json(snapshot(NOW - 8 * 86_400_000)) as typeof fetch, now: () => NOW });
    const c = await cal();
    expect(c.days.every((d) => d.price == null)).toBe(true);
    expect(c.warnings.join()).toMatch(/demasiado antiguos/);
  });

  it('copia mal formada: la web sigue funcionando, sin precios y lo dice', async () => {
    __setStaticTestHooks({ fetch: json({ version: 1, generatedAt: 'ayer' }) as typeof fetch, now: () => NOW });
    expect(((await staticGet('/providers', {})) as ProvidersResponse).snapshotState).toBe('error');
    const c = await cal();
    expect(c.days.every((d) => d.price == null)).toBe(true);
    expect(c.warnings.join()).toMatch(/no se ha podido leer/);
  });

  it('fallo de red: error con reintento, y el siguiente intento funciona', async () => {
    let fail = true;
    __setStaticTestHooks({
      fetch: (async () => {
        if (fail) throw new TypeError('Failed to fetch');
        return new Response(JSON.stringify(snapshot(NOW)));
      }) as typeof fetch,
      now: () => NOW,
    });
    await expect(cal()).rejects.toThrow(/No se pudo descargar/);
    fail = false;
    expect((await cal()).days.some((d) => d.price)).toBe(true);
  });

  it('otra ruta u otra clase: explica que no está en la copia (no que no haya vuelos)', async () => {
    __setStaticTestHooks({ fetch: json(snapshot(NOW)) as typeof fetch, now: () => NOW });
    expect((await cal({ origin: 'MAD' })).warnings.join()).toMatch(/solo guarda precios de VLC ⇄ IBZ/);
    expect((await cal({ cabin: 'business' })).warnings.join()).toMatch(/solo guarda precios de clase turista/);
    expect((await cal({ month: '2027-03' })).warnings.join()).toMatch(/solo llega hasta el 10 de enero/);
  });
});
