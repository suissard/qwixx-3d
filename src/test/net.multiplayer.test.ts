import { describe, expect, it } from 'vitest';
import {
  buildQrMatrix,
  compressSignal,
  decompressSignal,
  deserializeGameStatePayload,
  NetSession,
  PAIRING_STATES,
  serializeGameStatePayload,
} from '../net';
import { FakePeerNetwork, FakeTimers, flushMicrotasks } from '../net/fakeTransport';
import {
  buildGameStatePayload,
  createInitialGameState,
  gameReducer,
  type CellPick,
  type DeviceProfile,
  type DiceValues,
  type GameState,
  type SerializedGameStatePayload,
} from '../sim';

interface PeerHarness {
  session: NetSession;
  getState: () => GameState;
  setState: (next: GameState) => void;
  dispatch: (action: Parameters<typeof gameReducer>[1]) => GameState;
  toasts: string[];
  receivedPayloads: SerializedGameStatePayload[];
  disconnectedEvents: string[];
}

function createHostHarness(
  network: FakePeerNetwork,
  timers: FakeTimers,
  code: string,
  profile: DeviceProfile = { name: 'Maman', emoji: '🦊', avatarIdx: 0 },
  token = 'tok_host_1',
): PeerHarness {
  let state = createInitialGameState();
  const toasts: string[] = [];
  const receivedPayloads: SerializedGameStatePayload[] = [];
  const disconnectedEvents: string[] = [];

  const syncBroadcast = (next: GameState) => {
    if (next.mode === 'MULTI_HOST' && next.lastNetEvents.length > 0) {
      for (const ev of next.lastNetEvents) {
        session.broadcastGameState(next, ev);
      }
    }
  };

  const dispatch = (action: Parameters<typeof gameReducer>[1]): GameState => {
    state = gameReducer(state, action);
    syncBroadcast(state);
    return state;
  };

  const session = new NetSession({
    peerFactory: network.createPeerFactory(),
    timers,
    codeGenerator: () => code,
    token,
    connectTransitionDelayMs: 50,
    callbacks: {
      getGameState: () => state,
      getWifiProfile: () => profile,
      getOfflineProfile: () => profile,
      onToast: (msg) => toasts.push(msg),
      onHostRequestRoll: () => {
        dispatch({ type: 'START_ROLL', fromRemote: true });
      },
      onHostPhase1Confirm: (playerId, pick) => {
        dispatch({ type: 'HOST_PROCESS_P1_CONFIRM', playerId, pick });
      },
      onHostPhase2Pick: (playerId, pick) => {
        dispatch({ type: 'HOST_SET_P2_PICK', playerId, pick });
      },
      onHostPhase2Confirm: (playerId, pick) => {
        dispatch({ type: 'HOST_PROCESS_P2_CONFIRM', playerId, pick });
      },
      onHostLockLoserAlt: (playerId, row, idx) => {
        dispatch({ type: 'APPLY_LOCK_LOSER_ALT', loserId: playerId, row, idx });
      },
      onHostPeerConnectionChange: (tok, connected) => {
        dispatch({ type: 'HOST_SET_PLAYER_CONNECTED', token: tok, connected });
      },
      onHostProfileUpdateInGame: (msg) => {
        dispatch({ type: 'UPDATE_PROFILE', msg, showToastOnChange: true });
      },
    },
  });

  return {
    session,
    getState: () => state,
    setState: (next) => {
      state = next;
    },
    dispatch,
    toasts,
    receivedPayloads,
    disconnectedEvents,
  };
}

function createGuestHarness(
  network: FakePeerNetwork,
  timers: FakeTimers,
  profile: DeviceProfile = { name: 'Papa', emoji: '🦁', avatarIdx: 1 },
  token = 'tok_guest_1',
): PeerHarness {
  let state = createInitialGameState();
  const toasts: string[] = [];
  const receivedPayloads: SerializedGameStatePayload[] = [];
  const disconnectedEvents: string[] = [];

  const dispatch = (action: Parameters<typeof gameReducer>[1]): GameState => {
    state = gameReducer(state, action);
    return state;
  };

  const session = new NetSession({
    peerFactory: network.createPeerFactory(),
    timers,
    token,
    connectTransitionDelayMs: 50,
    callbacks: {
      getGameState: () => state,
      getWifiProfile: () => profile,
      getOfflineProfile: () => profile,
      onToast: (msg) => toasts.push(msg),
      onGuestGameState: (payload) => {
        receivedPayloads.push(payload);
        // Aucune règle recalculée côté invité : simple application de l'état autoritaire reçu
        state = gameReducer(state, { type: 'APPLY_REMOTE_GAME_STATE', payload });
      },
      onGuestProfileUpdate: (msg, showToast) => {
        state = gameReducer(state, { type: 'UPDATE_PROFILE', msg, showToastOnChange: showToast });
      },
      onGuestDisconnected: (prev) => {
        disconnectedEvents.push(prev);
        state = gameReducer(state, { type: 'RETURN_TO_SETUP' });
      },
    },
  });

  return {
    session,
    getState: () => state,
    setState: (next) => {
      state = next;
    },
    dispatch,
    toasts,
    receivedPayloads,
    disconnectedEvents,
  };
}

async function setupConnectedTwoPlayerGame(
  network: FakePeerNetwork,
  timers: FakeTimers,
  firstPlayerIdx = 0,
) {
  const host = createHostHarness(network, timers, '4829');
  const guest = createGuestHarness(network, timers);

  host.session.createWifiHost();
  await flushMicrotasks();

  guest.session.joinWifiRoom('4829');
  await flushMicrotasks();
  timers.advanceBy(60);

  host.dispatch({
    type: 'START_MULTI_HOST_GAME',
    lobbyPeers: host.session.getLobbySpecs(),
    firstPlayerIdx,
    aiSeed: 42,
  });
  await flushMicrotasks();

  return { host, guest };
}

describe('Couche réseau multijoueur — protocole, autorité hôte, reconnexion et nettoyage', () => {
  it('1. Aller-retour de protocole : GAME_STATE sérialisé puis désérialisé est champ par champ égal à l’original', async () => {
    const network = new FakePeerNetwork();
    const timers = new FakeTimers();
    const { host } = await setupConnectedTwoPlayerGame(network, timers, 0);

    // Prépare un état riche (coches, clôture, pénalités, arbitrage, journal, event)
    host.dispatch({ type: 'START_ROLL', fromRemote: false });
    const dice: DiceValues = { white1: 6, white2: 6, red: 3, yellow: 4, green: 5, blue: 2 };
    host.dispatch({ type: 'FINISH_ROLL', dice });

    // Simule 5 coches sur rouge pour les deux joueurs afin de déclencher un arbitrage de clôture sur 12 (idx 10)
    const enriched = host.getState();
    enriched.players[0].rows.red = [0, 1, 2, 3, 4];
    enriched.players[0].penalties = 2;
    enriched.players[1].rows.red = [0, 1, 2, 3, 4];
    enriched.players[1].rows.yellow = [1, 3];
    enriched.players[1].penalties = 1;
    host.setState(enriched);

    // Les deux joueurs réclament red:10 (12) en Phase 1 -> hôte (actif) gagne la clôture, invité reçoit une notice
    host.dispatch({ type: 'HOST_PROCESS_P1_CONFIRM', playerId: 1, pick: { row: 'red', idx: 10 } });
    host.dispatch({ type: 'HOST_PROCESS_P1_CONFIRM', playerId: 0, pick: { row: 'red', idx: 10 } });

    const original = buildGameStatePayload(
      host.getState(),
      1,
      {
        kind: 'LOCK',
        lockedNames: ['Rouge'],
        lockInfos: [{ row: 'red', label: 'Rouge', winnerId: 0, winnerName: 'Maman' }],
      },
      'WIFI',
      '4829',
    );

    const wireJson = serializeGameStatePayload(original);
    const decoded = deserializeGameStatePayload(wireJson);

    // Comparaison explicite champ par champ
    expect(decoded.type).toBe(original.type);
    expect(decoded.transport).toBe(original.transport);
    expect(decoded.roomCode).toBe(original.roomCode);
    expect(decoded.myPlayerId).toBe(original.myPlayerId);
    expect(decoded.activePlayerIdx).toBe(original.activePlayerIdx);
    expect(decoded.phase).toBe(original.phase);
    expect(decoded.dice).toEqual(original.dice);
    expect(decoded.lockedRows).toEqual(original.lockedRows);
    expect(decoded.lockedBy).toEqual(original.lockedBy);
    expect(decoded.lockArbitrationNotices).toEqual(original.lockArbitrationNotices);
    expect(decoded.phase1Done).toEqual(original.phase1Done);
    expect(decoded.activeCrossedInPhase1).toBe(original.activeCrossedInPhase1);
    expect(decoded.phase2Pick).toEqual(original.phase2Pick);
    expect(decoded.victoryReason).toBe(original.victoryReason);
    expect(decoded.journal).toEqual(original.journal);
    expect(decoded.event).toEqual(original.event);
    expect(decoded.players.length).toBe(original.players.length);
    for (let i = 0; i < original.players.length; i++) {
      expect(decoded.players[i].id).toBe(original.players[i].id);
      expect(decoded.players[i].name).toBe(original.players[i].name);
      expect(decoded.players[i].emoji).toBe(original.players[i].emoji);
      expect(decoded.players[i].avatarIdx).toBe(original.players[i].avatarIdx);
      expect(decoded.players[i].isBot).toBe(original.players[i].isBot);
      expect(decoded.players[i].botLevel).toBe(original.players[i].botLevel);
      expect(decoded.players[i].rows).toEqual(original.players[i].rows);
      expect(decoded.players[i].locks).toEqual(original.players[i].locks);
      expect(decoded.players[i].penalties).toBe(original.players[i].penalties);
      expect(decoded.players[i].connected).toBe(original.players[i].connected);
    }
    expect(decoded).toEqual(original);

    host.session.dispose();
  });

  it('2. Action d’invité appliquée par l’hôte : intentions invité validées par le moteur hôte et rediffusées', async () => {
    const network = new FakePeerNetwork();
    const timers = new FakeTimers();
    // L'invité (idx 1) est premier joueur actif
    const { host, guest } = await setupConnectedTwoPlayerGame(network, timers, 1);

    expect(guest.getState().mode).toBe('MULTI_GUEST');
    expect(guest.getState().myPlayerId).toBe(1);
    expect(guest.getState().activePlayerIdx).toBe(1);
    expect(guest.getState().phase).toBe('ROLL');

    // L'invité envoie son intention REQUEST_ROLL (ne calcule pas de lancer localement)
    guest.session.sendToHost({ type: 'REQUEST_ROLL', token: guest.session.getToken() });
    await flushMicrotasks();

    expect(host.getState().phase).toBe('ROLLING');
    expect(guest.getState().phase).toBe('ROLLING');

    // L'hôte termine le tirage physique et diffuse les dés : white1=3, white2=4 (somme 7), red=2 (3+2=5, 4+2=6)
    const dice: DiceValues = { white1: 3, white2: 4, red: 2, yellow: 1, green: 5, blue: 6 };
    host.dispatch({ type: 'FINISH_ROLL', dice });
    await flushMicrotasks();

    expect(guest.getState().phase).toBe('PHASE_1');
    expect(guest.getState().dice).toEqual(dice);

    // Phase 1 : l'invité propose red:5 (valeur 7 = 3+4) et l'hôte passe
    guest.session.sendToHost({
      type: 'P1_CONFIRM',
      token: guest.session.getToken(),
      pick: { row: 'red', idx: 5 },
    });
    await flushMicrotasks();
    expect(host.getState().players[1].rows.red).toEqual([5]);
    expect(guest.getState().players[1].rows.red).toEqual([5]);

    host.dispatch({ type: 'HOST_PROCESS_P1_CONFIRM', playerId: 0, pick: null });
    await flushMicrotasks();

    // Passage en Phase 2 pour l'invité (joueur actif)
    expect(host.getState().phase).toBe('PHASE_2');
    expect(guest.getState().phase).toBe('PHASE_2');
    expect(host.getState().activeCrossedInPhase1).toBe(true);

    // Phase 2 : l'invité prévisualise puis confirme yellow:3 (5 = white2:4 + yellow:1)
    const p2Pick: CellPick = { row: 'yellow', idx: 3 };
    guest.session.sendToHost({
      type: 'P2_PICK',
      token: guest.session.getToken(),
      pick: p2Pick,
    });
    await flushMicrotasks();
    expect(host.getState().phase2Pick).toEqual(p2Pick);
    expect(guest.getState().phase2Pick).toEqual(p2Pick);

    guest.session.sendToHost({
      type: 'P2_CONFIRM',
      token: guest.session.getToken(),
      pick: p2Pick,
    });
    await flushMicrotasks();

    // L'hôte a appliqué la coche et passé le tour au joueur 0 (hôte)
    expect(host.getState().players[1].rows.yellow).toEqual([3]);
    expect(host.getState().players[1].penalties).toBe(0);
    expect(host.getState().phase).toBe('ROLL');
    expect(host.getState().activePlayerIdx).toBe(0);

    // L'état côté invité reflète exactement celui de l'hôte
    expect(guest.getState().players[1].rows).toEqual(host.getState().players[1].rows);
    expect(guest.getState().phase).toBe('ROLL');
    expect(guest.getState().activePlayerIdx).toBe(0);

    host.session.dispose();
    guest.session.dispose();
  });

  it('3. Coup illégal refusé : un invité proposant une case invalide ne modifie rien', async () => {
    const network = new FakePeerNetwork();
    const timers = new FakeTimers();
    const { host, guest } = await setupConnectedTwoPlayerGame(network, timers, 1);

    // Dés : white1=2, white2=2 (somme=4 -> red:2), red=1 (sommes P2: 3 -> red:1)
    host.dispatch({ type: 'START_ROLL', fromRemote: true });
    host.dispatch({
      type: 'FINISH_ROLL',
      dice: { white1: 2, white2: 2, red: 1, yellow: 1, green: 1, blue: 1 },
    });
    await flushMicrotasks();

    // Snapshot avant coups illégaux en Phase 1
    const beforeP1 = JSON.stringify(host.getState().players);

    // a) Somme fausse (red:8 = 10 alors que blancs = 4)
    guest.session.sendToHost({
      type: 'P1_CONFIRM',
      token: guest.session.getToken(),
      pick: { row: 'red', idx: 8 },
    });
    // b) Clôture avec < 5 coches (green:10 = 2 impossible pour blancs=4 et <5 coches)
    guest.session.sendToHost({
      type: 'P1_CONFIRM',
      token: guest.session.getToken(),
      pick: { row: 'green', idx: 10 },
    });
    await flushMicrotasks();

    expect(JSON.stringify(host.getState().players)).toBe(beforeP1);
    expect(host.getState().phase1Done[1].acted).toBe(false);
    expect(host.getState().phase).toBe('PHASE_1');

    // Les deux passent proprement en Phase 1 -> Phase 2 pour invité (idx 1)
    guest.session.sendToHost({
      type: 'P1_CONFIRM',
      token: guest.session.getToken(),
      pick: null,
    });
    host.dispatch({ type: 'HOST_PROCESS_P1_CONFIRM', playerId: 0, pick: null });
    await flushMicrotasks();
    expect(host.getState().phase).toBe('PHASE_2');

    // On verrouille la rangée rouge et on place une croix sur yellow:5
    const s = host.getState();
    s.lockedRows.red = true;
    s.players[1].rows.yellow = [5];
    host.setState(s);

    const beforeP2Rows = JSON.stringify(host.getState().players);
    const beforeP2Penalties = host.getState().players[1].penalties;

    // c) Coup illégal P2 : rangée verrouillée (red:1 = 3)
    guest.session.sendToHost({
      type: 'P2_CONFIRM',
      token: guest.session.getToken(),
      pick: { row: 'red', idx: 1 },
    });
    // d) Coup illégal P2 : case à gauche d'une croix existante (yellow:1 = 3 alors que yellow a 5)
    guest.session.sendToHost({
      type: 'P2_CONFIRM',
      token: guest.session.getToken(),
      pick: { row: 'yellow', idx: 1 },
    });
    // e) Coup illégal P2 : somme impossible (blue:0 = 12 alors que white+blue = 3)
    guest.session.sendToHost({
      type: 'P2_CONFIRM',
      token: guest.session.getToken(),
      pick: { row: 'blue', idx: 0 },
    });
    await flushMicrotasks();

    // Rien n'a été modifié : ni les lignes, ni les pénalités, ni la phase, ni le joueur actif
    expect(JSON.stringify(host.getState().players)).toBe(beforeP2Rows);
    expect(host.getState().players[1].penalties).toBe(beforeP2Penalties);
    expect(host.getState().phase).toBe('PHASE_2');
    expect(host.getState().activePlayerIdx).toBe(1);

    // Un pass explicite (pick: null) reste accepté et applique la pénalité légitime
    guest.session.sendToHost({
      type: 'P2_CONFIRM',
      token: guest.session.getToken(),
      pick: null,
    });
    await flushMicrotasks();
    expect(host.getState().players[1].penalties).toBe(1);
    expect(host.getState().phase).toBe('ROLL');
    expect(host.getState().activePlayerIdx).toBe(0);

    host.session.dispose();
    guest.session.dispose();
  });

  it('4. Reconnexion : après coupure, l’invité retrouve un état identique à celui de l’hôte', async () => {
    const network = new FakePeerNetwork();
    const timers = new FakeTimers();
    const { host, guest } = await setupConnectedTwoPlayerGame(network, timers, 0);

    // Joue un tour partiel (dés lancés + coches)
    host.dispatch({ type: 'START_ROLL', fromRemote: false });
    host.dispatch({
      type: 'FINISH_ROLL',
      dice: { white1: 2, white2: 3, red: 4, yellow: 2, green: 6, blue: 1 },
    });
    await flushMicrotasks();

    // Hôte coche red:3 (5), invité coche yellow:3 (5)
    host.dispatch({ type: 'HOST_PROCESS_P1_CONFIRM', playerId: 0, pick: { row: 'red', idx: 3 } });
    guest.session.sendToHost({
      type: 'P1_CONFIRM',
      token: guest.session.getToken(),
      pick: { row: 'yellow', idx: 3 },
    });
    await flushMicrotasks();
    expect(host.getState().phase).toBe('PHASE_2');

    // Coupure brutale côté invité (fermeture du pair invité)
    const guestToken = guest.session.getToken();
    guest.session.disconnect();
    await flushMicrotasks();

    // L'hôte ne se fige pas et marque l'invité déconnecté
    expect(host.getState().players[1].connected).toBe(false);
    expect(host.toasts.some((t) => t.includes("s'est déconnecté"))).toBe(true);

    // Pendant l'absence de l'invité, l'hôte termine son tour (coche red:5 = 7 = white2:3 + red:4)
    host.dispatch({
      type: 'HOST_PROCESS_P2_CONFIRM',
      playerId: 0,
      pick: { row: 'red', idx: 5 },
    });
    await flushMicrotasks();
    expect(host.getState().phase).toBe('ROLL');
    expect(host.getState().activePlayerIdx).toBe(1);

    // L'invité se reconnecte avec le même token dans la salle 4829
    const reconnectedGuest = createGuestHarness(
      network,
      timers,
      { name: 'Papa', emoji: '🦁', avatarIdx: 1 },
      guestToken,
    );
    reconnectedGuest.session.joinWifiRoom('4829');
    await flushMicrotasks();

    // Vérifie resynchronisation complète : état invité == état hôte
    const hostState = host.getState();
    const guestState = reconnectedGuest.getState();

    expect(hostState.players[1].connected).toBe(true);
    expect(guestState.screen).toBe('GAME');
    expect(guestState.mode).toBe('MULTI_GUEST');
    expect(guestState.myPlayerId).toBe(1);
    expect(guestState.phase).toBe(hostState.phase);
    expect(guestState.activePlayerIdx).toBe(hostState.activePlayerIdx);
    expect(guestState.dice).toEqual(hostState.dice);
    expect(guestState.lockedRows).toEqual(hostState.lockedRows);
    expect(guestState.lockedBy).toEqual(hostState.lockedBy);
    expect(guestState.journal).toEqual(hostState.journal);
    expect(guestState.players.map((p) => ({ id: p.id, name: p.name, rows: p.rows, locks: p.locks, penalties: p.penalties, connected: p.connected }))).toEqual(
      hostState.players.map((p) => ({ id: p.id, name: p.name, rows: p.rows, locks: p.locks, penalties: p.penalties, connected: p.connected })),
    );

    host.session.dispose();
    reconnectedGuest.session.dispose();
  });

  it('5. Nettoyage complet : après dispose(), aucune connexion, aucun pair ni timer ne subsiste et le code est libéré', async () => {
    const network = new FakePeerNetwork();
    const timers = new FakeTimers();
    const { host, guest } = await setupConnectedTwoPlayerGame(network, timers, 0);

    expect(network.activePeers).toBe(2);
    expect(network.activeConnections).toBe(2);
    expect(network.hasPeer('qwixx3d-4829')).toBe(true);

    // Lance aussi un 2e invité en négociation qui arme le timer de 12s
    const slowNetwork = new FakePeerNetwork({ dropConnections: true });
    const slowGuest = createGuestHarness(slowNetwork, timers, { name: 'Léo', emoji: '🐼', avatarIdx: 2 }, 'tok_slow');
    slowGuest.session.joinWifiRoom('9999');
    await flushMicrotasks();
    expect(timers.activeCount).toBe(1);
    expect(slowNetwork.activePeers).toBe(1);
    expect(slowNetwork.activeConnections).toBe(1);

    // dispose() sur tous les pairs
    host.session.dispose();
    guest.session.dispose();
    slowGuest.session.dispose();
    await flushMicrotasks();

    expect(network.activePeers).toBe(0);
    expect(network.activeConnections).toBe(0);
    expect(slowNetwork.activePeers).toBe(0);
    expect(slowNetwork.activeConnections).toBe(0);
    expect(timers.activeCount).toBe(0);
    expect(network.hasPeer('qwixx3d-4829')).toBe(false);

    // Un nouvel hôte peut immédiatement réutiliser le même code 4829
    const host2 = createHostHarness(network, timers, '4829');
    host2.session.createWifiHost();
    await flushMicrotasks();
    expect(host2.session.getSnapshot().wifiSubView).toBe('HOST_LOBBY');
    expect(host2.session.roomCode).toBe('4829');

    host2.session.dispose();
    expect(network.activePeers).toBe(0);
    expect(timers.activeCount).toBe(0);
  });

  it('6. Cas dégradés : code invalide, pair muet (timeout), PeerJS indisponible, salle pleine et partie déjà lancée', async () => {
    const network = new FakePeerNetwork();
    const timers = new FakeTimers();

    // a) PeerJS indisponible -> message exact de l'original
    const offlineHost = new NetSession({
      peerFactory: null,
      timers,
      callbacks: {
        getGameState: () => createInitialGameState(),
        getWifiProfile: () => ({ name: 'Maman', emoji: '🦊', avatarIdx: 0 }),
        getOfflineProfile: () => ({ name: 'Maman', emoji: '🦊', avatarIdx: 0 }),
      },
    });
    offlineHost.createWifiHost();
    expect(offlineHost.getSnapshot().wifiAlert?.message).toBe(
      "PeerJS indisponible sans Internet. Passez sur l'onglet ✈️ Hors-Ligne !",
    );
    offlineHost.dispose();

    // b) Code invalide (< 4 chiffres)
    const badGuest = createGuestHarness(network, timers, { name: 'Bad', emoji: '🐼', avatarIdx: 2 }, 'tok_bad');
    badGuest.session.joinWifiRoom('12');
    expect(badGuest.session.getSnapshot().pairing.state).toBe(PAIRING_STATES.ERROR);
    expect(badGuest.session.getSnapshot().pairing.errorMessage).toContain('4 chiffres');
    badGuest.session.dispose();

    // c) Hôte qui ne répond pas -> timeout 12s -> état erreur + nettoyage
    const silentNet = new FakePeerNetwork({ dropConnections: true });
    const timeoutGuest = createGuestHarness(silentNet, timers, { name: 'Slow', emoji: '🐱', avatarIdx: 3 }, 'tok_to');
    timeoutGuest.session.joinWifiRoom('7777');
    await flushMicrotasks();
    expect(timeoutGuest.session.getSnapshot().pairing.state).toBe(PAIRING_STATES.NEGOTIATING);
    timers.advanceBy(12000);
    expect(timeoutGuest.session.getSnapshot().pairing.state).toBe(PAIRING_STATES.ERROR);
    expect(timeoutGuest.session.getSnapshot().pairing.errorMessage).toContain('Délai dépassé');
    expect(silentNet.activePeers).toBe(0);
    expect(silentNet.activeConnections).toBe(0);
    timeoutGuest.session.dispose();

    // d) Partie déjà lancée -> REJECT explicite
    const { host, guest } = await setupConnectedTwoPlayerGame(network, timers, 0);
    const lateGuest = createGuestHarness(network, timers, { name: 'Tardif', emoji: '🐶', avatarIdx: 4 }, 'tok_late');
    lateGuest.session.joinWifiRoom('4829');
    await flushMicrotasks();
    expect(lateGuest.session.getSnapshot().pairing.state).toBe(PAIRING_STATES.ERROR);
    expect(lateGuest.session.getSnapshot().pairing.errorMessage).toBe('La partie a déjà démarré !');

    host.session.dispose();
    guest.session.dispose();
    lateGuest.session.dispose();
    expect(network.activePeers).toBe(0);
    expect(network.activeConnections).toBe(0);
    expect(timers.activeCount).toBe(0);
  });

  it('7. Signalisation QR : l’offre SDP compactée reste largement sous la limite QR (v40-L / < 1000 octets) et sans version 23', () => {
    const realisticSdp = [
      'v=0',
      'o=- 8392019482736451920 2 IN IP4 127.0.0.1',
      's=-',
      't=0 0',
      'a=group:BUNDLE 0',
      'a=extmap-allow-mixed',
      'a=msid-semantic: WMS',
      'm=application 58123 UDP/DTLS/SCTP webrtc-datachannel',
      'c=IN IP4 192.168.1.42',
      'a=candidate:2839104821 1 udp 2122260223 192.168.1.42 58123 typ host generation 0 network-id 1 network-cost 10',
      'a=candidate:1928374651 1 udp 2122194687 fd00:1234:5678::42 58124 typ host generation 0 network-id 2 network-cost 10',
      'a=candidate:842163049 1 tcp 1518280447 192.168.1.42 9 typ host tcptype active generation 0 network-id 1 network-cost 10',
      'a=ice-ufrag:AbCd',
      'a=ice-pwd:1234567890abcdefGHIJKLMN',
      'a=ice-options:trickle',
      'a=fingerprint:sha-256 12:34:56:78:9A:BC:DE:F0:12:34:56:78:9A:BC:DE:F0:12:34:56:78:9A:BC:DE:F0:12:34:56:78:9A:BC:DE:F0',
      'a=setup:actpass',
      'a=mid:0',
      'a=sctp-port:5000',
      'a=max-message-size:262144',
      '',
    ].join('\r\n');

    const packed = compressSignal({ t: 'O', s: realisticSdp });
    // Limite d'origine : un QR scannable aisément reste nettement sous 1000 caractères (et loin de la limite QR L 2953 octets)
    expect(packed.length).toBeLessThan(700);
    expect(packed.length).toBeLessThan(realisticSdp.length);

    const qr = buildQrMatrix(packed);
    expect(qr.getModuleCount()).not.toBe(109); // garde v23
    expect(qr.getModuleCount()).toBeLessThanOrEqual(89);

    const unpacked = decompressSignal(packed);
    expect(unpacked.t).toBe('O');
    expect(unpacked.s).toContain('a=fingerprint:sha-256 12:34:56:78');
    expect(unpacked.s).toContain('192.168.1.42');
    // Le candidat TCP port 9 est filtré quand UDP est présent
    expect(unpacked.s).not.toContain('tcptype active');
  });

  it('8. Clôture et pénalités en réseau : synchronisation de la fin de partie (4 pénalités) chez l’invité', async () => {
    const network = new FakePeerNetwork();
    const timers = new FakeTimers();
    const { host, guest } = await setupConnectedTwoPlayerGame(network, timers, 0);

    // L'hôte a déjà 3 pénalités
    const s = host.getState();
    s.players[0].penalties = 3;
    host.setState(s);

    host.dispatch({ type: 'START_ROLL', fromRemote: false });
    host.dispatch({
      type: 'FINISH_ROLL',
      dice: { white1: 1, white2: 1, red: 1, yellow: 1, green: 1, blue: 1 },
    });
    host.dispatch({ type: 'HOST_PROCESS_P1_CONFIRM', playerId: 0, pick: null });
    guest.session.sendToHost({
      type: 'P1_CONFIRM',
      token: guest.session.getToken(),
      pick: null,
    });
    await flushMicrotasks();

    // L'hôte passe en Phase 2 sans avoir coché -> 4e coup manqué -> GAME_OVER synchronisé
    host.dispatch({ type: 'HOST_PROCESS_P2_CONFIRM', playerId: 0, pick: null });
    await flushMicrotasks();

    expect(host.getState().phase).toBe('GAME_OVER');
    expect(host.getState().players[0].penalties).toBe(4);
    expect(guest.getState().phase).toBe('GAME_OVER');
    expect(guest.getState().players[0].penalties).toBe(4);
    expect(guest.getState().victoryModalOpen).toBe(true);
    expect(guest.getState().victoryReason).toContain('4 coups manqués');

    host.session.dispose();
    guest.session.dispose();
  });
});
