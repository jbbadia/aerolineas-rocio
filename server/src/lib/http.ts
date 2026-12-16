import { ProviderError } from '../providers/types.ts';

export interface FetchJsonOptions {
  provider: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Reintentos ante 429/5xx/errores de red (con backoff exponencial). */
  retries?: number;
}

/**
 * fetch con timeout, reintentos limitados y errores normalizados.
 * Nunca incluye la URL completa en los mensajes de error porque algunas APIs
 * llevan la clave en la query string (p.ej. SerpApi).
 */
export async function fetchJson<T>(url: string, opts: FetchJsonOptions): Promise<T> {
  const { provider, method = 'GET', headers = {}, body, timeoutMs = 12_000, signal, retries = 1 } = opts;
  let attempt = 0;
  for (;;) {
    if (signal?.aborted) throw new ProviderError(provider, 'Tiempo de espera agotado o búsqueda cancelada');
    const timeout = AbortSignal.timeout(timeoutMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      const res = await fetch(url, {
        method,
        headers: {
          Accept: 'application/json',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: combined,
      });
      if (res.ok) return (await res.json()) as T;

      const retryable = res.status === 429 || res.status >= 500;
      const text = await res.text().catch(() => '');
      if (retryable && attempt < retries) {
        attempt++;
        await sleep(backoff(attempt, res.headers.get('retry-after')), signal);
        continue;
      }
      throw new ProviderError(provider, describeStatus(res.status, text), { status: res.status, retryable });
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      if (signal?.aborted) throw new ProviderError(provider, 'Búsqueda cancelada');
      const isTimeout = timeout.aborted;
      if (attempt < retries) {
        attempt++;
        await sleep(backoff(attempt, null), signal);
        continue;
      }
      throw new ProviderError(provider, isTimeout ? `Tiempo de espera agotado (${timeoutMs} ms)` : 'Error de red', {
        retryable: true,
      });
    }
  }
}

function describeStatus(status: number, body: string): string {
  const snippet = body.replace(/\s+/g, ' ').slice(0, 160);
  if (status === 401 || status === 403) return `Credenciales rechazadas (HTTP ${status})`;
  if (status === 429) return 'Límite de peticiones del proveedor alcanzado (HTTP 429)';
  return `HTTP ${status}${snippet ? `: ${snippet}` : ''}`;
}

function backoff(attempt: number, retryAfter: string | null): number {
  const ra = retryAfter ? Number(retryAfter) : NaN;
  if (Number.isFinite(ra) && ra > 0) return Math.min(ra * 1000, 5000);
  return Math.min(400 * 2 ** (attempt - 1), 3000);
}

/** Espera; si se aborta termina antes (sin rechazar) y el bucle lo convierte en ProviderError. */
function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        resolve();
      },
      { once: true },
    );
  });
}
