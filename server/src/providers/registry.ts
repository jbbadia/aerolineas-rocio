import { todayISO } from '@rocio/shared';
import type { ProviderInfo } from '@rocio/shared';
import type { AppConfig } from '../config.ts';
import type { JsonStore } from '../lib/store.ts';
import { DemoProvider } from './demo.ts';
import { DuffelProvider } from './duffel.ts';
import { SerpApiProvider } from './serpapi.ts';
import { TravelpayoutsProvider } from './travelpayouts.ts';
import type { FlightProvider } from './types.ts';

/**
 * Registro de proveedores. Para añadir uno nuevo basta con implementar
 * `FlightProvider` y añadirlo a la lista: el resto de la app no cambia.
 */
export class ProviderRegistry {
  readonly all: FlightProvider[];
  readonly demoActive: boolean;

  constructor(providers: FlightProvider[], demoMode: AppConfig['demoMode']) {
    const real = providers.filter((p) => p.priceKind !== 'demo');
    const anyReal = real.some((p) => p.isConfigured());
    this.demoActive = demoMode === 'on' || (demoMode === 'auto' && !anyReal);
    this.all = providers;
  }

  /**
   * Proveedores activos. En modo DEMO solo se usa el proveedor DEMO: así nunca
   * se mezclan precios ficticios con precios reales en la misma pantalla.
   */
  active(): FlightProvider[] {
    if (this.demoActive) return this.all.filter((p) => p.priceKind === 'demo');
    return this.all.filter((p) => p.priceKind !== 'demo' && p.isConfigured());
  }

  calendarProviders() {
    return this.active().filter((p) => p.capabilities.calendar && p.getDatePairs);
  }

  offerProviders() {
    return this.active().filter((p) => p.capabilities.offers && p.searchOffers);
  }

  info(): ProviderInfo[] {
    return this.all.map((p) => ({
      id: p.id,
      label: p.label,
      configured: p.isConfigured(),
      enabled: p.priceKind === 'demo' ? this.demoActive : !this.demoActive && p.isConfigured(),
      capabilities: p.capabilities,
      priceKind: p.priceKind,
      notes: p.notes,
      ...(p.quota && p.isConfigured() ? { quota: p.quota() } : {}),
    }));
  }
}

export function buildRegistry(cfg: AppConfig, opts: { store?: JsonStore } = {}): ProviderRegistry {
  return new ProviderRegistry(
    [
      new TravelpayoutsProvider(cfg.travelpayouts, cfg.providerTimeoutMs),
      new SerpApiProvider(cfg.serpapi, cfg.providerTimeoutMs, {
        today: () => todayISO(new Date(), cfg.timeZone),
        store: opts.store,
        legFreshMs: cfg.ttl.offersMs,
        syncQuota: Boolean(opts.store),
      }),
      new DuffelProvider(cfg.duffel, cfg.providerTimeoutMs),
      new DemoProvider(),
    ],
    cfg.demoMode,
  );
}
