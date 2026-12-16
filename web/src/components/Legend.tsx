import type { PriceTier } from '@rocio/shared';
import { TIER_LABELS } from '@rocio/shared';
import { money } from '../lib/format';

/** Leyenda de colores con los umbrales DINÁMICOS calculados por el backend. */
export function Legend({ thresholds, currency }: { thresholds: number[]; currency: string }) {
  const has = thresholds.length === 4;
  const range = (t: PriceTier) => {
    if (!has) return '';
    const m = (n: number) => money({ amount: n, currency }, { compact: true });
    if (t === 0) return `≤ ${m(thresholds[0])}`;
    if (t === 4) return `> ${m(thresholds[3])}`;
    return `${m(thresholds[t - 1])}–${m(thresholds[t])}`;
  };
  return (
    <ul className="legend" aria-label="Leyenda de colores">
      {([0, 1, 2, 3, 4] as PriceTier[]).map((t) => (
        <li key={t}>
          <span className={`legend-dot tier-${t}`} />
          <span>
            {TIER_LABELS[t]}
            {has && <span className="muted"> {range(t)}</span>}
          </span>
        </li>
      ))}
      <li>
        <span className="legend-dot tier-none" />
        <span>Sin datos</span>
      </li>
      <li title="Cuesta menos que la última vez que lo consultamos (últimos 7 días)">
        <span className="legend-dot legend-drop" aria-hidden>
          ↓
        </span>
        <span>Ha bajado</span>
      </li>
      <li title="Precio guardado o de Aviasales: no es en vivo y puede haber cambiado">
        <span className="legend-dot legend-approx" aria-hidden>
          ≈
        </span>
        <span>Guardado / orientativo</span>
      </li>
    </ul>
  );
}
