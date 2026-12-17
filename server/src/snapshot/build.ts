import { addDays, daysInMonth, todayISO } from '@rocio/shared';
import { isEntry, mergeDay } from '../lib/priceHistory.ts';
import type { SerpApiProvider, SerpItinerary } from '../providers/serpapi.ts';
import type { TravelpayoutsProvider } from '../providers/travelpayouts.ts';
import { emptyDir, SnapshotSchema, type Snapshot, type SnapshotDir, type SnapshotLeg } from './format.ts';

export interface SnapshotOptions {
  routes: string[];
  currency?: string;
  timeZone?: string;
  /** Si al cupo mensual de SerpApi le quedan menos búsquedas que esto, no se usa (protege el uso en el PC). */
  minQuotaLeft: number;
  /** Tope propio de búsquedas de la copia al mes (además de minQuotaLeft). */
  monthlyMax: number;
  /**
   * Como mucho, cuántos días SIN vuelos guardados se rellenan en cada
   * actualización (para saber la aerolínea de cada día). El gasto real se reparte
   * entre los días que quedan del mes para no pasar de monthlyMax. 0 = no rellenar.
   */
  fillMaxPerRun?: number;
  /** false = relleno completo: no reparte el tope entre los días del mes (sigue respetando monthlyMax y minQuotaLeft). */
  spread?: boolean;
  /** Meses que se piden a Aviasales (gratis, sin cupo). */
  tpMonths: number;
  /** Estancias que se consideran para elegir la combinación más barata. */
  stayMin?: number;
  stayMax?: number;
  log?: (msg: string) => void;
  now?: () => number;
}

export interface SnapshotDeps {
  serp: SerpApiProvider | null;
  tp: TravelpayoutsProvider | null;
}

/** Un vuelo concreto se vuelve a buscar si tiene más de esto o ya no coincide con el calendario. */
const LEG_MAX_AGE_MS = 72 * 3_600_000;
/** Precios guardados más antiguos que esto se descartan. */
const KEEP_MS = 7 * 86_400_000;
/**
 * Los vuelos de un día se guardan más tiempo: los horarios y aerolíneas apenas
 * cambian. Con más de 7 días ya no se enseñan sus precios, solo «qué vuelo era
 * el más barato al consultarlo» y cuándo.
 */
const LEGS_KEEP_MS = 35 * 86_400_000;
/** Días con vuelos más antiguos que esto vuelven a la cola de relleno (después de los que no tienen nada). */
const FILL_REFRESH_MS = 14 * 86_400_000;
/** Un día en que Google no devolvió vuelos no se reintenta hasta pasado esto (reintentar enseguida no sirve). */
const MISS_WAIT_MS = 3 * 86_400_000;
/** Vuelos por día que se publican (los más baratos): bastan para la aerolínea y «Ver vuelos». */
const LIST_MAX = 6;
/** Búsquedas por ruta y actualización: 2 calendarios + como mucho 2 vuelos (ida y vuelta de la combinación más barata). */
const MAX_SEARCHES_PER_ROUTE = 4;

/**
 * Actualiza la copia diaria. Gasto de SerpApi por ruta: 2 (calendario, uno por
 * sentido) + 0-2 (vuelos de la combinación ida+vuelta más barata, solo si no hay
 * ya unos recientes que coincidan). Aviasales es gratis. Devuelve una copia
 * VALIDADA (y reducida a los campos que usa la web).
 */
export async function refreshSnapshot(prev: Snapshot | null, deps: SnapshotDeps, o: SnapshotOptions): Promise<Snapshot> {
  const now = o.now ?? Date.now;
  const log = o.log ?? (() => {});
  const currency = o.currency ?? 'EUR';
  const today = todayISO(new Date(now()), o.timeZone ?? 'Europe/Madrid');
  const month = today.slice(0, 7);
  // Un relleno completo son ~120 búsquedas seguidas: margen de sobra.
  const ctx = { signal: AbortSignal.timeout(45 * 60_000) };

  const snap = pruneSnapshot(prev, today, now(), { currency, routes: o.routes });
  snap.generatedAt = new Date(now()).toISOString();
  const usage = (snap.serp = snap.serp?.month === month ? snap.serp : { month, used: 0 });

  let useSerp = Boolean(deps.serp?.isConfigured());
  const usedAtStart = usage.used;
  let left: number | null = null;
  if (useSerp) {
    const need = o.routes.length * MAX_SEARCHES_PER_ROUTE;
    left = await deps.serp!.refreshQuota();
    log(`SerpApi: quedan ${left ?? '?'} búsquedas este mes; la copia lleva ${usage.used} de ${o.monthlyMax}`);
    if (left === null) {
      // Sin saber el cupo no se gasta: podría dejar sin búsquedas la app del PC.
      log('No se pudo consultar el cupo: hoy no se usa SerpApi (se conserva la copia anterior).');
      useSerp = false;
    } else if (left - need < o.minQuotaLeft) {
      log(`Quedarían menos de ${o.minQuotaLeft}: hoy no se usa SerpApi (se conserva la copia anterior).`);
      useSerp = false;
    } else if (usage.used + need > o.monthlyMax) {
      log(`Tope mensual de la copia (${o.monthlyMax}) alcanzado: hoy no se usa SerpApi.`);
      useSerp = false;
    }
  }

  for (const route of o.routes) {
    const [a, b] = route.split('-');
    const dirs: Array<[string, string]> = [
      [a, b],
      [b, a],
    ];

    if (useSerp) {
      for (const [from, to] of dirs) {
        const dir = (snap.dirs[`${from}-${to}`] ??= emptyDir());
        try {
          usage.used++;
          const cal = await deps.serp!.calendarDays(from, to, 'economy', currency, ctx);
          // Si Google no respondió, calendarDays devuelve lo guardado: no es un dato nuevo.
          if (cal.savedAt.size === 0) {
            let n = 0;
            for (const [d, p] of cal.prices) {
              if (d <= today) continue;
              dir.days[d] = mergeDay(dir.days[d], p, now());
              n++;
            }
            dir.googleAt = now();
            log(`${from}-${to}: calendario de Google con ${n} días`);
          } else {
            log(`${from}-${to}: Google no respondió; se conservan los precios anteriores`);
          }
        } catch (err) {
          log(`${from}-${to}: calendario de Google no disponible (${(err as Error).message})`);
        }
      }

      // Vuelos concretos de la combinación ida + vuelta más barata (así «Ver vuelos»
      // funciona justo en el total que más destaca la web).
      const best = cheapestPair(snap.dirs[`${a}-${b}`], snap.dirs[`${b}-${a}`], today, o.stayMin ?? 1, o.stayMax ?? 14);
      if (best) {
        log(`Combinación más barata: ${a}→${b} ${best.depart} + ${b}→${a} ${best.ret}`);
        for (const [from, to, date, price] of [
          [a, b, best.depart, best.out],
          [b, a, best.ret, best.back],
        ] as const) {
          const dir = snap.dirs[`${from}-${to}`];
          if (legStillGood(dir.legs[date], price, now())) {
            log(`${from}-${to}: vuelos del ${date} ya guardados y coinciden (0 búsquedas)`);
            continue;
          }
          try {
            usage.used++;
            const leg = await deps.serp!.legFlights(from, to, date, 'economy', currency, ctx);
            if (leg.stale || !leg.list.length) throw new Error('Google no devolvió vuelos');
            dir.legs[date] = { at: leg.at, list: slimList(leg.list), url: leg.url, insight: leg.insight ?? null };
            log(`${from}-${to}: ${leg.list.length} vuelos del ${date}`);
          } catch (err) {
            log(`${from}-${to}: vuelos del ${date} no disponibles (${(err as Error).message})`);
          }
        }
      }

      // Relleno: vuelos de los días que aún no los tienen, para saber la aerolínea de cada día.
      const fill = fillBudget(o, usage.used, usedAtStart, left, today);
      if (fill > 0) {
        const queue = fillQueue(snap.dirs[`${a}-${b}`], snap.dirs[`${b}-${a}`], [a, b], today, now());
        let spent = 0;
        let got = 0;
        for (const [from, to, date] of queue) {
          if (spent >= fill) break;
          const dir = snap.dirs[`${from}-${to}`];
          try {
            spent++;
            usage.used++;
            const leg = await deps.serp!.legFlights(from, to, date, 'economy', currency, ctx);
            if (leg.stale || !leg.list.length) throw new Error('Google no devolvió vuelos');
            dir.legs[date] = { at: leg.at, list: slimList(leg.list), url: leg.url, insight: leg.insight ?? null };
            if (dir.miss) delete dir.miss[date];
            got++;
          } catch (err) {
            // Reintentar enseguida no sirve (comprobado): se espera unos días.
            (dir.miss ??= {})[date] = now();
            log(`${from}-${to}: vuelos del ${date} no disponibles (${(err as Error).message})`);
          }
        }
        log(`Relleno de aerolíneas: ${got} días nuevos con ${spent} búsquedas (presupuesto: ${fill}; pendientes: ${queue.length})`);
      }
    }

    if (deps.tp?.isConfigured()) {
      for (const [from, to] of dirs) {
        const dir = (snap.dirs[`${from}-${to}`] ??= emptyDir());
        const pairs: Array<[string, string, number]> = [];
        let m = month;
        for (let i = 0; i < o.tpMonths; i++) {
          const days = daysInMonth(m);
          try {
            const qs = await deps.tp.getDatePairs(
              {
                origin: from,
                destination: to,
                departFrom: days[0] <= today ? addDays(today, 1) : days[0],
                departTo: days[days.length - 1],
                stayMin: 0,
                stayMax: 30,
                currency,
                adults: 1,
                cabin: 'economy',
              },
              ctx,
            );
            for (const q of qs) {
              if (q.pricePerPax.currency === currency && q.departDate > today) pairs.push([q.departDate, q.returnDate, q.pricePerPax.amount]);
            }
          } catch (err) {
            log(`${from}-${to}: Aviasales ${m} no disponible (${(err as Error).message})`);
          }
          m = addDays(`${m}-28`, 7).slice(0, 7);
        }
        // Si Aviasales falla del todo se conserva lo anterior.
        if (pairs.length || !dir.tp.length) {
          dir.tp = dedupePairs(pairs);
          dir.tpAt = now();
        }
        log(`${from}-${to}: Aviasales con ${dir.tp.length} pares de fechas`);
      }
    }
  }
  log(`Búsquedas de SerpApi de la copia este mes: ${usage.used}`);
  return SnapshotSchema.parse(snap);
}

/**
 * Copia anterior podada (sin días pasados ni datos de más de 7 días) y validada.
 * Se usa también al publicar sin actualizar, para que nunca se vuelvan a publicar
 * precios caducados.
 */
export function pruneSnapshot(prev: Snapshot | null, today: string, now: number, base: { currency: string; routes: string[] }): Snapshot {
  const snap: Snapshot = {
    version: 1,
    generatedAt: prev?.generatedAt ?? new Date(now).toISOString(),
    currency: base.currency,
    routes: base.routes,
    dirs: {},
    ...(prev?.serp ? { serp: prev.serp } : {}),
  };
  if (prev && prev.currency === base.currency) {
    for (const [k, d] of Object.entries(prev.dirs)) snap.dirs[k] = pruneDir(d, today, now);
  }
  return snap;
}

function pruneDir(d: SnapshotDir, today: string, now: number): SnapshotDir {
  const out = emptyDir();
  for (const [k, v] of Object.entries(d.days ?? {})) if (k > today && isEntry(v) && now - v[1] < KEEP_MS) out.days[k] = v;
  for (const [k, v] of Object.entries(d.legs ?? {})) if (k > today && now - v.at < LEGS_KEEP_MS && v.list?.length) out.legs[k] = v;
  out.tp = now - (d.tpAt ?? 0) < KEEP_MS ? (d.tp ?? []).filter(([dep]) => dep > today) : [];
  out.tpAt = d.tpAt ?? 0;
  if (d.googleAt != null) out.googleAt = d.googleAt;
  const miss = Object.entries(d.miss ?? {}).filter(([k, at]) => k > today && now - at < KEEP_MS);
  if (miss.length) out.miss = Object.fromEntries(miss);
  return out;
}

/** Combinación ida + vuelta más barata con los precios del calendario. */
export function cheapestPair(out: SnapshotDir | undefined, back: SnapshotDir | undefined, today: string, stayMin: number, stayMax: number) {
  if (!out || !back) return null;
  let best: { depart: string; ret: string; out: number; back: number } | null = null;
  for (const [d, [o]] of Object.entries(out.days)) {
    if (d <= today) continue;
    for (let n = stayMin; n <= stayMax; n++) {
      const r = addDays(d, n);
      const b = back.days[r];
      if (!b) continue;
      if (!best || o + b[0] < best.out + best.back) best = { depart: d, ret: r, out: o, back: b[0] };
    }
  }
  return best;
}

/**
 * Cuántos días se pueden rellenar hoy: el resto del tope mensual repartido entre
 * los días que quedan del mes (incluido hoy), menos lo ya gastado en esta
 * actualización, sin bajar nunca de minQuotaLeft en la cuenta.
 */
export function fillBudget(o: SnapshotOptions, usedNow: number, usedAtStart: number, left: number | null, today: string): number {
  const max = o.fillMaxPerRun ?? 0;
  if (max <= 0 || left == null) return 0;
  const daysLeft = daysInMonth(today.slice(0, 7)).filter((d) => d >= today).length;
  const spentNow = usedNow - usedAtStart;
  const perRun = o.spread === false ? Infinity : Math.floor(Math.max(0, o.monthlyMax - usedAtStart) / Math.max(1, daysLeft));
  const byMonth = Math.min(perRun - spentNow, o.monthlyMax - usedNow);
  const byAccount = left - spentNow - o.minQuotaLeft;
  return Math.max(0, Math.min(max, byMonth, byAccount));
}

/**
 * Días por rellenar, alternando sentidos: primero los que no tienen vuelos (los
 * más próximos antes) y luego los de vuelos más viejos. Solo días con precio en
 * el calendario (los demás no se pueden elegir en la web).
 */
export function fillQueue(out: SnapshotDir | undefined, back: SnapshotDir | undefined, [a, b]: [string, string], today: string, now: number) {
  const pending = (dir: SnapshotDir | undefined, from: string, to: string) => {
    if (!dir) return [];
    const missAt = (d: string) => dir.miss?.[d];
    const days = Object.keys(dir.days).filter((d) => d > today && !(now - (missAt(d) ?? -Infinity) < MISS_WAIT_MS));
    // Primero los que nunca fallaron; los que fallaron hace días, después.
    const missing = days.filter((d) => !dir.legs[d]).sort((x, y) => Number(missAt(x) != null) - Number(missAt(y) != null) || x.localeCompare(y));
    const old = days
      .filter((d) => dir.legs[d] && now - dir.legs[d].at > FILL_REFRESH_MS)
      .sort((x, y) => dir.legs[x].at - dir.legs[y].at || x.localeCompare(y));
    return [...missing, ...old].map((d) => [from, to, d] as const);
  };
  const qa = pending(out, a, b);
  const qb = pending(back, b, a);
  const queue: Array<readonly [string, string, string]> = [];
  for (let i = 0; i < Math.max(qa.length, qb.length); i++) {
    if (qa[i]) queue.push(qa[i]);
    if (qb[i]) queue.push(qb[i]);
  }
  return queue;
}

/** ¿Los vuelos guardados de ese día son recientes y su precio coincide con el del calendario? */
function legStillGood(leg: SnapshotLeg | undefined, calendarPrice: number, now: number) {
  const first = leg?.list[0];
  return Boolean(first && now - leg!.at < LEG_MAX_AGE_MS && Math.round(first.price) === Math.round(calendarPrice));
}

/** Solo los campos de cada vuelo que usa la web (el resto de la respuesta de Google no se publica). */
function slimList(list: SerpItinerary[]): SnapshotLeg['list'] {
  return list
    .filter((it) => typeof it.price === 'number' && it.flights?.length)
    .sort((x, y) => x.price! - y.price!)
    .slice(0, LIST_MAX)
    .map((it) => ({
      price: it.price!,
      ...(it.total_duration != null ? { total_duration: it.total_duration } : {}),
      ...(it.extensions?.length ? { extensions: it.extensions } : {}),
      flights: it.flights.map((f) => ({
        departure_airport: { id: f.departure_airport.id, time: f.departure_airport.time },
        arrival_airport: { id: f.arrival_airport.id, time: f.arrival_airport.time },
        ...(f.duration != null ? { duration: f.duration } : {}),
        ...(f.airline ? { airline: f.airline } : {}),
        ...(f.flight_number ? { flight_number: f.flight_number } : {}),
      })),
    }));
}

function dedupePairs(pairs: Array<[string, string, number]>) {
  const best = new Map<string, [string, string, number]>();
  for (const p of pairs) {
    const k = `${p[0]}|${p[1]}`;
    const cur = best.get(k);
    if (!cur || p[2] < cur[2]) best.set(k, p);
  }
  return [...best.values()].sort((x, y) => (x[0] + x[1]).localeCompare(y[0] + y[1]));
}
