import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

interface Entry {
  /** Momento en que se guardó (ms). */
  at: number;
  value: unknown;
}

/**
 * Almacén clave → valor persistido en un fichero JSON.
 *
 * Sirve para guardar los últimos precios obtenidos de las fuentes que gastan
 * cuota (SerpApi): si mañana se agota el cupo, la app puede seguir mostrando
 * los últimos precios conocidos (marcados como guardados y con su fecha) y un
 * reinicio del servidor no obliga a gastar búsquedas otra vez.
 *
 * Sin `file` funciona solo en memoria (tests).
 */
export class JsonStore {
  private readonly file: string | null;
  private readonly maxEntries: number;
  private data = new Map<string, Entry>();
  private timer: NodeJS.Timeout | null = null;

  constructor(file: string | null, maxEntries = 2000) {
    this.file = file;
    this.maxEntries = maxEntries;
    if (file && existsSync(file)) {
      try {
        const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Entry>;
        for (const [k, v] of Object.entries(raw)) {
          if (v && typeof v.at === 'number') this.data.set(k, v);
        }
      } catch {
        // Fichero corrupto: se empieza de cero (solo es una caché).
        this.data.clear();
      }
    }
  }

  get<T>(key: string): { at: number; value: T } | null {
    const e = this.data.get(key);
    return e ? { at: e.at, value: e.value as T } : null;
  }

  /** Guarda un valor. `now: true` lo escribe en disco al momento (p. ej. el contador de cupo). */
  set(key: string, value: unknown, at = Date.now(), opts: { now?: boolean } = {}) {
    this.data.delete(key);
    this.data.set(key, { at, value });
    while (this.data.size > this.maxEntries) this.data.delete(this.data.keys().next().value!);
    if (opts.now) this.safeFlush();
    else this.scheduleSave();
  }

  delete(key: string) {
    if (this.data.delete(key)) this.scheduleSave();
  }

  /** Borra las entradas cuya clave cumpla la condición (p. ej. fechas ya pasadas). */
  prune(isExpired: (key: string, entry: { at: number; value: unknown }) => boolean) {
    let changed = false;
    for (const [k, e] of this.data) {
      if (isExpired(k, e)) {
        this.data.delete(k);
        changed = true;
      }
    }
    if (changed) this.scheduleSave();
  }

  /** Escribe en disco ya (normalmente se agrupa en una escritura cada segundo). */
  flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.data)));
    // En Windows el antivirus u OneDrive pueden bloquear el fichero un instante (EPERM/EBUSY): se reintenta.
    for (let i = 0; ; i++) {
      try {
        renameSync(tmp, this.file);
        return;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (i >= 4 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw err;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50 * 2 ** i);
      }
    }
  }

  /** flush() que nunca lanza: un fallo de disco solo se registra. */
  safeFlush() {
    try {
      this.flush();
    } catch (err) {
      console.error('[store] no se pudo guardar:', (err as Error).message);
    }
  }

  private scheduleSave() {
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => this.safeFlush(), 1000);
    this.timer.unref();
  }
}
