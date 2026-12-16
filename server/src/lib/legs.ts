import type { Leg, RoundTripOffer, Segment } from '@rocio/shared';

/** Construye un trayecto completo a partir de sus segmentos. */
export function legFromSegments(segments: Segment[], totalDurationMin?: number | null): Leg {
  if (segments.length === 0) throw new Error('Un trayecto necesita al menos un segmento');
  const first = segments[0];
  const last = segments[segments.length - 1];
  let duration = totalDurationMin ?? null;
  if (duration == null) {
    const sum = segments.reduce<number | null>((acc, s) => (acc == null || s.durationMin == null ? null : acc + s.durationMin), 0);
    // Si hay escalas, la suma de segmentos no incluye la espera: solo es válida para directos.
    duration = segments.length === 1 ? sum : null;
  }
  return {
    from: first.from,
    to: last.to,
    segments,
    departAt: first.departAt,
    arriveAt: last.arriveAt,
    durationMin: duration,
    stops: segments.length - 1,
    carriers: unique(segments.map((s) => s.carrier)),
    detail: 'full',
  };
}

export function unique<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

/**
 * Clave de deduplicación de un itinerario. Debe funcionar entre fuentes con
 * distinto nivel de detalle (p.ej. Aviasales no da el número de vuelo de la
 * vuelta), por eso cada trayecto se identifica por lo que TODAS las fuentes
 * dan: primera aerolínea + hora local de salida + número de escalas. Dos
 * vuelos de la misma aerolínea que salen a la misma hora de la misma ruta son,
 * en la práctica, el mismo vuelo.
 */
export function itineraryKey(o: Pick<RoundTripOffer, 'outbound' | 'inbound'>): string {
  return `${legKey(o.outbound)}|${legKey(o.inbound)}`;
}

function legKey(l: Leg): string {
  const carrier = l.segments[0]?.carrier || l.carriers[0] || '?';
  return `${l.from}-${l.to}:${carrier}@${l.departAt}#${l.stops}`;
}

/** Duración total del viaje (ida + vuelta) en minutos, o null si falta alguna. */
export function totalDuration(o: Pick<RoundTripOffer, 'outbound' | 'inbound'>): number | null {
  const a = o.outbound.durationMin;
  const b = o.inbound.durationMin;
  return a == null || b == null ? null : a + b;
}
