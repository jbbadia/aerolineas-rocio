import { z } from 'zod';

/**
 * Copia diaria de precios para la web pública (GitHub Pages).
 *
 * La genera una tarea de GitHub Actions con las claves como secretos
 * (server/scripts/snapshot.ts) y la web la lee como fichero estático: los
 * visitantes no gastan cupo ni ven ninguna clave. Todos los precios llevan la
 * fecha en que se obtuvieron y se muestran como "guardados" (≈).
 *
 * El esquema VALIDA la copia al generarla y al cargarla en el navegador, y al
 * validar se quedan solo los campos que la web usa (la copia pesa menos).
 * Los campos nuevos son opcionales: una copia anterior sigue siendo válida.
 */
const Num = z.number().finite();
const Iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** [precio, cuándo (ms)] o [precio, cuándo, precio anterior, cuándo cambió] (ver server/src/lib/priceHistory.ts). */
export const DayEntrySchema = z.union([z.tuple([Num, Num]), z.tuple([Num, Num, Num, Num])]);

const Airport = z.object({ id: z.string(), name: z.string().optional(), time: z.string() });
const Flight = z.object({
  departure_airport: Airport,
  arrival_airport: Airport,
  duration: Num.optional(),
  airline: z.string().optional(),
  flight_number: z.string().optional(),
});
const Itinerary = z.object({
  flights: z.array(Flight).min(1),
  total_duration: Num.optional(),
  price: Num,
  extensions: z.array(z.string()).optional(),
});
const Insight = z.object({
  level: z.enum(['low', 'typical', 'high']),
  typicalLow: Num.nullable(),
  typicalHigh: Num.nullable(),
});

export const SnapshotLegSchema = z.object({
  at: Num,
  list: z.array(Itinerary),
  url: z.string().nullable(),
  insight: Insight.nullable().optional(),
});

export const SnapshotDirSchema = z.object({
  /** Google Flights, solo ida, SOLO del calendario: día → historial (las bajadas salen de aquí). */
  days: z.record(Iso, DayEntrySchema),
  /** Vuelos concretos solo ida de algunos días, con la valoración de Google. */
  legs: z.record(Iso, SnapshotLegSchema),
  /** Aviasales, ida y vuelta con salida en este sentido: [ida, vuelta, precio por persona]. */
  tp: z.array(z.tuple([Iso, Iso, Num])),
  /** Momento (ms) en que se descargaron los datos de Aviasales. */
  tpAt: Num,
  /** Última vez (ms) que el calendario de Google respondió de verdad para este sentido. */
  googleAt: Num.optional(),
  /** Días en que la búsqueda de vuelos no devolvió nada: día → último intento (ms). Se esperan 3 días antes de reintentar. */
  miss: z.record(Iso, Num).optional(),
});

export const SnapshotSchema = z.object({
  version: z.literal(1),
  /** Última vez que se ejecutó la actualización (aunque no se pudiera consultar Google). */
  generatedAt: z.string().datetime(),
  currency: z.string().length(3),
  /** Rutas incluidas, p. ej. ["VLC-IBZ"] (cada una sirve en los dos sentidos). */
  routes: z.array(z.string().regex(/^[A-Z]{3}-[A-Z]{3}$/)),
  /** Por SENTIDO ("VLC-IBZ", "IBZ-VLC"). */
  dirs: z.record(z.string().regex(/^[A-Z]{3}-[A-Z]{3}$/), SnapshotDirSchema),
  /** Búsquedas de SerpApi gastadas por la copia este mes (tope propio, protege el uso en el PC). */
  serp: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), used: Num }).optional(),
});

export type Snapshot = z.infer<typeof SnapshotSchema>;
export type SnapshotDir = z.infer<typeof SnapshotDirSchema>;
export type SnapshotLeg = z.infer<typeof SnapshotLegSchema>;

export function emptyDir(): SnapshotDir {
  return { days: {}, legs: {}, tp: [], tpAt: 0 };
}

/** Valida una copia (p. ej. descargada): null si no es válida. Devuelve solo los campos conocidos. */
export function parseSnapshot(data: unknown): Snapshot | null {
  const r = SnapshotSchema.safeParse(data);
  return r.success ? r.data : null;
}

/**
 * Fecha (ms) de los precios de Google más ANTIGUOS que muestra la copia: la del
 * último calendario que llegó bien en el sentido más atrasado. null si nunca llegó.
 * Es la que se enseña al usuario (no `generatedAt`, que cambia aunque no se actualice nada).
 */
export function snapshotPricesAt(s: Snapshot): number | null {
  const ats: number[] = [];
  for (const d of Object.values(s.dirs)) {
    const at = d.googleAt ?? latestDayAt(d);
    if (at != null) ats.push(at);
  }
  return ats.length ? Math.min(...ats) : null;
}

function latestDayAt(d: SnapshotDir): number | null {
  let max: number | null = null;
  for (const v of Object.values(d.days)) if (max == null || v[1] > max) max = v[1];
  return max;
}
