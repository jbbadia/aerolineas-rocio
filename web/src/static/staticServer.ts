import { CalendarQuery, OffersQuery, ReturnsQuery, todayISO, type ProvidersResponse } from '@rocio/shared';
import { parseSnapshot, snapshotPricesAt, type Snapshot } from '@rocio/shared/snapshot';
import type { z } from 'zod';
import type { AppConfig } from '../../../server/src/config.ts';
import { searchAirports } from '../../../server/src/data/airports.ts';
import { ProviderRegistry } from '../../../server/src/providers/registry.ts';
import { SearchService } from '../../../server/src/services/search.ts';
import { formatWhen, MAX_PRICE_AGE_MS, SnapshotProvider } from './snapshotProvider.ts';

/**
 * "Servidor" de la web pública (GitHub Pages): responde a las mismas rutas que
 * el backend, pero dentro del navegador y con la copia diaria de precios. Usa
 * el MISMO SearchService que el servidor real, así que calendario, vueltas y
 * totales se calculan igual.
 */
const TZ = 'Europe/Madrid';
/** A partir de aquí se avisa de que los precios no son de hoy. */
export const OLD_PRICES_MS = 36 * 3_600_000;
/** Se vuelve a descargar la copia si la página lleva abierta más de esto (p. ej. app instalada). */
const RELOAD_AFTER_MS = 30 * 60_000;

const cfg = {
  timeZone: TZ,
  demoMode: 'off',
  providerTimeoutMs: 15_000,
  ttl: { calendarMs: 60 * 60_000, offersMs: 60 * 60_000, emptyMs: 60 * 60_000 },
} as unknown as AppConfig;

interface Loaded {
  svc: SearchService;
  registry: ProviderRegistry;
  snap: Snapshot | null;
  state: NonNullable<ProvidersResponse['snapshotState']>;
  pricesAt: number | null;
  loadedAt: number;
}

let ready: Promise<Loaded> | null = null;
let loadedAt = 0;

/** Opciones para pruebas. */
let fetchImpl: typeof fetch = (...a) => fetch(...a);
let nowImpl = () => Date.now();
export function __setStaticTestHooks(h: { fetch?: typeof fetch; now?: () => number }) {
  if (h.fetch) fetchImpl = h.fetch;
  if (h.now) nowImpl = h.now;
  ready = null;
}

async function download(): Promise<{ snap: Snapshot | null; state: Loaded['state'] }> {
  const res = await fetchImpl(`${import.meta.env.BASE_URL}data/snapshot.json`, { cache: 'no-cache' });
  if (res.status === 404) return { snap: null, state: 'missing' };
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const snap = parseSnapshot(await res.json());
  // Una copia mal formada no se usa (no se enseñan datos que no se entienden), pero la web sigue funcionando.
  return snap ? { snap, state: 'fresh' } : { snap: null, state: 'error' };
}

function load(): Promise<Loaded> {
  if (ready && nowImpl() - loadedAt > RELOAD_AFTER_MS) ready = null;
  if (!ready) {
    loadedAt = nowImpl();
    const p = (async (): Promise<Loaded> => {
      let snap: Snapshot | null = null;
      let state: Loaded['state'];
      try {
        ({ snap, state } = await download());
      } catch {
        // Fallo de red: no se guarda el fallo (la próxima petición lo reintenta).
        ready = null;
        throw new StaticServerError('No se pudo descargar la copia de precios. Comprueba la conexión y vuelve a intentarlo.', 503);
      }
      const pricesAt = snap ? snapshotPricesAt(snap) : null;
      if (snap) {
        const age = pricesAt == null ? Infinity : nowImpl() - pricesAt;
        state = age > MAX_PRICE_AGE_MS ? 'expired' : age > OLD_PRICES_MS ? 'old' : 'fresh';
      }
      const registry = new ProviderRegistry([new SnapshotProvider(snap, { now: nowImpl })], 'off');
      return { svc: new SearchService(registry, cfg, { today: () => todayISO(new Date(nowImpl()), TZ) }), registry, snap, state, pricesAt, loadedAt };
    })();
    ready = p;
  }
  return ready;
}

// Al volver a la pestaña (o abrir la app instalada) se comprueba si hay una copia nueva.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && nowImpl() - loadedAt > RELOAD_AFTER_MS) ready = null;
  });
}

export class StaticServerError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function parse<S extends z.ZodType>(schema: S, params: Record<string, string | number | undefined>): z.infer<S> {
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') clean[k] = String(v);
  const r = schema.safeParse(clean);
  if (!r.success) throw new StaticServerError('Parámetros no válidos');
  return r.data;
}

export async function staticGet(path: string, params: Record<string, string | number | undefined>): Promise<unknown> {
  const l = await load();
  const { svc, registry, snap } = l;
  switch (path) {
    case '/providers':
      return {
        providers: registry.info(),
        demoMode: false,
        today: todayISO(new Date(nowImpl()), TZ),
        snapshotAt: l.pricesAt != null ? new Date(l.pricesAt).toISOString() : null,
        snapshotState: l.state,
        snapshotRoutes: snap?.routes ?? [],
      } satisfies ProvidersResponse;
    case '/airports':
      return { airports: searchAirports(String(params.q ?? '')) };
    case '/calendar': {
      const q = parse(CalendarQuery, params);
      return webWarnings(await svc.calendar(q), l, q);
    }
    case '/returns': {
      const q = parse(ReturnsQuery, params);
      return webWarnings(await svc.returns(q), l, q);
    }
    case '/offers/cost':
      return { cost: 0 };
    case '/offers': {
      const q = parse(OffersQuery, params);
      return webWarnings(await svc.offers(q), l, q);
    }
    default:
      throw new StaticServerError('Ruta no disponible en la web');
  }
}

/**
 * Avisos propios de la web: los del servidor sobre «Google no responde» no aplican
 * (aquí todo es de la copia diaria), pero sí hay que decir de cuándo son los
 * precios, y por qué falta algo cuando no está en la copia (otra ruta, otra
 * clase, meses sin datos) en vez de dar a entender que no hay vuelos.
 */
function webWarnings<T extends { warnings: string[] }>(
  res: T,
  l: Loaded,
  q: { origin: string; destination: string; cabin: string; month?: string; departDate?: string },
): T {
  const out = res.warnings.filter((w) => !w.startsWith('Google Flights no responde ahora') && !w.startsWith('Las fuentes no tienen precios'));
  const ext = 'Para buscarlos, usa los botones de Google Flights, Ryanair o Skyscanner.';
  if (!l.snap) {
    out.push(
      l.state === 'error'
        ? `La copia de precios de hoy no se ha podido leer, así que no se muestran precios. ${ext}`
        : `Todavía no hay copia de precios. ${ext}`,
    );
    res.warnings = out;
    return res;
  }
  if (l.state === 'expired') {
    out.push(`Los últimos precios guardados son del ${formatWhen(l.pricesAt ?? 0)}: demasiado antiguos, así que no se muestran. ${ext}`);
  } else if (l.state === 'old') {
    out.push(`Ojo: estos precios son del ${formatWhen(l.pricesAt ?? 0)} (la actualización diaria no ha traído precios nuevos). Pueden haber cambiado.`);
  }
  const route = `${q.origin}-${q.destination}`;
  const back = `${q.destination}-${q.origin}`;
  if (!l.snap.routes.includes(route) && !l.snap.routes.includes(back)) {
    const routes = l.snap.routes.map((r) => r.replace('-', ' ⇄ ')).join(', ');
    out.push(`La web solo guarda precios de ${routes}. Para ${q.origin} → ${q.destination}, ${ext.charAt(0).toLowerCase()}${ext.slice(1)}`);
  } else if (q.cabin !== 'economy') {
    out.push(`La web solo guarda precios de clase turista. ${ext}`);
  } else {
    const last = lastDay(l.snap, route);
    const asked = q.month ?? q.departDate?.slice(0, 7);
    if (last && asked && asked > last.slice(0, 7)) {
      out.push(`La copia de la web solo llega hasta el ${dayLong(last)} (Google da unos 2 meses). ${ext}`);
    }
  }
  res.warnings = [...new Set(out)];
  return res;
}

function lastDay(s: Snapshot, dir: string): string | null {
  const days = Object.keys(s.dirs[dir]?.days ?? {}).sort();
  return days.at(-1) ?? null;
}

function dayLong(iso: string) {
  return new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', day: 'numeric', month: 'long' }).format(new Date(`${iso}T00:00:00Z`));
}
