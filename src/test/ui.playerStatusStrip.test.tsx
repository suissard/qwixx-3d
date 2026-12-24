import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createPlayerData, DEFAULT_NAMES } from '../sim';
import { PlayerStatusStrip } from '../ui/PlayerStatusStrip';

describe('Composant PlayerStatusStrip (bandeau joueurs)', () => {
  // Cas legacy #22
  it('HUD bandeau joueurs : rend 2 à 5 joueurs sans identifiant DOM dupliqué', () => {
    for (let count = 2; count <= 5; count++) {
      const players = Array.from({ length: count }, (_, i) => {
        const p = createPlayerData(i, DEFAULT_NAMES[i] || `Joueur ${i + 1}`, i, null, {
          isBot: i === count - 1,
        });
        p.penalties = i === 1 ? 3 : i === 2 ? 4 : i % 2;
        if (i === 0) p.locks.red = true;
        return p;
      });

      const { container, unmount } = render(
        <PlayerStatusStrip
          players={players}
          activePlayerIdx={0}
          viewingPlayerIdx={0}
          phase="ROLL"
          phase1Done={{}}
          currentTempPick={null}
        />,
      );

      const pills = container.querySelectorAll('.player-pill');
      expect(pills).toHaveLength(count);

      const seenIds = new Set<string>();
      container.querySelectorAll('[id]').forEach((el) => {
        expect(seenIds.has(el.id)).toBe(false);
        seenIds.add(el.id);
      });

      const html = container.innerHTML;
      expect(html).toContain('❌ 0/4');
      expect(html).toContain('❌ 3/4');
      if (count >= 3) {
        expect(html).toContain('ÉLIMINÉ');
        expect(html).toContain('data-penalty-state="eliminated"');
      }
      expect(html).toContain('🔒');

      unmount();
    }
  });
});
