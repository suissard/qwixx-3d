export interface RulesModalProps {
  open: boolean;
  onClose: () => void;
}

export function RulesModal({ open, onClose }: RulesModalProps) {
  if (!open) return null;

  return (
    <div
      id="rules-modal"
      className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md"
    >
      <div className="w-full max-w-md bg-slate-900 border border-white/15 rounded-3xl p-5 shadow-2xl max-h-[85dvh] overflow-y-auto">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-display font-bold text-2xl text-amber-300">📖 Règles de Qwixx</h3>
          <button
            id="btn-close-rules"
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-800 text-slate-300 font-bold flex items-center justify-center"
          >
            ✕
          </button>
        </div>

        <div className="space-y-3 text-xs sm:text-sm text-slate-200 leading-relaxed">
          <div className="p-3 rounded-xl bg-slate-800/70 border border-white/10">
            <div className="font-bold text-white mb-1">🎯 Objectif</div>
            Cocher le plus de chiffres possible dans les 4 rangées de couleur. Plus vous avez de
            croix dans une rangée, plus elle rapporte (1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 66, 78
            pts) !
          </div>
          <div className="p-3 rounded-xl bg-slate-800/70 border border-white/10">
            <div className="font-bold text-white mb-1">➡️ Toujours de gauche à droite</div>
            On peut sauter des chiffres, mais{' '}
            <strong>tout chiffre ignoré ne peut plus jamais être coché</strong> (l&apos;application
            les grise automatiquement).
          </div>
          <div className="p-3 rounded-xl bg-slate-800/70 border border-white/10">
            <div className="font-bold text-white mb-1">🎲 Déroulement d&apos;un tour</div>
            <p className="mb-1.5">
              <strong className="text-amber-300">1. Action 1 — Dés blancs (TOUS) :</strong>{' '}
              Additionnez les 2 dés blancs. Chaque joueur peut cocher cette somme dans la couleur de
              son choix (ou passer).
            </p>
            <p className="mb-1.5">
              <strong className="text-emerald-300">
                2. Action 2 — Blanc + Couleur (Actif seul) :
              </strong>{' '}
              Le joueur actif peut additionner 1 dé blanc + 1 dé couleur et cocher la somme dans la
              rangée de cette couleur.
            </p>
            <p>
              <strong className="text-rose-300">⚠️ Coup manqué (-5 pts) :</strong> Si le joueur
              actif ne coche <em>aucune</em> case en Action 1 ni en Action 2, il prend une croix «
              coup manqué ».
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-800/70 border border-white/10">
            <div className="font-bold text-white mb-1">🔒 Clôturer une rangée</div>
            Pour cocher le <strong>dernier chiffre</strong> (12 rouge/jaune, 2 vert/bleu), il faut
            déjà avoir au moins <strong>5 croix</strong> dans cette rangée. Le cadenas est alors
            coché (+1 croix bonus !) et le dé correspondant est retiré du jeu.
          </div>
          <div className="p-3 rounded-xl bg-slate-800/70 border border-white/10">
            <div className="font-bold text-white mb-1">🏁 Fin de la partie</div>
            La partie s&apos;arrête immédiatement dès que <strong>2 rangées sont clôturées</strong>{' '}
            OU qu&apos;un joueur coche son <strong>4ᵉ coup manqué</strong>.
          </div>
        </div>

        <button
          id="btn-close-rules-bottom"
          type="button"
          onClick={onClose}
          className="btn-3d btn-gold w-full mt-4 py-3 rounded-2xl font-display font-bold text-base"
        >
          J&apos;ai compris !
        </button>
      </div>
    </div>
  );
}
