import Peer, { type DataConnection, type PeerOptions } from 'peerjs';

export interface PeerErrorLike {
  type?: string;
  message?: string;
}

export interface PeerConnectionLike {
  readonly open: boolean;
  readonly peer?: string;
  send(data: unknown): void;
  close(): void;
  on(event: 'open', cb: () => void): void;
  on(event: 'data', cb: (data: unknown) => void): void;
  on(event: 'close', cb: () => void): void;
  on(event: 'error', cb: (err: PeerErrorLike) => void): void;
}

export interface PeerLike {
  readonly id?: string;
  on(event: 'open', cb: (id: string) => void): void;
  on(event: 'connection', cb: (conn: PeerConnectionLike) => void): void;
  on(event: 'error', cb: (err: PeerErrorLike) => void): void;
  on(event: 'close', cb: () => void): void;
  connect(peerId: string, opts?: { reliable?: boolean }): PeerConnectionLike;
  destroy(): void;
}

export type PeerFactory = (id: string | undefined, opts: PeerOptions) => PeerLike;

export interface TimerApi {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

export function createBrowserTimers(): TimerApi {
  return {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  };
}

class PeerJsConnectionAdapter implements PeerConnectionLike {
  private conn: DataConnection;
  private closedNotified = false;

  constructor(conn: DataConnection) {
    this.conn = conn;
  }

  get open(): boolean {
    return this.conn.open && !this.closedNotified;
  }

  get peer(): string | undefined {
    return this.conn.peer;
  }

  send(data: unknown): void {
    this.conn.send(data);
  }

  close(): void {
    this.conn.close();
  }

  on(event: 'open', cb: () => void): void;
  on(event: 'data', cb: (data: unknown) => void): void;
  on(event: 'close', cb: () => void): void;
  on(event: 'error', cb: (err: PeerErrorLike) => void): void;
  on(event: 'open' | 'data' | 'close' | 'error', cb: (...args: never[]) => void): void {
    if (event === 'open') {
      this.conn.on('open', cb as () => void);
    } else if (event === 'data') {
      this.conn.on('data', cb as (data: unknown) => void);
    } else if (event === 'close') {
      const handler = cb as () => void;
      const fireCloseOnce = () => {
        if (this.closedNotified) return;
        this.closedNotified = true;
        handler();
      };
      this.conn.on('close', fireCloseOnce);
      this.conn.on('iceStateChanged', (iceState) => {
        if (iceState === 'disconnected' || iceState === 'failed' || iceState === 'closed') {
          fireCloseOnce();
        }
      });
    } else if (event === 'error') {
      this.conn.on('error', cb as (err: PeerErrorLike) => void);
    }
  }
}

class PeerJsAdapter implements PeerLike {
  private peer: Peer;

  constructor(peer: Peer) {
    this.peer = peer;
  }

  get id(): string | undefined {
    return this.peer.id;
  }

  on(event: 'open', cb: (id: string) => void): void;
  on(event: 'connection', cb: (conn: PeerConnectionLike) => void): void;
  on(event: 'error', cb: (err: PeerErrorLike) => void): void;
  on(event: 'close', cb: () => void): void;
  on(event: 'open' | 'connection' | 'error' | 'close', cb: (...args: never[]) => void): void {
    if (event === 'open') {
      this.peer.on('open', cb as (id: string) => void);
    } else if (event === 'connection') {
      const handler = cb as (conn: PeerConnectionLike) => void;
      this.peer.on('connection', (conn) => handler(new PeerJsConnectionAdapter(conn)));
    } else if (event === 'error') {
      this.peer.on('error', cb as (err: PeerErrorLike) => void);
    } else if (event === 'close') {
      this.peer.on('close', cb as () => void);
    }
  }

  connect(peerId: string, opts?: { reliable?: boolean }): PeerConnectionLike {
    return new PeerJsConnectionAdapter(this.peer.connect(peerId, opts));
  }

  destroy(): void {
    this.peer.destroy();
  }
}

export function createPeerJsFactory(): PeerFactory | null {
  if (typeof Peer !== 'function') return null;
  return (id: string | undefined, opts: PeerOptions) => {
    const instance = id ? new Peer(id, opts) : new Peer(opts);
    return new PeerJsAdapter(instance);
  };
}
