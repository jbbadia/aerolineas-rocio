import type { CabinClass, FlightHint, Money, OffersQuery, PriceKind, ProviderQuota, RoundTripOffer } from '@rocio/shared';

/**
 * Petición de "pares de fechas": precios de ida y vuelta para salidas dentro
 * de [departFrom, departTo] con estancias entre stayMin y stayMax noches.
 * Es la base del calendario y del selector de vuelta.
 */
export interface DatePairRequest {
  origin: string;
  destination: string;
  departFrom: string;
  departTo: string;
  stayMin: number;
  stayMax: number;
  currency: string;
  adults: number;
  cabin: CabinClass;
}

/** Precio de ida+vuelta para un par de fechas concreto. */
export interface DatePairQuote {
  departDate: string;
  returnDate: string;
  /** Precio total ida+vuelta POR PASAJERO. */
  pricePerPax: Money;
  priceKind: PriceKind;
  provider: string;
  /** Desglose por persona cuando son dos billetes solo ida (ida + vuelta = total). */
  outboundPerPax?: number;
  inboundPerPax?: number;
  /** Si el precio ha bajado hace poco: el que se vio antes (por persona). */
  wasPerPax?: number;
  /** Aerolínea y vuelo de cada sentido, si una búsqueda de vuelos ya lo confirmó. */
  outboundFlight?: FlightHint;
  inboundFlight?: FlightHint;
  /** ¿Hay vuelos concretos guardados para este par? (solo la web pública lo informa). */
  hasFlights?: boolean;
  /** Si el precio es uno GUARDADO (la fuente no respondía), cuándo se obtuvo (ISO). */
  savedAt?: string;
}

export interface ProviderContext {
  signal: AbortSignal;
}

export interface FlightProvider {
  readonly id: string;
  readonly label: string;
  readonly priceKind: PriceKind;
  readonly notes: string;
  readonly capabilities: { calendar: boolean; offers: boolean };
  /** ¿Tiene credenciales/configuración suficientes para funcionar? */
  isConfigured(): boolean;
  /** Precios por pares de fechas (calendario). */
  getDatePairs?(req: DatePairRequest, ctx: ProviderContext): Promise<DatePairQuote[]>;
  /** Itinerarios concretos de ida y vuelta para unas fechas exactas. */
  searchOffers?(q: OffersQuery, ctx: ProviderContext): Promise<RoundTripOffer[]>;
  /** Estado del cupo gratuito, si la fuente tiene cupo. */
  quota?(): ProviderQuota;
  /** Búsquedas de cupo que gastaría searchOffers para estas fechas. */
  offerCost?(q: OffersQuery): number;
  /** Lo máximo que puede tardar una operación; el servicio nunca corta antes. */
  readonly maxDurationMs?: number;
}

export class ProviderError extends Error {
  readonly provider: string;
  readonly status?: number;
  readonly retryable: boolean;
  constructor(provider: string, message: string, opts: { status?: number; retryable?: boolean } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.provider = provider;
    this.status = opts.status;
    this.retryable = opts.retryable ?? false;
  }
}
