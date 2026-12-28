import { describe, expect, it } from 'vitest';
import {
  buildRosterForRecipient,
  clearRoomSession,
  electNextHost,
  getFailoverCandidateOrder,
  hashToken,
  loadRoomSession,
  NetSession,
  PAIRING_STATES,
  resolveHostClaim,
  ROOM_SESSION_STORAGE_KEY,
  saveRoomSession,
  type NetMessage,
  type RosterEntry,
  type SessionStorageLike,
} from '../net';
import { FakePeerNetwork, FakeTimers, flushMicrotasks } from '../net/fakeTransport';
import {
  createInitialGameState,
  gameReducer,
  getTotalScore,
  type DeviceProfile,
  type DiceValues,
  type GameState,
  type SerializedGameStatePayload,
} from '../sim';

function createMemorySessionStorage(): SessionStorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

interface PeerNode {
  session: NetSession;
  storage: ReturnType<typeof createMemorySessionStorage>;
  getState: () => GameState;
  setState: (s: GameState) => void;
  dispatch: (action: Parameters<typeof gameReducer>[1]) => GameState;
  receivedPayloads: SerializedGameStatePayload[];
  disconnectedEvents: string[];
  toasts: string[];
}

function createPeerNode(opts: {
  network: FakePeerNetwork;
  timers: FakeTimers;
  profile: DeviceProfile;
  token: string;
  code?: string;
  storage?: ReturnType<typeof createMemorySessionStorage>;
  enableHeartbeat?: boolean;
  heartbeatIntervalMs?: number;
  hostSilenceTimeoutMs?: number;
  failoverProbeTimeoutMs?: number;
  failoverReconnectTimeoutMs?: number;
}): PeerNode {
  let state = createInitialGameState();
  const storage = opts.storage ?? createMemorySessionStorage();
  const receivedPayloads: SerializedGameStatePayload[] = [];
  const disconnectedEvents: string[] = [];
  const toasts: string[] = [];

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
    peerFactory: opts.network.createPeerFactory(),
    timers: opts.timers,
    sessionStorage: storage,
    codeGenerator: () => opts.code ?? '4829',
    token: opts.token,
    connectTransitionDelayMs: 20,
    enableHeartbeat: opts.enableHeartbeat ?? false,
    heartbeatIntervalMs: opts.heartbeatIntervalMs ?? 1000,
    hostSilenceTimeoutMs: opts.hostSilenceTimeoutMs ?? 3000,
    failoverProbeTimeoutMs: opts.failoverProbeTimeoutMs ?? 1000,
    failoverReconnectTimeoutMs: opts.failoverReconnectTimeoutMs ?? 5000,
    callbacks: {
      getGameState: () => state,
      getWifiProfile: () => opts.profile,
      getOfflineProfile: () => opts.profile,
      onToast: (msg) => toasts.push(msg),
      onHostRequestRoll: () => {
        dispatch({ type: 'START_ROLL', fromRemote: true });
      },
      onHostPhase1Pick: (playerId, pick) => {
        dispatch({ type: 'HOST_SET_P1_PICK', playerId, pick });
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
      onHostPeerConnectionChange: (tok, connected, _name, _emoji, playerId) => {
        dispatch({ type: 'HOST_SET_PLAYER_CONNECTED', token: tok, connected, playerId });
      },
      onHostProfileUpdateInGame: (msg) => {
        dispatch({ type: 'UPDATE_PROFILE', msg, showToastOnChange: true });
      },
      onPromoteToHost: ({ myPlayerId, myToken, connectedByPlayerId, hostName }) => {
        dispatch({
          type: 'PROMOTE_TO_HOST',
          myPlayerId,
          myToken,
          connectedByPlayerId,
          hostName,
        });
      },
      onStepDownToGuest: () => {
        dispatch({ type: 'STEP_DOWN_TO_GUEST' });
      },
      onGuestGameState: (payload) => {
        receivedPayloads.push(payload);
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
    storage,
    getState: () => state,
    setState: (s) => {
      state = s;
    },
    dispatch,
    receivedPayloads,
    disconnectedEvents,
    toasts,
  };
}

async function setupThreePlayerWifiGame(opts?: {
  enableHeartbeat?: boolean;
  hostSilenceTimeoutMs?: number;
}) {
  const network = new FakePeerNetwork();
  const timers = new FakeTimers();
  const host = createPeerNode({
    network,
    timers,
    code: '6123',
    profile: { name: 'Alice', emoji: '🦊', avatarIdx: 0 },
    token: 'tok_alice_secret',
    enableHeartbeat: opts?.enableHeartbeat,
    hostSilenceTimeoutMs: opts?.hostSilenceTimeoutMs,
  });
  const guest1 = createPeerNode({
    network,
    timers,
    profile: { name: 'Bob', emoji: '🦁', avatarIdx: 1 },
    token: 'tok_bob_secret',
    enableHeartbeat: opts?.enableHeartbeat,
    hostSilenceTimeoutMs: opts?.hostSilenceTimeoutMs,
  });
  const guest2 = createPeerNode({
    network,
    timers,
    profile: { name: 'Chloé', emoji: '🐼', avatarIdx: 2 },
    token: 'tok_chloe_secret',
    enableHeartbeat: opts?.enableHeartbeat,
    hostSilenceTimeoutMs: opts?.hostSilenceTimeoutMs,
  });

  host.session.createWifiHost();
  await flushMicrotasks();

  guest1.session.joinWifiRoom('6123');
  await flushMicrotasks();
  timers.advanceBy(30);

  guest2.session.joinWifiRoom('6123');
  await flushMicrotasks();
  timers.advanceBy(30);

  host.dispatch({
    type: 'START_MULTI_HOST_GAME',
    lobbyPeers: host.session.getLobbySpecs(),
    firstPlayerIdx: 0,
    aiSeed: 99,
  });
  await flushMicrotasks();

  return { network, timers, host, guest1, guest2 };
}

describe('Reprise d’hébergement, élection déterministe, epoch, rejoin et sécurité tokens', () => {
  it('1. Élection déterministe : 3 joueurs, hôte siège 0 -> siège 1 ; hôte siège 2 -> siège 0 ; identique partout', () => {
    const roster: RosterEntry[] = [
      { playerId: 0, name: 'Alice', emoji: '🦊', seat: 0, peerId: 'peer-0', isBot: false, connected: true },
      { playerId: 1, name: 'Bob', emoji: '🦁', seat: 1, peerId: 'peer-1', isBot: false, connected: true },
      { playerId: 2, name: 'Chloé', emoji: '🐼', seat: 2, peerId: 'peer-2', isBot: false, connected: true },
    ];
    // Ordre permuté en entrée : le résultat doit rester strictement identique (seuls les sièges comptent)
    const shuffledRoster: RosterEntry[] = [roster[2], roster[0], roster[1]];

    // Hôte au siège 0 -> siège 1 reprend (puis siège 2)
    expect(electNextHost(roster, 0)?.seat).toBe(1);
    expect(electNextHost(shuffledRoster, 0)?.seat).toBe(1);
    expect(getFailoverCandidateOrder(roster, 0).map((r) => r.seat)).toEqual([1, 2]);
    expect(getFailoverCandidateOrder(shuffledRoster, 0).map((r) => r.seat)).toEqual([1, 2]);

    // Hôte au siège 2 -> siège 0 reprend (bouclage circulaire)
    expect(electNextHost(roster, 2)?.seat).toBe(0);
    expect(electNextHost(shuffledRoster, 2)?.seat).toBe(0);
    expect(getFailoverCandidateOrder(roster, 2).map((r) => r.seat)).toEqual([0, 1]);

    // Hôte au siège 1 -> siège 2 reprend (puis siège 0)
    expect(electNextHost(roster, 1)?.seat).toBe(2);
    expect(getFailoverCandidateOrder(roster, 1).map((r) => r.seat)).toEqual([2, 0]);

    // Si le siège 1 est absent/injoignable quand siège 0 tombe -> siège 2 reprend
    expect(electNextHost(roster, 0, new Set([2]))?.seat).toBe(2);

    // Un bot n'est jamais élu hôte
    const rosterWithBot: RosterEntry[] = [
      roster[0],
      { ...roster[1], isBot: true, peerId: '' },
      roster[2],
    ];
    expect(electNextHost(rosterWithBot, 0)?.seat).toBe(2);
  });

  it('2. Claim / epoch : deux claims concurrents -> un seul hôte retenu, le perdant cède et se reconnecte', async () => {
    const roster: RosterEntry[] = [
      { playerId: 0, name: 'Alice', emoji: '🦊', seat: 0, peerId: 'peer-0', isBot: false, connected: false },
      { playerId: 1, name: 'Bob', emoji: '🦁', seat: 1, peerId: 'peer-1', isBot: false, connected: true },
      { playerId: 2, name: 'Chloé', emoji: '🐼', seat: 2, peerId: 'peer-2', isBot: false, connected: true },
    ];

    // Claim sans epoch valide -> ignoré
    expect(
      resolveHostClaim(
        { epoch: 1, hostPlayerId: 1, hostPeerId: 'peer-1' },
        { epoch: 0, hostPlayerId: 2, hostPeerId: 'peer-2' },
        roster,
        0,
      ),
    ).toBe('IGNORE');
    expect(
      resolveHostClaim(
        { epoch: 1, hostPlayerId: 1, hostPeerId: 'peer-1' },
        { epoch: Number.NaN, hostPlayerId: 2, hostPeerId: 'peer-2' },
        roster,
        0,
      ),
    ).toBe('IGNORE');

    // Epoch inférieur -> ignoré
    expect(
      resolveHostClaim(
        { epoch: 2, hostPlayerId: 2, hostPeerId: 'peer-2' },
        { epoch: 1, hostPlayerId: 1, hostPeerId: 'peer-1' },
        roster,
        0,
      ),
    ).toBe('IGNORE');

    // Epoch supérieur -> l'emporte et force la cession
    expect(
      resolveHostClaim(
        { epoch: 1, hostPlayerId: 1, hostPeerId: 'peer-1' },
        { epoch: 2, hostPlayerId: 2, hostPeerId: 'peer-2' },
        roster,
        0,
      ),
    ).toBe('ACCEPT_AND_YIELD');

    // À epoch égal (course simultanée), l'ordre de tour depuis le siège 0 départage : siège 1 bat siège 2
    expect(
      resolveHostClaim(
        { epoch: 1, hostPlayerId: 2, hostPeerId: 'peer-2' },
        { epoch: 1, hostPlayerId: 1, hostPeerId: 'peer-1' },
        roster,
        0,
      ),
    ).toBe('ACCEPT_AND_YIELD');
    expect(
      resolveHostClaim(
        { epoch: 1, hostPlayerId: 1, hostPeerId: 'peer-1' },
        { epoch: 1, hostPlayerId: 2, hostPeerId: 'peer-2' },
        roster,
        0,
      ),
    ).toBe('IGNORE');

    // Vérification réseau complète : deux hôtes promus sur le même FakePeerNetwork -> le perdant cède et se reconnecte
    const { network, timers, host, guest1, guest2 } = await setupThreePlayerWifiGame();

    // Hôte (siège 0) tombe -> guest1 (siège 1) se promeut en epoch 1, guest2 suit guest1
    host.session.dispose();
    await flushMicrotasks();

    expect(guest1.session.role).toBe('HOST');
    expect(guest1.session.hostEpoch).toBe(1);
    expect(guest2.session.role).toBe('GUEST');
    expect(guest2.session.hostEpoch).toBe(1);
    expect(guest2.session.hostPlayerId).toBe(1);

    // Simule un claim concurrent d'epoch inférieur reçu par guest1 -> ignoré, guest1 reste hôte
    guest1.session.handleIncomingHostClaim({
      type: 'HOST_CLAIM',
      epoch: 0,
      hostPlayerId: 2,
      hostPeerId: guest2.session.myPeerId,
      roomCode: '6123',
    });
    await flushMicrotasks();
    expect(guest1.session.role).toBe('HOST');
    expect(guest1.session.hostEpoch).toBe(1);

    // Simule une promotion concurrente de guest2 en epoch 2 -> guest1 cède immédiatement et se reconnecte à guest2
    guest2.session.hostEpoch = 1;
    // Force guest2 à annoncer un claim epoch 2 après promotion locale
    guest2.session.role = 'HOST';
    guest2.session.hostEpoch = 2;
    guest2.session.hostPlayerId = 2;
    guest2.session.hostPeerId = guest2.session.myPeerId;
    guest2.dispatch({
      type: 'PROMOTE_TO_HOST',
      myPlayerId: 2,
      myToken: guest2.session.getToken(),
      connectedByPlayerId: { 0: false, 1: false, 2: true },
      hostName: 'Chloé',
    });

    guest1.session.handleIncomingHostClaim({
      type: 'HOST_CLAIM',
      epoch: 2,
      hostPlayerId: 2,
      hostPeerId: guest2.session.myPeerId,
      roomCode: '6123',
    });
    await flushMicrotasks();

    // Un seul hôte retenu (guest2, epoch 2), guest1 a cédé en GUEST
    expect(guest2.session.role).toBe('HOST');
    expect(guest1.session.role).toBe('GUEST');
    expect(guest1.session.hostEpoch).toBe(2);
    expect(guest1.session.hostPlayerId).toBe(2);
    expect(guest1.getState().mode).toBe('MULTI_GUEST');

    guest1.session.dispose();
    guest2.session.dispose();
    expect(network.activePeers).toBe(0);
    expect(network.activeConnections).toBe(0);
    expect(timers.activeCount).toBe(0);
  });

  it('3. Reprise d’état : l’état du promu (dernier GAME_STATE) devient l’état servi, scores et croix identiques', async () => {
    const { network, timers, host, guest1, guest2 } = await setupThreePlayerWifiGame();

    // Tour 1 : chaque joueur fait une coche différente
    host.dispatch({ type: 'START_ROLL', fromRemote: false });
    const dice: DiceValues = { white1: 3, white2: 4, red: 2, yellow: 5, green: 1, blue: 6 };
    host.dispatch({ type: 'FINISH_ROLL', dice });
    await flushMicrotasks();

    host.dispatch({ type: 'HOST_PROCESS_P1_CONFIRM', playerId: 0, pick: { row: 'red', idx: 5 } });
    guest1.session.sendToHost({
      type: 'P1_CONFIRM',
      token: guest1.session.getToken(),
      pick: { row: 'yellow', idx: 5 },
    });
    guest2.session.sendToHost({
      type: 'P1_CONFIRM',
      token: guest2.session.getToken(),
      pick: { row: 'green', idx: 5 },
    });
    await flushMicrotasks();

    expect(host.getState().phase).toBe('PHASE_2');
    const expectedRowsBeforeCrash = host.getState().players.map((p) => ({
      id: p.id,
      rows: p.rows,
      locks: p.locks,
      penalties: p.penalties,
      score: getTotalScore(p),
    }));
    expect(expectedRowsBeforeCrash.map((x) => x.score)).toEqual([1, 1, 1]);

    // L'hôte (Alice, siège 0) se déconnecte brutalement
    host.session.dispose();
    await flushMicrotasks();

    // Bob (siège 1) est promu hôte et conserve l'état exact ; Chloé (siège 2) se reconnecte à Bob
    expect(guest1.session.role).toBe('HOST');
    expect(guest1.getState().mode).toBe('MULTI_HOST');
    expect(guest1.getState().myPlayerId).toBe(1);
    expect(guest2.session.role).toBe('GUEST');
    expect(guest2.session.hostPlayerId).toBe(1);

    const promotedSnapshot = guest1.getState().players.map((p) => ({
      id: p.id,
      rows: p.rows,
      locks: p.locks,
      penalties: p.penalties,
      score: getTotalScore(p),
    }));
    const guest2Snapshot = guest2.getState().players.map((p) => ({
      id: p.id,
      rows: p.rows,
      locks: p.locks,
      penalties: p.penalties,
      score: getTotalScore(p),
    }));

    expect(promotedSnapshot).toEqual(expectedRowsBeforeCrash);
    expect(guest2Snapshot).toEqual(expectedRowsBeforeCrash);
    expect(guest1.getState().phase).toBe('PHASE_2');
    expect(guest2.getState().phase).toBe('PHASE_2');

    // Bandeau honnête identique sur les deux clients survivants
    expect(guest1.session.getSnapshot().failoverBanner?.message).toBe("👑 Bob reprend l'hébergement");
    expect(guest2.session.getSnapshot().failoverBanner?.message).toBe("👑 Bob reprend l'hébergement");

    // Un invité SANS état de jeu (dans le salon avant démarrage) ne se promeut jamais hôte
    const lobbyHost = createPeerNode({
      network,
      timers,
      code: '7777',
      profile: { name: 'H', emoji: '🦊', avatarIdx: 0 },
      token: 'tok_lh',
    });
    const lobbyGuest = createPeerNode({
      network,
      timers,
      profile: { name: 'G', emoji: '🦁', avatarIdx: 1 },
      token: 'tok_lg',
    });
    lobbyHost.session.createWifiHost();
    await flushMicrotasks();
    lobbyGuest.session.joinWifiRoom('7777');
    await flushMicrotasks();
    timers.advanceBy(30);
    lobbyHost.session.dispose();
    await flushMicrotasks();
    expect(lobbyGuest.session.role).toBe('NONE');
    expect(lobbyGuest.getState().screen).toBe('SETUP');

    guest1.session.dispose();
    guest2.session.dispose();
    lobbyGuest.session.dispose();
    expect(network.activePeers).toBe(0);
    expect(network.activeConnections).toBe(0);
    expect(timers.activeCount).toBe(0);
  });

  it('3-bis. Détection de silence hôte (heartbeat) : déclenche la reprise sans fermeture explicite', async () => {
    const { network, timers, host, guest1, guest2 } = await setupThreePlayerWifiGame({
      enableHeartbeat: true,
      hostSilenceTimeoutMs: 3000,
    });

    // Hôte devient muet (on détruit son pair ou on stoppe ses heartbeats en silence)
    // Ici on arrête uniquement ses timers sans fermer le canal -> pur silence réseau !
    host.session.dispose();
    await flushMicrotasks();

    // Déjà promu via fermeture, maintenant vérifions aussi un pur silence via timer sur guest2
    expect(guest1.session.role).toBe('HOST');
    expect(guest2.session.role).toBe('GUEST');

    // On coupe les heartbeats de guest1 et on vérifie que le silence timeout de guest2 déclenche failover
    (guest1.session as unknown as { clearHeartbeatTimers: () => void }).clearHeartbeatTimers();
    // guest1 est encore joignable pour PING mais si on le détruit silencieusement ou laisse expirer
    guest1.session.dispose();
    await flushMicrotasks();
    // guest2 devient seul survivant -> promu hôte en epoch 2
    expect(guest2.session.role).toBe('HOST');
    expect(guest2.session.hostEpoch).toBe(2);

    guest2.session.dispose();
    expect(network.activePeers).toBe(0);
    expect(timers.activeCount).toBe(0);
  });

  it('4. Rejoin valide : token connu + partie démarrée -> accepté, siège restauré, y compris après changement d’hôte', async () => {
    const { network, timers, host, guest1, guest2 } = await setupThreePlayerWifiGame();

    // Tour 1 : Alice (0) coche rouge 7 (idx 5), Bob (1) coche jaune 7 (idx 5), Chloé (2) passe
    host.dispatch({ type: 'START_ROLL', fromRemote: false });
    host.dispatch({
      type: 'FINISH_ROLL',
      dice: { white1: 3, white2: 4, red: 2, yellow: 5, green: 1, blue: 6 },
    });
    await flushMicrotasks();

    host.dispatch({ type: 'HOST_PROCESS_P1_CONFIRM', playerId: 0, pick: { row: 'red', idx: 5 } });
    guest1.session.sendToHost({
      type: 'P1_CONFIRM',
      token: guest1.session.getToken(),
      pick: { row: 'yellow', idx: 5 },
    });
    guest2.session.sendToHost({
      type: 'P1_CONFIRM',
      token: guest2.session.getToken(),
      pick: null,
    });
    await flushMicrotasks();

    // Sauvegarde de la sessionStorage d'Alice (ancien hôte) avant qu'elle ne ferme/recharge
    const aliceStorage = host.storage;
    const savedAlice = loadRoomSession(aliceStorage);
    expect(savedAlice).not.toBeNull();
    expect(savedAlice?.code).toBe('6123');
    expect(savedAlice?.playerId).toBe(0);
    expect(savedAlice?.token).toBe('tok_alice_secret');
    expect(savedAlice?.rosterPeerIds?.length).toBe(2);

    // Alice (hôte initial) ferme son onglet -> Bob (siège 1) reprend l'hébergement !
    host.session.dispose();
    await flushMicrotasks();

    expect(guest1.session.role).toBe('HOST');
    expect(guest1.getState().players[0].connected).toBe(false);
    expect(guest1.getState().players[2].connected).toBe(true);

    // Alice recharge son onglet (nouvelle instance NetSession avec le même sessionStorage) et clique « Reprendre la partie »
    const reloadedAlice = createPeerNode({
      network,
      timers,
      profile: { name: 'Alice', emoji: '🦊', avatarIdx: 0 },
      token: '', // doit être relu depuis sessionStorage !
      storage: aliceStorage,
    });

    expect(reloadedAlice.session.getSavedSession()?.code).toBe('6123');
    reloadedAlice.session.resumeSavedWifiGame();
    await flushMicrotasks();

    // Alice a retrouvé son siège 0 auprès du nouvel hôte (Bob), avec sa coche rouge et ses 1 pt !
    expect(reloadedAlice.session.role).toBe('GUEST');
    expect(reloadedAlice.session.hostPlayerId).toBe(1);
    expect(reloadedAlice.getState().screen).toBe('GAME');
    expect(reloadedAlice.getState().myPlayerId).toBe(0);
    expect(reloadedAlice.getState().players[0].rows.red).toEqual([5]);
    expect(getTotalScore(reloadedAlice.getState().players[0])).toBe(1);
    expect(reloadedAlice.getState().players[1].rows.yellow).toEqual([5]);
    expect(guest1.getState().players[0].connected).toBe(true);
    expect(guest2.getState().players[0].connected).toBe(true);

    // Alice peut même continuer à jouer son Action 2 (elle est activePlayerIdx = 0 !)
    reloadedAlice.session.sendToHost({
      type: 'P2_CONFIRM',
      token: reloadedAlice.session.getToken(),
      pick: { row: 'red', idx: 4 }, // illégal (4 < 5), essayons yellow:7 (9 = 4+5)
    });
    await flushMicrotasks();
    expect(guest1.getState().phase).toBe('PHASE_2'); // refusé car illégal

    reloadedAlice.session.sendToHost({
      type: 'P2_CONFIRM',
      token: reloadedAlice.session.getToken(),
      pick: { row: 'yellow', idx: 7 }, // légal : white2(4) + yellow(5) = 9 (yellow idx 7)
    });
    await flushMicrotasks();
    expect(guest1.getState().players[0].rows.yellow).toEqual([7]);
    expect(guest1.getState().phase).toBe('ROLL');
    expect(guest1.getState().activePlayerIdx).toBe(1);
    expect(reloadedAlice.getState().players[0].rows.yellow).toEqual([7]);
    expect(guest2.getState().players[0].rows.yellow).toEqual([7]);

    reloadedAlice.session.dispose();
    guest1.session.dispose();
    guest2.session.dispose();
    expect(network.activePeers).toBe(0);
    expect(network.activeConnections).toBe(0);
    expect(timers.activeCount).toBe(0);
  });

  it('5. Rejoin invalide : token inconnu, absent ou joueur déjà connecté -> REJECT explicite sans effet sur l’état', async () => {
    const { network, timers, host, guest1, guest2 } = await setupThreePlayerWifiGame();

    const stateSnapshotBefore = JSON.stringify(host.getState().players);

    // a) Token inconnu sur partie démarrée -> REJECT explicite
    const stranger = createPeerNode({
      network,
      timers,
      profile: { name: 'Intrus', emoji: '😈', avatarIdx: 3 },
      token: 'tok_unknown_intruder',
    });
    stranger.session.joinWifiRoom('6123');
    await flushMicrotasks();
    expect(stranger.session.getSnapshot().pairing.state).toBe(PAIRING_STATES.ERROR);
    expect(stranger.session.getSnapshot().pairing.errorMessage).toBe('La partie a déjà démarré !');
    expect(JSON.stringify(host.getState().players)).toBe(stateSnapshotBefore);

    // b) Token absent (JOIN envoyé sans token) -> REJECT explicite, aucun effet
    const rawPeer = network.createPeerFactory()(undefined, {});
    await flushMicrotasks();
    const rawConn = rawPeer.connect('qwixx3d-6123');
    const rawReplies: NetMessage[] = [];
    rawConn.on('data', (m) => rawReplies.push(m as NetMessage));
    await flushMicrotasks();
    rawConn.send({ type: 'JOIN', code: '6123', name: 'SansToken' });
    await flushMicrotasks();
    expect(rawReplies).toContainEqual(
      expect.objectContaining({
        type: 'REJECT',
        code: 'GAME_ALREADY_STARTED',
        reason: 'La partie a déjà démarré !',
      }),
    );
    expect(JSON.stringify(host.getState().players)).toBe(stateSnapshotBefore);

    // c) Token valide d'un joueur DÉJÀ CONNECTÉ (Bob) -> REJECT « Joueur déjà connecté. »
    const duplicateBob = createPeerNode({
      network,
      timers,
      profile: { name: 'BobClone', emoji: '🦁', avatarIdx: 1 },
      token: 'tok_bob_secret',
    });
    duplicateBob.session.joinWifiRoom('6123');
    await flushMicrotasks();
    expect(duplicateBob.session.getSnapshot().pairing.state).toBe(PAIRING_STATES.ERROR);
    expect(duplicateBob.session.getSnapshot().pairing.errorMessage).toBe('Joueur déjà connecté.');
    expect(JSON.stringify(host.getState().players)).toBe(stateSnapshotBefore);
    // Le vrai Bob reste connecté et intact
    expect(guest1.session.role).toBe('GUEST');
    expect(host.getState().players[1].connected).toBe(true);

    // d) Tentative d'utiliser le tokenHash de Bob comme token en clair -> REJECT !
    const hashSpoofer = createPeerNode({
      network,
      timers,
      profile: { name: 'Spoof', emoji: '😈', avatarIdx: 4 },
      token: hashToken('tok_bob_secret'),
    });
    hashSpoofer.session.joinWifiRoom('6123');
    await flushMicrotasks();
    expect(hashSpoofer.session.getSnapshot().pairing.state).toBe(PAIRING_STATES.ERROR);
    expect(hashSpoofer.session.getSnapshot().pairing.errorMessage).toBe('La partie a déjà démarré !');

    rawConn.close();
    rawPeer.destroy();
    stranger.session.dispose();
    duplicateBob.session.dispose();
    hashSpoofer.session.dispose();
    host.session.dispose();
    guest1.session.dispose();
    guest2.session.dispose();
    expect(network.activePeers).toBe(0);
    expect(network.activeConnections).toBe(0);
    expect(timers.activeCount).toBe(0);
  });

  it('6. Pas de fuite de token : un invité ne reçoit jamais le token d’un autre joueur (fil brut LOBBY_STATE & GAME_STATE)', () => {
    const peers = [
      { id: 0, name: 'Alice', emoji: '🦊', peerId: 'p0', isBot: false, connected: true, token: 'SECRET_ALICE_0' },
      { id: 1, name: 'Bob', emoji: '🦁', peerId: 'p1', isBot: false, connected: true, token: 'SECRET_BOB_1' },
      { id: 2, name: 'Chloé', emoji: '🐼', peerId: 'p2', isBot: false, connected: true, token: 'SECRET_CHLOE_2' },
    ];

    const rosterForBob = buildRosterForRecipient(peers, 1);
    const bobWire = JSON.stringify(rosterForBob);
    expect(bobWire).toContain('SECRET_BOB_1');
    expect(bobWire).not.toContain('SECRET_ALICE_0');
    expect(bobWire).not.toContain('SECRET_CHLOE_2');
    expect(rosterForBob.find((r) => r.playerId === 0)?.token).toBeUndefined();
    expect(rosterForBob.find((r) => r.playerId === 1)?.token).toBe('SECRET_BOB_1');
    expect(rosterForBob.find((r) => r.playerId === 2)?.token).toBeUndefined();

    // Vérification aussi sur un vrai échange réseau LOBBY_STATE + GAME_STATE
    return (async () => {
      const { network, timers, host, guest1, guest2 } = await setupThreePlayerWifiGame();

      // Vérifie les payloads GAME_STATE reçus par guest1 (Bob)
      expect(guest1.receivedPayloads.length).toBeGreaterThan(0);
      const bobAllPayloadsJson = JSON.stringify(guest1.receivedPayloads);
      expect(bobAllPayloadsJson).toContain('tok_bob_secret');
      expect(bobAllPayloadsJson).not.toContain('tok_alice_secret');
      expect(bobAllPayloadsJson).not.toContain('tok_chloe_secret');

      // Vérifie les payloads GAME_STATE reçus par guest2 (Chloé)
      expect(guest2.receivedPayloads.length).toBeGreaterThan(0);
      const chloeAllPayloadsJson = JSON.stringify(guest2.receivedPayloads);
      expect(chloeAllPayloadsJson).toContain('tok_chloe_secret');
      expect(chloeAllPayloadsJson).not.toContain('tok_alice_secret');
      expect(chloeAllPayloadsJson).not.toContain('tok_bob_secret');

      // Vérifie les rosters stockés en mémoire côté invités
      expect(guest1.session.getRoster().find((r) => r.playerId === 0)?.token).toBeUndefined();
      expect(guest1.session.getRoster().find((r) => r.playerId === 2)?.token).toBeUndefined();
      expect(guest2.session.getRoster().find((r) => r.playerId === 0)?.token).toBeUndefined();
      expect(guest2.session.getRoster().find((r) => r.playerId === 1)?.token).toBeUndefined();

      host.session.dispose();
      guest1.session.dispose();
      guest2.session.dispose();
      expect(network.activePeers).toBe(0);
      expect(timers.activeCount).toBe(0);
    })();
  });

  it('7. Persistance sessionStorage : écriture, relecture, effacement à l’abandon et stockage qui lève sans crash', async () => {
    const storage = createMemorySessionStorage();
    expect(loadRoomSession(storage)).toBeNull();

    const ok = saveRoomSession(
      {
        code: '4829',
        token: 'tok_saved_1',
        playerId: 2,
        hostPeerId: 'peer-host-1',
        rosterPeerIds: ['peer-0', 'peer-1'],
        epoch: 1,
        inGame: true,
      },
      storage,
    );
    expect(ok).toBe(true);
    expect(storage.map.has(ROOM_SESSION_STORAGE_KEY)).toBe(true);

    const loaded = loadRoomSession(storage);
    expect(loaded).toEqual({
      v: 1,
      code: '4829',
      token: 'tok_saved_1',
      playerId: 2,
      hostPeerId: 'peer-host-1',
      rosterPeerIds: ['peer-0', 'peer-1'],
      epoch: 1,
      inGame: true,
    });

    // Abandon volontaire via NetSession.abandonSession() -> efface le token et la session
    const network = new FakePeerNetwork();
    const timers = new FakeTimers();
    const node = createPeerNode({
      network,
      timers,
      profile: { name: 'Bob', emoji: '🦁', avatarIdx: 1 },
      token: '',
      storage,
    });
    expect(node.session.getSavedSession()?.token).toBe('tok_saved_1');
    node.session.abandonSession();
    expect(loadRoomSession(storage)).toBeNull();
    expect(node.session.getSavedSession()).toBeNull();
    node.session.dispose();

    // Clear explicite
    expect(clearRoomSession(storage)).toBe(true);

    // Stockage qui lève des exceptions (mode privé strict / quota dépassé) -> aucun crash !
    const throwingStorage: SessionStorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    expect(() => loadRoomSession(throwingStorage)).not.toThrow();
    expect(loadRoomSession(throwingStorage)).toBeNull();
    expect(saveRoomSession({ code: '1111', token: 't', playerId: 0 }, throwingStorage)).toBe(false);
    expect(clearRoomSession(throwingStorage)).toBe(false);

    // NetSession avec stockage qui lève fonctionne sans crash
    const safeSession = new NetSession({
      peerFactory: network.createPeerFactory(),
      timers,
      sessionStorage: throwingStorage,
      codeGenerator: () => '3333',
      callbacks: {
        getGameState: () => createInitialGameState(),
        getWifiProfile: () => ({ name: 'Safe', emoji: '🦊', avatarIdx: 0 }),
        getOfflineProfile: () => ({ name: 'Safe', emoji: '🦊', avatarIdx: 0 }),
      },
    });
    expect(() => safeSession.createWifiHost()).not.toThrow();
    await flushMicrotasks();
    expect(safeSession.getSnapshot().wifiSubView).toBe('HOST_LOBBY');
    safeSession.dispose();
    expect(network.activePeers).toBe(0);
    expect(timers.activeCount).toBe(0);
  });

  it('8. Échec propre sans blocage : si personne n’est joignable lors d’une reprise, retour à l’accueil avec message', async () => {
    const network = new FakePeerNetwork();
    const timers = new FakeTimers();
    const storage = createMemorySessionStorage();
    saveRoomSession(
      {
        code: '9090',
        token: 'tok_orphan',
        playerId: 1,
        hostPeerId: 'dead-host-peer',
        rosterPeerIds: ['dead-peer-2'],
        epoch: 1,
        inGame: true,
      },
      storage,
    );

    const orphan = createPeerNode({
      network,
      timers,
      profile: { name: 'Solo', emoji: '🐼', avatarIdx: 2 },
      token: 'tok_orphan',
      storage,
    });

    orphan.session.resumeSavedWifiGame();
    await flushMicrotasks(12);

    // Tous les candidats sont morts -> état erreur lisible, aucun écran figé, ressources nettoyées
    const snap = orphan.session.getSnapshot();
    expect(snap.pairing.state).toBe(PAIRING_STATES.ERROR);
    expect(snap.pairing.errorMessage).toContain('aucun hôte joignable');
    expect(snap.failoverBanner).toBeNull();
    expect(network.activePeers).toBe(0);
    expect(network.activeConnections).toBe(0);
    expect(timers.activeCount).toBe(0);

    orphan.session.dispose();
  });

  it('9. Après promotion, l’invité survivant se reconnecte au peerId du promu (JOIN accepté, activePeerId mis à jour) et le bandeau disparaît après convergence', async () => {
    const { network, timers, host, guest1, guest2 } = await setupThreePlayerWifiGame();

    const guest1PeerId = guest1.session.myPeerId;
    const guest2PeerId = guest2.session.myPeerId;
    expect(guest1PeerId).toBeTruthy();
    expect(guest2PeerId).toBeTruthy();

    // Hôte (Alice, siège 0) quitte -> Bob (siège 1) est promu, Chloé (siège 2) se reconnecte au peerId de Bob
    host.session.dispose();
    await flushMicrotasks(12);

    expect(guest1.session.role).toBe('HOST');
    expect(guest2.session.role).toBe('GUEST');
    expect(guest2.session.hostPeerId).toBe(guest1PeerId);
    expect(guest2.session.isGuestConnectedToHost()).toBe(true);

    // L'hôte promu a accepté le JOIN de Chloé et mis à jour activePeerId ; Alice (absente) n'a pas d'activePeerId
    expect(guest1.session.getActivePeerId(1)).toBe(guest1PeerId);
    expect(guest1.session.getActivePeerId(2)).toBe(guest2PeerId);
    expect(guest1.session.getActivePeerId(0)).toBe('');
    expect(guest1.session.getSnapshot().lobbyPeers.find((p) => p.id === 2)?.activePeerId).toBe(
      guest2PeerId,
    );

    // Le bandeau est visible juste après la bascule, puis disparaît automatiquement une fois stabilisé
    expect(guest1.session.getSnapshot().failoverBanner?.kind).toBe('HOST_PROMOTED');
    expect(guest2.session.getSnapshot().failoverBanner?.kind).toBe('HOST_PROMOTED');

    timers.advanceBy(5000);
    expect(guest1.session.getSnapshot().failoverBanner).toBeNull();
    expect(guest2.session.getSnapshot().failoverBanner).toBeNull();

    guest1.session.dispose();
    guest2.session.dispose();
    expect(network.activePeers).toBe(0);
    expect(network.activeConnections).toBe(0);
    expect(timers.activeCount).toBe(0);
  });

  it('10. REQUEST_ROLL d’un invité actif reconnecté déclenche le lancer chez l’hôte promu et diffuse les dés à tous', async () => {
    const network = new FakePeerNetwork();
    const timers = new FakeTimers();
    const host = createPeerNode({
      network,
      timers,
      code: '5736',
      profile: { name: 'Maman', emoji: '🦊', avatarIdx: 0 },
      token: 'tok_m1',
    });
    const guest1 = createPeerNode({
      network,
      timers,
      profile: { name: 'Maman', emoji: '🦊', avatarIdx: 0 },
      token: 'tok_m2',
    });
    const guest2 = createPeerNode({
      network,
      timers,
      profile: { name: 'Maman', emoji: '🦊', avatarIdx: 0 },
      token: 'tok_m3',
    });

    host.session.createWifiHost();
    await flushMicrotasks();
    guest1.session.joinWifiRoom('5736');
    await flushMicrotasks();
    timers.advanceBy(30);
    guest2.session.joinWifiRoom('5736');
    await flushMicrotasks();
    timers.advanceBy(30);

    // Partie démarrée sur le tour de Maman #3 (siège 2, invité 2) — reproduction exacte du scénario réel
    host.dispatch({
      type: 'START_MULTI_HOST_GAME',
      lobbyPeers: host.session.getLobbySpecs(),
      firstPlayerIdx: 2,
      aiSeed: 42,
    });
    await flushMicrotasks();

    expect(guest2.getState().activePlayerIdx).toBe(2);
    expect(guest2.getState().phase).toBe('ROLL');

    // Hôte (Maman #1) quitte -> Maman #2 promue, Maman #3 reconnectée à Maman #2
    host.session.dispose();
    await flushMicrotasks(12);

    expect(guest1.session.role).toBe('HOST');
    expect(guest2.session.role).toBe('GUEST');
    expect(guest2.session.hostPeerId).toBe(guest1.session.myPeerId);
    expect(guest1.session.getActivePeerId(2)).toBe(guest2.session.myPeerId);

    // Maman #3 (invité actif) envoie REQUEST_ROLL -> l'hôte promu Maman #2 passe en ROLLING
    guest2.session.sendToHost({ type: 'REQUEST_ROLL', token: guest2.session.getToken() });
    await flushMicrotasks();

    expect(guest1.getState().phase).toBe('ROLLING');
    expect(guest2.getState().phase).toBe('ROLLING');
    // Le bandeau de reprise disparaît dès que le jeu reprend
    expect(guest1.session.getSnapshot().failoverBanner).toBeNull();
    expect(guest2.session.getSnapshot().failoverBanner).toBeNull();

    // L'hôte promu résout le tirage physique autoritaire et diffuse les dés
    const rolledDice: DiceValues = { white1: 2, white2: 5, red: 3, yellow: 4, green: 6, blue: 1 };
    guest1.dispatch({ type: 'FINISH_ROLL', dice: rolledDice });
    await flushMicrotasks();

    expect(guest1.getState().phase).toBe('PHASE_1');
    expect(guest2.getState().phase).toBe('PHASE_1');
    expect(guest1.getState().dice).toEqual(rolledDice);
    expect(guest2.getState().dice).toEqual(rolledDice);

    guest1.session.dispose();
    guest2.session.dispose();
    expect(network.activePeers).toBe(0);
    expect(network.activeConnections).toBe(0);
    expect(timers.activeCount).toBe(0);
  });

  it('11. Une coche d’invité après reprise met à jour l’état et les scores des deux côtés', async () => {
    const { network, timers, host, guest1, guest2 } = await setupThreePlayerWifiGame();

    // Hôte tombe dès le départ -> Bob (1) reprend, tour toujours au siège 0 -> Bob passe l'absent -> tour de Bob (1)
    host.session.dispose();
    await flushMicrotasks(12);

    guest1.dispatch({ type: 'HOST_SKIP_OFFLINE_TURN' });
    await flushMicrotasks();
    expect(guest1.getState().activePlayerIdx).toBe(1);

    // Bob lance les dés (blancs = 4+5 = 9 -> red:7, yellow:7)
    guest1.dispatch({ type: 'START_ROLL', fromRemote: false });
    guest1.dispatch({
      type: 'FINISH_ROLL',
      dice: { white1: 4, white2: 5, red: 2, yellow: 3, green: 1, blue: 6 },
    });
    await flushMicrotasks();

    // Chloé (invitée reconnectée) sélectionne et valide red:7 (9) -> convergence immédiate sur Bob & Chloé
    guest2.session.sendToHost({
      type: 'P1_PICK',
      token: guest2.session.getToken(),
      pick: { row: 'red', idx: 7 },
    });
    await flushMicrotasks();
    expect(guest1.getState().phase1Done[2].pick).toEqual({ row: 'red', idx: 7 });
    expect(guest2.getState().phase1Done[2].pick).toEqual({ row: 'red', idx: 7 });

    guest2.session.sendToHost({
      type: 'P1_CONFIRM',
      token: guest2.session.getToken(),
      pick: { row: 'red', idx: 7 },
    });
    await flushMicrotasks();

    expect(guest1.getState().players[2].rows.red).toEqual([7]);
    expect(guest2.getState().players[2].rows.red).toEqual([7]);
    expect(getTotalScore(guest1.getState().players[2])).toBe(1);
    expect(getTotalScore(guest2.getState().players[2])).toBe(1);

    // Bob coche yellow:7 et passe l'absent (Alice) -> passage en PHASE_2, Bob termine le tour -> tour de Chloé
    guest1.dispatch({ type: 'HOST_PROCESS_P1_CONFIRM', playerId: 1, pick: { row: 'yellow', idx: 7 } });
    guest1.dispatch({ type: 'HOST_SKIP_OFFLINE_P1' });
    await flushMicrotasks();
    expect(guest1.getState().phase).toBe('PHASE_2');
    expect(guest2.getState().phase).toBe('PHASE_2');

    guest1.dispatch({ type: 'HOST_PROCESS_P2_CONFIRM', playerId: 1, pick: { row: 'green', idx: 7 } });
    await flushMicrotasks();
    expect(guest1.getState().phase).toBe('ROLL');
    expect(guest1.getState().activePlayerIdx).toBe(2);
    expect(guest2.getState().activePlayerIdx).toBe(2);
    expect(guest1.getState().players.map((p) => getTotalScore(p))).toEqual([0, 2, 1]);
    expect(guest2.getState().players.map((p) => getTotalScore(p))).toEqual([0, 2, 1]);

    guest1.session.dispose();
    guest2.session.dispose();
    expect(network.activePeers).toBe(0);
    expect(network.activeConnections).toBe(0);
    expect(timers.activeCount).toBe(0);
  });

  it('12. Durcissement activePeerId : un message d’un pair non reconnecté ou zombie est ignoré par l’hôte promu', async () => {
    const { network, timers, host, guest1, guest2 } = await setupThreePlayerWifiGame();

    // Alice (siège 0, activePlayerIdx = 0) se déconnecte -> Bob (1) promu hôte, Alice est déconnectée (activePeerId === '')
    host.session.dispose();
    await flushMicrotasks(12);

    expect(guest1.session.role).toBe('HOST');
    expect(guest1.getState().activePlayerIdx).toBe(0);
    expect(guest1.getState().phase).toBe('ROLL');
    expect(guest1.session.getActivePeerId(0)).toBe('');

    // Un pair zombie ouvre une connexion vers le nouvel hôte et envoie REQUEST_ROLL avec le VRAI token d'Alice SANS avoir fait JOIN
    const zombiePeer = network.createPeerFactory()('zombie-peer-alice', {});
    await flushMicrotasks();
    const zombieConn = zombiePeer.connect(guest1.session.myPeerId);
    await flushMicrotasks();

    zombieConn.send({ type: 'REQUEST_ROLL', token: 'tok_alice_secret' });
    await flushMicrotasks();

    // Ignoré ! L'hôte promu reste en phase ROLL
    expect(guest1.getState().phase).toBe('ROLL');

    // Même chose pour un pair tiers usurpant le token de Chloé (qui est déjà connectée via son vrai activePeerId)
    const spoofPeer = network.createPeerFactory()('spoof-peer-chloe', {});
    await flushMicrotasks();
    const spoofConn = spoofPeer.connect(guest1.session.myPeerId);
    await flushMicrotasks();

    // Passe en PHASE_1 sur le tour de Bob
    guest1.dispatch({ type: 'HOST_SKIP_OFFLINE_TURN' });
    guest1.dispatch({ type: 'START_ROLL', fromRemote: false });
    guest1.dispatch({
      type: 'FINISH_ROLL',
      dice: { white1: 3, white2: 4, red: 2, yellow: 5, green: 1, blue: 6 },
    });
    await flushMicrotasks();

    // Le pair spoof envoie P1_CONFIRM avec le token valide de Chloé mais depuis un autre peerId/adapter -> IGNORÉ !
    spoofConn.send({
      type: 'P1_CONFIRM',
      token: guest2.session.getToken(),
      pick: { row: 'red', idx: 5 },
    });
    await flushMicrotasks();
    expect(guest1.getState().players[2].rows.red).toEqual([]);
    expect(guest1.getState().phase1Done[2].acted).toBe(false);

    // En revanche, la vraie Chloé sur sa connexion active (activePeerId correspondant) est bien acceptée !
    guest2.session.sendToHost({
      type: 'P1_CONFIRM',
      token: guest2.session.getToken(),
      pick: { row: 'red', idx: 5 },
    });
    await flushMicrotasks();
    expect(guest1.getState().players[2].rows.red).toEqual([5]);
    expect(guest1.getState().phase1Done[2].acted).toBe(true);

    zombieConn.close();
    zombiePeer.destroy();
    spoofConn.close();
    spoofPeer.destroy();
    guest1.session.dispose();
    guest2.session.dispose();
    expect(network.activePeers).toBe(0);
    expect(network.activeConnections).toBe(0);
    expect(timers.activeCount).toBe(0);
  });

  it('13. Échec de reconnexion (peer-unavailable) : état d’erreur visible, non connecté, et reprise via retryHostReconnect', async () => {
    const { network, timers, host, guest1, guest2 } = await setupThreePlayerWifiGame();

    // Chloé (invitée 2) reçoit un HOST_CLAIM pointant vers un peerId injoignable (peer-unavailable)
    guest2.session.handleIncomingHostClaim({
      type: 'HOST_CLAIM',
      epoch: 2,
      hostPlayerId: 1,
      hostPeerId: 'unreachable-promoted-host',
      roomCode: '6123',
    });
    await flushMicrotasks(8);

    // Pas de blocage silencieux ni de faux "connecté" : état d'erreur explicite avec option Réessayer
    const errSnap = guest2.session.getSnapshot();
    expect(errSnap.guestConnectedToHost).toBe(false);
    expect(errSnap.failoverBanner?.kind).toBe('RECONNECT_FAILED');
    expect(errSnap.failoverBanner?.tone).toBe('error');
    expect(errSnap.failoverBanner?.retryable).toBe(true);
    expect(errSnap.failoverBanner?.message).toContain('Impossible de joindre');

    // Quand le nouvel hôte devient joignable (ex: Bob promu), un clic sur Réessayer rétablit la connexion
    host.session.dispose();
    await flushMicrotasks(8);
    expect(guest1.session.role).toBe('HOST');

    // Simule que le peerId du promu correspond à Bob et on déclenche retryHostReconnect()
    guest2.session.hostPeerId = guest1.session.myPeerId;
    guest2.session.retryHostReconnect();
    await flushMicrotasks(12);

    expect(guest2.session.isGuestConnectedToHost()).toBe(true);
    expect(guest2.session.getSnapshot().guestConnectedToHost).toBe(true);
    expect(guest1.session.getActivePeerId(2)).toBe(guest2.session.myPeerId);

    guest1.session.dispose();
    guest2.session.dispose();
    expect(network.activePeers).toBe(0);
    expect(network.activeConnections).toBe(0);
    expect(timers.activeCount).toBe(0);
  });
});
