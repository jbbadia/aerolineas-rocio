import type { Money, PriceKind, PriceTier } from '@rocio/shared';
import { TIER_LABELS } from '@rocio/shared';
import { money } from '../lib/format';

interface Props {
  top: string;
  bottom?: string;
  price: Money | null;
  tier: PriceTier | null;
  priceKind: PriceKind | null;
  selected?: boolean;
  highlighted?: boolean;
  disabled?: boolean;
  size?: 'lg' | 'md';
  ariaLabel: string;
  onClick?: () => void;
}

/** Círculo de precio: el color depende del tramo dinámico (0 = verde oscuro … 4 = rojo, null = gris). */
export function PriceCircle({ top, bottom, price, tier, priceKind, selected, highlighted, disabled, size = 'lg', ariaLabel, onClick }: Props) {
  const tierClass = tier == null ? 'tier-none' : `tier-${tier}`;
  // Precio guardado u orientativo (no es un precio en vivo de ahora mismo): se marca a la vista, no solo en el title.
  const approx = price != null && priceKind === 'cached';
  return (
    <button
      type="button"
      className={`pc pc-${size} ${tierClass}${selected ? ' is-selected' : ''}${highlighted ? ' is-highlight' : ''}${approx ? ' is-approx' : ''}`}
      onClick={onClick}
      disabled={disabled || price == null}
      aria-pressed={selected}
      aria-label={`${ariaLabel}: ${price ? `${approx ? 'aproximadamente ' : ''}${money(price)}${tier != null ? `, ${TIER_LABELS[tier]}` : ''}${approx ? ', precio guardado u orientativo' : ''}` : 'sin datos'}`}
      title={price ? `${money(price)}${tier != null ? ` · ${TIER_LABELS[tier]}` : ''}${priceKind === 'cached' ? ' · precio guardado u orientativo: puede haber cambiado' : ''}` : 'Sin disponibilidad o sin datos'}
    >
      <span className="pc-top">{top}</span>
      <span className="pc-dot">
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
