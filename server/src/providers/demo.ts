import type { OffersQuery, RoundTripOffer, Segment } from '@rocio/shared';
import { addDays, parseISODate, weekdayMon0 } from '@rocio/shared';
import { legFromSegments } from '../lib/legs.ts';
import type { DatePairQuote, DatePairRequest, FlightProvider } from './types.ts';

/**
 * ⚠️ PROVEEDOR DEMO — DATOS FICTICIOS ⚠️
 * Genera precios deterministas (misma ruta + fecha ⇒ mismo precio) para poder
 * desarrollar y probar la interfaz sin credenciales. Todo lo que produce lleva
 * priceKind 'demo', aerolíneas inventadas con "DEMO" en el nombre y SIN enlace
 * de reserva. Nunca se activa si hay un proveedor real configurado, salvo que
 * se fuerce con DEMO_MODE=true.
 */
const DEMO_CARRIERS = [
  { code: 'D1', name: 'DEMO Air' },
  { code: 'D2', name: 'DEMO Jet' },
  { code: 'D3', name: 'DEMO Wings' },
];

/** PRNG determinista (mulberry32) sembrado con un hash de la cadena. */
function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Precio de un trayecto solo ida por persona (ficticio). */
function legPrice(from: string, to: string, date: string, slot: number): number | null {
  const r = rng(`${from}${to}${date}${slot}`);
  if (r() < 0.06) return null; // ~6 % sin disponibilidad
  const month = parseISODate(date).getUTCMonth();
  const wd = weekdayMon0(date);
  const season = [0.8, 0.75, 0.85, 1, 1.05, 1.35, 1.7, 1.8, 1.25, 0.95, 0.8, 1.05][month];
  const weekday = [0.95, 0.85, 0.85, 1.0, 1.3, 1.1, 1.25][wd];
  const base = 22 + (rng(`${from}${to}`)() * 25);
  return Math.round(base * season * weekday * (0.7 + r() * 0.9) * 100) / 100;
}

export class DemoProvider implements FlightProvider {
  readonly id = 'demo';
  readonly label = 'DEMO (datos ficticios)';
  readonly priceKind = 'demo' as const;
  readonly notes = 'Precios inventados para desarrollo. NO son reales.';
  readonly capabilities = { calendar: true, offers: true };

  isConfigured() {
    return true;
  }

  async getDatePairs(req: DatePairRequest): Promise<DatePairQuote[]> {
    const out: DatePairQuote[] = [];
    for (let d = req.departFrom; d <= req.departTo; d = addDays(d, 1)) {
      for (let n = req.stayMin; n <= req.stayMax; n++) {
        const r = addDays(d, n);
        // Coherencia: el precio del calendario es exactamente el de la combinación
        // más barata que después aparecerá en "Ver vuelos".
        const a = minPrice(this.legOptions(req.origin, req.destination, d));
        const b = minPrice(this.legOptions(req.destination, req.origin, r));
        if (a == null || b == null) continue;
        out.push({
          departDate: d,
          returnDate: r,
          pricePerPax: { amount: Math.round((a + b) * 100) / 100, currency: req.currency },
          priceKind: 'demo',
          provider: this.id,
        });
      }
    }
    return out;
  }

  async searchOffers(q: OffersQuery): Promise<RoundTripOffer[]> {
    const outs = this.legOptions(q.origin, q.destination, q.departDate);
    const ins = this.legOptions(q.destination, q.origin, q.returnDate);
    const fetchedAt = new Date().toISOString();
    const offers: RoundTripOffer[] = [];
    for (const o of outs) {
      for (const i of ins) {
        const total = Math.round((o.price + i.price) * q.adults * 100) / 100;
        const outbound = legFromSegments(o.segments, o.duration);
        const inbound = legFromSegments(i.segments, i.duration);
        const carriers = [...new Set([...outbound.carriers, ...inbound.carriers])];
        offers.push({
          id: `demo-${o.key}-${i.key}`,
          provider: this.id,
          alsoFoundIn: [],
          outbound,
          inbound,
          price: { amount: total, currency: q.currency },
          passengers: q.adults,
          priceKind: 'demo',
          baggage: o.bags,
          bookingUrl: null,
          separateTickets: false,
          inboundBookingUrl: null,
          mixedCarriers: outbound.carriers.join() !== inbound.carriers.join(),
          carriers,
          fetchedAt,
        });
      }
    }
    return offers;
  }

  /** 2-4 vuelos ficticios por día y sentido. */
  private legOptions(from: string, to: string, date: string) {
    const r = rng(`opts${from}${to}${date}`);
    const count = 2 + Math.floor(r() * 3);
    const res: Array<{ key: string; price: number; duration: number; segments: Segment[]; bags: RoundTripOffer['baggage'] }> = [];
    for (let k = 0; k < count; k++) {
      const p = legPrice(from, to, date, k);
      if (p == null) continue;
      const c = DEMO_CARRIERS[Math.floor(r() * DEMO_CARRIERS.length)];
      const depMin = 6 * 60 + Math.floor(r() * 15 * 60);
      const withStop = r() < 0.2;
      const dur = 45 + Math.floor(r() * 20);
      const num = `${c.code}${1000 + Math.floor(r() * 8999)}`;
      const segs: Segment[] = [];
      if (!withStop) {
        segs.push(seg(c, num, from, to, date, depMin, dur));
      } else {
        segs.push(seg(c, num, from, 'MAD', date, depMin, 60));
        segs.push(seg(c, `${c.code}${2000 + Math.floor(r() * 7999)}`, 'MAD', to, date, depMin + 60 + 75, 70));
      }
      res.push({
        key: `${num}${date}`,
        price: withStop ? Math.round(p * 0.85 * 100) / 100 : p,
        duration: withStop ? 60 + 75 + 70 : dur,
        segments: segs,
        bags: r() < 0.3 ? { cabinBags: 1, checkedBags: 1 } : { cabinBags: 0, checkedBags: 0 },
      });
    }
    return res;
  }
}

function minPrice(opts: Array<{ price: number }>): number | null {
  return opts.length ? Math.min(...opts.map((o) => o.price)) : null;
}

function seg(c: { code: string; name: string }, num: string, from: string, to: string, date: string, depMin: number, dur: number): Segment {
  return {
    carrier: c.code,
    carrierName: c.name,
    flightNumber: num,
    from,
    to,
    departAt: at(date, depMin),
    arriveAt: at(date, depMin + dur),
    durationMin: dur,
  };
}

function at(date: string, minutes: number): string {
  const d = addDays(date, Math.floor(minutes / 1440));
  const m = minutes % 1440;
  return `${d}T${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
