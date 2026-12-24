export interface ConfirmQuitModalProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmQuitModal({ open, onCancel, onConfirm }: ConfirmQuitModalProps) {
  if (!open) return null;

  return (
    <div
      id="confirm-modal"
      className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md"
    >
      <div className="w-full max-w-xs bg-slate-900 border border-white/15 rounded-3xl p-5 shadow-2xl text-center">
        <div className="text-4xl mb-2">🔄</div>
        <h3 className="font-display font-bold text-xl text-white mb-1">Quitter la partie ?</h3>
        <p className="text-xs text-slate-300 mb-4">Les scores actuels seront perdus.</p>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            id="btn-confirm-cancel"
            type="button"
            onClick={onCancel}
            className="btn-3d btn-slate py-2.5 rounded-xl font-bold text-sm"
          >
            Annuler
          </button>
          <button
            id="btn-confirm-yes"
            type="button"
            onClick={onConfirm}
            className="btn-3d btn-danger py-2.5 rounded-xl font-bold text-sm"
          >
            Quitter
          </button>
        </div>
      </div>
    </div>
  );
}
