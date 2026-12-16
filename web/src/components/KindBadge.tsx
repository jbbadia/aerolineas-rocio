import type { PriceKind } from '@rocio/shared';

const INFO: Record<PriceKind, { text: string; cls: string; title: string }> = {
  live: { text: 'Precio en vivo', cls: 'badge-ok', title: 'Consultado ahora al proveedor. Puede cambiar al reservar.' },
  cached: {
    text: 'Orientativo',
    cls: 'badge-warn',
    title: 'Precio encontrado recientemente por otros usuarios. Compruébalo en la web de reserva.',
  },
  demo: { text: 'DEMO · ficticio', cls: 'badge-demo', title: 'Dato inventado para desarrollo. NO es un precio real.' },
};

export function KindBadge({ kind }: { kind: PriceKind | null }) {
  if (!kind) return null;
  const i = INFO[kind];
  return (
    <span className={`badge ${i.cls}`} title={i.title}>
      {i.text}
    </span>
  );
}
