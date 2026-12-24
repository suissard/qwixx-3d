import jsQR from 'jsqr';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { createElement } from 'react';
import {
  buildQrMatrix,
  compressSignal,
  createPairingMachine,
  decompressSignal,
  extractWifiRoomCode,
  PAIRING_STATES,
} from '../net/qrSignal';
import { isSwSupportedContext, shouldSwBypassUrl } from '../pwa/guards';
import {
  applyProfileUpdateToState,
  applyRowLockInPlace,
  attemptManualCross,
  AVATAR_PRESETS,
  buildGameStatePayload,
  buildLockLoserFeedback,
  buildProfileUpdateMessage,
  canCrossCell,
  canManualCrossCell,
  chooseMove,
  createInitialGameState,
  createPlayerData,
  createSeededRng,
  DEFAULT_NAMES,
  evaluateManualPassState,
  formatLockCelebrationMessage,
  formatPenaltyStatus,
  formatPlayerDisplayName,
  gameReducer,
  getLegalMovesForState,
  getManualLockPriorityList,
  getManualPhase1Order,
  getRowLockerName,
  getRowScore,
  getTotalScore,
  MAX_PLAYER_NAME_LENGTH,
  normalizeLockedBy,
  PROFILE_STORAGE_KEY,
  ProfileStore,
  resolveLockClaims,
  resolveManualSimultaneousLockClaims,
  validateEmojiInput,
  validateManualDiceInput,
  validatePlayerName,
  type AiDecisionState,
  type AiLevel,
  type GameState,
  type LockedBy,
  type LockedRows,
  type ManualRulesStateView,
  type RowKey,
  type StorageLike,
} from '../sim';
import { PlayerStatusStrip } from '../ui/PlayerStatusStrip';

export interface SelfTestItemResult {
  name: string;
  ok: boolean;
  error: string;
}

export interface SelfTestReport {
  total: number;
  passed: number;
  failed: number;
  elapsedMs: number;
  results: SelfTestItemResult[];
}

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(msg || 'Assertion failed');
}

function assertEq(actual: unknown, expected: unknown, msg: string): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg || 'Mismatch'}: attendu ${e}, reçu ${a}`);
}

export async function runPortedSelfTests(): Promise<SelfTestReport> {
  const results: SelfTestItemResult[] = [];
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const test = (name: string, fn: () => void) => {
    try {
      fn();
      results.push({ name, ok: true, error: '' });
    } catch (err) {
      results.push({
        name,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const asyncTest = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
      results.push({ name, ok: true, error: '' });
    } catch (err) {
      results.push({
        name,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  // 1
  test('Règle : une ligne fermée n’accepte plus de croix', () => {
    const lockedRows: LockedRows = { red: true, yellow: false, green: false, blue: false };
    const p = createPlayerData(0, 'Test', 0);
    p.rows.red = [0, 1, 2, 3, 4];
    assert(!canCrossCell(p, 'red', 5, lockedRows), 'red idx 5 devrait être refusé');
    assert(!canCrossCell(p, 'red', 10, lockedRows), 'red idx 10 devrait être refusé');
    assert(canCrossCell(p, 'yellow', 5, lockedRows), 'yellow idx 5 devrait rester autorisé');
  });

  // 2
  test('Règle : ordre strict gauche -> droite et minimum 5 croix pour clôturer', () => {
    const lockedRows: LockedRows = { red: false, yellow: false, green: false, blue: false };
    const p = createPlayerData(0, 'Test', 0);
    p.rows.red = [1, 4];
    assert(!canCrossCell(p, 'red', 4, lockedRows), 'recoche sur 4 interdite');
    assert(!canCrossCell(p, 'red', 2, lockedRows), 'croix à gauche de 4 interdite');
    assert(!canCrossCell(p, 'red', 10, lockedRows), 'clôture interdite avec 2 croix (< 5)');
    p.rows.red = [0, 1, 2, 3, 4];
    assert(canCrossCell(p, 'red', 10, lockedRows), 'clôture autorisée avec 5 croix');
  });

  // 3
  test('Score : calcul exact d’une feuille connue et bornes [0..78]', () => {
    const p = createPlayerData(0, 'Score', 0);
    p.rows.red = [0, 1, 2, 3, 4];
    p.rows.yellow = [1, 3, 5];
    p.rows.green = [0, 1, 2, 3, 4, 10];
    p.locks.green = true;
    p.rows.blue = [];
    p.penalties = 2;
    assertEq(getRowScore(p, 'red'), 15, 'score rouge');
    assertEq(getRowScore(p, 'yellow'), 6, 'score jaune');
    assertEq(getRowScore(p, 'green'), 28, 'score vert avec cadenas');
    assertEq(getRowScore(p, 'blue'), 0, 'score bleu vide');
    assertEq(getTotalScore(p), 39, 'score total attendu 39');
    const pMax = createPlayerData(1, 'Max', 0);
    pMax.rows.red = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    pMax.locks.red = true;
    assertEq(getRowScore(pMax, 'red'), 78, 'borne max 12 croix = 78');
    pMax.rows.red.push(99);
    assertEq(getRowScore(pMax, 'red'), 78, 'borne plafonnée à 78');
  });

  // 4
  test('IA : déterminisme strict avec graine sur les 3 niveaux', () => {
    const st: AiDecisionState = {
      phase: 'PHASE_1',
      player: {
        rows: { red: [0, 1], yellow: [2], green: [], blue: [0, 1, 2, 3, 4] },
        locks: { red: false, yellow: false, green: false, blue: false },
        penalties: 1,
      },
      dice: { white1: 2, white2: 5, red: 3, yellow: 4, green: 6, blue: 2 },
      lockedRows: { red: false, yellow: true, green: false, blue: false },
      isActive: true,
      activeCrossedInPhase1: false,
      lockedCount: 1,
    };
    for (const lvl of ['easy', 'medium', 'hard'] as const satisfies readonly AiLevel[]) {
      assertEq(
        chooseMove(st, lvl, createSeededRng(12345)),
        chooseMove(st, lvl, createSeededRng(12345)),
        `chooseMove non déterministe pour ${lvl}`,
      );
    }
  });

  // 5
  test('IA : les 3 niveaux choisissent uniquement des coups légaux sur un panel de situations', () => {
    const scenarios: AiDecisionState[] = [
      {
        phase: 'PHASE_1',
        player: { rows: { red: [], yellow: [], green: [], blue: [] }, locks: { red: false, yellow: false, green: false, blue: false }, penalties: 0 },
        dice: { white1: 3, white2: 4, red: 2, yellow: 5, green: 1, blue: 6 },
        lockedRows: { red: false, yellow: false, green: false, blue: false },
        isActive: true, activeCrossedInPhase1: false, lockedCount: 0,
      },
      {
        phase: 'PHASE_1',
        player: { rows: { red: [0, 1, 2, 3, 4], yellow: [9], green: [5, 8], blue: [0, 1, 2, 3] }, locks: { red: false, yellow: false, green: false, blue: false }, penalties: 2 },
        dice: { white1: 6, white2: 6, red: 6, yellow: 6, green: 6, blue: 6 },
        lockedRows: { red: true, yellow: false, green: false, blue: false },
        isActive: false, activeCrossedInPhase1: false, lockedCount: 1,
      },
      {
        phase: 'PHASE_2',
        player: { rows: { red: [0, 1, 2, 3, 4], yellow: [0, 1, 2], green: [0, 1, 2, 3], blue: [8] }, locks: { red: false, yellow: false, green: false, blue: false }, penalties: 3 },
        dice: { white1: 6, white2: 1, red: 6, yellow: 4, green: 2, blue: 1 },
        lockedRows: { red: false, yellow: true, green: false, blue: false },
        isActive: true, activeCrossedInPhase1: false, lockedCount: 1,
      },
    ];
    for (const lvl of ['easy', 'medium', 'hard'] as const satisfies readonly AiLevel[]) {
      scenarios.forEach((st, idx) => {
        const legal = getLegalMovesForState(st);
        for (let seed = 1; seed <= 5; seed++) {
          const move = chooseMove(st, lvl, createSeededRng(seed));
          if (move !== null) {
            assert(legal.some((m) => m.row === move.row && m.idx === move.idx), `Coup illégal (${lvl}, ${idx})`);
            assert(!st.lockedRows[move.row], `Coup sur rangée fermée (${lvl}, ${idx})`);
          }
        }
      });
    }
  });

  // 6
  test('IA : partie complète simulée à 3 bots sans aucune illégalité', () => {
    const rng = createSeededRng(2026);
    const roll = () => 1 + Math.floor(rng() * 6);
    const bots = [
      createPlayerData(0, 'B1', 0, null, { isBot: true, botLevel: 'easy' }),
      createPlayerData(1, 'B2', 1, null, { isBot: true, botLevel: 'medium' }),
      createPlayerData(2, 'B3', 2, null, { isBot: true, botLevel: 'hard' }),
    ];
    const lockedRows: LockedRows = { red: false, yellow: false, green: false, blue: false };
    let activeIdx = 0;
    let finished = false;
    for (let turn = 0; turn < 120; turn++) {
      const dice = { white1: roll(), white2: roll(), red: roll(), yellow: roll(), green: roll(), blue: roll() };
      const active = bots[activeIdx];
      let ac = false;
      const p1Locks: RowKey[] = [];
      for (const p of bots) {
        const st1: AiDecisionState = { phase: 'PHASE_1', player: p, dice, lockedRows, isActive: p.id === active.id, activeCrossedInPhase1: false, lockedCount: Object.values(lockedRows).filter(Boolean).length };
        const legal1 = getLegalMovesForState(st1);
        const pk1 = chooseMove(st1, p.botLevel, rng);
        if (pk1 !== null) {
          assert(legal1.some((m) => m.row === pk1.row && m.idx === pk1.idx), 'Coup P1 illégal');
          p.rows[pk1.row].push(pk1.idx);
          if (pk1.idx === 10) { p.locks[pk1.row] = true; p1Locks.push(pk1.row); }
          if (p.id === active.id) ac = true;
        }
      }
      p1Locks.forEach((k) => { lockedRows[k] = true; });
      if (Object.values(lockedRows).filter(Boolean).length >= 2) { finished = true; break; }
      const st2: AiDecisionState = { phase: 'PHASE_2', player: active, dice, lockedRows, isActive: true, activeCrossedInPhase1: ac, lockedCount: Object.values(lockedRows).filter(Boolean).length };
      const legal2 = getLegalMovesForState(st2);
      const pk2 = chooseMove(st2, active.botLevel, rng);
      if (pk2 !== null) {
        assert(legal2.some((m) => m.row === pk2.row && m.idx === pk2.idx), 'Coup P2 illégal');
        active.rows[pk2.row].push(pk2.idx);
        if (pk2.idx === 10) { active.locks[pk2.row] = true; lockedRows[pk2.row] = true; }
        if (Object.values(lockedRows).filter(Boolean).length >= 2) { finished = true; break; }
      } else if (!ac) {
        active.penalties += 1;
        if (active.penalties >= 4) { finished = true; break; }
      }
      activeIdx = (activeIdx + 1) % bots.length;
    }
    assert(finished, 'Partie simulée non terminée en 120 tours');
  });

  // 7
  test('QR Hors-Ligne : compactage SDP + décodage jsQR (normal, inversé, Wi-Fi, garde v23)', () => {
    const sampleSdp = [
      'v=0',
      'o=- 7291048291048291048 2 IN IP4 127.0.0.1',
      's=-',
      't=0 0',
      'a=group:BUNDLE 0',
      'a=extmap-allow-mixed',
      'a=msid-semantic: WMS',
      'm=application 58123 UDP/DTLS/SCTP webrtc-datachannel',
      'c=IN IP4 192.168.1.42',
      'a=candidate:2839104821 1 udp 2122260223 192.168.1.42 58123 typ host generation 0 network-id 1 network-cost 10',
      'a=ice-ufrag:AbCd',
      'a=ice-pwd:1234567890abcdefGHIJKLMN',
      'a=fingerprint:sha-256 12:34:56:78:9A:BC:DE:F0:12:34:56:78:9A:BC:DE:F0:12:34:56:78:9A:BC:DE:F0:12:34:56:78:9A:BC:DE:F0',
      'a=setup:actpass',
      'a=mid:0',
      'a=sctp-port:5000',
      '',
    ].join('\r\n');
    const packedOffer = compressSignal({ t: 'O', s: sampleSdp });
    const unpacked = decompressSignal(packedOffer);
    assertEq(unpacked.t, 'O', 'type SDP');
    assert(unpacked.s.includes('a=ice-ufrag:AbCd') && unpacked.s.includes('192.168.1.42'), 'SDP décompressé');

    const decode = (payload: string, invert = false) => {
      const qr = buildQrMatrix(payload);
      const n = qr.getModuleCount();
      assert(n !== 109, 'Version 23 interdite');
      const cell = 5;
      const margin = 4 * cell;
      const size = n * cell + margin * 2;
      const data = new Uint8ClampedArray(size * size * 4);
      const bg = invert ? [15, 23, 42, 255] : [255, 255, 255, 255];
      const fg = invert ? [248, 250, 252, 255] : [0, 0, 0, 255];
      for (let i = 0; i < size * size; i++) {
        data[i * 4] = bg[0]; data[i * 4 + 1] = bg[1]; data[i * 4 + 2] = bg[2]; data[i * 4 + 3] = bg[3];
      }
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          if (!qr.isDark(r, c)) continue;
          for (let dy = 0; dy < cell; dy++) {
            for (let dx = 0; dx < cell; dx++) {
              const o = ((margin + r * cell + dy) * size + (margin + c * cell + dx)) * 4;
              data[o] = fg[0]; data[o + 1] = fg[1]; data[o + 2] = fg[2]; data[o + 3] = fg[3];
            }
          }
        }
      }
      const decoded = jsQR(data, size, size, { inversionAttempts: 'attemptBoth' });
      assert(decoded && decoded.data === payload, `Échec décodage jsQR (invert=${invert})`);
    };

    decode(packedOffer, false);
    decode(packedOffer, true);
    decode('https://suissard.github.io/qwixx-3d/?room=4829', false);
    const v23Payload = Array.from({ length: 1050 }, (_, i) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[i % 36]).join('');
    decode(v23Payload, false);
  });

  // 8
  test('Connexion : machine à états (transitions légales/illégales, timeout -> erreur, réessayer -> scan)', () => {
    const timerBox: { cb: (() => void) | null } = { cb: null };
    let clearedCount = 0;
    let cleanupCount = 0;
    const pm = createPairingMachine({
      timeoutMs: 12000,
      setTimer: (fn) => { timerBox.cb = fn; return 42; },
      clearTimer: () => { clearedCount += 1; timerBox.cb = null; },
      onCleanup: () => { cleanupCount += 1; },
    });
    assertEq(pm.state, PAIRING_STATES.IDLE, 'état initial');
    assertEq(extractWifiRoomCode('https://suissard.github.io/qwixx-3d/?room=4829'), '4829', 'room URL');
    assertEq(extractWifiRoomCode('1234'), '1234', 'code brut');
    assertEq(extractWifiRoomCode('https://example.com'), null, 'URL invalide');
    let illegal = false;
    try { pm.transition(PAIRING_STATES.IN_GAME); } catch { illegal = true; }
    assert(illegal, 'transition illégale doit échouer');
    pm.transition(PAIRING_STATES.SCAN, { source: 'qr' });
    pm.transition(PAIRING_STATES.DECODING, { roomCode: '4829' });
    assertEq(pm.stepLabel, 'QR lu', 'libellé');
    pm.transition(PAIRING_STATES.NEGOTIATING, { roomCode: '4829' });
    pm.transition(PAIRING_STATES.CONNECTED, { roomCode: '4829' });
    assertEq(clearedCount, 1, 'timer annulé');
    pm.transition(PAIRING_STATES.IN_GAME, { roomCode: '4829' });
    pm.cancel();
    pm.transition(PAIRING_STATES.SCAN);
    pm.transition(PAIRING_STATES.DECODING, { roomCode: '9999' });
    pm.transition(PAIRING_STATES.NEGOTIATING, { roomCode: '9999' });
    const before = cleanupCount;
    timerBox.cb?.();
    assertEq(pm.state, PAIRING_STATES.ERROR, 'timeout -> erreur');
    assert(cleanupCount > before, 'cleanup timeout');
    pm.retry();
    assertEq(pm.state, PAIRING_STATES.SCAN, 'retry -> scan');
  });

  // 9
  test('Profil : persistance localStorage (écriture, relecture, clé absente, exception)', () => {
    const storeMap = new Map<string, string>();
    const mem: StorageLike = {
      getItem: (k) => storeMap.get(k) ?? null,
      setItem: (k, v) => { storeMap.set(k, String(v)); },
    };
    const defLoaded = ProfileStore.load(mem);
    assert(defLoaded.isDefault && defLoaded.name === DEFAULT_NAMES[0] && defLoaded.emoji === AVATAR_PRESETS[0].emoji, 'défaut');
    const saved = ProfileStore.save({ name: 'Sophie', emoji: '🦉', avatarIdx: 4 }, mem);
    assert(saved.saved && storeMap.has(PROFILE_STORAGE_KEY), 'sauvegarde');
    const reloaded = ProfileStore.load(mem);
    assert(!reloaded.isDefault && reloaded.name === 'Sophie' && reloaded.emoji === '🦉', 'relecture');
    const throwing: StorageLike = {
      getItem: () => { throw new Error('SecurityError'); },
      setItem: () => { throw new Error('QuotaExceededError'); },
    };
    assert(!ProfileStore.load(throwing).persisted, 'fallback load');
    assert(!ProfileStore.save({ name: 'Test', emoji: '🚀' }, throwing).saved, 'fallback save');
  });

  // 10
  test('Profil : validation du nom (vide refusé, max 14) et de l’émoji (texte refusé, composé accepté)', () => {
    const empty = validatePlayerName('   ', 'Maman');
    assert(!empty.valid && empty.value === 'Maman', 'vide refusé');
    const long = validatePlayerName('  Jean-Christophe  ', 'Maman');
    assert(long.valid && Array.from(long.value).length === MAX_PLAYER_NAME_LENGTH, 'max 14');
    assert(!validateEmojiInput('abc', '🦊').valid, 'texte refusé');
    assert(!validateEmojiInput('123', '🦊').valid, 'chiffres refusés');
    assert(validateEmojiInput('👨‍👩‍👧‍👦', '🦊').valid, 'famille ZWJ');
    assert(validateEmojiInput('🧙‍♀️', '🦊').valid, 'mage ZWJ');
    assert(validateEmojiInput('🏳️‍🌈', '🦊').valid, 'drapeau');
    assert(validateEmojiInput('👍🏽', '🦊').valid, 'teint');
  });

  // 11
  test('Profil : propagation multi sérialisable, id stable, feuille/score préservés et noms dupliqués lisibles', () => {
    const p0 = createPlayerData(0, 'Alex', 0, 'tok0');
    const p1 = createPlayerData(1, 'Ancien', 2, 'tok1', { emoji: '🦁' });
    p1.rows.red = [0, 1, 2, 3, 4];
    p1.rows.blue = [0, 2];
    p1.penalties = 1;
    const scoreBefore = getTotalScore(p1);
    const msg = buildProfileUpdateMessage({ playerId: 1, token: 'tok1', name: 'Alex', emoji: '🦉', avatarIdx: 4 });
    const roundTrip = JSON.parse(JSON.stringify(msg)) as typeof msg;
    const next = applyProfileUpdateToState({ ...createInitialGameState(), screen: 'GAME', players: [p0, p1] }, roundTrip);
    assertEq(getTotalScore(next.players[1]), scoreBefore, 'score préservé');
    assertEq(formatPlayerDisplayName(next.players[0], next.players), 'Alex #1', 'homonyme 1');
    assertEq(formatPlayerDisplayName(next.players[1], next.players), 'Alex #2', 'homonyme 2');
  });

  // 12
  test('Saisie : validation des dés (bornes 1–6, non entiers/incomplets refusés) et somme des blancs', () => {
    const ok = validateManualDiceInput({ white1: 3, white2: 5, red: 2, yellow: 6, green: 1, blue: 4 });
    assert(ok.valid && ok.whiteSum === 8, 'saisie valide');
    assert(!validateManualDiceInput({ white1: 0, white2: 4, red: 2, yellow: 3, green: 5, blue: 6 }).valid, '0 refusé');
    assert(!validateManualDiceInput({ white1: 3, white2: 7, red: 2, yellow: 3, green: 5, blue: 6 }).valid, '7 refusé');
    assert(!validateManualDiceInput({ white1: 3.5, white2: 4, red: 2, yellow: 3, green: 5, blue: 6 }).valid, 'flottant refusé');
    assert(!validateManualDiceInput({ white1: 3, white2: 4, red: 2, yellow: 3, green: 5, blue: null }).valid, 'null refusé');
    assert(validateManualDiceInput({ white1: 6, white2: 6, red: null, yellow: 2, green: 3, blue: 4 }, { red: true }).valid, 'rangée verrouillée exemptée');
  });

  // 13
  test('Saisie : ordre des tours (actif -> autres dans l’ordre -> joueur suivant) et correction des dés', () => {
    const players = [createPlayerData(0, 'Maman', 0), createPlayerData(1, 'Papa', 1), createPlayerData(2, 'Léo', 2), createPlayerData(3, 'Emma', 3)];
    assertEq(getManualPhase1Order(players, 2), [2, 3, 0, 1], 'ordre depuis 2');
    let st: GameState = { ...createInitialGameState(), screen: 'GAME', mode: 'MANUAL', players, activePlayerIdx: 1, viewingPlayerIdx: 1, phase: 'MANUAL_INPUT', manualDiceDraft: { white1: 3, white2: 4, red: 2, yellow: 5, green: 1, blue: 6 } };
    st = gameReducer(st, { type: 'SUBMIT_MANUAL_DICE' });
    assertEq(st.phase, 'PHASE_1', 'PHASE_1');
    st = gameReducer(st, { type: 'CONFIRM_PHASE_1' });
    st = gameReducer(st, { type: 'TAP_CELL', row: 'red', idx: 5 });
    st = gameReducer(st, { type: 'CONFIRM_PHASE_1' });
    st = gameReducer(st, { type: 'CORRECT_MANUAL_DICE' });
    assertEq(st.phase, 'MANUAL_INPUT', 'retour MANUAL_INPUT');
    assertEq(st.players[2].rows.red, [], 'annulation croix');
  });

  // 14
  test('Saisie : verrouillage prioritaire (actif puis ordre du tour), refus explicite et coups restants', () => {
    const p0 = createPlayerData(0, 'Maman', 0);
    const p1 = createPlayerData(1, 'Papa', 1);
    const p2 = createPlayerData(2, 'Léo', 2);
    p0.rows.red = [0, 1, 2, 3, 4];
    p1.rows.red = [0, 1, 2, 3, 4];
    p2.rows.red = [0, 1, 2, 3, 4];
    p2.rows.yellow = [0, 1, 2, 3, 4];
    assertEq(getManualLockPriorityList([p0, p1, p2], 1, 'red', 12).map((x) => x.playerId), [1, 2, 0], 'priorité');
    const sim: ManualRulesStateView & { lockedBy: LockedBy } = {
      players: [p0, p1, p2], activePlayerIdx: 1, phase: 'PHASE_1',
      dice: { white1: 6, white2: 6, red: 2, yellow: 3, green: 4, blue: 5 },
      lockedRows: { red: false, yellow: false, green: false, blue: false },
      lockedBy: { red: null, yellow: null, green: null, blue: null },
    };
    const resList = resolveManualSimultaneousLockClaims(sim, [{ playerId: 2, row: 'red', idx: 10 }, { playerId: 1, row: 'red', idx: 10 }]);
    assert(resList.find((r) => r.claim.playerId === 1)!.result.ok, 'Papa verrouille');
    assert(resList.find((r) => r.claim.playerId === 2)!.result.message.includes('déjà verrouillée par Papa'), 'refus explicite');
    assert(attemptManualCross(sim, 2, 'yellow', 10).ok, 'coup alternatif valide');
  });

  // 15
  test('Saisie : le joueur qui a verrouillé peut cocher la dernière case, les autres non', () => {
    const p0 = createPlayerData(0, 'Maman', 0);
    const p1 = createPlayerData(1, 'Papa', 1);
    p0.rows.red = [0, 1, 2, 3, 4];
    p1.rows.red = [0, 1, 2, 3, 4];
    const st: ManualRulesStateView & { lockedBy: LockedBy } = {
      players: [p0, p1], activePlayerIdx: 0, phase: 'PHASE_1',
      dice: { white1: 6, white2: 6, red: 3, yellow: 4, green: 5, blue: 2 },
      lockedRows: { red: true, yellow: false, green: false, blue: false },
      lockedBy: { red: 0, yellow: null, green: null, blue: null },
    };
    assert(canManualCrossCell(st, p0, 'red', 10), 'verrouilleur autorisé');
    assert(!canManualCrossCell(st, p1, 'red', 10), 'autre refusé');
    assert(!attemptManualCross(st, 1, 'red', 10).ok, 'tentative refusée');
    assert(attemptManualCross(st, 0, 'red', 10).ok, 'verrouilleur coche 10');
  });

  // 16
  test('Saisie : détection « aucun coup possible » sur un panel de feuilles (dont feuille fermée)', () => {
    const active = createPlayerData(0, 'Maman', 0);
    const pAllLocked = createPlayerData(1, 'Papa', 1);
    const passClosed = evaluateManualPassState({
      players: [active, pAllLocked], activePlayerIdx: 0, phase: 'PHASE_1',
      dice: { white1: 3, white2: 4, red: 2, yellow: 5, green: 1, blue: 6 },
      lockedRows: { red: true, yellow: true, green: true, blue: true },
      lockedBy: { red: 0, yellow: 0, green: 0, blue: 0 },
    }, pAllLocked);
    assert(passClosed.highlightPass && !passClosed.hasLegalMoves, 'Passer mis en avant');
  });

  // 17
  test('Arbitrage clôture : 2 joueurs sur la même rangée -> le lanceur gagne, le perdant garde sa croix du 10', () => {
    const p0 = createPlayerData(0, 'Maman', 0);
    const p1 = createPlayerData(1, 'Papa', 1);
    p0.rows.red = [0, 1, 2, 3, 4];
    p1.rows.red = [0, 1, 2, 3, 4];
    let st: GameState = {
      ...createInitialGameState(), screen: 'GAME', mode: 'LOCAL', players: [p0, p1],
      activePlayerIdx: 1, viewingPlayerIdx: 0, phase: 'PHASE_1',
      dice: { white1: 6, white2: 6, red: 2, yellow: 3, green: 4, blue: 5 },
      phase1Order: [1, 0],
      phase1Done: { 0: { acted: false, pick: { row: 'red', idx: 10 } }, 1: { acted: false, pick: null } },
    };
    st = gameReducer(st, { type: 'CONFIRM_PHASE_1' });
    st = { ...st, viewingPlayerIdx: 1, phase1Done: { ...st.phase1Done, 1: { acted: false, pick: { row: 'red', idx: 10 } } } };
    st = gameReducer(st, { type: 'CONFIRM_PHASE_1' });
    assertEq(st.lockedBy.red, 1, 'Papa gagne');
    assert(st.players[0].rows.red.includes(10) && !st.players[0].locks.red, 'Maman garde sa croix sans cadenas');
    assert(formatLockCelebrationMessage([{ row: 'red', label: 'Rouge', winnerId: 1, winnerName: 'Papa' }]).includes('🔒 Ligne rouge clôturée par Papa'), 'célébration');
  });

  // 18
  test('Arbitrage clôture : 3 joueurs, ordre d’arrivée ≠ ordre de tour -> suit l’ordre de tour', () => {
    const players = [createPlayerData(0, 'Maman', 0), createPlayerData(1, 'Papa', 1), createPlayerData(2, 'Léo', 2)];
    const r1 = resolveLockClaims([{ row: 'red', playerId: 0, seq: 1 }, { row: 'red', playerId: 2, seq: 2 }, { row: 'red', playerId: 1, seq: 3 }], players, 1);
    assertEq(r1[0].winnerId, 1, 'Papa gagne');
    assertEq(r1[0].losers, [2, 0], 'ordre des perdants');
  });

  // 19
  test('Arbitrage clôture : perdant avec autre coup légal vs perdant sans autre coup', () => {
    const w = createPlayerData(0, 'Maman', 0);
    const l1 = createPlayerData(1, 'Papa', 1);
    const l2 = createPlayerData(2, 'Léo', 2);
    w.rows.red = [0, 1, 2, 3, 4, 10]; w.locks.red = true;
    l1.rows.red = [0, 1, 2, 3, 4, 10]; l1.rows.yellow = [0, 1, 2, 3, 4];
    l2.rows.red = [0, 1, 2, 3, 4, 10]; l2.rows.yellow = [0, 1]; l2.rows.green = [0]; l2.rows.blue = [0];
    const st: ManualRulesStateView = {
      players: [w, l1, l2], activePlayerIdx: 0, phase: 'PHASE_1',
      dice: { white1: 6, white2: 6, red: 2, yellow: 3, green: 4, blue: 5 },
      lockedRows: { red: true, yellow: false, green: false, blue: false },
      lockedBy: { red: 0, yellow: null, green: null, blue: null },
    };
    assert(buildLockLoserFeedback(st, 'red', 0, 1, 'PHASE_1').hasAlternative, 'alternative présente');
    assert(!buildLockLoserFeedback(st, 'red', 0, 2, 'PHASE_1').hasAlternative, 'aucune alternative');
  });

  // 20
  test('Arbitrage clôture : lockedBy survit à la sérialisation/désérialisation et compatibilité état ancien', () => {
    const p0 = createPlayerData(0, 'Maman', 0);
    const p1 = createPlayerData(1, 'Papa', 1);
    const st = { ...createInitialGameState(), players: [p0, p1] };
    applyRowLockInPlace(st, 'red', 1);
    const rt = JSON.parse(JSON.stringify(buildGameStatePayload(st, 0))) as { lockedBy: LockedBy };
    assertEq(normalizeLockedBy(rt.lockedBy).red, 1, 'round-trip lockedBy');
    assertEq(getRowLockerName({ players: [p0, p1] }, 'red'), 'un autre joueur', 'compatibilité ascendante');
  });

  // 21
  test('HUD pénalités : formatPenaltyStatus couvre 0, 3, 4 et valeurs hors bornes sans jamais NaN', () => {
    assertEq(formatPenaltyStatus(0).state, 'neutral', '0 neutre');
    assertEq(formatPenaltyStatus(3).state, 'warning', '3 alerte');
    assertEq(formatPenaltyStatus(4).badgeLabel, 'ÉLIMINÉ', '4 éliminé');
    for (const bad of [-3, 99, NaN, undefined, null, 'abc']) {
      const sb = formatPenaltyStatus(bad);
      assert(!Number.isNaN(sb.count) && !sb.text.includes('NaN'), `sans NaN (${String(bad)})`);
    }
  });

  // 22
  test('HUD bandeau joueurs : rend 2 à 5 joueurs sans identifiant DOM dupliqué', () => {
    const host = document.createElement('div');
    const root = createRoot(host);
    try {
      for (let count = 2; count <= 5; count++) {
        const players = Array.from({ length: count }, (_, i) => {
          const p = createPlayerData(i, DEFAULT_NAMES[i] || `Joueur ${i + 1}`, i, null, { isBot: i === count - 1 });
          p.penalties = i === 1 ? 3 : i === 2 ? 4 : i % 2;
          if (i === 0) p.locks.red = true;
          return p;
        });
        flushSync(() => {
          root.render(
            createElement(PlayerStatusStrip, {
              players,
              activePlayerIdx: 0,
              viewingPlayerIdx: 0,
              phase: 'ROLL',
              phase1Done: {},
              currentTempPick: null,
            }),
          );
        });
        assertEq(host.querySelectorAll('.player-pill').length, count, `${count} pastilles`);
        const ids = new Set<string>();
        host.querySelectorAll('[id]').forEach((el) => {
          assert(!ids.has(el.id), `ID dupliqué : ${el.id}`);
          ids.add(el.id);
        });
      }
    } finally {
      root.unmount();
    }
  });

  // 23
  await asyncTest('PWA : manifest déclaré (chemins relatifs), métadonnées et icônes accessibles', async () => {
    const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    assert(manifestLink, 'balise <link rel="manifest"> manquante');
    const rawHref = manifestLink!.getAttribute('href') || '';
    assert(rawHref.length > 0 && !rawHref.startsWith('/'), 'href manifest relatif');
    const viewport = document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '';
    assert(viewport.includes('viewport-fit=cover'), 'viewport-fit=cover');

    if (typeof window !== 'undefined' && window.location.protocol !== 'file:' && typeof fetch === 'function') {
      const res = await fetch(manifestLink!.href, { cache: 'no-store' });
      assert(res.ok, `fetch manifest (${res.status})`);
      const manifest = (await res.json()) as {
        name: string;
        short_name: string;
        start_url: string;
        scope: string;
        display: string;
        icons: Array<{ src: string; purpose: string }>;
      };
      assert(manifest.name && manifest.short_name, 'name/short_name');
      assertEq(manifest.display, 'standalone', 'standalone');
      for (const ic of manifest.icons) {
        const iconRes = await fetch(new URL(ic.src, manifestLink!.href).href, { cache: 'no-store' });
        assert(iconRes.ok, `icône ${ic.src}`);
      }
    }
  });

  // 24
  test('PWA : contexte sécurisé SW (no-op file://) et non-interception Multi Wi-Fi', () => {
    assert(!isSwSupportedContext({ protocol: 'file:', hostname: '' }), 'file:// no-op');
    assert(isSwSupportedContext({ protocol: 'https:', hostname: 'suissard.github.io' }), 'https autorisé');
    assert(isSwSupportedContext({ protocol: 'http:', hostname: 'localhost' }), 'localhost autorisé');
    assert(!isSwSupportedContext({ protocol: 'http:', hostname: 'example.com' }), 'http distant refusé');
    assert(shouldSwBypassUrl('https://0.peerjs.com/peerjs/id?ts=123'), 'PeerJS bypass');
    assert(!shouldSwBypassUrl('https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js'), 'CDN cacheable');
  });

  const elapsedMs = Math.round(
    (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0,
  );
  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  return { total: results.length, passed, failed, elapsedMs, results };
}
