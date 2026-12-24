import jsQR from 'jsqr';
import { describe, expect, it } from 'vitest';
import {
  buildQrMatrix,
  compressSignal,
  createPairingMachine,
  decompressSignal,
  extractWifiRoomCode,
  PAIRING_STATES,
  type PairingSnapshot,
} from '../net/qrSignal';

function renderQrToRgba(
  payload: string,
  invert = false,
): { data: Uint8ClampedArray; width: number; height: number; modules: number } {
  const qr = buildQrMatrix(payload);
  const n = qr.getModuleCount();
  const cell = 5;
  const margin = 4 * cell;
  const size = n * cell + margin * 2;
  const data = new Uint8ClampedArray(size * size * 4);

  const bg = invert ? [15, 23, 42, 255] : [255, 255, 255, 255];
  const fg = invert ? [248, 250, 252, 255] : [0, 0, 0, 255];

  for (let i = 0; i < size * size; i++) {
    const o = i * 4;
    data[o] = bg[0];
    data[o + 1] = bg[1];
    data[o + 2] = bg[2];
    data[o + 3] = bg[3];
  }

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!qr.isDark(r, c)) continue;
      for (let dy = 0; dy < cell; dy++) {
        const py = margin + r * cell + dy;
        for (let dx = 0; dx < cell; dx++) {
          const px = margin + c * cell + dx;
          const o = (py * size + px) * 4;
          data[o] = fg[0];
          data[o + 1] = fg[1];
          data[o + 2] = fg[2];
          data[o + 3] = fg[3];
        }
      }
    }
  }

  return { data, width: size, height: size, modules: n };
}

describe('Signalisation QR et machine à états de connexion', () => {
  // Cas legacy #7
  it('QR Hors-Ligne : compactage SDP + décodage jsQR (normal, inversé, Wi-Fi, garde v23)', () => {
    expect(typeof jsQR).toBe('function');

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

    const packedOffer = compressSignal({ t: 'O', s: sampleSdp });
    const unpacked = decompressSignal(packedOffer);
    expect(unpacked.t).toBe('O');
    expect(unpacked.s).toContain('a=ice-ufrag:AbCd');
    expect(unpacked.s).toContain('192.168.1.42');

    const decodePayload = (payload: string, invert = false) => {
      const img = renderQrToRgba(payload, invert);
      expect(img.modules).not.toBe(109);
      const decoded = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
      expect(decoded?.data).toBe(payload);
    };

    decodePayload(packedOffer, false);
    decodePayload(packedOffer, true);
    decodePayload('https://suissard.github.io/qwixx-3d/?room=4829', false);
    const v23Payload = Array.from(
      { length: 1050 },
      (_, i) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[i % 36],
    ).join('');
    decodePayload(v23Payload, false);
  });

  // Cas legacy #8
  it('Connexion : machine à états (transitions légales/illégales, timeout -> erreur, réessayer -> scan)', () => {
    let scheduledCb: (() => void) | null = null;
    let clearedCount = 0;
    let cleanupCount = 0;
    const snapshots: PairingSnapshot[] = [];

    const pm = createPairingMachine({
      timeoutMs: 12000,
      setTimer: (fn) => {
        scheduledCb = fn;
        return 42;
      },
      clearTimer: () => {
        clearedCount += 1;
        scheduledCb = null;
      },
      onCleanup: () => {
        cleanupCount += 1;
      },
      onChange: (snap) => snapshots.push(snap),
    });

    expect(pm.state).toBe(PAIRING_STATES.IDLE);
    expect(extractWifiRoomCode('https://suissard.github.io/qwixx-3d/?room=4829')).toBe('4829');
    expect(extractWifiRoomCode('1234')).toBe('1234');
    expect(extractWifiRoomCode('https://example.com')).toBeNull();

    expect(() => pm.transition(PAIRING_STATES.IN_GAME)).toThrow();

    pm.transition(PAIRING_STATES.SCAN, { source: 'qr' });
    pm.transition(PAIRING_STATES.DECODING, { roomCode: '4829' });
    expect(pm.stepLabel).toBe('QR lu');
    pm.transition(PAIRING_STATES.NEGOTIATING, { roomCode: '4829' });
    expect(typeof scheduledCb).toBe('function');
    pm.transition(PAIRING_STATES.CONNECTED, { roomCode: '4829' });
    expect(clearedCount).toBe(1);
    pm.transition(PAIRING_STATES.IN_GAME, { roomCode: '4829' });
    expect(pm.state).toBe(PAIRING_STATES.IN_GAME);

    // Scénario timeout -> erreur -> retry -> scan
    pm.cancel();
    expect(pm.state).toBe(PAIRING_STATES.IDLE);
    pm.transition(PAIRING_STATES.SCAN);
    pm.transition(PAIRING_STATES.DECODING, { roomCode: '9999' });
    pm.transition(PAIRING_STATES.NEGOTIATING, { roomCode: '9999' });
    expect(typeof scheduledCb).toBe('function');
    const beforeCleanups = cleanupCount;
    scheduledCb!();
    expect(pm.state).toBe(PAIRING_STATES.ERROR);
    expect(cleanupCount).toBeGreaterThan(beforeCleanups);

    pm.retry();
    expect(pm.state).toBe(PAIRING_STATES.SCAN);
    expect(cleanupCount).toBeGreaterThanOrEqual(beforeCleanups + 2);
  });
});
