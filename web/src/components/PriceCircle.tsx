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
  return (
    <button
      type="button"
      className={`pc pc-${size} ${tierClass}${selected ? ' is-selected' : ''}${highlighted ? ' is-highlight' : ''}`}
      onClick={onClick}
      disabled={disabled || price == null}
      aria-pressed={selected}
      aria-label={`${ariaLabel}: ${price ? `${money(price)}${tier != null ? `, ${TIER_LABELS[tier]}` : ''}` : 'sin datos'}`}
      title={price ? `${money(price)}${tier != null ? ` · ${TIER_LABELS[tier]}` : ''}${priceKind === 'cached' ? ' · precio orientativo' : ''}` : 'Sin disponibilidad o sin datos'}
    >
      <span className="pc-top">{top}</span>
      <span className="pc-dot">
        <span className="pc-price">{price ? money(price, { compact: true }) : '—'}</span>
        {priceKind === 'demo' && <span className="pc-demo">DEMO</span>}
      </span>
      {bottom && <span className="pc-bottom">{bottom}</span>}
    </button>
  );
}
