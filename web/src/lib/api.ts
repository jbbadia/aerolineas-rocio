import type {
  Airport,
  ApiError,
  CabinClass,
  CalendarResponse,
  FlexMode,
  OffersResponse,
  ProvidersResponse,
  ReturnsResponse, OffersCostResponse } from '@rocio/shared';

/**
 * Cliente de la API. El frontend NUNCA habla con los proveedores de vuelos
 * directamente ni conoce sus claves: todo pasa por nuestro backend (/api).
 */
export class ApiRequestError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Web pública (GitHub Pages): no hay backend; se responde en el navegador con la copia diaria. */
export const STATIC_SITE = import.meta.env.VITE_STATIC === '1';

async function get<T>(path: string, params: Record<string, string | number | undefined>, signal?: AbortSignal): Promise<T> {
  if (STATIC_SITE) {
    try {
      // Dentro del try: si falla la descarga del código (p. ej. sin conexión) se muestra un error con «Reintentar».
      const { staticGet } = await import('../static/staticServer.ts');
      signal?.throwIfAborted();
      return (await staticGet(path, params)) as T;
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      throw new ApiRequestError((e as { status?: number }).status ?? 500, (e as Error).message);
    }
  }
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') qs.set(k, String(v));
  let res: Response;
  try {
    res = await fetch(`/api${path}?${qs}`, { signal, headers: { Accept: 'application/json' } });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiRequestError(0, 'No se puede conectar con el servidor. ¿Está arrancado el backend?');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiError | null;
    throw new ApiRequestError(res.status, body?.error ?? `Error ${res.status}`);
  }
  return (await res.json()) as T;
}

export interface SearchParams {
  origin: string;
  destination: string;
  adults: number;
  cabin: CabinClass;
  flex: FlexMode;
  stayMin?: number;
  stayMax?: number;
}

const stayParams = (p: SearchParams) =>
  p.flex === 'custom' ? { stayMin: p.stayMin, stayMax: p.stayMax } : { stayMin: undefined, stayMax: undefined };

export const api = {
  providers: (signal?: AbortSignal) => get<ProvidersResponse>('/providers', {}, signal),
  airports: (q: string, signal?: AbortSignal) => get<{ airports: Airport[] }>('/airports', { q }, signal),
  calendar: (p: SearchParams, month: string, signal?: AbortSignal) =>
    get<CalendarResponse>(
      '/calendar',
      { origin: p.origin, destination: p.destination, adults: p.adults, cabin: p.cabin, flex: p.flex, month, ...stayParams(p) },
      signal,
    ),
  /** Todas las vueltas posibles (1-30 noches) para una ida: se pintan en el calendario de vuelta. */
  returns: (p: SearchParams, departDate: string, signal?: AbortSignal) =>
    get<ReturnsResponse>(
      '/returns',
      { origin: p.origin, destination: p.destination, adults: p.adults, cabin: p.cabin, flex: 'custom', stayMin: 1, stayMax: 30, departDate },
      signal,
    ),
  /** Cuántas búsquedas de cupo gastaría "Ver vuelos" (esta consulta no gasta ninguna). */
  offersCost: (p: SearchParams, departDate: string, returnDate: string, signal?: AbortSignal) =>
    get<OffersCostResponse>(
      '/offers/cost',
      { origin: p.origin, destination: p.destination, adults: p.adults, cabin: p.cabin, departDate, returnDate },
      signal,
    ),
  offers: (p: SearchParams, departDate: string, returnDate: string, signal?: AbortSignal) =>
    get<OffersResponse>(
      '/offers',
      { origin: p.origin, destination: p.destination, adults: p.adults, cabin: p.cabin, departDate, returnDate },
      signal,
    ),
};
