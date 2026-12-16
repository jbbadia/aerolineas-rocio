import type { FlexMode } from './contracts.ts';
import { STAY_PRESETS } from './presets.ts';
import { diffDays, isWeekendTrip } from './dates.ts';

export interface StayRange {
  min: number;
  max: number;
}

/** Traduce el modo de flexibilidad (o los valores personalizados) a un rango de noches. */
export function resolveStay(flex: FlexMode, stayMin?: number, stayMax?: number): StayRange {
  if (flex === 'custom' || stayMin != null || stayMax != null) {
    const base = flex === 'custom' ? { min: 1, max: 7 } : STAY_PRESETS[flex];
    const min = stayMin ?? base.min;
    const max = Math.max(min, stayMax ?? base.max);
    return { min, max };
  }
  const p = STAY_PRESETS[flex];
  return { min: p.min, max: p.max };
}

/** ¿Una combinación concreta de fechas cumple el modo de flexibilidad pedido? */
export function matchesStay(depart: string, ret: string, flex: FlexMode, stay: StayRange): boolean {
  const nights = diffDays(depart, ret);
  if (nights < stay.min || nights > stay.max) return false;
  if (flex === 'weekend') return isWeekendTrip(depart, ret);
  return true;
}
