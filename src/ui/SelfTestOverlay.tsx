import { useEffect, useState } from 'react';
import type { SelfTestReport } from '../test/browserSelftest';

export interface SelfTestOverlayProps {
  enabled: boolean;
}

export function SelfTestOverlay({ enabled }: SelfTestOverlayProps) {
  const [open, setOpen] = useState(enabled);
  const [report, setReport] = useState<SelfTestReport | null>(null);

  useEffect(() => {
    if (!enabled) return;
    setOpen(true);
    let cancelled = false;
    void import('../test/browserSelftest').then(async ({ runPortedSelfTests }) => {
      const res = await runPortedSelfTests();
      if (!cancelled) setReport(res);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  if (!enabled || !open) return null;

  return (
    <div
      id="selftest-overlay"
      className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-md"
    >
      <div className="w-full max-w-lg bg-slate-900 border border-white/20 rounded-3xl p-5 shadow-2xl max-h-[90dvh] flex flex-col">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="font-display font-bold text-xl text-white">🧪 Auto-test Qwixx 3D</h2>
          <button
            id="btn-close-selftest"
            type="button"
            onClick={() => setOpen(false)}
            className="btn-3d btn-slate px-3 py-1.5 rounded-xl text-xs font-bold"
          >
            Fermer
          </button>
        </div>

        <div
          id="selftest-summary"
          className={
            !report
              ? 'mb-3 px-3.5 py-2.5 rounded-2xl text-sm font-bold border bg-sky-500/20 border-sky-400/40 text-sky-200'
              : report.failed === 0
                ? 'mb-3 px-3.5 py-2.5 rounded-2xl text-sm font-bold border bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                : 'mb-3 px-3.5 py-2.5 rounded-2xl text-sm font-bold border bg-rose-500/20 border-rose-400/40 text-rose-200'
          }
        >
          {!report
            ? '⏳ Exécution des 24 auto-tests portés…'
            : report.failed === 0
              ? `✅ ${report.passed} / ${report.total} tests réussis (${report.elapsedMs} ms)`
              : `❌ ${report.failed} échec(s) sur ${report.total} tests (${report.elapsedMs} ms)`}
        </div>

        <div id="selftest-results" className="space-y-1.5 overflow-y-auto pr-1 text-xs">
          {report?.results.map((r, idx) => (
            <div
              key={idx}
              className={`px-3 py-2 rounded-xl border ${
                r.ok
                  ? 'bg-slate-800/70 border-white/10 text-slate-200'
                  : 'bg-rose-950/60 border-rose-400/40 text-rose-200'
              }`}
            >
              <div className="font-bold">
                {r.ok ? '✅' : '❌'} {r.name}
              </div>
              {r.error && (
                <div className="mt-1 font-mono text-[11px] text-rose-300 break-all">{r.error}</div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
