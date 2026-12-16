/**
 * Caché en memoria con TTL, límite de entradas (LRU) y deduplicación de
 * peticiones en curso: si dos usuarios piden lo mismo a la vez, solo se
 * consulta al proveedor una vez.
 *
 * Para escalar horizontalmente se puede sustituir por Redis implementando la
 * misma interfaz `get/set/wrap`.
 */
export interface CacheStats {
  size: number;
  hits: number;
  misses: number;
}

export class TTLCache<V> {
  private store = new Map<string, { value: V; expires: number }>();
  private inflight = new Map<string, Promise<V>>();
  private hits = 0;
  private misses = 0;
  private readonly maxEntries: number;
  private readonly now: () => number;

  constructor(maxEntries = 2000, now: () => number = Date.now) {
    this.maxEntries = maxEntries;
    this.now = now;
  }

  get(key: string): V | undefined {
    const e = this.store.get(key);
    if (!e) return undefined;
    if (e.expires <= this.now()) {
      this.store.delete(key);
      return undefined;
    }
    // LRU: re-insertar para marcar como reciente
    this.store.delete(key);
    this.store.set(key, e);
    return e.value;
  }

  set(key: string, value: V, ttlMs: number): void {
    if (ttlMs <= 0) return;
    this.store.delete(key);
    this.store.set(key, { value, expires: this.now() + ttlMs });
    while (this.store.size > this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest === undefined) break;
      this.store.delete(oldest);
    }
  }

  /**
   * Devuelve el valor cacheado o ejecuta `fn`. `ttlFor` permite decidir el TTL
   * según el resultado (p.ej. no cachear resultados vacíos tanto tiempo).
   */
  async wrap(
    key: string,
    ttlMs: number | ((v: V) => number),
    fn: () => Promise<V>,
  ): Promise<{ value: V; fromCache: boolean }> {
    const cached = this.get(key);
    if (cached !== undefined) {
      this.hits++;
      return { value: cached, fromCache: true };
    }
    const pending = this.inflight.get(key);
    if (pending) {
      this.hits++;
      return { value: await pending, fromCache: true };
    }
    this.misses++;
    const p = fn();
    this.inflight.set(key, p);
    try {
      const value = await p;
      this.set(key, value, typeof ttlMs === 'function' ? ttlMs(value) : ttlMs);
      return { value, fromCache: false };
    } finally {
      this.inflight.delete(key);
    }
  }

  stats(): CacheStats {
    return { size: this.store.size, hits: this.hits, misses: this.misses };
  }

  clear() {
    this.store.clear();
  }
}
