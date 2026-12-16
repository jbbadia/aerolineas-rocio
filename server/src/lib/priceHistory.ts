/**
 * Historial mínimo de precios por día, para detectar BAJADAS reales: se guarda el
 * último precio visto y, si cambió, el anterior y cuándo cambió.
 *
 *   [precio, cuándo (ms)]                              → sin cambios conocidos
 *   [precio, cuándo (ms), precio anterior, cuándo cambió (ms)]
 *
 * Una "oferta por bajada" solo se muestra si de verdad se vio el precio más alto
 * antes (no se inventan precios "antes" de referencia).
 */
export type DayEntry = [number, number] | [number, number, number, number];

/** Días durante los que una bajada se sigue mostrando como novedad. */
export const DROP_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export function mergeDay(old: unknown, price: number, at: number): DayEntry {
  if (!isEntry(old)) return [price, at];
  if (at < old[1]) return old; // un dato más antiguo no pisa uno más reciente
  if (old[0] !== price) return [price, at, old[0], at];
  return old.length === 4 ? [price, at, old[2], old[3]] : [price, at];
}

/** Precio anterior si el actual es una bajada reciente que merece aviso; si no, undefined. */
export function recentDrop(e: unknown, now: number): number | undefined {
  if (!isEntry(e) || e.length !== 4) return undefined;
  const [price, , prev, changedAt] = e;
  return now - changedAt <= DROP_WINDOW_MS && isDrop(prev, price) ? prev : undefined;
}

/** Bajada significativa: al menos un 5 % y 2 (€) — evita avisar por redondeos. */
export function isDrop(was: number, now: number) {
  return was - now >= Math.max(2, now * 0.05);
}

export function isEntry(v: unknown): v is DayEntry {
  return Array.isArray(v) && (v.length === 2 || v.length === 4) && v.every((x) => typeof x === 'number');
}
