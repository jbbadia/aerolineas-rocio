/**
 * Configuración leída SOLO en el servidor desde variables de entorno.
 * Las claves de API nunca se envían al navegador: el frontend solo recibe
 * booleanos "configurado sí/no" mediante /api/providers.
 */
export interface AppConfig {
  port: number;
  host: string;
  nodeEnv: string;
  corsOrigin: string | null;
  rateLimitPerMinute: number;
  /** Límite específico de /api/offers (búsquedas en vivo, que gastan cuota). */
  offersRateLimitPerMinute: number;
  /** false | true | número de saltos | lista de IPs del proxy. */
  trustProxy: boolean | number | string;
  /** Zona horaria para calcular "hoy" (no depende de la zona del servidor). */
  timeZone: string;
  /** 'auto' = DEMO solo si no hay ningún proveedor real configurado. */
  demoMode: 'auto' | 'on' | 'off';
  travelpayouts: { token: string | null; marker: string | null; market: string };
  serpapi: { key: string | null; maxPerLeg: number; hl: string; gl: string; dailyBudget: number | null };
  duffel: { token: string | null; enabled: boolean };
  ttl: { calendarMs: number; offersMs: number; emptyMs: number };
  providerTimeoutMs: number;
  /** Nombres de host extra desde los que se puede usar la app (p. ej. el de Tailscale). */
  allowedHosts: string[];
}

function str(name: string): string | null {
  const v = process.env[name]?.trim();
  return v ? v : null;
}

function int(name: string, def: number, min: number, max: number): number {
  const raw = str(name);
  const n = raw == null ? def : Number(raw);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function loadConfig(): AppConfig {
  const demo = (str('DEMO_MODE') ?? 'auto').toLowerCase();
  return {
    port: int('PORT', 8787, 1, 65535),
    host: str('HOST') ?? '127.0.0.1',
    nodeEnv: str('NODE_ENV') ?? 'development',
    corsOrigin: str('CORS_ORIGIN'),
    rateLimitPerMinute: int('RATE_LIMIT_PER_MINUTE', 60, 5, 10_000),
    offersRateLimitPerMinute: int('OFFERS_RATE_LIMIT_PER_MINUTE', 10, 1, 1_000),
    trustProxy: parseTrustProxy(str('TRUST_PROXY')),
    timeZone: str('APP_TIMEZONE') ?? 'Europe/Madrid',
    demoMode: demo === 'true' || demo === 'on' ? 'on' : demo === 'false' || demo === 'off' ? 'off' : 'auto',
    travelpayouts: {
      token: str('TRAVELPAYOUTS_TOKEN'),
      marker: str('TRAVELPAYOUTS_MARKER'),
      market: str('TRAVELPAYOUTS_MARKET') ?? 'es',
    },
    serpapi: {
      key: str('SERPAPI_KEY'),
      // Vuelos de cada sentido que se combinan entre sí (no gasta más búsquedas).
      maxPerLeg: int('SERPAPI_MAX_PER_LEG', 8, 1, 30),
      hl: str('SERPAPI_HL') ?? 'es',
      gl: str('SERPAPI_GL') ?? 'es',
      // Búsquedas máximas por día (calendario de un mes = 2, "Ver vuelos" = 2). Protege la cuota mensual.
      // Por defecto ajustado al plan GRATUITO (250/mes ≈ 8/día).
      // SIN límite diario por defecto: el único tope es el cupo mensual real de SerpApi.
      // Opcional: SERPAPI_DAILY_BUDGET=12 para repartir el cupo del mes.
      dailyBudget: str('SERPAPI_DAILY_BUDGET') ? int('SERPAPI_DAILY_BUDGET', 0, 1, 100_000) || null : null,
    },
    duffel: {
      token: str('DUFFEL_TOKEN'),
      enabled: (str('DUFFEL_ENABLED') ?? 'false').toLowerCase() === 'true',
    },
    ttl: {
      calendarMs: int('CACHE_TTL_CALENDAR_MIN', 720, 0, 24 * 60) * 60_000,
      offersMs: int('CACHE_TTL_OFFERS_MIN', 30, 0, 24 * 60) * 60_000,
      emptyMs: 5 * 60_000,
    },
    providerTimeoutMs: int('PROVIDER_TIMEOUT_MS', 15_000, 1_000, 60_000),
    allowedHosts: (str('ALLOWED_HOSTS') ?? '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  };
}

/**
 * TRUST_PROXY: solo activarlo si hay un proxy inverso delante; si no, un
 * cliente podría falsificar X-Forwarded-For y saltarse el límite de peticiones.
 */
function parseTrustProxy(v: string | null): boolean | number | string {
  if (!v || v === 'false') return false;
  if (v === 'true') return true;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : v;
}