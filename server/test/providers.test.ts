import { afterEach, describe, expect, it } from 'vitest';
import { OffersQuery } from '@rocio/shared';
import { buildLink, monthsBetween, TravelpayoutsProvider } from '../src/providers/travelpayouts.ts';
import { parseBaggage, SerpApiProvider } from '../src/providers/serpapi.ts';
import { ProviderRegistry } from '../src/providers/registry.ts';
import { DemoProvider } from '../src/providers/demo.ts';
import { DuffelProvider } from '../src/providers/duffel.ts';
import { mockFetch } from './helpers.ts';
import { JsonStore } from '../src/lib/store.ts';

const ctx = { signal: new AbortController().signal };
let restore: (() => void) | null = null;
afterEach(() => restore?.());

const q = OffersQuery.parse({ origin: 'VLC', destination: 'IBZ', departDate: '2027-06-10', returnDate: '2027-06-13' });

describe('Travelpayouts', () => {
  const tp = new TravelpayoutsProvider({ token: 'tok', marker: '12345', market: 'es' }, 2000);

  it('envía el token en cabecera (no en la URL) y pide ida y vuelta', async () => {
    let headers: Headers | null = null;
    const m = mockFetch((url, init) => {
      headers = new Headers(init?.headers);
      if (url.pathname.includes('month-matrix')) return { success: true, data: [] };
      return { success: true, data: [] };
    });
    restore = m.restore;
    await tp.getDatePairs(
      { origin: 'VLC', destination: 'IBZ', departFrom: '2027-06-01', departTo: '2027-06-30', stayMin: 2, stayMax: 3, currency: 'EUR', adults: 1, cabin: 'economy' },
      ctx,
    );
    const pfd = m.calls.find((u) => u.pathname.includes('prices_for_dates'))!;
    expect(pfd.searchParams.get('one_way')).toBe('false');
    expect(pfd.searchParams.get('token')).toBeNull();
    expect(headers!.get('x-access-token')).toBe('tok');
    // estancias que cruzan de mes ⇒ también consulta vueltas del mes siguiente
    expect(m.calls.filter((u) => u.pathname.includes('prices_for_dates')).map((u) => u.searchParams.get('return_at'))).toEqual([
      '2027-06',
      '2027-07',
    ]);
  });

  it('filtra por estancia, descarta billetes solo ida y no usa month-matrix (pares no verificables)', async () => {
    const m = mockFetch(() => ({
            success: true,
            currency: 'eur',
            data: [
              { origin: 'VLC', destination: 'IBZ', price: 55, departure_at: '2027-06-10T07:35:00+02:00', return_at: '2027-06-13T20:00:00+02:00' },
              { origin: 'VLC', destination: 'IBZ', price: 30, departure_at: '2027-06-10T07:35:00+02:00', return_at: null },
              { origin: 'VLC', destination: 'IBZ', price: 20, departure_at: '2027-06-10T07:35:00+02:00', return_at: '2027-06-25T20:00:00+02:00' },
            ],
          }));
    restore = m.restore;
    const pairs = await tp.getDatePairs(
      { origin: 'VLC', destination: 'IBZ', departFrom: '2027-06-01', departTo: '2027-06-30', stayMin: 2, stayMax: 3, currency: 'EUR', adults: 1, cabin: 'economy' },
      ctx,
    );
    const keys = pairs.map((p) => `${p.departDate}>${p.returnDate}:${p.pricePerPax.amount}`).sort();
    expect([...new Set(keys)]).toEqual(['2027-06-10>2027-06-13:55']);
    expect(pairs.every((p) => p.priceKind === 'cached')).toBe(true);
    expect(m.calls.some((u) => u.pathname.includes('month-matrix'))).toBe(false);
  });

  it('rechaza precios en una moneda distinta de la pedida', async () => {
    restore = mockFetch(() => ({ success: true, currency: 'usd', data: [] })).restore;
    await expect(
      tp.searchOffers({ ...q, currency: 'EUR' }, ctx),
    ).rejects.toThrow(/USD/);
  });

  it('solo clase turista: business no devuelve tarifas turista ni llama a la API', async () => {
    const m = mockFetch(() => ({ success: true, data: [] }));
    restore = m.restore;
    expect(await tp.searchOffers({ ...q, cabin: 'business' }, ctx)).toEqual([]);
    expect(m.calls).toHaveLength(0);
  });

  it('convierte un billete en oferta sin inventar datos', () => {
    const offer = tp.toOffer(
      {
        origin: 'VLC',
        destination: 'IBZ',
        price: 48,
        airline: 'VY',
        flight_number: 1234,
        departure_at: '2027-06-10T07:35:00+02:00',
        return_at: '2027-06-13T20:00:00+02:00',
        transfers: 0,
        return_transfers: 0,
        duration_to: 55,
        duration_back: 50,
        link: '/search/VLC1006IBZ13061?t=abc',
      },
      { ...q, adults: 2 },
      'now',
      0,
    );
    expect(offer.price.amount).toBe(96); // 2 pasajeros × 48
    expect(offer.outbound.segments[0].flightNumber).toBe('VY1234');
    expect(offer.outbound.arriveAt).toBe('2027-06-10T08:30');
    expect(offer.inbound.segments[0].flightNumber).toBeNull();
    expect(offer.inbound.detail).toBe('summary');
    expect(offer.bookingUrl).toContain('marker=12345');
    expect(offer.baggage).toBeNull();
    expect(offer.priceKind).toBe('cached');
  });

  it('rechaza enlaces de reserva fuera de aviasales.com o sin https', () => {
    expect(() => buildLink('https://evil.example/x', null)).toThrow();
    expect(() => buildLink('http://www.aviasales.com/x', null)).toThrow();
    expect(buildLink('/search/X', 'm')).toBe('https://www.aviasales.com/search/X?marker=m');
  });

  it('monthsBetween', () => {
    expect(monthsBetween('2027-11-20', '2028-01-03')).toEqual(['2027-11', '2027-12', '2028-01']);
  });
});

describe('SerpApi (Google Flights)', () => {
  const serp = new SerpApiProvider({ key: 'secret', maxPerLeg: 8, hl: 'es', gl: 'es', dailyBudget: 100 }, 2000);

  /** Simula Google Flights solo ida: VLC→IBZ e IBZ→VLC con varios vuelos. */
  const oneWayMock = (urlOut = 'https://www.google.com/travel/flights?out', urlIn = 'https://www.google.com/travel/flights?in') =>
    mockFetch((url) => {
      if (url.searchParams.get('engine') !== 'google_flights') throw new Error('engine inesperado');
      expect(url.searchParams.get('type')).toBe('2');
      return url.searchParams.get('departure_id') === 'VLC'
        ? {
            search_metadata: { google_flights_url: urlOut },
            best_flights: [
              { flights: [flight('FR 111', 'VLC', 'IBZ', '2027-06-10 10:00', '2027-06-10 10:55', 'Ryanair')], total_duration: 55, price: 14 },
              { flights: [flight('VY 1234', 'VLC', 'IBZ', '2027-06-10 07:35', '2027-06-10 08:30', 'Vueling')], total_duration: 55, price: 30 },
            ],
          }
        : {
            search_metadata: { google_flights_url: urlIn },
            other_flights: [
              { flights: [flight('VY 999', 'IBZ', 'VLC', '2027-06-13 20:00', '2027-06-13 20:50', 'Vueling')], total_duration: 50, price: 13 },
            ],
          };
    });

  it('vuelos: 2 búsquedas solo ida combinadas; total = ida + vuelta; dos enlaces de reserva', async () => {
    const m = oneWayMock();
    restore = m.restore;
    const offers = await serp.searchOffers(q, ctx);
    expect(m.calls).toHaveLength(2);
    expect(offers).toHaveLength(2); // 2 idas × 1 vuelta
    const fr = offers.find((o) => o.outbound.segments[0].flightNumber === 'FR111')!;
    expect(fr.price.amount).toBe(27);
    expect(fr.separateTickets).toBe(true);
    expect(fr.mixedCarriers).toBe(true); // Ryanair ida + Vueling vuelta
    expect(fr.bookingUrl).toContain('?out');
    expect(fr.inboundBookingUrl).toContain('?in');
    expect(fr.inbound.departAt).toBe('2027-06-13T20:00');
    expect(JSON.stringify(offers)).not.toContain('secret');
  });

  it('ofertas: pasa la valoración de Google (precio bajo/normal/alto y rango habitual) a cada oferta', async () => {
    const m = mockFetch((url) =>
      url.searchParams.get('departure_id') === 'VLC'
        ? {
            best_flights: [{ flights: [flight('FR 111', 'VLC', 'IBZ', '2027-06-10 10:00', '2027-06-10 10:55', 'Ryanair')], price: 14 }],
            price_insights: { lowest_price: 14, price_level: 'low', typical_price_range: [25, 60] },
          }
        : {
            other_flights: [{ flights: [flight('VY 999', 'IBZ', 'VLC', '2027-06-13 20:00', '2027-06-13 20:50', 'Vueling')], price: 13 }],
            price_insights: { price_level: 'rarísimo' },
          },
    );
    restore = m.restore;
    const [offer] = await new SerpApiProvider({ key: 'k', maxPerLeg: 8, hl: 'es', gl: 'es', dailyBudget: null }, 2000).searchOffers(q, ctx);
    expect(offer.insights).toEqual({
      outbound: { level: 'low', typicalLow: 25, typicalHigh: 60, currency: 'EUR' },
      inbound: null, // un nivel desconocido no se inventa
    });
  });

  it('vuelos con 2 pasajeros: busca con 1 adulto y multiplica el precio por persona', async () => {
    const m = oneWayMock();
    restore = m.restore;
    const offers = await serp.searchOffers({ ...q, adults: 2 }, ctx);
    for (const u of m.calls) expect(u.searchParams.get('adults')).toBe('1');
    const fr = offers.find((o) => o.outbound.segments[0].flightNumber === 'FR111')!;
    expect(fr.price.amount).toBe(54);
    expect(fr.passengers).toBe(2);
  });

  const pairReq = (departFrom: string, departTo: string) =>
    ({ origin: 'VLC', destination: 'IBZ', departFrom, departTo, stayMin: 1, stayMax: 3, currency: 'EUR', adults: 1, cabin: 'economy' }) as const;

  it('calendario: 1 búsqueda por sentido (ventana mañana→+59 días) reutilizada entre meses', async () => {
    const cal = new SerpApiProvider({ key: 'secret', maxPerLeg: 8, hl: 'es', gl: 'es', dailyBudget: 100 }, 2000, { today: () => '2027-06-01' });
    const m = mockFetch((url) => {
      expect(url.searchParams.get('engine')).toBe('google_flights_calendar');
      expect(url.searchParams.get('type')).toBe('2');
      return url.searchParams.get('departure_id') === 'VLC'
        ? { prices: [{ outbound_date: '2027-06-10', price: 14 }, { outbound_date: '2027-06-11', price: 20 }, { outbound_date: '2027-07-02', price: 9 }] }
        : { prices: [{ outbound_date: '2027-06-12', price: 13 }, { outbound_date: '2027-06-13', price: 40 }, { outbound_date: '2027-07-04', price: 10 }] };
    });
    restore = m.restore;
    const pairs = await cal.getDatePairs(pairReq('2027-06-10', '2027-06-11'), ctx);
    expect(m.calls).toHaveLength(2);
    for (const u of m.calls) {
      expect([u.searchParams.get('date_range_start'), u.searchParams.get('date_range_end')]).toEqual(['2027-06-02', '2027-07-31']);
    }
    const keys = pairs.map((p) => `${p.departDate}>${p.returnDate}:${p.pricePerPax.amount}`).sort();
    expect(keys).toEqual(['2027-06-10>2027-06-12:27', '2027-06-10>2027-06-13:54', '2027-06-11>2027-06-12:33', '2027-06-11>2027-06-13:60']);

    // Otro mes dentro de la ventana: sin búsquedas nuevas.
    const july = await cal.getDatePairs(pairReq('2027-07-01', '2027-07-31'), ctx);
    expect(m.calls).toHaveLength(2);
    expect(july.map((p) => `${p.departDate}>${p.returnDate}`)).toEqual(['2027-07-02>2027-07-04']);

    // Fuera de la ventana: ninguna búsqueda (no se gasta cuota en vano).
    expect(await cal.getDatePairs(pairReq('2027-09-01', '2027-09-30'), ctx)).toEqual([]);
    expect(m.calls).toHaveLength(2);
  });

  it('calendario: si Google dice "sin resultados" NO reintenta al momento (no gasta otra búsqueda)', async () => {
    const cal = new SerpApiProvider({ key: 'secret', maxPerLeg: 8, hl: 'es', gl: 'es', dailyBudget: 100 }, 2000, { today: () => '2027-06-01' });
    const m = mockFetch(() => ({ error: "Google Flights Calendar hasn't returned any results for this query." }));
    restore = m.restore;
    await expect(cal.getDatePairs(pairReq('2027-06-01', '2027-06-30'), ctx)).rejects.toThrow(/Reintenta/);
    expect(m.calls).toHaveLength(2); // una por sentido, sin no_cache
    expect(m.calls.some((u) => u.searchParams.get('no_cache'))).toBe(false);
  });

  it('calendario: si Google sigue sin responder es un fallo reintentable, no "sin precios"', async () => {
    const cal = new SerpApiProvider({ key: 'secret', maxPerLeg: 8, hl: 'es', gl: 'es', dailyBudget: 100 }, 2000, { today: () => '2027-06-01' });
    const m = mockFetch(() => ({ error: "Google Flights Calendar hasn't returned any results for this query." }));
    restore = m.restore;
    await expect(cal.getDatePairs(pairReq('2027-06-01', '2027-06-30'), ctx)).rejects.toThrow(/Reintenta/);
  });

  describe('respaldo si se agota el cupo', () => {
    const cfg = { key: 'secret', maxPerLeg: 8, hl: 'es', gl: 'es', dailyBudget: 100 };
    const outOfSearches = () => mockFetch(() => ({ error: 'Your account has run out of searches.' }));

    it('vuelos: sin cupo se muestran los últimos guardados, marcados como guardados', async () => {
      const store = new JsonStore(null);
      const a = new SerpApiProvider(cfg, 2000, { store, today: () => '2027-06-01' });
      let m = oneWayMock();
      restore = m.restore;
      const fresh = await a.searchOffers(q, ctx);
      expect(fresh.every((o) => o.priceKind === 'live')).toBe(true);
      restore();

      m = outOfSearches();
      restore = m.restore;
      // p. ej. al día siguiente (los tramos guardados ya no cuentan como recientes)
      const b = new SerpApiProvider(cfg, 2000, { store, today: () => '2027-06-01', legFreshMs: 0 });
      const old = await b.searchOffers(q, ctx);
      expect(old).toHaveLength(fresh.length);
      expect(old.every((o) => o.priceKind === 'cached')).toBe(true);
      expect(old[0].bookingUrl).toContain('?out');
      // Ya sabe que no hay cupo: no vuelve a gastar llamadas.
      const before = m.calls.length;
      await b.searchOffers(q, ctx);
      expect(m.calls.length).toBe(before);
      expect(b.quota().monthlyLeft).toBe(0);
    });

    it('calendario: sin cupo usa el último calendario guardado (solo fechas futuras)', async () => {
      const store = new JsonStore(null);
      const old = Date.now() - 13 * 3_600_000; // guardado hace 13 h: ya no cuenta como reciente
      store.set('serp:cal:VLC-IBZ-economy-EUR', { '2027-06-03': 10, '2027-06-10': 14 }, old);
      store.set('serp:cal:IBZ-VLC-economy-EUR', { '2027-06-05': 11, '2027-06-12': 13 }, old);
      const m = outOfSearches();
      restore = m.restore;
      const b = new SerpApiProvider(cfg, 2000, { store, today: () => '2027-06-04' });
      const pairs = await b.getDatePairs(pairReq('2027-06-01', '2027-06-30'), ctx);
      expect(m.calls.length).toBeGreaterThan(0); // intentó en vivo primero
      expect(pairs.map((p) => `${p.departDate}>${p.returnDate}:${p.priceKind}`)).toEqual(['2027-06-10>2027-06-12:cached']);
      expect(pairs[0].savedAt).toBe(new Date(old).toISOString());
    });

    it('tras reiniciar reutiliza el calendario guardado si tiene menos de 12 h (no gasta cupo)', async () => {
      const store = new JsonStore(null);
      let m = mockFetch((url) =>
        url.searchParams.get('departure_id') === 'VLC'
          ? { prices: [{ outbound_date: '2027-06-10', price: 14 }] }
          : { prices: [{ outbound_date: '2027-06-12', price: 13 }] },
      );
      restore = m.restore;
      await new SerpApiProvider(cfg, 2000, { store, today: () => '2027-06-01' }).getDatePairs(pairReq('2027-06-01', '2027-06-30'), ctx);
      expect(m.calls).toHaveLength(2);
      restore();
      m = mockFetch(() => {
        throw new Error('no debería llamar');
      });
      restore = m.restore;
      const pairs = await new SerpApiProvider(cfg, 2000, { store, today: () => '2027-06-01' }).getDatePairs(pairReq('2027-06-01', '2027-06-30'), ctx);
      expect(m.calls).toHaveLength(0);
      expect(pairs.map((p) => `${p.departDate}>${p.returnDate}:${p.priceKind}`)).toEqual(['2027-06-10>2027-06-12:live']);
    });

    it('D1: cambiar solo la vuelta no vuelve a pagar la ida; offerCost lo anticipa', async () => {
      const store = new JsonStore(null);
      const a = new SerpApiProvider(cfg, 2000, { store, today: () => '2027-06-01' });
      const m = oneWayMock();
      restore = m.restore;
      expect(a.offerCost(q)).toBe(2);
      await a.searchOffers(q, ctx);
      expect(m.calls).toHaveLength(2);
      expect(a.offerCost(q)).toBe(0); // ya buscado: gratis
      const otherReturn = { ...q, returnDate: '2027-06-14' };
      expect(a.offerCost(otherReturn)).toBe(1); // solo la nueva vuelta
      await a.searchOffers(otherReturn, ctx);
      expect(m.calls).toHaveLength(3);
      expect(m.calls[2].searchParams.get('departure_id')).toBe('IBZ');
      // 2 adultos: mismo tramo (se busca siempre con 1 adulto) ⇒ gratis
      await a.searchOffers({ ...q, adults: 2 }, ctx);
      expect(m.calls).toHaveLength(3);
    });

    it('D1: dos peticiones simultáneas del mismo tramo pagan una sola búsqueda', async () => {
      const a = new SerpApiProvider(cfg, 2000, { store: new JsonStore(null) });
      const m = oneWayMock();
      restore = m.restore;
      await Promise.all([a.searchOffers(q, ctx), a.searchOffers(q, ctx)]);
      expect(m.calls).toHaveLength(2);
    });

    it('D3: el calendario guardado se fusiona día a día y lo actualizan las búsquedas de vuelos', async () => {
      const store = new JsonStore(null);
      const a = new SerpApiProvider(cfg, 2000, { store, today: () => '2027-06-01' });
      let m = mockFetch((url) =>
        url.searchParams.get('departure_id') === 'VLC'
          ? { prices: [{ outbound_date: '2027-06-10', price: 50 }, { outbound_date: '2027-06-11', price: 20 }] }
          : { prices: [{ outbound_date: '2027-06-13', price: 30 }] },
      );
      restore = m.restore;
      await a.getDatePairs(pairReq('2027-06-01', '2027-06-30'), ctx);
      restore();
      // La búsqueda de vuelos del 10 encuentra un precio más reciente (14 €) para ese día.
      m = oneWayMock();
      restore = m.restore;
      await a.searchOffers(q, ctx);
      restore();
      // Sin cupo ni calendario reciente: se usa lo guardado, con el precio actualizado del día 10.
      m = outOfSearches();
      restore = m.restore;
      const old = Date.now() - 13 * 3_600_000;
      store.set('serp:cal:VLC-IBZ-economy-EUR', store.get('serp:cal:VLC-IBZ-economy-EUR')!.value, old);
      store.set('serp:cal:IBZ-VLC-economy-EUR', store.get('serp:cal:IBZ-VLC-economy-EUR')!.value, old);
      const b = new SerpApiProvider(cfg, 2000, { store, today: () => '2027-06-01' });
      const pairs = await b.getDatePairs(pairReq('2027-06-10', '2027-06-11'), ctx);
      const p10 = pairs.find((p) => p.departDate === '2027-06-10' && p.returnDate === '2027-06-13')!;
      expect(p10.outboundPerPax).toBe(14);
      expect(p10.inboundPerPax).toBe(13); // la vuelta del 13 también se actualizó con la búsqueda de vuelos
      expect(p10.priceKind).toBe('cached');
      // El precio de los vuelos (14 €) es más bajo que el del calendario (50 €), pero eso NO es
      // una bajada vista: no se anuncia «antes 80 €».
      expect(p10.wasPerPax).toBeUndefined();
      // Aerolínea de cada parte: la del vuelo más barato ya buscado (coincide con el precio).
      expect(p10.outboundFlight).toEqual({ airline: 'Ryanair', flightNumber: 'FR111', departTime: '10:00' });
      expect(p10.inboundFlight).toEqual({ airline: 'Vueling', flightNumber: 'VY999', departTime: '20:00' });
      // Día sin vuelos buscados: no se supone la aerolínea.
      expect(pairs.find((p) => p.departDate === '2027-06-11')!.outboundFlight).toBeUndefined();
      expect(pairs.some((p) => p.departDate === '2027-06-11')).toBe(true); // no se pierden días
    });

    it('una bajada vista EN EL CALENDARIO sí se anuncia, con el total de antes', async () => {
      const store = new JsonStore(null);
      const window = (out: number) =>
        mockFetch((url) =>
          url.searchParams.get('departure_id') === 'VLC'
            ? { prices: [{ outbound_date: '2027-06-10', price: out }] }
            : { prices: [{ outbound_date: '2027-06-13', price: 30 }] },
        );
      let m = window(50);
      restore = m.restore;
      await new SerpApiProvider(cfg, 2000, { store, today: () => '2027-06-01' }).getDatePairs(pairReq('2027-06-01', '2027-06-30'), ctx);
      restore();
      // 13 h después (ventana caducada) el calendario da 40 € para el mismo día.
      for (const k of ['serp:cal:VLC-IBZ-economy-EUR', 'serp:cal:IBZ-VLC-economy-EUR']) store.set(k, store.get(k)!.value, Date.now() - 13 * 3_600_000);
      m = window(40);
      restore = m.restore;
      const pairs = await new SerpApiProvider(cfg, 2000, { store, today: () => '2027-06-01' }).getDatePairs(pairReq('2027-06-10', '2027-06-10'), ctx);
      expect(pairs[0]).toMatchObject({ outboundPerPax: 40, wasPerPax: 80 });
    });

    it('sin nada guardado, el error llega tal cual', async () => {
      const m = outOfSearches();
      restore = m.restore;
      const c = new SerpApiProvider(cfg, 2000, { store: new JsonStore(null) });
      await expect(c.searchOffers(q, ctx)).rejects.toThrow(/Cupo mensual/);
    });

    it('el contador diario sobrevive a un reinicio', async () => {
      const store = new JsonStore(null);
      const tiny = { ...cfg, dailyBudget: 2 };
      const m = oneWayMock();
      restore = m.restore;
      await new SerpApiProvider(tiny, 2000, { store }).searchOffers({ ...q, departDate: '2099-01-01', returnDate: '2099-01-03' }, ctx);
      expect(new SerpApiProvider(tiny, 2000, { store }).quota().dailyLeft).toBe(0);
    });

    it('sin límite diario (por defecto): solo cuenta el cupo mensual', async () => {
      const free = new SerpApiProvider({ ...cfg, dailyBudget: null }, 2000, { store: new JsonStore(null) });
      const m = oneWayMock();
      restore = m.restore;
      for (let i = 0; i < 6; i++) await free.searchOffers({ ...q, departDate: `2027-06-0${i + 1}` }, ctx);
      expect(free.quota()).toMatchObject({ dailyLeft: null, dailyBudget: null });
      expect(free.offerCost({ ...q, departDate: '2027-06-09' })).toBe(1);
    });

    it('consulta del cupo mensual (account.json, gratis)', async () => {
      const m = mockFetch((url) => {
        expect(url.pathname).toBe('/account.json');
        return { plan_searches_left: 42 };
      });
      restore = m.restore;
      const c = new SerpApiProvider(cfg, 2000);
      expect(await c.refreshQuota()).toBe(42);
      expect(c.quota()).toEqual({ monthlyLeft: 42, dailyLeft: 100, dailyBudget: 100 });
    });
  });

  it('respeta el presupuesto diario de búsquedas (protege la cuota gratuita)', async () => {
    const tiny = new SerpApiProvider({ key: 'secret', maxPerLeg: 8, hl: 'es', gl: 'es', dailyBudget: 2 }, 2000);
    const m = oneWayMock();
    restore = m.restore;
    await tiny.searchOffers(q, ctx);
    expect(m.calls).toHaveLength(2);
    await expect(tiny.searchOffers({ ...q, departDate: '2027-06-11' }, ctx)).rejects.toThrow(/no quedan búsquedas/);
    expect(m.calls).toHaveLength(2);
  });

  it('solo acepta enlaces https de www.google.<tld>/travel/', async () => {
    const urls = [
      ['https://www.google.com/travel/flights?x', true],
      ['https://www.google.es/travel/flights?x', true],
      ['https://google.evil.com/travel/flights', false],
      ['https://www.google.com.attacker.io/travel/', false],
      ['http://www.google.com/travel/flights', false],
    ] as const;
    for (const [u, ok] of urls) {
      restore?.();
      restore = oneWayMock(u, u).restore;
      const [offer] = await serp.searchOffers(q, ctx);
      expect(offer.bookingUrl !== null, u).toBe(ok);
      expect(offer.inboundBookingUrl !== null, u).toBe(ok);
    }
  });
  const flight = (num: string, from: string, to: string, dep: string, arr: string, airline: string) => ({
    departure_airport: { id: from, time: dep },
    arrival_airport: { id: to, time: arr },
    duration: 55,
    airline,
    flight_number: num,
  });

  it('"sin resultados" de Google es un fallo reintentable: no se guarda ni se reutiliza como "sin vuelos"', async () => {
    const store = new JsonStore(null);
    const s1 = new SerpApiProvider({ key: 'secret', maxPerLeg: 8, hl: 'es', gl: 'es', dailyBudget: 100 }, 2000, { store });
    let m = mockFetch(() => ({ error: "Google Flights hasn't returned any results for this query." }));
    restore = m.restore;
    await expect(s1.searchOffers(q, ctx)).rejects.toThrow(/Reintenta/);
    expect(s1.offerCost(q)).toBe(2); // nada guardado: volver a buscar sigue costando
    restore();
    // Un minuto después Google sí responde: se obtienen los vuelos.
    m = oneWayMock();
    restore = m.restore;
    expect((await s1.searchOffers(q, ctx)).length).toBeGreaterThan(0);
    restore();
    // Si vuelve a fallar más tarde, se usan los últimos vuelos buenos (marcados como guardados).
    m = mockFetch(() => ({ error: "Google Flights hasn't returned any results for this query." }));
    restore = m.restore;
    const s2 = new SerpApiProvider({ key: 'secret', maxPerLeg: 8, hl: 'es', gl: 'es', dailyBudget: 100 }, 2000, { store, legFreshMs: 0 });
    const old = await s2.searchOffers(q, ctx);
    expect(old.length).toBeGreaterThan(0);
    expect(old.every((o) => o.priceKind === 'cached')).toBe(true);
  });

  it('el equipaje solo se informa si la fuente lo dice', () => {
    expect(parseBaggage([])).toBeNull();
    expect(parseBaggage(['Average legroom (29 in)'])).toBeNull();
    expect(parseBaggage(['1 checked bag included'])).toEqual({ cabinBags: null, checkedBags: 1 });
  });
});

describe('Registro de proveedores', () => {
  const tp = new TravelpayoutsProvider({ token: 'tok', marker: null, market: 'es' }, 2000);
  const tpOff = new TravelpayoutsProvider({ token: null, marker: null, market: 'es' }, 2000);

  it('DEMO solo si no hay proveedores reales (auto)', () => {
    expect(new ProviderRegistry([tpOff, new DemoProvider()], 'auto').demoActive).toBe(true);
    expect(new ProviderRegistry([tp, new DemoProvider()], 'auto').demoActive).toBe(false);
  });

  it('nunca mezcla DEMO con proveedores reales', () => {
    const forced = new ProviderRegistry([tp, new DemoProvider()], 'on');
    expect(forced.active().map((p) => p.id)).toEqual(['demo']);
    const real = new ProviderRegistry([tp, new DemoProvider()], 'auto');
    expect(real.active().map((p) => p.id)).toEqual(['travelpayouts']);
  });

  it('DEMO_MODE=off sin proveedores ⇒ nada activo (no inventa)', () => {
    expect(new ProviderRegistry([tpOff, new DemoProvider()], 'off').active()).toEqual([]);
  });

  it('Duffel con token de pruebas (aerolínea ficticia) no cuenta como fuente real', () => {
    const test = new DuffelProvider({ token: 'duffel_test_abc', enabled: true }, 2000);
    const live = new DuffelProvider({ token: 'duffel_live_abc', enabled: true }, 2000);
    expect(test.isConfigured()).toBe(false);
    expect(live.isConfigured()).toBe(true);
    const reg = new ProviderRegistry([test, tp, new DemoProvider()], 'auto');
    expect(reg.active().map((p) => p.id)).toEqual(['travelpayouts']);
  });
});
