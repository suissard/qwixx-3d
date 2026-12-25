import { useEffect, useState } from 'react';

export interface PasteCodeModalProps {
  open: boolean;
  title: string;
  onSubmit: (value: string) => void;
  onClose: () => void;
}

export function PasteCodeModal({ open, title, onSubmit, onClose }: PasteCodeModalProps) {
  const [text, setText] = useState('');

  useEffect(() => {
    if (open) setText('');
  }, [open]);

  if (!open) return null;

  const handleSubmit = () => {
    const trimmed = text.trim();
    onClose();
    if (trimmed) onSubmit(trimmed);
  };

  return (
    <div
      id="paste-code-modal"
      className="fixed inset-0 z-[88] flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md"
    >
      <div className="w-full max-w-sm bg-slate-900 border border-white/20 rounded-3xl p-4 shadow-2xl space-y-3">
        <div className="flex items-center justify-between">
          <h3 id="paste-modal-title" className="font-display font-bold text-lg text-amber-300">
            {title}
          </h3>
          <button
            id="btn-close-paste-modal"
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-800 text-slate-300 font-bold flex items-center justify-center"
          >
            ✕
          </button>
        </div>

        <textarea
          id="paste-code-textarea"
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Collez ici le code copié depuis l'autre téléphone..."
          className="w-full rounded-xl bg-slate-950 border border-white/15 p-2.5 text-xs text-white font-mono focus:outline-none focus:border-amber-400"
        />

        <div className="grid grid-cols-2 gap-2">
          <button
            id="btn-cancel-paste"
            type="button"
            onClick={onClose}
            className="btn-3d btn-slate py-2.5 rounded-xl text-xs font-bold"
          >
            Annuler
          </button>
          <button
            id="btn-submit-paste"
            type="button"
            onClick={handleSubmit}
            className="btn-3d btn-emerald py-2.5 rounded-xl text-xs font-bold"
          >
            Valider le code
          </button>
        </div>
      </div>
    </div>
  );
}
