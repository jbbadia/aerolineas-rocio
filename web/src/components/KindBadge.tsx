import type { PriceKind } from '@rocio/shared';

const INFO: Record<PriceKind, { text: string; cls: string; title: string }> = {
  live: { text: 'Precio en vivo', cls: 'badge-ok', title: 'Consultado ahora al proveedor. Puede cambiar al reservar.' },
  cached: {
    text: 'Orientativo',
    cls: 'badge-warn',
    title: 'Precio guardado (no de este momento): puede haber cambiado. Compruébalo en la web de reserva.',
  },
  demo: { text: 'DEMO · ficticio', cls: 'badge-demo', title: 'Dato inventado para desarrollo. NO es un precio real.' },
};

/**
 * Precio "en vivo" del CALENDARIO: es el de Google Flights por día, redondeado y a
 * veces con retraso respecto a la web de la aerolínea (comprobado: 16 € en el
 * calendario frente a 18,36 € en Ryanair). No se presenta como precio confirmado.
 */
const CALENDAR_LIVE = {
  text: 'Calendario de Google',
  cls: 'badge-ok',
  title: 'Precio del calendario de Google Flights: redondeado y puede ir con retraso respecto a la aerolínea. El exacto de cada vuelo, en «Ver vuelos».',
};

export function KindBadge({ kind, calendar = false }: { kind: PriceKind | null; calendar?: boolean }) {
  if (!kind) return null;
  const i = calendar && kind === 'live' ? CALENDAR_LIVE : INFO[kind];
  return (
    <span className={`badge ${i.cls}`} title={i.title}>
      {i.text}
    </span>
  );
}
