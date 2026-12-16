import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { CalendarQuery, OffersQuery, ReturnsQuery, type ProvidersResponse } from '@rocio/shared';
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
    }));

    api.get('/airports', async (req) => {
      const { q } = parse(z.object({ q: z.string().max(40).default('') }), req.query);
      return { airports: searchAirports(q) };
    });

    api.get('/calendar', async (req) => service.calendar(parse(CalendarQuery, req.query)));
    api.get('/returns', async (req) => service.returns(parse(ReturnsQuery, req.query)));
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
