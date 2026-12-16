import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { CalendarQuery, OffersQuery, ReturnsQuery, todayISO, type ProvidersResponse } from '@rocio/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from './config.ts';
import { searchAirports } from './data/airports.ts';
import { buildRegistry, type ProviderRegistry } from './providers/registry.ts';
import { SearchService } from './services/search.ts';

export interface BuildOptions {
  registry?: ProviderRegistry;
  service?: SearchService;
  logger?: boolean;
  serveWeb?: boolean;
}

class ValidationError extends Error {
  readonly details: unknown;
  constructor(details: unknown) {
    super('Parámetros no válidos');
    this.details = details;
  }
}

/** Nombre de host sin puerto, en minúsculas ("[::1]:8787" → "[::1]"). */
function hostName(v: string | undefined): string | null {
  if (!v) return null;
  const h = v.trim().toLowerCase();
  if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1) || null;
  return h.split(':')[0] || null;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function hostAllowed(name: string | null, cfg: AppConfig): boolean {
  if (!name) return false;
  if (LOCAL_HOSTS.has(name) || cfg.allowedHosts.includes(name)) return true;
  // Tailscale (red privada): https://<equipo>.<red>.ts.net
  if (name.endsWith('.ts.net')) return true;
  return cfg.host !== '0.0.0.0' && cfg.host !== '::' && name === cfg.host.toLowerCase();
}

/** Motivo para rechazar una petición que no viene de la propia app (o null si es válida). */
export function rejectForeign(headers: Record<string, string | string[] | undefined>, cfg: AppConfig): string | null {
  const one = (k: string) => (Array.isArray(headers[k]) ? headers[k]![0] : (headers[k] as string | undefined));
  if (!hostAllowed(hostName(one('host')), cfg)) return 'Host no permitido';
  if (one('sec-fetch-site') === 'cross-site') return 'Petición desde otra web no permitida';
  const origin = one('origin');
  if (origin) {
    if (cfg.corsOrigin && origin === cfg.corsOrigin) return null;
    let name: string | null = null;
    try {
      name = new URL(origin).host;
    } catch {
      return 'Origen no permitido';
    }
    if (!hostAllowed(hostName(name), cfg)) return 'Origen no permitido';
  }
  return null;
}

function parse<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const r = schema.safeParse(input);
  if (!r.success) {
    throw new ValidationError(r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
  }
  return r.data;
}

export async function buildApp(cfg: AppConfig, opts: BuildOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger ?? false,
    // Solo con TRUST_PROXY explícito: si no hay proxy, X-Forwarded-For sería falsificable.
    // (Fastify acepta en ejecución un número de saltos; sus tipos solo declaran boolean/string.)
    trustProxy: cfg.trustProxy as boolean | string,
  });
  const registry = opts.registry ?? buildRegistry(cfg);
  const service = opts.service ?? new SearchService(registry, cfg);

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
      },
    },
  });

  if (cfg.corsOrigin) {
    app.addHook('onRequest', async (req, reply) => {
      reply.header('Access-Control-Allow-Origin', cfg.corsOrigin!);
      reply.header('Vary', 'Origin');
      if (req.method === 'OPTIONS') reply.code(204).send();
    });
  }

  // El gestor de errores debe definirse ANTES de registrar las rutas para que lo hereden.
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ValidationError) {
      return reply.code(400).send({ error: err.message, details: err.details });
    }
    const e = err as { statusCode?: number; message?: string; error?: string };
    const status = e.statusCode;
    if (status === 429) return reply.code(429).send({ error: e.error ?? e.message ?? 'Demasiadas peticiones' });
    req.log.error(err);
    return reply.code(status && status >= 400 && status < 500 ? status : 500).send({
      error: status && status < 500 ? e.message : 'Error interno del servidor',
    });
  });

  await app.register(async (api) => {
    // Solo la propia app puede usar la API: una web cualquiera abierta en el navegador
    // no puede lanzar búsquedas (gastaría el cupo) ni colarse con DNS rebinding.
    api.addHook('onRequest', async (req, reply) => {
      const why = rejectForeign(req.headers, cfg);
      if (why) return reply.code(403).send({ error: why });
    });

    await api.register(rateLimit, {
      max: cfg.rateLimitPerMinute,
      timeWindow: '1 minute',
      errorResponseBuilder: (_req, ctx) => ({
        statusCode: 429,
        error: `Demasiadas búsquedas. Espera ${Math.ceil(ctx.ttl / 1000)} s e inténtalo de nuevo.`,
      }),
    });

    api.get('/health', async () => ({ ok: true, cache: service.cacheStats() }));

    api.get('/providers', async (): Promise<ProvidersResponse> => ({
      providers: registry.info(),
      demoMode: registry.demoActive,
      today: todayISO(new Date(), cfg.timeZone),
    }));

    api.get('/airports', async (req) => {
      const { q } = parse(z.object({ q: z.string().max(40).default('') }), req.query);
      return { airports: searchAirports(q) };
    });

    api.get('/calendar', async (req) => service.calendar(parse(CalendarQuery, req.query)));
    api.get('/returns', async (req) => service.returns(parse(ReturnsQuery, req.query)));
    // Cuántas búsquedas gastaría "Ver vuelos" (no gasta ninguna).
    api.get('/offers/cost', async (req) => service.offersCost(parse(OffersQuery, req.query)));
    // Las búsquedas en vivo gastan cuota de pago: límite más estricto por IP.
    api.get(
      '/offers',
      { config: { rateLimit: { max: cfg.offersRateLimitPerMinute, timeWindow: '1 minute' } } },
      async (req) => service.offers(parse(OffersQuery, req.query)),
    );
  }, { prefix: '/api' });

  // En producción el backend sirve el frontend compilado (web/dist).
  const webDist = resolve(dirname(fileURLToPath(import.meta.url)), '../../web/dist');
  if ((opts.serveWeb ?? true) && existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api')) return reply.code(404).send({ error: 'No encontrado' });
      return reply.sendFile('index.html');
    });
  } else {
    app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: 'No encontrado' }));
  }

  return app;
}
