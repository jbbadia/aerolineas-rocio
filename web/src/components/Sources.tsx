import type { ResponseMeta } from '@rocio/shared';

/** Transparencia: qué fuentes se consultaron, cuántos resultados dieron y si fallaron. */
export function Sources({ meta }: { meta: ResponseMeta | null }) {
  if (!meta) return null;
  return (
    <div className="sources">
      {meta.warnings.map((w) => (
        <p key={w} className="warning" role="status">
          ⚠️ {w}
        </p>
      ))}
      {meta.sources.length > 0 && (
        <p className="muted xsmall">
          Fuentes consultadas:{' '}
          {meta.sources.map((s, i) => (
            <span key={s.provider} className={s.ok ? '' : 'source-error'}>
              {i > 0 && ' · '}
              {s.label}: {s.ok ? `${s.count} resultados${s.fromCache ? ' (caché)' : ` en ${s.ms} ms`}` : `error — ${s.error}`}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
