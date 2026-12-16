import { isEntry, mergeDay } from '../lib/priceHistory.ts';
import { addDays, daysInMonth, todayISO } from '@rocio/shared';
import type { SerpApiProvider } from '../providers/serpapi.ts';
import type { TravelpayoutsProvider } from '../providers/travelpayouts.ts';
import { emptyDir, type Snapshot, type SnapshotDir } from './format.ts';

export interface SnapshotOptions {
  routes: string[];
  currency?: string;
  timeZone?: string;
  /** Vuelos concretos que se buscan por sentido en cada actualización (los días más baratos). */
  legsPerDir: number;
  /** Si al cupo mensual le quedan menos búsquedas que esto, no se usa SerpApi (se protege el uso en el PC). */
  minQuotaLeft: number;
  /** Meses que se piden a Aviasales (gratis, sin cupo). */
  tpMonths: number;
  log?: (msg: string) => void;
  now?: () => number;
}

export interface SnapshotDeps {
  serp: SerpApiProvider | null;
  tp: TravelpayoutsProvider | null;
}

/** Un vuelo concreto se vuelve a buscar si tiene más de esto. */
const LEG_MAX_AGE_MS = 20 * 3_600_000;
/** Vuelos y precios guardados más antiguos que esto se descartan. */
const KEEP_MS = 7 * 86_400_000;

/**
 * Actualiza la copia diaria. Gasto de cupo de SerpApi por ruta y actualización:
 * 2 (calendario, uno por sentido) + legsPerDir × 2 (vuelos). Aviasales es gratis.
 */
export async function refreshSnapshot(prev: Snapshot | null, deps: SnapshotDeps, o: SnapshotOptions): Promise<Snapshot> {
  const now = o.now ?? Date.now;
  const log = o.log ?? (() => {});
  const currency = o.currency ?? 'EUR';
  const today = todayISO(new Date(now()), o.timeZone ?? 'Europe/Madrid');
  const ctx = { signal: AbortSignal.timeout(10 * 60_000) };

  const snap: Snapshot = {
    version: 1,
    generatedAt: new Date(now()).toISOString(),
    currency,
    routes: o.routes,
    dirs: {},
  };
  // Se parte de la copia anterior: lo que no se pueda actualizar hoy se conserva (con su fecha).
  for (const [k, d] of Object.entries(prev?.version === 1 ? prev.dirs : {})) snap.dirs[k] = prune(d, today, now());

  let useSerp = Boolean(deps.serp?.isConfigured());
  if (useSerp) {
    const left = await deps.serp!.refreshQuota();
    log(`SerpApi: quedan ${left ?? '?'} búsquedas este mes`);
    if (left !== null && left < o.minQuotaLeft) {
      log(`Menos de ${o.minQuotaLeft}: hoy no se usa SerpApi (se conserva la copia anterior).`);
      useSerp = false;
    }
  }

  for (const route of o.routes) {
    const [a, b] = route.split('-');
    for (const [from, to] of [
      [a, b],
      [b, a],
    ]) {
      const key = `${from}-${to}`;
      const dir = (snap.dirs[key] ??= emptyDir());

      if (useSerp) {
        try {
          const cal = await deps.serp!.calendarDays(from, to, 'economy', currency, ctx);
          let n = 0;
          for (const [d, p] of cal.prices) {
            if (d <= today) continue;
            dir.days[d] = mergeDay(dir.days[d], p, cal.savedAt.get(d) ?? now());
            n++;
          }
          log(`${key}: calendario de Google con ${n} días${cal.savedAt.size ? ' (guardado: Google no respondió)' : ''}`);
        } catch (err) {
          log(`${key}: calendario de Google no disponible (${(err as Error).message})`);
        }

        // Vuelos concretos de los días más baratos que no tengan ya vuelos recientes.
        const cheapest = Object.entries(dir.days)
          .filter(([d]) => d > today)
          .sort((x, y) => x[1][0] - y[1][0])
          .map(([d]) => d)
          .filter((d) => !(dir.legs[d] && now() - dir.legs[d].at < LEG_MAX_AGE_MS))
          .slice(0, o.legsPerDir);
        for (const d of cheapest) {
          try {
            const leg = await deps.serp!.legFlights(from, to, d, 'economy', currency, ctx);
            dir.legs[d] = { at: leg.at, list: leg.list, url: leg.url, insight: leg.insight ?? null };
            if (leg.list.length) dir.days[d] = mergeDay(dir.days[d], leg.list[0].price!, leg.at);
            log(`${key}: ${leg.list.length} vuelos del ${d}`);
          } catch (err) {
            log(`${key}: vuelos del ${d} no disponibles (${(err as Error).message})`);
          }
        }
      }

      if (deps.tp?.isConfigured()) {
        const pairs: Array<[string, string, number]> = [];
        let month = today.slice(0, 7);
        for (let i = 0; i < o.tpMonths; i++) {
          const days = daysInMonth(month);
          try {
            const qs = await deps.tp.getDatePairs(
              {
                origin: from,
                destination: to,
                departFrom: days[0] < today ? addDays(today, 1) : days[0],
                departTo: days[days.length - 1],
                stayMin: 0,
                stayMax: 30,
                currency,
                adults: 1,
                cabin: 'economy',
              },
              ctx,
            );
            for (const q of qs) if (q.pricePerPax.currency === currency) pairs.push([q.departDate, q.returnDate, q.pricePerPax.amount]);
          } catch (err) {
            log(`${key}: Aviasales ${month} no disponible (${(err as Error).message})`);
          }
          month = addDays(`${month}-28`, 7).slice(0, 7);
        }
        // Si Aviasales falla del todo se conserva lo anterior.
        if (pairs.length || !dir.tp.length) {
          dir.tp = dedupePairs(pairs);
          dir.tpAt = now();
        }
        log(`${key}: Aviasales con ${dir.tp.length} pares de fechas`);
      }
    }
  }
  return snap;
}

function prune(d: SnapshotDir, today: string, now: number): SnapshotDir {
  const out = emptyDir();
  for (const [k, v] of Object.entries(d.days ?? {})) if (k > today && isEntry(v) && now - v[1] < KEEP_MS) out.days[k] = v;
  for (const [k, v] of Object.entries(d.legs ?? {})) if (k > today && now - v.at < KEEP_MS && v.list?.length) out.legs[k] = v;
  out.tp = (d.tp ?? []).filter(([dep]) => dep > today);
  out.tpAt = d.tpAt ?? 0;
  return out;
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
