import type { FailoverBanner as FailoverBannerData } from '../net';

export interface FailoverBannerProps {
  banner: FailoverBannerData | null;
  onDismiss?: () => void;
}

export function FailoverBanner({ banner, onDismiss }: FailoverBannerProps) {
  if (!banner) return null;

  const toneClasses =
    banner.tone === 'warning'
      ? 'bg-amber-500/20 border-amber-400/50 text-amber-100'
      : banner.tone === 'success'
        ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-100'
        : 'bg-sky-500/20 border-sky-400/50 text-sky-100';

  return (
    <div
      id="failover-status-banner"
      role="status"
      aria-live="polite"
      data-failover-kind={banner.kind}
      className={`shrink-0 mx-3 mb-1 px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${toneClasses}`}
    >
      <span className="truncate">{banner.message}</span>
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
  );
}
