import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CalendarResponse, OffersResponse, ProvidersResponse, ReturnsResponse } from '@rocio/shared';
import { diffDays } from '@rocio/shared';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';
import { buildRegistry } from '../src/providers/registry.ts';
import { SearchService } from '../src/services/search.ts';
import { testConfig } from './helpers.ts';

/** Pruebas de integración de la API en modo DEMO (sin red). */
describe('API (integración, modo DEMO)', () => {
  let app: FastifyInstance;
  const cfg = testConfig({ travelpayouts: { token: null, marker: null, market: 'es' } });

  beforeAll(async () => {
    const registry = buildRegistry(cfg);
    const service = new SearchService(registry, cfg, { today: () => '2027-05-20' });
    app = await buildApp(cfg, { registry, service, serveWeb: false });
  });
  afterAll(() => app.close());

  it('GET /api/providers no expone claves y marca DEMO', async () => {
    const res = await app.inject('/api/providers');
    const body = res.json<ProvidersResponse>();
    expect(res.statusCode).toBe(200);
    expect(body.demoMode).toBe(true);
    expect(JSON.stringify(body)).not.toMatch(/token|api_key/i);
  });

  it('GET /api/calendar devuelve un día por fecha, con colores y precios ida+vuelta', async () => {
    const res = await app.inject('/api/calendar?origin=VLC&destination=IBZ&month=2027-06&flex=stay_2_3');
    expect(res.statusCode).toBe(200);
    const body = res.json<CalendarResponse>();
    expect(body.days).toHaveLength(30);
    expect(body.demo).toBe(true);
    expect(body.thresholds).toHaveLength(4);
    const priced = body.days.filter((d) => d.price);
    expect(priced.length).toBeGreaterThan(20);
    for (const d of priced) {
      const n = diffDays(d.date, d.bestReturnDate!);
      expect(n).toBeGreaterThanOrEqual(2);
      expect(n).toBeLessThanOrEqual(3);
      expect(d.priceKind).toBe('demo');
      expect(d.tier).not.toBeNull();
    }
    const tiers = new Set(priced.map((d) => d.tier));
    expect(tiers.has(0)).toBe(true);
    expect(tiers.has(4)).toBe(true);
  });

  it('los días pasados aparecen en gris', async () => {
    const body = (await app.inject('/api/calendar?origin=VLC&destination=IBZ&month=2027-05')).json<CalendarResponse>();
    expect(body.days.filter((d) => d.date < '2027-05-20').every((d) => d.price === null && d.tier === null)).toBe(true);
  });

  it('el precio del calendario coincide con el mínimo del selector de vuelta y de las ofertas', async () => {
    const cal = (await app.inject('/api/calendar?origin=VLC&destination=IBZ&month=2027-06&flex=stay_4_5')).json<CalendarResponse>();
    const day = cal.days.find((d) => d.price)!;
    const ret = (
      await app.inject(`/api/returns?origin=VLC&destination=IBZ&departDate=${day.date}&flex=stay_4_5`)
    ).json<ReturnsResponse>();
    const cheapestReturn = ret.options.filter((o) => o.price).sort((a, b) => a.price!.amount - b.price!.amount)[0];
    expect(cheapestReturn.price!.amount).toBe(day.price!.amount);
    expect(cheapestReturn.returnDate).toBe(day.bestReturnDate);
    expect(ret.options.map((o) => o.nights)).toEqual([4, 5]);
  });

  it('el precio de cada vuelta coincide con el vuelo más barato de esas fechas (coherencia calendario ↔ ofertas)', async () => {
    const ret = (await app.inject('/api/returns?origin=VLC&destination=IBZ&departDate=2027-06-09&flex=stay_2_3')).json<ReturnsResponse>();
    for (const o of ret.options.filter((x) => x.price)) {
      const off = (
        await app.inject(`/api/offers?origin=VLC&destination=IBZ&departDate=2027-06-09&returnDate=${o.returnDate}`)
      ).json<OffersResponse>();
      expect(off.offers[0].price.amount, o.returnDate).toBeCloseTo(o.price!.amount, 2);
    }
  });

  it('el número de pasajeros multiplica el total', async () => {
    const one = (await app.inject('/api/calendar?origin=VLC&destination=IBZ&month=2027-06&flex=stay_2_3')).json<CalendarResponse>();
    const two = (await app.inject('/api/calendar?origin=VLC&destination=IBZ&month=2027-06&flex=stay_2_3&adults=2')).json<CalendarResponse>();
    const d = one.days.findIndex((x) => x.price);
    expect(two.days[d].price!.amount).toBeCloseTo(one.days[d].price!.amount * 2, 2);
  });

  it('GET /api/offers: ida y vuelta relacionadas, ordenadas por precio y sin duplicados', async () => {
    const res = await app.inject('/api/offers?origin=VLC&destination=IBZ&departDate=2027-06-10&returnDate=2027-06-13');
    const body = res.json<OffersResponse>();
    expect(res.statusCode).toBe(200);
    expect(body.offers.length).toBeGreaterThan(0);
    const prices = body.offers.map((o) => o.price.amount);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    expect(new Set(body.offers.map((o) => o.id)).size).toBe(body.offers.length);
    for (const o of body.offers) {
      expect(o.outbound.from).toBe('VLC');
      expect(o.outbound.to).toBe('IBZ');
      expect(o.inbound.from).toBe('IBZ');
      expect(o.inbound.to).toBe('VLC');
      expect(o.outbound.departAt.startsWith('2027-06-10')).toBe(true);
      expect(o.inbound.departAt.startsWith('2027-06-13')).toBe(true);
      expect(o.priceKind).toBe('demo');
      expect(o.bookingUrl).toBeNull();
    }
  });

  it('valida parámetros', async () => {
    const bad = [
      '/api/calendar?origin=VLC&destination=VLC&month=2027-06',
      '/api/calendar?origin=VALENCIA&destination=IBZ&month=2027-06',
      '/api/calendar?origin=VLC&destination=IBZ&month=2027-13',
      '/api/offers?origin=VLC&destination=IBZ&departDate=2027-06-10&returnDate=2027-06-01',
      '/api/offers?origin=VLC&destination=IBZ&departDate=2027-06-10&returnDate=2027-06-12&adults=20',
      '/api/offers?origin=VLC&destination=IBZ&departDate=2027-02-30&returnDate=2027-03-02',
      '/api/returns?origin=VLC&destination=IBZ&departDate=2027-13-05',
    ];
    for (const url of bad) {
      const res = await app.inject(url);
      expect(res.statusCode, url).toBe(400);
      expect(res.json().error).toBeTruthy();
    }
  });

  it('acepta minúsculas en los códigos IATA', async () => {
    const res = await app.inject('/api/calendar?origin=vlc&destination=ibz&month=2027-06');
    expect(res.statusCode).toBe(200);
  });

  it('autocompletado de aeropuertos sin tildes', async () => {
    const body = (await app.inject('/api/airports?q=malaga')).json();
    expect(body.airports[0].iata).toBe('AGP');
  });

  it('cabeceras de seguridad', async () => {
    const res = await app.inject('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeTruthy();
  });
});

describe('límite de peticiones', () => {
  it('responde 429 al superar el límite', async () => {
    const cfg = testConfig({ rateLimitPerMinute: 5 });
    const app = await buildApp(cfg, { serveWeb: false });
    const codes: number[] = [];
    let last = null as unknown as { error: string };
    for (let i = 0; i < 7; i++) {
      const r = await app.inject('/api/health');
      codes.push(r.statusCode);
      last = r.json();
    }
    expect(codes.slice(0, 5).every((c) => c === 200)).toBe(true);
    expect(codes[6]).toBe(429);
    expect(last.error).toMatch(/Demasiadas búsquedas/);
    await app.close();
  });
});

describe('horizonte de fechas', () => {
  it('no consulta fechas a más de un año vista', async () => {
    const cfg = testConfig();
    const registry = buildRegistry(cfg);
    const service = new SearchService(registry, cfg, { today: () => '2027-05-20' });
    const app = await buildApp(cfg, { registry, service, serveWeb: false });
    const body = (await app.inject('/api/calendar?origin=VLC&destination=IBZ&month=2029-01')).json<CalendarResponse>();
    expect(body.days.every((d) => d.price === null)).toBe(true);
    expect(body.warnings.join()).toMatch(/un año/);
    await app.close();
  });
});

describe('proveedor caído', () => {
  it('un fallo del proveedor se informa en sources sin tumbar la respuesta', async () => {
    const cfg = testConfig({ travelpayouts: { token: 'tok', marker: null, market: 'es' } });
    const original = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response('nope', { status: 401 });
    }) as typeof fetch;
    try {
      const registry = buildRegistry(cfg);
      const service = new SearchService(registry, cfg, { today: () => '2027-05-20' });
      const app = await buildApp(cfg, { registry, service, serveWeb: false });
      const body = (await app.inject('/api/calendar?origin=VLC&destination=IBZ&month=2027-06')).json<CalendarResponse>();
      expect(body.demo).toBe(false);
      expect(body.days.every((d) => d.price === null)).toBe(true);
      expect(body.sources[0]).toMatchObject({ provider: 'travelpayouts', ok: false });
      expect(body.sources[0].error).toMatch(/Credenciales/);
      // El fallo se recuerda: una segunda búsqueda inmediata no vuelve a llamar al proveedor.
      const before = calls;
      const again = (await app.inject('/api/calendar?origin=VLC&destination=IBZ&month=2027-06&flex=weekend')).json<CalendarResponse>();
      expect(again.sources[0].ok).toBe(false);
      expect(calls).toBe(before);
      await app.close();
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe('mejoras del equipo de agentes', () => {
  it('S1: el servicio espera lo que necesite el proveedor (no corta una búsqueda ya pagada)', async () => {
    const cfg = testConfig({ providerTimeoutMs: 50 }); // el servicio cortaría a los 100 ms
    const { ProviderRegistry } = await import('../src/providers/registry.ts');
    const slow = {
      id: 'lento',
      label: 'Lento',
      priceKind: 'live' as const,
      notes: '',
      capabilities: { calendar: false, offers: true },
      maxDurationMs: 2_000,
      isConfigured: () => true,
      searchOffers: async (_q: unknown, ctx: { signal: AbortSignal }) => {
        await new Promise((r) => setTimeout(r, 250));
        if (ctx.signal.aborted) throw new Error('cortado');
        return [];
      },
    };
    const registry = new ProviderRegistry([slow], 'off');
    const service = new SearchService(registry, cfg, { today: () => '2027-05-20' });
    const body = await service.offers(
      (await import('@rocio/shared')).OffersQuery.parse({ origin: 'VLC', destination: 'IBZ', departDate: '2027-06-10', returnDate: '2027-06-13' }),
    );
    expect(body.sources[0]).toMatchObject({ provider: 'lento', ok: true });
  });

  it('S3: rechaza peticiones de otras webs y hosts desconocidos (protege el cupo)', async () => {
    const cfg = testConfig();
    const app = await buildApp(cfg, { serveWeb: false });
    const url = '/api/providers';
    expect((await app.inject({ url, headers: { host: 'localhost:8787' } })).statusCode).toBe(200);
    expect((await app.inject({ url, headers: { host: '127.0.0.1:5173', origin: 'http://localhost:5173', 'sec-fetch-site': 'same-origin' } })).statusCode).toBe(200);
    expect((await app.inject({ url, headers: { host: 'mi-pc.tailnet-1234.ts.net' } })).statusCode).toBe(200);
    // Una web ajena que intenta lanzar búsquedas desde el navegador del usuario
    expect((await app.inject({ url: '/api/offers?origin=VLC&destination=IBZ&departDate=2027-06-10&returnDate=2027-06-13', headers: { host: '127.0.0.1:8787', 'sec-fetch-site': 'cross-site' } })).statusCode).toBe(403);
    expect((await app.inject({ url, headers: { host: '127.0.0.1:8787', origin: 'https://evil.example' } })).statusCode).toBe(403);
    // DNS rebinding: dominio del atacante apuntando a 127.0.0.1
    const rebind = await app.inject({ url, headers: { host: 'evil.example:8787' } });
    expect(rebind.statusCode).toBe(403);
    expect(rebind.json().error).toMatch(/Host/);
    await app.close();
  });

  it('S3: ALLOWED_HOSTS permite nombres extra', async () => {
    const app = await buildApp(testConfig({ allowedHosts: ['mi-pc.local'] }), { serveWeb: false });
    expect((await app.inject({ url: '/api/providers', headers: { host: 'mi-pc.local:8787' } })).statusCode).toBe(200);
    await app.close();
  });

  it('UX1: /api/offers/cost dice cuántas búsquedas gastaría (0 en DEMO)', async () => {
    const app = await buildApp(testConfig(), { serveWeb: false });
    const res = await app.inject('/api/offers/cost?origin=VLC&destination=IBZ&departDate=2027-06-10&returnDate=2027-06-13');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ cost: 0 });
    await app.close();
  });
});
