import LZString from 'lz-string';
import QRCode from 'qrcode';

export const SDP_TOKENS: ReadonlyArray<readonly [string, string]> = [
  ['~v', 'v=0'],
  ['~s', 's=-'],
  ['~t', 't=0 0'],
  ['~g', 'a=group:BUNDLE 0'],
  ['~x', 'a=extmap-allow-mixed'],
  ['~w', 'a=msid-semantic: WMS'],
  ['~k', 'a=ice-options:trickle'],
  ['~p', 'a=sctp-port:5000'],
  ['~z', 'a=max-message-size:262144'],
  ['~0', 'c=IN IP4 0.0.0.0'],
  ['~4', 'c=IN IP4 '],
  ['~m', 'm=application '],
  ['~d', ' UDP/DTLS/SCTP webrtc-datachannel'],
  ['~o', 'o=- '],
  ['~l', ' 2 IN IP4 127.0.0.1'],
  ['~u', 'a=ice-ufrag:'],
  ['~P', 'a=ice-pwd:'],
  ['~A', 'a=setup:actpass'],
  ['~B', 'a=setup:active'],
  ['~C', 'a=setup:passive'],
  ['~M', 'a=mid:0'],
  ['~c', 'a=candidate:'],
  ['~U', ' 1 udp '],
  ['~H', ' typ host generation 0'],
  ['~I', ' network-id '],
  ['~N', ' network-cost '],
] as const;

export function hexToB64Url(hex: string): string {
  let bin = '';
  for (let i = 0; i < hex.length; i += 2) {
    bin += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64UrlToHex(b64: string): string {
  let std = b64.replace(/-/g, '+').replace(/_/g, '/');
  while (std.length % 4) std += '=';
  const bin = atob(std);
  const out: string[] = [];
  for (let i = 0; i < bin.length; i++) {
    out.push(bin.charCodeAt(i).toString(16).padStart(2, '0').toUpperCase());
  }
  return out.join(':');
}

export interface SignalPayload {
  t: 'O' | 'A' | string;
  s: string;
}

export function compressSignal(payloadObj: SignalPayload): string {
  if (payloadObj && (payloadObj.t === 'O' || payloadObj.t === 'A') && typeof payloadObj.s === 'string') {
    let lines = payloadObj.s.replace(/\r\n/g, '\n').split('\n').filter(Boolean);
    const hasUdp = lines.some((l) => l.startsWith('a=candidate:') && /\s+udp\s+/i.test(l));
    if (hasUdp) {
      lines = lines.filter(
        (l) => !(l.startsWith('a=candidate:') && /\s+tcp\s+.*\s+9\s+typ\s+host\s+/i.test(l)),
      );
    }
    const encoded = lines.map((l) => {
      if (l.startsWith('a=fingerprint:sha-256 ')) {
        const hex = l.slice(22).replace(/:/g, '');
        if (/^[0-9a-fA-F]{64}$/.test(hex)) return '~F' + hexToB64Url(hex);
      }
      let s = l.replace(/~/g, '~;');
      for (const [tok, full] of SDP_TOKENS) {
        if (s.includes(full)) s = s.split(full).join(tok);
      }
      return s;
    });
    const compact = `Q2\n${payloadObj.t}\n${encoded.join('\n')}`;
    const lz = LZString.compressToEncodedURIComponent(JSON.stringify(payloadObj));
    return !lz || compact.length <= lz.length ? compact : lz;
  }
  const json = JSON.stringify(payloadObj);
  return LZString.compressToEncodedURIComponent(json);
}

export function decompressSignal(rawStr: string): SignalPayload {
  const clean = String(rawStr || '').trim();
  if (clean.startsWith('Q2\n') || clean.startsWith('Q2\r\n')) {
    const parts = clean.replace(/\r\n/g, '\n').split('\n');
    const type = parts[1];
    const tokMap: Record<string, string> = { ';': '~' };
    SDP_TOKENS.forEach(([tok, full]) => {
      tokMap[tok.slice(1)] = full;
    });
    const lines = parts.slice(2).map((l) => {
      if (l.startsWith('~F')) return 'a=fingerprint:sha-256 ' + b64UrlToHex(l.slice(2));
      return l.replace(/~([a-zA-Z0-9;])/g, (m, k: string) => (k in tokMap ? tokMap[k] : m));
    });
    return { t: type, s: lines.join('\r\n') + '\r\n' };
  }
  let jsonStr = LZString.decompressFromEncodedURIComponent(clean);
  if (!jsonStr) {
    try {
      jsonStr = atob(clean);
    } catch {
      jsonStr = clean;
    }
  }
  return JSON.parse(jsonStr) as SignalPayload;
}

export interface QrMatrix {
  getModuleCount(): number;
  isDark(row: number, col: number): boolean;
}

/**
 * Builds a QR matrix using `qrcode` npm package, preserving the exact v23 (109 modules)
 * avoidance workaround for jsQR 1.4.0 alignment bug.
 */
export function buildQrMatrix(payload: string): QrMatrix {
  let qr = QRCode.create(payload, { errorCorrectionLevel: 'L' });
  if (qr.modules.size === 109) {
    qr = QRCode.create(payload, { errorCorrectionLevel: 'L', version: 24 });
  }
  const { size, data } = qr.modules;
  return {
    getModuleCount: () => size,
    isDark: (r: number, c: number) => Boolean(data[r * size + c]),
  };
}

export const PAIRING_STATES = {
  IDLE: 'idle',
  SCAN: 'scan',
  DECODING: 'decodage',
  NEGOTIATING: 'negociation',
  CONNECTED: 'connecte',
  IN_GAME: 'partie',
  ERROR: 'erreur',
} as const;

export type PairingState = (typeof PAIRING_STATES)[keyof typeof PAIRING_STATES];

export const PAIRING_TRANSITIONS: Readonly<Record<PairingState, readonly PairingState[]>> = {
  idle: ['scan', 'decodage', 'erreur'],
  scan: ['decodage', 'erreur', 'idle'],
  decodage: ['negociation', 'erreur', 'idle'],
  negociation: ['connecte', 'erreur', 'idle'],
  connecte: ['partie', 'erreur', 'idle'],
  partie: ['idle', 'erreur'],
  erreur: ['scan', 'decodage', 'idle'],
};

export const PAIRING_NEGOTIATION_TIMEOUT_MS = 12000;

export function extractWifiRoomCode(raw: unknown): string | null {
  const text = String(raw || '').trim();
  if (!text) return null;
  if (/^\d{4}$/.test(text)) return text;
  const match = text.match(/[?&]room=(\d{4})(?:&|#|$)/i);
  if (match) return match[1];
  return null;
}

export interface PairingSnapshot {
  state: PairingState;
  source: string;
  roomCode: string;
  errorMessage: string;
  stepLabel: string;
  stepDetail: string;
  progress: number;
}

export interface PairingMachineOptions {
  timeoutMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
  onChange?: (snap: PairingSnapshot) => void;
  onCleanup?: () => void;
}

export interface PairingMachine {
  state: PairingState;
  source: string;
  roomCode: string;
  errorMessage: string;
  stepLabel: string;
  stepDetail: string;
  progress: number;
  timeoutId: unknown;
  clearTimeout(): void;
  canTransition(nextState: PairingState): boolean;
  getSnapshot(): PairingSnapshot;
  transition(
    nextState: PairingState,
    meta?: { source?: string; roomCode?: string; detail?: string; errorMessage?: string },
  ): PairingSnapshot;
  fail(errorMessage?: string): PairingSnapshot;
  retry(): PairingSnapshot;
  cancel(): PairingSnapshot;
}

export function createPairingMachine(options: PairingMachineOptions = {}): PairingMachine {
  const timeoutMs =
    typeof options.timeoutMs === 'number' ? options.timeoutMs : PAIRING_NEGOTIATION_TIMEOUT_MS;
  const setTimer = options.setTimer || ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer =
    options.clearTimer || ((id: unknown) => clearTimeout(id as ReturnType<typeof setTimeout>));
  const onChange = options.onChange || (() => {});
  const onCleanup = options.onCleanup || (() => {});

  const machine: PairingMachine = {
    state: PAIRING_STATES.IDLE,
    source: 'code',
    roomCode: '',
    errorMessage: '',
    stepLabel: 'Prêt',
    stepDetail: '',
    progress: 0,
    timeoutId: null,

    clearTimeout() {
      if (this.timeoutId !== null) {
        clearTimer(this.timeoutId);
        this.timeoutId = null;
      }
    },

    canTransition(nextState: PairingState): boolean {
      const allowed = PAIRING_TRANSITIONS[this.state] || [];
      return allowed.includes(nextState);
    },

    getSnapshot(): PairingSnapshot {
      return {
        state: this.state,
        source: this.source,
        roomCode: this.roomCode,
        errorMessage: this.errorMessage,
        stepLabel: this.stepLabel,
        stepDetail: this.stepDetail,
        progress: this.progress,
      };
    },

    transition(nextState, meta = {}) {
      if (!this.canTransition(nextState)) {
        throw new Error(`Transition d'appairage illégale : ${this.state} -> ${nextState}`);
      }
      this.clearTimeout();
      if (meta.source) this.source = meta.source;
      if (typeof meta.roomCode === 'string') this.roomCode = meta.roomCode;
      this.state = nextState;

      if (nextState === PAIRING_STATES.IDLE) {
        this.roomCode = '';
        this.errorMessage = '';
        this.stepLabel = 'Prêt';
        this.stepDetail = '';
        this.progress = 0;
      } else if (nextState === PAIRING_STATES.SCAN) {
        this.errorMessage = '';
        this.stepLabel = 'Scan du QR code…';
        this.stepDetail = meta.detail || 'Placez le QR code de l’hôte dans le viseur.';
        this.progress = 20;
      } else if (nextState === PAIRING_STATES.DECODING) {
        this.errorMessage = '';
        this.stepLabel = 'QR lu';
        this.stepDetail =
          meta.detail ||
          (this.roomCode
            ? `Salle ${this.roomCode} détectée, préparation…`
            : 'Lecture du code de la salle…');
        this.progress = 45;
      } else if (nextState === PAIRING_STATES.NEGOTIATING) {
        this.errorMessage = '';
        this.stepLabel = 'Connexion en cours…';
        this.stepDetail = meta.detail || `Négociation WebRTC avec la salle ${this.roomCode}…`;
        this.progress = 75;
        this.timeoutId = setTimer(() => {
          this.timeoutId = null;
          if (this.state === PAIRING_STATES.NEGOTIATING) {
            this.fail(
              `Délai dépassé (${Math.round(timeoutMs / 1000)} s) : l’hôte ne répond pas.`,
            );
          }
        }, timeoutMs);
      } else if (nextState === PAIRING_STATES.CONNECTED) {
        this.errorMessage = '';
        this.stepLabel = 'Connecté, préparation de la partie…';
        this.stepDetail = meta.detail || 'Synchronisation du salon en cours…';
        this.progress = 95;
      } else if (nextState === PAIRING_STATES.IN_GAME) {
        this.errorMessage = '';
        this.stepLabel = 'Dans la partie !';
        this.stepDetail = meta.detail || 'Connexion établie.';
        this.progress = 100;
      } else if (nextState === PAIRING_STATES.ERROR) {
        this.errorMessage = meta.errorMessage || 'Échec de la connexion.';
        this.stepLabel = 'Connexion impossible';
        this.stepDetail = this.errorMessage;
        this.progress = 0;
      }

      onChange(this.getSnapshot());
      return this.getSnapshot();
    },

    fail(errorMessage) {
      this.clearTimeout();
      onCleanup();
      const msg = errorMessage || 'Connexion échouée.';
      if (this.state === PAIRING_STATES.ERROR) {
        this.errorMessage = msg;
        this.stepDetail = msg;
        onChange(this.getSnapshot());
        return this.getSnapshot();
      }
      return this.transition(PAIRING_STATES.ERROR, { errorMessage: msg });
    },

    retry() {
      if (this.state !== PAIRING_STATES.ERROR) {
        throw new Error(`retry() invalide depuis l'état ${this.state}`);
      }
      this.clearTimeout();
      onCleanup();
      this.roomCode = '';
      this.errorMessage = '';
      return this.transition(PAIRING_STATES.SCAN, { source: 'qr' });
    },

    cancel() {
      this.clearTimeout();
      onCleanup();
      if (this.state === PAIRING_STATES.IDLE) return this.getSnapshot();
      return this.transition(PAIRING_STATES.IDLE);
    },
  };

  return machine;
}
