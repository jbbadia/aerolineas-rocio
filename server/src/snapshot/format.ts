import type { DayEntry } from '../lib/priceHistory.ts';
import type { LegResult, SerpItinerary } from '../providers/serpapi.ts';

/**
 * Copia diaria de precios para la web pública (GitHub Pages).
 *
 * La genera una tarea programada de GitHub Actions con las claves guardadas como
 * secretos (server/scripts/snapshot.ts) y la web la lee como un fichero estático:
 * los visitantes no gastan cupo ni ven ninguna clave. Todos los precios llevan
 * la fecha en que se obtuvieron y se muestran como "guardados" (≈).
 */
export interface Snapshot {
  version: 1;
  /** Última vez que se actualizó (ISO). */
  generatedAt: string;
  currency: string;
  /** Rutas incluidas, p. ej. ["VLC-IBZ"] (cada una sirve en los dos sentidos). */
  routes: string[];
  /** Por SENTIDO ("VLC-IBZ", "IBZ-VLC"). */
  dirs: Record<string, SnapshotDir>;
}

export interface SnapshotDir {
  /**
   * Google Flights, solo ida: día → [precio por persona, momento en ms] y, si el
   * precio cambió entre copias, [..., precio anterior, cuándo cambió] (para las bajadas).
   */
  days: Record<string, DayEntry>;
  /** Vuelos concretos solo ida de algunos días (los más baratos), con la valoración de Google. */
  legs: Record<string, { at: number; list: SerpItinerary[]; url: string | null; insight?: LegResult['insight'] }>;
  /** Aviasales, ida y vuelta con salida en este sentido: [ida, vuelta, precio por persona]. */
  tp: Array<[string, string, number]>;
  /** Momento (ms) de los datos de Aviasales. */
  tpAt: number;
}

export function emptyDir(): SnapshotDir {
  return { days: {}, legs: {}, tp: [], tpAt: 0 };
}
