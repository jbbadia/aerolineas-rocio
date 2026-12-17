/**
 * Contratos frontend ↔ backend de Aerolíneas Rocío.
 *
 * Regla de oro: TODO precio que viaja por estos contratos es el precio TOTAL
 * de ida + vuelta para el número de pasajeros indicado, en la moneda indicada.
 * Nunca se mezcla un precio "solo ida" con uno de ida y vuelta.
 */
import { z } from 'zod';

export const IATA = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Código IATA de 3 letras');

/** Fecha YYYY-MM-DD que además existe en el calendario (rechaza 2026-02-31). */
export const ISODate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha YYYY-MM-DD')
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, 'Fecha inexistente');
export const ISOMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mes YYYY-MM');

export const CabinClass = z.enum(['economy', 'premium_economy', 'business', 'first']);
export type CabinClass = z.infer<typeof CabinClass>;

/** Modos de fechas flexibles. Cada uno se traduce en un rango de noches. */
export const FlexMode = z.enum(['any', 'weekend', 'stay_2_3', 'stay_4_5', 'stay_6_7', 'custom']);
export type FlexMode = z.infer<typeof FlexMode>;

// ---------------------------------------------------------------------------
// Peticiones
// ---------------------------------------------------------------------------

const BaseSearch = z.object({
  origin: IATA,
  destination: IATA,
  adults: z.coerce.number().int().min(1).max(9).default(1),
  cabin: CabinClass.default('economy'),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/)
    .default('EUR'),
});

const refineRoute = <T extends { origin: string; destination: string }>(v: T) => v.origin !== v.destination;
const routeMsg = { message: 'Origen y destino deben ser distintos', path: ['destination'] };

export const CalendarQuery = BaseSearch.extend({
  month: ISOMonth,
  flex: FlexMode.default('any'),
  stayMin: z.coerce.number().int().min(0).max(30).optional(),
  stayMax: z.coerce.number().int().min(0).max(30).optional(),
}).refine(refineRoute, routeMsg);
export type CalendarQuery = z.infer<typeof CalendarQuery>;

export const ReturnsQuery = BaseSearch.extend({
  departDate: ISODate,
  flex: FlexMode.default('any'),
  stayMin: z.coerce.number().int().min(0).max(30).optional(),
  stayMax: z.coerce.number().int().min(0).max(30).optional(),
}).refine(refineRoute, routeMsg);
export type ReturnsQuery = z.infer<typeof ReturnsQuery>;

export const OffersQuery = BaseSearch.extend({
  departDate: ISODate,
  returnDate: ISODate,
})
  .refine(refineRoute, routeMsg)
  .refine((v) => v.returnDate >= v.departDate, {
    message: 'La vuelta no puede ser anterior a la ida',
    path: ['returnDate'],
  });
export type OffersQuery = z.infer<typeof OffersQuery>;

// ---------------------------------------------------------------------------
// Modelos de dominio
// ---------------------------------------------------------------------------

export interface Money {
  amount: number;
  currency: string;
}

export interface Segment {
  carrier: string; // código IATA de la aerolínea (p.ej. "VY")
  carrierName: string;
  /** "VY1234". null si la fuente no lo proporciona. */
  flightNumber: string | null;
  from: string;
  to: string;
  /** Hora local del aeropuerto, sin zona: "2026-06-10T07:35" */
  departAt: string;
  /** null si la fuente no lo proporciona (nunca se inventa). */
  arriveAt: string | null;
  durationMin: number | null;
}

/**
 * Un trayecto (ida o vuelta). `detail: 'summary'` indica que la fuente solo da
 * un resumen (hora de salida, escalas, duración) y no el detalle por segmento.
 */
export interface Leg {
  from: string;
  to: string;
  segments: Segment[];
  departAt: string;
  arriveAt: string | null;
  durationMin: number | null;
  stops: number;
  carriers: string[];
  detail: 'full' | 'summary';
}

export interface Baggage {
  cabinBags: number | null; // equipaje de mano grande incluido
  checkedBags: number | null; // maletas facturadas incluidas
}

export type PriceKind =
  /** Precio confirmado por una búsqueda en vivo del proveedor. */
  | 'live'
  /** Precio encontrado recientemente por otros usuarios (caché del proveedor). Puede haber cambiado. */
  | 'cached'
  /** Precio inventado para desarrollo. NUNCA es real. */
  | 'demo';

export interface RoundTripOffer {
  id: string;
  /** Proveedor que aportó el precio más bajo. */
  provider: string;
  /** Otros proveedores que devolvieron el mismo itinerario (tras deduplicar). */
  alsoFoundIn: string[];
  outbound: Leg;
  inbound: Leg;
  /** Precio TOTAL ida + vuelta para todos los pasajeros. */
  price: Money;
  passengers: number;
  priceKind: PriceKind;
  baggage: Baggage | null;
  /** Enlace de reserva (del billete de ida si `separateTickets`). */
  bookingUrl: string | null;
  /**
   * true = dos billetes solo ida que se compran por separado (lo habitual en
   * low-cost como Ryanair o Vueling). El precio es la suma de ambos.
   */
  separateTickets: boolean;
  /** Enlace para reservar la vuelta cuando `separateTickets`. */
  inboundBookingUrl: string | null;
  /** true si ida y vuelta las operan aerolíneas distintas. */
  mixedCarriers: boolean;
  carriers: string[];
  fetchedAt: string;
  /**
   * Valoración de Google Flights del precio de cada sentido (billete solo ida, por
   * persona): si lo considera bajo, normal o alto para esa ruta y su rango habitual.
   */
  insights?: { outbound: PriceInsight | null; inbound: PriceInsight | null };
}

export interface PriceInsight {
  level: 'low' | 'typical' | 'high';
  /** Rango de precio habitual según Google (por persona, un sentido). */
  typicalLow: number | null;
  typicalHigh: number | null;
  currency: string;
}

export interface CalendarDay {
  date: string; // fecha de ida
  /**
   * Precio que se pinta en el círculo: el total ida y vuelta más bajo con salida ese día
   * (para la estancia pedida) o, con «Cualquier día», el de la IDA más barata (ver `shows`).
   */
  price: Money | null;
  /** Qué es `price`: 'total' (ida y vuelta) u 'outbound' (solo la ida). Sin valor = total. */
  shows?: 'total' | 'outbound';
  /** Total ida y vuelta más bajo con salida ese día. */
  total?: Money | null;
  bestReturnDate: string | null;
  priceKind: PriceKind | null;
  provider: string | null;
  /** 0 = verde oscuro … 4 = rojo. null = gris (sin datos). */
  tier: PriceTier | null;
  /** Parte de la ida en ese total, si la fuente da el desglose (billetes solo ida). */
  outbound?: Money | null;
  /** Si ha BAJADO hace poco: el total que se vio antes (más alto). Solo con datos vistos de verdad. */
  was?: Money | null;
  /** Aerolínea y vuelo del precio de la ida, si se sabe. */
  outboundFlight?: FlightHint | null;
  /** Web pública: hay vuelos concretos guardados con salida ese día. */
  hasFlights?: boolean;
}

export type PriceTier = 0 | 1 | 2 | 3 | 4;

/**
 * Vuelo que corresponde a un precio por sentido, cuando se sabe DE VERDAD: es el
 * más barato de una búsqueda de vuelos de Google ya hecha para ese día y coincide
 * con el precio mostrado. Si no se sabe, no se envía (no se supone la aerolínea).
 */
export interface FlightHint {
  airline: string;
  flightNumber: string | null;
  /** Hora local de salida "HH:MM". */
  departTime: string | null;
  /**
   * Solo web pública: el precio de ese día ya no coincide con el de la búsqueda de
   * vuelos guardada. Entonces este era el vuelo más barato AL CONSULTARLO
   * (seenAt, ISO) y costaba seenPrice; puede que hoy lo sea otro.
   */
  seenAt?: string | null;
  seenPrice?: number | null;
}

export interface ReturnOption {
  returnDate: string;
  nights: number;
  /** Total ida y vuelta (todos los pasajeros). */
  price: Money | null;
  /** Desglose del total, si la fuente lo da (billetes solo ida). Si no, null: es un billete ida y vuelta. */
  outbound?: Money | null;
  inbound?: Money | null;
  /** Si ha bajado hace poco: el total que se vio antes (más alto). */
  was?: Money | null;
  /** Aerolínea y vuelo de cada parte del precio, si se sabe. */
  outboundFlight?: FlightHint | null;
  inboundFlight?: FlightHint | null;
  /** Web pública: true/false si hay o no vuelos concretos para este par (sin valor = se pueden buscar). */
  hasFlights?: boolean;
  priceKind: PriceKind | null;
  provider: string | null;
  tier: PriceTier | null;
}

export interface SourceReport {
  provider: string;
  label: string;
  ok: boolean;
  /** Número de resultados que aportó. */
  count: number;
  ms: number;
  error?: string;
  fromCache?: boolean;
}

export interface ResponseMeta {
  sources: SourceReport[];
  warnings: string[];
  demo: boolean;
  generatedAt: string;
  /** Cupo gratuito de búsquedas en vivo tras esta respuesta (si alguna fuente tiene cupo). */
  quota?: ProviderQuota;
}

export interface OffersCostResponse {
  /** Búsquedas de cupo que gastaría "Ver vuelos" para estas fechas (0 = gratis). */
  cost: number;
  quota?: ProviderQuota;
}

export interface CalendarResponse extends ResponseMeta {
  query: CalendarQuery;
  stay: { min: number; max: number };
  days: CalendarDay[];
  /** Límites usados para los colores: [t1, t2, t3, t4]. */
  thresholds: number[];
}

export interface ReturnsResponse extends ResponseMeta {
  query: ReturnsQuery;
  options: ReturnOption[];
  thresholds: number[];
}

export interface OffersResponse extends ResponseMeta {
  query: OffersQuery;
  offers: RoundTripOffer[];
}

export interface ProviderInfo {
  id: string;
  label: string;
  configured: boolean;
  enabled: boolean;
  capabilities: { calendar: boolean; offers: boolean };
  priceKind: PriceKind;
  notes: string;
  /** Cupo gratuito de la fuente (solo las que tienen cupo, p. ej. SerpApi). */
  quota?: ProviderQuota;
}

export interface ProviderQuota {
  /** Búsquedas que quedan este mes (null = desconocido). */
  monthlyLeft: number | null;
  /** Búsquedas que quedan hoy según el límite diario de la app. */
  /** null = sin límite diario (solo cuenta el cupo mensual). */
  dailyLeft: number | null;
  dailyBudget: number | null;
}

export interface ProvidersResponse {
  providers: ProviderInfo[];
  demoMode: boolean;
  /** "Hoy" según el servidor (APP_TIMEZONE): la web usa el mismo día que el servidor. */
  today?: string;
  /** Solo en la web pública (GitHub Pages): fecha REAL de los precios de la copia (no la de la última ejecución). */
  snapshotAt?: string | null;
  /** Web pública: 'fresh' (< 36 h), 'old' (avisar), 'expired' (> 7 días: no se muestran precios), 'missing' o 'error'. */
  snapshotState?: 'fresh' | 'old' | 'expired' | 'missing' | 'error';
  /** Rutas incluidas en la copia diaria (p. ej. ["VLC-IBZ"]). */
  snapshotRoutes?: string[];
}

export interface Airport {
  iata: string;
  name: string;
  city: string;
  country: string;
}

export interface ApiError {
  error: string;
  details?: unknown;
}
