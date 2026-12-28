import type { PeerOptions } from 'peerjs';
import type { PeerConnectionLike, PeerErrorLike, PeerFactory, PeerLike, TimerApi } from './transport';

type Listener = (...args: unknown[]) => void;

class FakeEmitter {
  private listeners = new Map<string, Listener[]>();

  on(event: string, cb: Listener): void {
    const list = this.listeners.get(event) ?? [];
    list.push(cb);
    this.listeners.set(event, list);
  }

  emit(event: string, ...args: unknown[]): void {
    const list = [...(this.listeners.get(event) ?? [])];
    for (const cb of list) cb(...args);
  }

  clear(): void {
    this.listeners.clear();
  }
}

export class FakeDataConnection implements PeerConnectionLike {
  private emitter = new FakeEmitter();
  private _open = false;
  private _closed = false;
  readonly peer?: string;
  partner: FakeDataConnection | null = null;
  private onDisposeCallback: () => void;

  constructor(onDisposeCallback: () => void, peer?: string) {
    this.onDisposeCallback = onDisposeCallback;
    this.peer = peer;
  }

  get open(): boolean {
    return this._open && !this._closed;
  }

  markOpen(): void {
    if (this._closed || this._open) return;
    this._open = true;
    this.emitter.emit('open');
  }

  send(data: unknown): void {
    if (!this.open || !this.partner || !this.partner.open) return;
    // Deep-clone via JSON to faithfully emulate network wire serialization
    const wire = JSON.parse(JSON.stringify(data)) as unknown;
    this.partner.receive(wire);
  }

  receive(data: unknown): void {
    if (!this.open) return;
    this.emitter.emit('data', data);
  }

  close(): void {
    if (this._closed) return;
    this._closed = true;
    this._open = false;
    this.onDisposeCallback();
    this.emitter.emit('close');
    const p = this.partner;
    this.partner = null;
    if (p && !p._closed) {
      p.close();
    }
    this.emitter.clear();
  }

  triggerError(err: PeerErrorLike): void {
    this.emitter.emit('error', err);
  }

  on(event: 'open', cb: () => void): void;
  on(event: 'data', cb: (data: unknown) => void): void;
  on(event: 'close', cb: () => void): void;
  on(event: 'error', cb: (err: PeerErrorLike) => void): void;
  on(event: string, cb: (...args: never[]) => void): void {
    this.emitter.on(event, cb as Listener);
  }
}

export class FakePeer implements PeerLike {
  private emitter = new FakeEmitter();
  readonly id: string;
  private destroyed = false;
  private connections = new Set<FakeDataConnection>();
  private network: FakePeerNetwork;

  constructor(network: FakePeerNetwork, id: string) {
    this.network = network;
    this.id = id;
  }

  isDestroyed(): boolean {
    return this.destroyed;
  }

  emitOpen(): void {
    if (this.destroyed) return;
    this.emitter.emit('open', this.id);
  }

  emitError(err: PeerErrorLike): void {
    if (this.destroyed) return;
    this.emitter.emit('error', err);
  }

  acceptIncoming(conn: FakeDataConnection): void {
    if (this.destroyed) {
      conn.close();
      return;
    }
    this.connections.add(conn);
    this.emitter.emit('connection', conn);
  }

  connect(targetId: string): PeerConnectionLike {
    const conn = this.network.openConnection(this, targetId);
    this.connections.add(conn);
    return conn;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const c of [...this.connections]) {
      c.close();
    }
    this.connections.clear();
    this.network.unregisterPeer(this);
    this.emitter.emit('close');
    this.emitter.clear();
  }

  on(event: 'open', cb: (id: string) => void): void;
  on(event: 'connection', cb: (conn: PeerConnectionLike) => void): void;
  on(event: 'error', cb: (err: PeerErrorLike) => void): void;
  on(event: 'close', cb: () => void): void;
  on(event: string, cb: (...args: never[]) => void): void {
    this.emitter.on(event, cb as Listener);
  }
}

export interface FakePeerNetworkOptions {
  /** If true, peer.connect() never completes (simulates an unresponsive host). */
  dropConnections?: boolean;
  /** Optional error type to emit immediately on next peer creation. */
  failNextPeerWith?: string | null;
}

/**
 * Deterministic in-memory PeerJS simulator for unit/integration tests.
 * Never opens sockets or network connections; tracks live peers & connections.
 */
export class FakePeerNetwork {
  private peers = new Map<string, FakePeer>();
  private nextAutoId = 1;
  private _activeConnections = 0;
  private _totalPeersCreated = 0;
  private _totalConnectionsCreated = 0;
  dropConnections: boolean;
  failNextPeerWith: string | null;

  constructor(opts: FakePeerNetworkOptions = {}) {
    this.dropConnections = Boolean(opts.dropConnections);
    this.failNextPeerWith = opts.failNextPeerWith ?? null;
  }

  get activePeers(): number {
    return this.peers.size;
  }

  get activeConnections(): number {
    return this._activeConnections;
  }

  get totalPeersCreated(): number {
    return this._totalPeersCreated;
  }

  get totalConnectionsCreated(): number {
    return this._totalConnectionsCreated;
  }

  hasPeer(id: string): boolean {
    return this.peers.has(id);
  }

  unregisterPeer(peer: FakePeer): void {
    if (this.peers.get(peer.id) === peer) {
      this.peers.delete(peer.id);
    }
  }

  createPeerFactory(): PeerFactory {
    return (id: string | undefined, _opts: PeerOptions) => {
      void _opts;
      this._totalPeersCreated += 1;
      const assignedId = id ?? `guest-${this.nextAutoId++}`;
      const peer = new FakePeer(this, assignedId);

      if (this.failNextPeerWith) {
        const errType = this.failNextPeerWith;
        this.failNextPeerWith = null;
        queueMicrotask(() => peer.emitError({ type: errType }));
        return peer;
      }

      if (id && this.peers.has(id)) {
        queueMicrotask(() => peer.emitError({ type: 'unavailable-id' }));
        return peer;
      }

      this.peers.set(assignedId, peer);
      queueMicrotask(() => {
        if (!peer.isDestroyed()) {
          peer.emitOpen();
        }
      });
      return peer;
    };
  }

  openConnection(source: FakePeer, targetId: string): FakeDataConnection {
    this._totalConnectionsCreated += 1;
    let clientCounted = true;
    this._activeConnections += 1;
    const clientConn = new FakeDataConnection(() => {
      if (clientCounted) {
        clientCounted = false;
        this._activeConnections = Math.max(0, this._activeConnections - 1);
      }
    }, targetId);

    if (this.dropConnections) {
      // Simulate non-responding host: never emit open or error
      return clientConn;
    }

    const target = this.peers.get(targetId);
    if (!target || target.isDestroyed()) {
      queueMicrotask(() => {
        if (!source.isDestroyed()) {
          source.emitError({ type: 'peer-unavailable' });
        }
      });
      return clientConn;
    }

    let hostCounted = true;
    this._activeConnections += 1;
    const hostConn = new FakeDataConnection(() => {
      if (hostCounted) {
        hostCounted = false;
        this._activeConnections = Math.max(0, this._activeConnections - 1);
      }
    }, source.id);

    clientConn.partner = hostConn;
    hostConn.partner = clientConn;

    queueMicrotask(() => {
      if (source.isDestroyed() || target.isDestroyed()) return;
      target.acceptIncoming(hostConn);
      hostConn.markOpen();
      clientConn.markOpen();
    });

    return clientConn;
  }
}

interface ScheduledTimer {
  id: number;
  fn: () => void;
  dueAt: number;
}

/**
 * Deterministic timer registry for testing timeouts and verifying zero leaked timers after dispose().
 */
export class FakeTimers implements TimerApi {
  private nextId = 1;
  private now = 0;
  private timers = new Map<number, ScheduledTimer>();

  get activeCount(): number {
    return this.timers.size;
  }

  setTimeout = (fn: () => void, ms: number): number => {
    const id = this.nextId++;
    this.timers.set(id, { id, fn, dueAt: this.now + ms });
    return id;
  };

  clearTimeout = (id: unknown): void => {
    if (typeof id === 'number') {
      this.timers.delete(id);
    }
  };

  advanceBy(ms: number): void {
    this.now += ms;
    let ran = true;
    while (ran) {
      ran = false;
      const due = [...this.timers.values()]
        .filter((t) => t.dueAt <= this.now)
        .sort((a, b) => a.dueAt - b.dueAt || a.id - b.id);
      if (due.length > 0) {
        const next = due[0];
        this.timers.delete(next.id);
        next.fn();
        ran = true;
      }
    }
  }
}

export async function flushMicrotasks(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
  }
}
