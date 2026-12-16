import { describe, expect, it } from 'vitest';
import { DROP_WINDOW_MS, isDrop, mergeDay, recentDrop } from '../src/lib/priceHistory.ts';

describe('Historial de precios (ofertas por bajada)', () => {
  it('guarda el precio anterior solo cuando cambia', () => {
    const a = mergeDay(undefined, 50, 1000);
    expect(a).toEqual([50, 1000]);
    const b = mergeDay(a, 40, 2000);
    expect(b).toEqual([40, 2000, 50, 2000]);
    // Mismo precio más tarde: se conserva la bajada y su fecha.
    expect(mergeDay(b, 40, 3000)).toEqual([40, 3000, 50, 2000]);
    // Un dato más antiguo no pisa al más reciente.
    expect(mergeDay(b, 99, 1500)).toBe(b);
    // Datos con otro formato se ignoran.
    expect(mergeDay('x', 10, 1)).toEqual([10, 1]);
  });

  it('solo es oferta una bajada real, significativa y reciente', () => {
    const now = 10 * DROP_WINDOW_MS;
    expect(recentDrop([40, now, 50, now - 1000], now)).toBe(50);
    expect(recentDrop([60, now, 50, now], now)).toBeUndefined(); // subida
    expect(recentDrop([49, now, 50, now], now)).toBeUndefined(); // 1 €: ruido
    expect(recentDrop([40, now, 50, now - DROP_WINDOW_MS - 1], now)).toBeUndefined(); // hace más de 7 días
    expect(recentDrop([40, now], now)).toBeUndefined(); // sin precio anterior visto
    expect(isDrop(100, 96)).toBe(false); // < 5 %
    expect(isDrop(100, 90)).toBe(true);
  });
});
