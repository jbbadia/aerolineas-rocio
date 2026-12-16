import type { CabinClass } from '@rocio/shared';

export interface ExternalSearch {
  id: string;
  label: string;
  url: string;
  note: string;
}

interface Trip {
  origin: string;
  destination: string;
  depart: string;
  ret: string;
  adults: number;
  cabin: CabinClass;
}

/**
 * Enlaces para abrir la MISMA búsqueda en webs externas. Son solo enlaces: la
 * app no lee nada de esas webs (sin scraping), así que funcionan siempre,
 * aunque se haya agotado el cupo gratuito de búsquedas.
 */
export function externalSearches(t: Trip): ExternalSearch[] {
  const o = t.origin.toUpperCase();
  const d = t.destination.toUpperCase();
  const yymmdd = (iso: string) => iso.slice(2).replaceAll('-', '');
  const skyCabin: Record<CabinClass, string> = {
    economy: 'economy',
    premium_economy: 'premiumeconomy',
    business: 'business',
    first: 'first',
  };
  const ryanair = new URLSearchParams({
    adults: String(t.adults),
    teens: '0',
    children: '0',
    infants: '0',
    dateOut: t.depart,
    dateIn: t.ret,
    isConnectedFlight: 'false',
    isReturn: 'true',
    discount: '0',
    originIata: o,
    destinationIata: d,
  });
  const google = new URLSearchParams({
    q: `Vuelos de ${o} a ${d} el ${t.depart} vuelta el ${t.ret} ${t.adults} adultos`,
    hl: 'es',
    curr: 'EUR',
  });
  const sky = new URLSearchParams({ adultsv2: String(t.adults), cabinclass: skyCabin[t.cabin], rtn: '1' });
  return [
    {
      id: 'google',
      label: 'Google Flights',
      url: `https://www.google.com/travel/flights?${google}`,
      note: 'Todas las aerolíneas (de aquí salen los precios de la app)',
    },
    {
      id: 'ryanair',
      label: 'Ryanair',
      url: `https://www.ryanair.com/es/es/trip/flights/select?${ryanair}`,
      note: 'Web oficial de Ryanair (si no vuela esa ruta, no mostrará vuelos)',
    },
    {
      id: 'skyscanner',
      label: 'Skyscanner',
      url: `https://www.skyscanner.es/transporte/vuelos/${o.toLowerCase()}/${d.toLowerCase()}/${yymmdd(t.depart)}/${yymmdd(t.ret)}/?${sky}`,
      note: 'Comparador Skyscanner',
    },
  ];
}

/**
 * Enlaces para ver un MES entero en webs externas (cuando las fuentes gratuitas
 * no tienen precios de ese mes). Solo enlaces, sin leer nada de esas webs.
 */
export function monthSearches(origin: string, destination: string, month: string): ExternalSearch[] {
  const o = origin.toUpperCase();
  const d = destination.toUpperCase();
  const [y, m] = month.split('-');
  const name = new Intl.DateTimeFormat('es-ES', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(Number(y), Number(m) - 1, 1)));
  const yymm = `${y.slice(2)}${m}`;
  const google = new URLSearchParams({ q: `Vuelos de ${o} a ${d} en ${name} de ${y}`, hl: 'es', curr: 'EUR' });
  return [
    {
      id: 'google',
      label: 'Google Flights',
      url: `https://www.google.com/travel/flights?${google}`,
      note: `Precios de ${name} en Google Flights`,
    },
    {
      id: 'skyscanner',
      label: 'Skyscanner',
      url: `https://www.skyscanner.es/transporte/vuelos/${o.toLowerCase()}/${d.toLowerCase()}/${yymm}/${yymm}/?rtn=1`,
      note: `Mes completo de ${name} en Skyscanner`,
    },
  ];
}
