import type { Money, PriceKind, PriceTier } from '@rocio/shared';
import { TIER_LABELS } from '@rocio/shared';
import { money } from '../lib/format';

interface Props {
  top: string;
  bottom?: string;
  price: Money | null;
  /** Precio visto antes si ha bajado (más alto que el actual). */
  was?: Money | null;
  /** Si `was` es el TOTAL ida y vuelta (el círculo muestra solo la vuelta): con qué total compararlo. */
  wasTotal?: Money | null;
  tier: PriceTier | null;
  priceKind: PriceKind | null;
  selected?: boolean;
  highlighted?: boolean;
  disabled?: boolean;
  size?: 'lg' | 'md';
  ariaLabel: string;
  /** Texto extra para el título y la lectura (p. ej. la aerolínea). */
  note?: string | null;
  /** Atenuado (p. ej. fuera de la estancia elegida); sigue siendo pulsable. */
  dim?: boolean;
  /** Web pública: hay vuelos concretos guardados (se marca con ✈). */
  flights?: boolean;
  onClick?: () => void;
}

/** Círculo de precio: el color depende del tramo dinámico (0 = verde oscuro … 4 = rojo, null = gris). */
export function PriceCircle({ flights, dim, note, top, bottom, price, was, wasTotal, tier, priceKind, selected, highlighted, disabled, size = 'lg', ariaLabel, onClick }: Props) {
  const tierClass = tier == null ? 'tier-none' : `tier-${tier}`;
  // Precio guardado u orientativo (no es un precio en vivo de ahora mismo): se marca a la vista, no solo en el title.
  const approx = price != null && priceKind === 'cached';
  const now = wasTotal ?? price;
  const dropped = now != null && was != null && was.amount > now.amount;
  const what = wasTotal ? 'el total ha bajado' : 'ha bajado';
  const dropText = dropped ? `, ${what}: antes ${money(was)}` : '';
  return (
    <button
      type="button"
      className={`pc pc-${size} ${tierClass}${selected ? ' is-selected' : ''}${highlighted ? ' is-highlight' : ''}${approx ? ' is-approx' : ''}${dropped ? ' is-drop' : ''}${dim ? ' is-dim' : ''}`}
      onClick={onClick}
      disabled={disabled || price == null}
      aria-pressed={selected}
      aria-label={`${ariaLabel}: ${price ? `${approx ? 'aproximadamente ' : ''}${money(price)}${tier != null ? `, ${TIER_LABELS[tier]}` : ''}${approx ? ', precio guardado u orientativo' : ''}${dropText}${note ? `, ${note}` : ''}${flights ? ', con vuelos concretos' : ''}` : 'sin datos'}`}
      title={price ? `${money(price)}${tier != null ? ` · ${TIER_LABELS[tier]}` : ''}${priceKind === 'cached' ? ' · precio guardado u orientativo: puede haber cambiado' : ''}${dropped ? ` · ${what} (antes ${money(was)})` : ''}${note ? ` · ${note}` : ''}${flights ? ' · ✈ con vuelos concretos en «Ver vuelos»' : ''}` : 'Sin precio guardado'}
    >
      <span className="pc-top">
        {top}
        {flights && price != null && (
          <span className="pc-flights" aria-hidden>
            {' '}
            ✈
          </span>
        )}
      </span>
      <span className="pc-dot">
        {dropped && (
          <span className="pc-drop" aria-hidden>
            ↓
          </span>
        )}
        <span className="pc-price">
          {approx && <span aria-hidden>≈</span>}
          {price ? money(price, { compact: true }) : '—'}
        </span>
        {priceKind === 'demo' && <span className="pc-demo">DEMO</span>}
      </span>
      {bottom && <span className="pc-bottom">{bottom}</span>}
    </button>
  );
}
