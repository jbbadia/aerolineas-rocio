import type { PriceTier } from './contracts.ts';

/**
 * Calcula los umbrales de color de forma DINÁMICA a partir de los precios
 * encontrados (no hay valores fijos en euros).
 *
 * Se usan percentiles: el 15 % más barato es verde oscuro ("excepcional"),
 * hasta el 40 % verde claro, hasta el 65 % amarillo, hasta el 85 % naranja,
 * y el resto rojo. Con muy pocos precios se recurre a la posición relativa
 * entre mínimo y máximo para no colorear todo de verde/rojo de forma arbitraria.
 */
export const TIER_PERCENTILES = [0.15, 0.4, 0.65, 0.85] as const;

export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function computeThresholds(prices: number[]): number[] {
  const valid = prices.filter((p) => Number.isFinite(p) && p > 0).sort((a, b) => a - b);
  if (valid.length === 0) return [];
  const min = valid[0];
  const max = valid[valid.length - 1];
  if (max === min) return [min, min, min, min];
  if (valid.length < 5) {
    // Escala lineal entre mínimo y máximo.
    return TIER_PERCENTILES.map((q) => round2(min + (max - min) * q));
  }
  return TIER_PERCENTILES.map((q) => round2(quantile(valid, q)));
}

export function tierFor(price: number | null | undefined, thresholds: number[]): PriceTier | null {
  if (price == null || !Number.isFinite(price) || thresholds.length !== 4) return null;
  // Todos iguales → no hay diferencia de precio: se considera "barato".
  if (thresholds[0] === thresholds[3]) return 1;
  for (let i = 0; i < 4; i++) if (price <= thresholds[i]) return i as PriceTier;
  return 4;
}

export const TIER_LABELS: Record<PriceTier, string> = {
  0: 'Excepcional',
  1: 'Barato',
  2: 'Normal',
  3: 'Caro',
  4: 'Muy caro',
};

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
