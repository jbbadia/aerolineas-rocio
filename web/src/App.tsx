import type { CabinClass, FlightHint, Leg, OffersResponse, ProviderQuota, ProvidersResponse, ReturnOption } from '@rocio/shared';
import { STAY_PRESETS, todayISO, type FlexMode } from '@rocio/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DealsPanel } from './components/DealsPanel';
import { KindBadge } from './components/KindBadge';
import { ThemeToggle } from './components/ThemeToggle';
import { PriceCalendar } from './components/PriceCalendar';
import { Results } from './components/Results';
import { ReturnCalendar } from './components/ReturnCalendar';
import { SearchBar } from './components/SearchBar';
import { Sources } from './components/Sources';
import { api, STATIC_SITE, type SearchParams } from './lib/api';
import { addMonths, dateLong, flightLabel, money, nightsLabel } from './lib/format';
import { externalSearches, monthSearches } from './lib/links';
import { useAsync } from './lib/useAsync';

const MAX_MONTHS_AHEAD = 11;
/** Misma zona horaria que el servidor (APP_TIMEZONE por defecto), para que "hoy" coincida. */
const APP_TZ = 'Europe/Madrid';

/** Estado inicial: ruta principal VLC → IBZ, o lo que venga en la URL (búsquedas compartibles). */
function initialState() {
  const u = new URLSearchParams(window.location.search);
  const iata = (v: string | null, d: string) => (v && /^[A-Za-z]{3}$/.test(v) ? v.toUpperCase() : d);
  // Sin Zod aquí: así no entra en la descarga inicial de la web (unos 24 KB menos en el móvil).
  const flexRaw = u.get('flex');
  const flexOk = flexRaw === 'custom' || (flexRaw != null && flexRaw in STAY_PRESETS);
  const thisMonth = todayISO(new Date(), APP_TZ).slice(0, 7);
  const m = u.get('month');
  const month = m && /^\d{4}-\d{2}$/.test(m) && m >= thisMonth && m <= addMonths(thisMonth, MAX_MONTHS_AHEAD) ? m : thisMonth;
  const num = (k: string) => (u.get(k) != null && Number.isFinite(Number(u.get(k))) ? Number(u.get(k)) : undefined);
  const params: SearchParams = {
    origin: iata(u.get('from'), 'VLC'),
    destination: iata(u.get('to'), 'IBZ'),
    adults: Math.min(9, Math.max(1, num('adults') ?? 1)),
    cabin: (['economy', 'premium_economy', 'business', 'first'].includes(u.get('cabin') ?? '') ? u.get('cabin') : 'economy') as CabinClass,
    flex: flexOk ? (flexRaw as FlexMode) : 'stay_2_3',
    stayMin: num('stayMin'),
    stayMax: num('stayMax'),
  };
  const depart = u.get('depart');
  const ret = u.get('return');
  return {
    params,
    month,
    depart: depart && /^\d{4}-\d{2}-\d{2}$/.test(depart) ? depart : null,
    ret: ret && /^\d{4}-\d{2}-\d{2}$/.test(ret) ? ret : null,
  };
}

export default function App() {
  const init = useMemo(initialState, []);
  const [params, setParams] = useState<SearchParams>(init.params);
  const [month, setMonth] = useState(init.month);
  const [depart, setDepart] = useState<string | null>(init.depart);
  const [ret, setRet] = useState<string | null>(init.ret);
  const [showFlights, setShowFlights] = useState(Boolean(init.depart && init.ret));

  const validRoute = params.origin !== params.destination;
  const paramsKey = JSON.stringify(params);

  const calendar = useAsync((s) => api.calendar(params, month, s), [paramsKey, month], validRoute);
  const returns = useAsync((s) => api.returns(params, depart!, s), [paramsKey, depart], validRoute && depart != null);
  // Solo datos de la consulta actual: nunca el precio de otra ida mientras carga la nueva.
  const selectedReturn = returns.current?.options.find((o) => o.returnDate === ret) ?? null;
  // La web pública no puede buscar vuelos al momento: solo enseña los guardados (✈).
  // Si no consta que esta combinación los tenga (o aún no se sabe), no se piden.
  const flightsAvailable = !STATIC_SITE || selectedReturn?.hasFlights === true;
  const offers = useAsync(
    (s) => api.offers(params, depart!, ret!, s),
    [paramsKey, depart, ret],
    validRoute && showFlights && flightsAvailable && depart != null && ret != null,
  );
  const providers = useAsync<ProvidersResponse>((s) => api.providers(s), []);
  // Cuántas búsquedas gastaría "Ver vuelos" (esta consulta es gratis). Se recalcula tras buscar.
  const cost = useAsync(
    (s) => api.offersCost(params, depart!, ret!, s),
    [paramsKey, depart, ret, offers.data?.generatedAt],
    validRoute && depart != null && ret != null,
  );
  const thisMonth = (providers.data?.today ?? todayISO(new Date(), APP_TZ)).slice(0, 7);
  // Cupo más reciente: llega dentro de cada respuesta (no hace falta volver a pedir /providers).
  const quota = latestQuota([providers.data, calendar.data, returns.data, offers.data, cost.data]);
  const summaryRef = useRef<HTMLElement>(null);

  // Sincroniza la URL para poder compartir/recargar la búsqueda.
  useEffect(() => {
    const u = new URLSearchParams({ from: params.origin, to: params.destination, month, flex: params.flex });
    if (params.adults > 1) u.set('adults', String(params.adults));
    if (params.cabin !== 'economy') u.set('cabin', params.cabin);
    if (params.flex === 'custom') {
      u.set('stayMin', String(params.stayMin ?? ''));
      u.set('stayMax', String(params.stayMax ?? ''));
    }
    if (depart) u.set('depart', depart);
    if (ret) u.set('return', ret);
    window.history.replaceState(null, '', `?${u}`);
  }, [params, month, depart, ret]);

  const changeParams = (next: SearchParams) => {
    setParams(next);
    // Si la ruta es la misma (p. ej. solo cambian los pasajeros), las fechas elegidas siguen valiendo.
    if (next.origin !== params.origin || next.destination !== params.destination) {
      setDepart(null);
      setRet(null);
    }
    setShowFlights(false);
  };

  // Paso 1: elegir la ida. El calendario pasa a mostrar los precios de la vuelta.
  const selectDepart = (date: string) => {
    setDepart(date);
    setRet(null);
    setShowFlights(false);
  };

  // Volver al paso 1 (calendario de idas), en el mes de la ida elegida.
  const changeDepart = () => {
    if (depart) setMonth(depart.slice(0, 7));
    setDepart(null);
    setRet(null);
    setShowFlights(false);
  };

  // Con esta misma ida, la vuelta más barata que sí tiene vuelos guardados (solo web pública).
  const savedReturn = STATIC_SITE
    ? (returns.current?.options ?? [])
        .filter((o) => o.hasFlights && o.price && o.returnDate !== ret)
        .sort((a, b) => a.price!.amount - b.price!.amount)[0] ?? null
    : null;
  const legFlights = summaryFlights(selectedReturn, showFlights ? offers.current : null);
  // Precio de la ida (igual para todas las vueltas cuando son dos billetes solo ida).
  const departPrice =
    returns.current?.options.find((o) => o.outbound)?.outbound ?? calendar.current?.days.find((d) => d.date === depart)?.outbound ?? null;
  // Lo que decía el círculo de la ida en el calendario (total más barato y con qué vuelta).
  const departDay = calendar.current?.days.find((d) => d.date === depart);
  const fromCalendar =
    departDay?.price && departDay.bestReturnDate && departDay.shows !== 'outbound' ? { total: departDay.price, returnDate: departDay.bestReturnDate } : null;
  const idaMode = calendar.current?.days.some((d) => d.shows === 'outbound') ?? false;
  const demo = providers.data?.demoMode ?? calendar.current?.demo ?? false;

  return (
    <div className="app">
      {demo && (
        <div className="demo-banner" role="alert">
          <strong>MODO DEMO</strong> — Los precios y vuelos son <strong>ficticios</strong>. Configura TRAVELPAYOUTS_TOKEN y/o SERPAPI_KEY en{' '}
          <code>server/.env</code> para ver precios reales.
        </div>
      )}
      {STATIC_SITE && <StaticBanner data={providers.data} />}
      <header className="topbar">
        <div className="brand">
          <img className="brand-img" src={`${import.meta.env.BASE_URL}logo.jpg`} alt="" width={720} height={480} />
          <div>
            <h1 className="sr-only">Aerolíneas Rocío</h1>
            <p className="muted small">Encuentra la ida y vuelta más barata</p>
          </div>
        </div>
        <div className="topbar-right">
          <ProviderPills data={providers.data} quota={quota} />
          <ThemeToggle />
        </div>
      </header>

      <main className="main">
        <SearchBar value={params} onChange={changeParams} />
        {!validRoute && (
          <p className="state state-error" role="alert">
            El origen y el destino deben ser distintos.
          </p>
        )}

        <div className="layout">
          <div className="col-main">
            {depart ? (
              <ReturnCalendar
                month={month}
                departDate={depart}
                departPrice={departPrice}
                fromCalendar={fromCalendar}
                stay={calendar.current?.stay ?? null}
                data={returns.current}
                loading={returns.loading}
                error={returns.error}
                selected={ret}
                canGoPrev={month > depart.slice(0, 7)}
                canGoNext={month < addMonths(depart.slice(0, 7), 1)}
                onPrev={() => setMonth((m) => addMonths(m, -1))}
                onNext={() => setMonth((m) => addMonths(m, 1))}
                onSelect={(d) => {
                  setRet(d);
                  setShowFlights(false);
                  // En el móvil el resumen queda debajo del calendario: se lleva la vista al total.
                  if (window.matchMedia('(max-width: 1020px)').matches) {
                    requestAnimationFrame(() => summaryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
                  }
                }}
                onChangeDepart={changeDepart}
                onRetry={returns.reload}
              />
            ) : (
            <PriceCalendar
              month={month}
              data={calendar.current}
              loading={calendar.loading}
              error={calendar.error}
              selectedDate={depart}
              canGoPrev={month > thisMonth}
              canGoNext={month < addMonths(thisMonth, MAX_MONTHS_AHEAD)}
              onPrev={() => setMonth((m) => addMonths(m, -1))}
              onNext={() => setMonth((m) => addMonths(m, 1))}
              onSelect={selectDepart}
              onRetry={calendar.reload}
              emptyHint={
                <div className="external month-empty">
                  <span className="small">
                    Las fuentes gratuitas no tienen precios de este mes todavía (Google solo los da para los próximos ~2 meses). Puedes verlos aquí:
                  </span>
                  <div className="external-links">
                    {monthSearches(params.origin, params.destination, month).map((l) => (
                      <a key={l.id} className="btn btn-ghost" href={l.url} target="_blank" rel="noopener noreferrer" title={l.note}>
                        {l.label} ↗
                      </a>
                    ))}
                  </div>
                </div>
              }
            />
            )}
            <Sources meta={depart ? returns.current : calendar.current} />
          </div>

          <div className="col-side">
            {!depart ? (
              <>
              {calendar.current?.query.month === month && <DealsPanel month={month} days={calendar.current.days} onSelect={selectDepart} />}
              <section className="card hint">
                <h3>¿Cómo funciona?</h3>
                <ol>
                  <li>Pulsa un círculo del calendario para elegir el día de <strong>ida</strong>.</li>
                  <li>Elige la <strong>vuelta</strong> entre las fechas propuestas.</li>
                  <li>Consulta los <strong>vuelos concretos</strong> y reserva.</li>
                </ol>
                <p className="muted small">
                  {idaMode
                    ? 'Con «Cualquier día», cada círculo muestra el precio de la ida más barata de ese día; al elegirla ves el precio de cada vuelta y el total.'
                    : 'Cada círculo muestra el precio total ida y vuelta más bajo encontrado con salida ese día.'}{' '}
                  Los colores se calculan comparando los precios del mes.
                </p>
              </section>
              </>
            ) : (
              <>
                {!ret && (
                  <section className="card hint">
                    <h3>Ahora elige la vuelta</h3>
                    <p>
                      Ida el <strong>{dateLong(depart)}</strong>
                      {departPrice && <> · {money(departPrice)}</>}.
                    </p>
                    <p className="muted small">El calendario muestra el precio de la vuelta de cada día. Pulsa uno para ver el total.</p>
                  </section>
                )}
                {ret && (
                  <section className="card summary" aria-live="polite" ref={summaryRef}>
                    <div className="summary-route">
                      <div>
                        <span className="muted small">Ida</span>
                        <strong>
                          {params.origin} → {params.destination}
                        </strong>
                        <span>{dateLong(depart)}</span>
                      </div>
                      <div>
                        <span className="muted small">Vuelta</span>
                        <strong>
                          {params.destination} → {params.origin}
                        </strong>
                        <span>{dateLong(ret)}</span>
                      </div>
                    </div>
                    {selectedReturn?.outbound && selectedReturn.inbound && (
                      <dl className="summary-breakdown">
                        <div>
                          <dt>
                            Ida
                            <FlightNote hint={legFlights.outbound} />
                          </dt>
                          <dd>{money(selectedReturn.outbound)}</dd>
                        </div>
                        <div>
                          <dt>
                            + Vuelta
                            <FlightNote hint={legFlights.inbound} />
                          </dt>
                          <dd>{money(selectedReturn.inbound)}</dd>
                        </div>
                      </dl>
                    )}
                    <div className="summary-price">
                      <span className="muted small">
                        Total · {selectedReturn ? nightsLabel(selectedReturn.nights) : ''} · {params.adults} {params.adults === 1 ? 'adulto' : 'adultos'} · desde
                      </span>
                      <strong>{returns.loading ? '…' : selectedReturn?.price ? money(selectedReturn.price) : 'Sin precio en calendario'}</strong>
                      <KindBadge kind={selectedReturn?.priceKind ?? null} calendar />
                    </div>
                    {selectedReturn?.price && (
                      <>
                        <p className="muted small calendar-note">
                          Precio aproximado del calendario de Google{STATIC_SITE ? ' (copia diaria)' : ''}: redondeado y puede ir con retraso respecto a
                          la aerolínea.
                        </p>
                        <WhyDifferent />
                      </>
                    )}
                    {!flightsAvailable ? (
                      <div className="no-flights small" role="note">
                        <p>
                          {returns.loading
                            ? 'Comprobando si hay vuelos guardados para estas fechas…'
                            : 'Esta web no puede buscar vuelos al momento y de estas fechas aún no tiene vuelos guardados de los últimos 7 días (los días con ✈ sí los tienen; cada mañana se añaden más). Para verlos ahora, usa Google Flights o Ryanair aquí abajo.'}
                        </p>
                        {!returns.loading && savedReturn && (
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={() => {
                              setRet(savedReturn.returnDate);
                              setShowFlights(false);
                            }}
                          >
                            ✈ Ver la vuelta del {dateLong(savedReturn.returnDate)} ({money(savedReturn.price!)}), que sí tiene vuelos
                          </button>
                        )}
                      </div>
                    ) : (
                      <>
                        <button type="button" className="btn btn-primary btn-lg" onClick={() => (showFlights ? offers.reload() : setShowFlights(true))}>
                          {showFlights ? 'Actualizar vuelos' : quota && noQuota(quota) ? 'Ver precios guardados' : 'Ver vuelos'}
                        </button>
                        <CostHint cost={cost.current?.cost ?? null} quota={quota} />
                      </>
                    )}
                    <div className="external">
                      <span className="muted small">Buscar estas fechas también en:</span>
                      <div className="external-links">
                        {externalSearches({ origin: params.origin, destination: params.destination, depart, ret, adults: params.adults, cabin: params.cabin }).map(
                          (l) => (
                            <a key={l.id} className="btn btn-ghost" href={l.url} target="_blank" rel="noopener noreferrer" title={l.note}>
                              {l.label} ↗
                            </a>
                          ),
                        )}
                      </div>
                      <span className="muted small">Abre la web externa con tu búsqueda. No gasta cupo y funciona siempre.</span>
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        </div>

        {showFlights && flightsAvailable && depart && ret && <Results data={offers.current} loading={offers.loading} error={offers.error} onRetry={offers.reload} />}
      </main>

      <footer className="footer muted small">
        Aerolíneas Rocío compara los precios que ofrecen las fuentes conectadas; no garantiza incluir todas las aerolíneas. Los precios pueden
        cambiar hasta el momento de la reserva.
      </footer>
    </div>
  );
}

function ProviderPills({ data, quota }: { data: ProvidersResponse | null; quota: ProviderQuota | null }) {
  if (!data) return null;
  const enabled = data.providers.filter((p) => p.enabled);
  return (
    <div className="pills" aria-label="Fuentes de datos activas">
      {enabled.length === 0 && <span className="pill pill-off">Sin fuentes configuradas</span>}
      {enabled.map((p) => (
        <span key={p.id} className={`pill pill-${p.priceKind}`} title={p.notes}>
          {p.label}
          {p.quota && <QuotaText q={quota ?? p.quota} />}
        </span>
      ))}
    </div>
  );
}

function noQuota(q: ProviderQuota) {
  return q.monthlyLeft === 0 || q.dailyLeft === 0;
}

/** El cupo de la respuesta más reciente que lo traiga. */
function latestQuota(list: Array<{ quota?: ProviderQuota; generatedAt?: string } | { providers: ProvidersResponse['providers'] } | null>) {
  let best: ProviderQuota | null = null;
  let bestAt = '';
  for (const r of list) {
    if (!r) continue;
    if ('providers' in r) {
      const q = r.providers.find((p) => p.quota)?.quota;
      if (q && !best) best = q;
      continue;
    }
    if (r.quota && (r.generatedAt ?? '') >= bestAt) {
      best = r.quota;
      bestAt = r.generatedAt ?? '~'; // las respuestas sin fecha (coste) son las más recientes
    }
  }
  return best;
}

/** Aviso bajo "Ver vuelos": cuántas búsquedas gratis gasta (UX1). */
function CostHint({ cost, quota }: { cost: number | null; quota: ProviderQuota | null }) {
  if (cost == null || !quota) return null;
  if (noQuota(quota)) {
    return (
      <p className="cost-hint cost-out">
        {quota.monthlyLeft === 0 ? 'Este mes no quedan búsquedas gratis' : 'Hoy no quedan búsquedas gratis'}: se mostrarán los últimos precios guardados. Para el precio actual usa Ryanair, Google Flights o Skyscanner.
      </p>
    );
  }
  if (cost === 0) return <p className="cost-hint cost-free">Gratis: estas fechas ya se buscaron hace poco.</p>;
  return (
    <p className="cost-hint">
      Gasta {cost} de tus {quota.dailyLeft ?? quota.monthlyLeft ?? '…'} búsquedas gratis {quota.dailyLeft != null ? 'de hoy' : 'de este mes'}.
    </p>
  );
}

function QuotaText({ q }: { q: ProviderQuota }) {
  const out = noQuota(q);
  const parts = [q.monthlyLeft != null ? `${q.monthlyLeft} este mes` : null, q.dailyLeft != null ? `${q.dailyLeft}/${q.dailyBudget} hoy` : null].filter(Boolean);
  return (
    <span
      className={`quota${out ? ' quota-out' : ''}`}
      title={
        out
          ? 'Sin búsquedas gratuitas ahora: se muestran los últimos precios guardados y puedes abrir la búsqueda en Ryanair, Google Flights o Skyscanner.'
          : 'Búsquedas gratuitas restantes'
      }
    >
      {' · '}
      {out ? 'sin cupo · precios guardados' : `quedan ${parts.join(' · ')}`}
    </span>
  );
}

/** Aviso de la web pública: de cuándo son los precios, en lenguaje claro. */
function StaticBanner({ data }: { data: ProvidersResponse | null }) {
  if (!data) return null;
  const when = data.snapshotAt
    ? new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(
        new Date(data.snapshotAt),
      )
    : null;
  const routes = (data.snapshotRoutes ?? []).map((r) => r.replace('-', ' ⇄ ')).join(', ');
  const state = data.snapshotState ?? (when ? 'fresh' : 'missing');
  const ext = 'Para el precio exacto de ahora, usa los botones de Google Flights, Ryanair o Skyscanner.';
  return (
    <div className={`static-banner${state === 'fresh' ? '' : ' is-old'}`} role="note">
      {state === 'fresh' && when && (
        <>
          Precios de Google Flights guardados el <strong>{when}</strong>
          {routes && <> para {routes}</>} (se renuevan cada mañana). Pueden haber cambiado. {ext}
        </>
      )}
      {state === 'old' && when && (
        <>
          ⚠️ Estos precios son del <strong>{when}</strong>: la actualización diaria no ha traído precios nuevos y pueden haber cambiado. {ext}
        </>
      )}
      {state === 'expired' && (
        <>
          ⚠️ Los precios guardados{when ? <> (del <strong>{when}</strong>)</> : null} son demasiado antiguos y no se muestran. {ext}
        </>
      )}
      {(state === 'missing' || state === 'error') && <>⚠️ Ahora mismo no hay precios guardados. {ext}</>}
    </div>
  );
}

/** «¿Por qué no coincide con Ryanair?»: las razones reales de una diferencia de precio. */
function WhyDifferent() {
  return (
    <details className="why-different small">
      <summary>¿Por qué no coincide con el precio de Ryanair?</summary>
      <ul>
        <li>
          El precio puede ser de <strong>otra aerolínea</strong> (p. ej. Vueling): Google Flights compara todas. Mira la aerolínea debajo de cada
          precio.
        </li>
        <li>Ida y vuelta son <strong>dos billetes solo ida</strong>, que pueden ser de aerolíneas distintas.</li>
        <li>
          El calendario de Google va <strong>redondeado</strong> y a veces con unas horas de <strong>retraso</strong>.
        </li>
        {STATIC_SITE && <li>En esta web los precios son de la <strong>copia diaria</strong>, no de este momento.</li>}
        <li>El precio no incluye maleta ni asiento: las aerolíneas los cobran aparte.</li>
      </ul>
    </details>
  );
}

/** Aerolínea y vuelo de una parte del precio, o aviso de que aún no se sabe. */
function FlightNote({ hint }: { hint: FlightHint | null }) {
  return hint ? (
    <span className="flight-note">{flightLabel(hint)}</span>
  ) : (
    <span className="flight-note muted" title="Google solo dice la aerolínea al buscar los vuelos de ese día">
      {STATIC_SITE ? 'aerolínea: este día aún no se ha consultado' : 'aerolínea: pulsa «Ver vuelos»'}
    </span>
  );
}

/**
 * Vuelos del desglose del resumen: los que confirma el servidor (búsquedas de
 * vuelos ya hechas) o, si no, los de la combinación más barata de «Ver vuelos»
 * cuando su precio coincide con el total mostrado.
 */
function summaryFlights(o: ReturnOption | null, offers: OffersResponse | null): { outbound: FlightHint | null; inbound: FlightHint | null } {
  let outbound = o?.outboundFlight ?? null;
  let inbound = o?.inboundFlight ?? null;
  if (o?.price && (!outbound || !inbound) && offers?.offers.length) {
    const cheapest = offers.offers.reduce((a, b) => (b.price.amount < a.price.amount ? b : a));
    if (Math.round(cheapest.price.amount) === Math.round(o.price.amount)) {
      outbound ??= legHint(cheapest.outbound);
      inbound ??= legHint(cheapest.inbound);
    }
  }
  return { outbound, inbound };
}

function legHint(l: Leg): FlightHint | null {
  if (!l.segments.length) return null;
  const airline = [...new Set(l.segments.map((s) => s.carrierName))].join(' + ');
  return {
    airline,
    flightNumber: l.segments.length === 1 ? l.segments[0].flightNumber : null,
    departTime: l.departAt?.length >= 16 ? l.departAt.slice(11, 16) : null,
  };
}
