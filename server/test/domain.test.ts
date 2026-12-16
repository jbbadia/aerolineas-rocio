import { describe, expect, it } from 'vitest';
import { computeThresholds, isWeekendTrip, matchesStay, resolveStay, tierFor } from '@rocio/shared';
import { TTLCache } from '../src/lib/cache.ts';
import { dedupeOffers } from '../src/services/search.ts';
import { makeOffer } from './helpers.ts';

describe('colores dinámicos de precio', () => {
  it('los umbrales dependen de los precios encontrados, no de valores fijos', () => {
    const cheap = computeThresholds([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    const pricey = computeThresholds([100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]);
    expect(pricey.map((x) => x / 10)).toEqual(cheap);
  });

  it('asigna verde oscuro al más barato y rojo al más caro', () => {
    const prices = [35, 48, 85, 120, 175, 60, 70, 90, 110, 150];
    const t = computeThresholds(prices);
    expect(tierFor(35, t)).toBe(0);
    expect(tierFor(175, t)).toBe(4);
    expect(tierFor(85, t)).toBe(2);
  });

  it('sin precio ⇒ gris (null)', () => {
    expect(tierFor(null, computeThresholds([10, 20]))).toBeNull();
    expect(computeThresholds([])).toEqual([]);
  });

  it('todos los precios iguales ⇒ todos "barato"', () => {
    const t = computeThresholds([50, 50, 50]);
    expect(tierFor(50, t)).toBe(1);
  });

  it('con pocos precios usa escala lineal mín-máx', () => {
    const t = computeThresholds([40, 100]);
    expect(tierFor(40, t)).toBe(0);
    expect(tierFor(100, t)).toBe(4);
  });
});

describe('estancias y fechas flexibles', () => {
  it('presets', () => {
    expect(resolveStay('stay_2_3')).toEqual({ min: 2, max: 3 });
    expect(resolveStay('stay_6_7')).toEqual({ min: 6, max: 7 });
    expect(resolveStay('custom', 3, 1)).toEqual({ min: 3, max: 3 });
  });

  it('fin de semana: vie→dom sí, mar→jue no', () => {
    // 2027-06-11 es viernes
    expect(isWeekendTrip('2027-06-11', '2027-06-13')).toBe(true);
    expect(isWeekendTrip('2027-06-08', '2027-06-10')).toBe(false);
    expect(matchesStay('2027-06-11', '2027-06-13', 'weekend', resolveStay('weekend'))).toBe(true);
  });
});

describe('TTLCache', () => {
  it('expira y deduplica peticiones simultáneas', async () => {
    let now = 0;
    const cache = new TTLCache<number>(10, () => now);
    let calls = 0;
    const fn = async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 5));
      return 42;
    };
    const [a, b] = await Promise.all([cache.wrap('k', 1000, fn), cache.wrap('k', 1000, fn)]);
    expect(a.value).toBe(42);
    expect(b.value).toBe(42);
    expect(calls).toBe(1);
    expect((await cache.wrap('k', 1000, fn)).fromCache).toBe(true);
    now = 2000;
    expect((await cache.wrap('k', 1000, fn)).fromCache).toBe(false);
    expect(calls).toBe(2);
  });

  it('respeta el máximo de entradas (LRU)', () => {
    const cache = new TTLCache<number>(2);
    cache.set('a', 1, 1000);
    cache.set('b', 2, 1000);
    cache.get('a');
    cache.set('c', 3, 1000);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
  });

  it('no cachea un error', async () => {
    const cache = new TTLCache<number>();
    await expect(cache.wrap('x', 1000, async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    expect((await cache.wrap('x', 1000, async () => 1)).value).toBe(1);
  });
});

describe('deduplicación de ofertas', () => {
  it('mismo itinerario de dos proveedores ⇒ uno, con el precio más bajo', () => {
    const a = makeOffer({ provider: 'serpapi', price: 80 });
    const b = makeOffer({ provider: 'duffel', price: 75, bookingUrl: null });
    const res = dedupeOffers([a, b]);
    expect(res).toHaveLength(1);
    expect(res[0].provider).toBe('duffel');
    expect(res[0].price.amount).toBe(75);
    expect(res[0].alsoFoundIn).toEqual(['serpapi']);
    // el enlace pertenece a la tarifa ganadora: no se hereda de otro proveedor
    expect(res[0].bookingUrl).toBeNull();
  });

  it('a igualdad de precio gana el precio en vivo', () => {
    const cached = makeOffer({ provider: 'travelpayouts', price: 60, priceKind: 'cached' });
    const live = makeOffer({ provider: 'serpapi', price: 60, priceKind: 'live' });
    expect(dedupeOffers([cached, live])[0].provider).toBe('serpapi');
  });

  it('itinerarios distintos (otra hora de salida) no se fusionan', () => {
    const a = makeOffer({ provider: 'serpapi', price: 80 });
    const b = makeOffer({ provider: 'serpapi', price: 90, outDepart: '2027-06-10T18:00' });
    expect(dedupeOffers([a, b])).toHaveLength(2);
  });

  it('fusiona el mismo vuelo aunque una fuente no dé el número de vuelo de la vuelta (Aviasales vs Google)', () => {
    const live = makeOffer({ provider: 'serpapi', price: 80 });
    const cached = makeOffer({ provider: 'travelpayouts', price: 70, priceKind: 'cached' });
    cached.inbound = { ...cached.inbound, detail: 'summary', segments: cached.inbound.segments.map((s) => ({ ...s, flightNumber: null })) };
    const res = dedupeOffers([live, cached]);
    expect(res).toHaveLength(1);
    expect(res[0].alsoFoundIn).toEqual(['serpapi']);
  });
});

describe('JsonStore (precios guardados en disco)', () => {
  it('guarda en fichero y lo recupera tras reiniciar; un fichero corrupto no rompe nada', async () => {
    const { mkdtempSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { JsonStore } = await import('../src/lib/store.ts');
    const file = join(mkdtempSync(join(tmpdir(), 'rocio-')), 'sub', 'store.json');
    const a = new JsonStore(file);
    a.set('x', { price: 27 });
    a.flush();
    expect(new JsonStore(file).get('x')?.value).toEqual({ price: 27 });
    writeFileSync(file, '{no es json');
    expect(new JsonStore(file).get('x')).toBeNull();
  });

  it('limita el número de entradas (borra las más antiguas)', async () => {
    const { JsonStore } = await import('../src/lib/store.ts');
    const s = new JsonStore(null, 2);
    s.set('a', 1);
    s.set('b', 2);
    s.set('c', 3);
    expect(s.get('a')).toBeNull();
    expect(s.get('c')?.value).toBe(3);
  });
});
