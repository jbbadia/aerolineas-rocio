import { CalendarQuery, OffersQuery, ReturnsQuery, todayISO, type ProvidersResponse } from '@rocio/shared';
import type { z } from 'zod';
import type { AppConfig } from '../../../server/src/config.ts';
import { searchAirports } from '../../../server/src/data/airports.ts';
import { ProviderRegistry } from '../../../server/src/providers/registry.ts';
import type { Snapshot } from '../../../server/src/snapshot/format.ts';
import { SearchService } from '../../../server/src/services/search.ts';
import { SnapshotProvider } from './snapshotProvider.ts';

/**
 * "Servidor" de la web pública (GitHub Pages): responde a las mismas rutas que
 * el backend, pero dentro del navegador y con la copia diaria de precios. Usa
 * el MISMO SearchService que el servidor real, así que calendario, vueltas y
 * totales se calculan igual.
 */
const TZ = 'Europe/Madrid';

const cfg = {
  timeZone: TZ,
  demoMode: 'off',
  providerTimeoutMs: 15_000,
  ttl: { calendarMs: 60 * 60_000, offersMs: 60 * 60_000, emptyMs: 60 * 60_000 },
} as unknown as AppConfig;

let ready: Promise<{ svc: SearchService; registry: ProviderRegistry; snap: Snapshot | null }> | null = null;

function load() {
  ready ??= (async () => {
    let snap: Snapshot | null = null;
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}data/snapshot.json`, { cache: 'no-cache' });
      if (res.ok) snap = (await res.json()) as Snapshot;
    } catch {
      snap = null;
    }
    const registry = new ProviderRegistry([new SnapshotProvider(snap)], 'off');
    return { svc: new SearchService(registry, cfg), registry, snap };
  })();
  return ready;
}

export class StaticRequestError extends Error {
  readonly status = 400;
}

function parse<S extends z.ZodType>(schema: S, params: Record<string, string | number | undefined>): z.infer<S> {
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') clean[k] = String(v);
  const r = schema.safeParse(clean);
  if (!r.success) throw new StaticRequestError('Parámetros no válidos');
  return r.data;
}

export async function staticGet(path: string, params: Record<string, string | number | undefined>): Promise<unknown> {
  const { svc, registry, snap } = await load();
  switch (path) {
    case '/providers':
      return {
        providers: registry.info(),
        demoMode: false,
        today: todayISO(new Date(), TZ),
        snapshotAt: snap?.generatedAt ?? null,
        snapshotRoutes: snap?.routes ?? [],
      } satisfies ProvidersResponse;
    case '/airports':
      return { airports: searchAirports(String(params.q ?? '')) };
    case '/calendar':
      return webWarnings(await svc.calendar(parse(CalendarQuery, params)));
    case '/returns':
      return webWarnings(await svc.returns(parse(ReturnsQuery, params)));
    case '/offers/cost':
      return { cost: 0 };
    case '/offers':
      return webWarnings(await svc.offers(parse(OffersQuery, params)));
    default:
      throw new StaticRequestError('Ruta no disponible en la versión web');
  }
}

/**
 * En la web todos los precios vienen de la copia diaria (ya lo explica el aviso superior
 * y cada precio lleva «≈»): el aviso del servidor de «Google Flights no responde» no aplica.
 */
function webWarnings<T extends { warnings: string[] }>(res: T): T {
  res.warnings = res.warnings.filter((w) => !w.startsWith('Google Flights no responde ahora'));
  return res;
}
