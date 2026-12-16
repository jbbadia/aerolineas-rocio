import { describe, expect, it } from 'vitest';
import { externalSearches } from '../lib/links';

describe('enlaces a webs externas', () => {
  const links = externalSearches({ origin: 'vlc', destination: 'IBZ', depart: '2027-01-15', ret: '2027-01-17', adults: 2, cabin: 'economy' });

  it('Ryanair, Google Flights y Skyscanner con las fechas y pasajeros elegidos', () => {
    expect(links.map((l) => l.id)).toEqual(['ryanair', 'google', 'skyscanner']);
    const ry = new URL(links[0].url);
    expect(ry.hostname).toBe('www.ryanair.com');
    expect(ry.searchParams.get('originIata')).toBe('VLC');
    expect(ry.searchParams.get('dateOut')).toBe('2027-01-15');
    expect(ry.searchParams.get('dateIn')).toBe('2027-01-17');
    expect(ry.searchParams.get('adults')).toBe('2');
    expect(links[2].url).toContain('/vlc/ibz/270115/270117/');
    expect(new URL(links[1].url).searchParams.get('q')).toContain('VLC a IBZ el 2027-01-15');
  });

  it('todos son https', () => {
    for (const l of links) expect(new URL(l.url).protocol).toBe('https:');
  });
});
