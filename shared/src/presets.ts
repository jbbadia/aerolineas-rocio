// Constantes sin Zod: la web las importa sin arrastrar Zod a su paquete inicial.
import type { FlexMode } from './contracts.ts';

export const STAY_PRESETS: Record<Exclude<FlexMode, 'custom'>, { min: number; max: number; label: string }> = {
  any: { min: 1, max: 14, label: 'Cualquier día del mes' },
  weekend: { min: 1, max: 3, label: 'Fin de semana' },
  stay_2_3: { min: 2, max: 3, label: 'Estancia de 2-3 días' },
  stay_4_5: { min: 4, max: 5, label: 'Estancia de 4-5 días' },
  stay_6_7: { min: 6, max: 7, label: 'Estancia de 6-7 días' },
};
