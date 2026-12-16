import type { Airport } from '@rocio/shared';

export interface AirportRef extends Airport {
  tz: string;
}

/**
 * Aeropuertos de referencia para el autocompletado (España + principales de
 * Europa). Es una lista estática de datos públicos (código IATA, ciudad, zona
 * horaria); cualquier otro código IATA válido también se acepta en la búsqueda.
 */
export const AIRPORTS: AirportRef[] = [
  { iata: 'VLC', name: 'Valencia', city: 'Valencia', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'IBZ', name: 'Ibiza', city: 'Ibiza', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'PMI', name: 'Palma de Mallorca', city: 'Palma', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'MAH', name: 'Menorca', city: 'Mahón', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'MAD', name: 'Adolfo Suárez Madrid-Barajas', city: 'Madrid', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'BCN', name: 'Barcelona-El Prat', city: 'Barcelona', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'ALC', name: 'Alicante-Elche', city: 'Alicante', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'AGP', name: 'Málaga-Costa del Sol', city: 'Málaga', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'SVQ', name: 'Sevilla', city: 'Sevilla', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'BIO', name: 'Bilbao', city: 'Bilbao', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'SCQ', name: 'Santiago de Compostela', city: 'Santiago', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'VGO', name: 'Vigo', city: 'Vigo', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'OVD', name: 'Asturias', city: 'Oviedo', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'SDR', name: 'Santander', city: 'Santander', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'ZAZ', name: 'Zaragoza', city: 'Zaragoza', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'GRX', name: 'Granada', city: 'Granada', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'XRY', name: 'Jerez', city: 'Jerez', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'LEI', name: 'Almería', city: 'Almería', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'RMU', name: 'Región de Murcia', city: 'Murcia', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'REU', name: 'Reus', city: 'Reus', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'GRO', name: 'Girona', city: 'Girona', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'TFN', name: 'Tenerife Norte', city: 'Tenerife', country: 'ES', tz: 'Atlantic/Canary' },
  { iata: 'TFS', name: 'Tenerife Sur', city: 'Tenerife', country: 'ES', tz: 'Atlantic/Canary' },
  { iata: 'LPA', name: 'Gran Canaria', city: 'Las Palmas', country: 'ES', tz: 'Atlantic/Canary' },
  { iata: 'ACE', name: 'Lanzarote', city: 'Arrecife', country: 'ES', tz: 'Atlantic/Canary' },
  { iata: 'FUE', name: 'Fuerteventura', city: 'Fuerteventura', country: 'ES', tz: 'Atlantic/Canary' },
  { iata: 'SPC', name: 'La Palma', city: 'La Palma', country: 'ES', tz: 'Atlantic/Canary' },
  { iata: 'MLN', name: 'Melilla', city: 'Melilla', country: 'ES', tz: 'Europe/Madrid' },
  { iata: 'LIS', name: 'Lisboa', city: 'Lisboa', country: 'PT', tz: 'Europe/Lisbon' },
  { iata: 'OPO', name: 'Oporto', city: 'Oporto', country: 'PT', tz: 'Europe/Lisbon' },
  { iata: 'FAO', name: 'Faro', city: 'Faro', country: 'PT', tz: 'Europe/Lisbon' },
  { iata: 'CDG', name: 'París-Charles de Gaulle', city: 'París', country: 'FR', tz: 'Europe/Paris' },
  { iata: 'ORY', name: 'París-Orly', city: 'París', country: 'FR', tz: 'Europe/Paris' },
  { iata: 'NCE', name: 'Niza', city: 'Niza', country: 'FR', tz: 'Europe/Paris' },
  { iata: 'LHR', name: 'Londres-Heathrow', city: 'Londres', country: 'GB', tz: 'Europe/London' },
  { iata: 'LGW', name: 'Londres-Gatwick', city: 'Londres', country: 'GB', tz: 'Europe/London' },
  { iata: 'STN', name: 'Londres-Stansted', city: 'Londres', country: 'GB', tz: 'Europe/London' },
  { iata: 'MAN', name: 'Mánchester', city: 'Mánchester', country: 'GB', tz: 'Europe/London' },
  { iata: 'DUB', name: 'Dublín', city: 'Dublín', country: 'IE', tz: 'Europe/Dublin' },
  { iata: 'AMS', name: 'Ámsterdam-Schiphol', city: 'Ámsterdam', country: 'NL', tz: 'Europe/Amsterdam' },
  { iata: 'BRU', name: 'Bruselas', city: 'Bruselas', country: 'BE', tz: 'Europe/Brussels' },
  { iata: 'FRA', name: 'Fráncfort', city: 'Fráncfort', country: 'DE', tz: 'Europe/Berlin' },
  { iata: 'MUC', name: 'Múnich', city: 'Múnich', country: 'DE', tz: 'Europe/Berlin' },
  { iata: 'BER', name: 'Berlín-Brandeburgo', city: 'Berlín', country: 'DE', tz: 'Europe/Berlin' },
  { iata: 'ZRH', name: 'Zúrich', city: 'Zúrich', country: 'CH', tz: 'Europe/Zurich' },
  { iata: 'GVA', name: 'Ginebra', city: 'Ginebra', country: 'CH', tz: 'Europe/Zurich' },
  { iata: 'FCO', name: 'Roma-Fiumicino', city: 'Roma', country: 'IT', tz: 'Europe/Rome' },
  { iata: 'MXP', name: 'Milán-Malpensa', city: 'Milán', country: 'IT', tz: 'Europe/Rome' },
  { iata: 'BGY', name: 'Bérgamo', city: 'Milán', country: 'IT', tz: 'Europe/Rome' },
  { iata: 'VCE', name: 'Venecia', city: 'Venecia', country: 'IT', tz: 'Europe/Rome' },
  { iata: 'NAP', name: 'Nápoles', city: 'Nápoles', country: 'IT', tz: 'Europe/Rome' },
  { iata: 'VIE', name: 'Viena', city: 'Viena', country: 'AT', tz: 'Europe/Vienna' },
  { iata: 'CPH', name: 'Copenhague', city: 'Copenhague', country: 'DK', tz: 'Europe/Copenhagen' },
  { iata: 'ARN', name: 'Estocolmo-Arlanda', city: 'Estocolmo', country: 'SE', tz: 'Europe/Stockholm' },
  { iata: 'OSL', name: 'Oslo', city: 'Oslo', country: 'NO', tz: 'Europe/Oslo' },
  { iata: 'WAW', name: 'Varsovia', city: 'Varsovia', country: 'PL', tz: 'Europe/Warsaw' },
  { iata: 'PRG', name: 'Praga', city: 'Praga', country: 'CZ', tz: 'Europe/Prague' },
  { iata: 'BUD', name: 'Budapest', city: 'Budapest', country: 'HU', tz: 'Europe/Budapest' },
  { iata: 'ATH', name: 'Atenas', city: 'Atenas', country: 'GR', tz: 'Europe/Athens' },
  { iata: 'IST', name: 'Estambul', city: 'Estambul', country: 'TR', tz: 'Europe/Istanbul' },
  { iata: 'RAK', name: 'Marrakech', city: 'Marrakech', country: 'MA', tz: 'Africa/Casablanca' },
  { iata: 'JFK', name: 'Nueva York-JFK', city: 'Nueva York', country: 'US', tz: 'America/New_York' },
];

const BY_CODE = new Map(AIRPORTS.map((a) => [a.iata, a]));

export function airportByCode(code: string): AirportRef | undefined {
  return BY_CODE.get(code.toUpperCase());
}

function norm(s: string) {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

export function searchAirports(q: string, limit = 8): Airport[] {
  const needle = norm(q.trim());
  if (!needle) return AIRPORTS.slice(0, limit).map(strip);
  const scored = AIRPORTS.map((a) => {
    const code = a.iata.toLowerCase();
    let score = -1;
    if (code === needle) score = 100;
    else if (code.startsWith(needle)) score = 80;
    else if (norm(a.city).startsWith(needle)) score = 60;
    else if (norm(a.name).includes(needle) || norm(a.city).includes(needle)) score = 40;
    return { a, score };
  })
    .filter((x) => x.score >= 0)
    .sort((x, y) => y.score - x.score);
  return scored.slice(0, limit).map((x) => strip(x.a));
}

function strip({ iata, name, city, country }: AirportRef): Airport {
  return { iata, name, city, country };
}
