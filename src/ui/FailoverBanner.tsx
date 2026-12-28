import type { FailoverBanner as FailoverBannerData } from '../net';

export interface FailoverBannerProps {
  banner: FailoverBannerData | null;
  onDismiss?: () => void;
  onRetry?: () => void;
}

export function FailoverBanner({ banner, onDismiss, onRetry }: FailoverBannerProps) {
  if (!banner) return null;

  const isError = banner.tone === 'error' || banner.kind === 'RECONNECT_FAILED';
  const toneClasses = isError
    ? 'bg-rose-500/25 border-rose-400/60 text-rose-100'
    : banner.tone === 'warning'
      ? 'bg-amber-500/20 border-amber-400/50 text-amber-100'
      : banner.tone === 'success'
        ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-100'
        : 'bg-sky-500/20 border-sky-400/50 text-sky-100';

  return (
    <div
      id="failover-status-banner"
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      data-failover-kind={banner.kind}
      className={`shrink-0 mx-3 mb-1 px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${toneClasses}`}
    >
      <span className="truncate">{banner.message}</span>
      <div className="flex items-center gap-1.5 shrink-0">
        {(banner.retryable || banner.kind === 'RECONNECT_FAILED') && onRetry && (
          <button
            id="btn-retry-failover-reconnect"
            type="button"
            onClick={onRetry}
            className="px-2.5 py-1 rounded-lg bg-rose-500/40 hover:bg-rose-500/65 border border-rose-300/50 text-white text-[11px] font-bold shrink-0"
          >
            🔄 Réessayer
          </button>
        )}
        {banner.kind === 'HOST_PROMOTED' && onDismiss && (
          <button
            id="btn-dismiss-failover-banner"
            type="button"
            onClick={onDismiss}
            aria-label="Fermer le bandeau"
            className="px-1.5 py-0.5 rounded-lg bg-slate-950/40 hover:bg-slate-950/70 text-[11px] font-bold shrink-0"
          >
            ✕
          </button>
        )}
      </div>
    </div>
  );
}
