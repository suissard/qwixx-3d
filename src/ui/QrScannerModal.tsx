import jsQR from 'jsqr';
import { useEffect, useRef, useState } from 'react';
import { vibrate } from '../three/soundEngine';

export interface QrScannerModalProps {
  open: boolean;
  title: string;
  onDetected: (raw: string) => void;
  onFallbackPaste: () => void;
  onClose: () => void;
}

export function QrScannerModal({
  open,
  title,
  onDetected,
  onFallbackPaste,
  onClose,
}: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const [status, setStatus] = useState('Ouverture de la caméra...');

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    let rafId: number | null = null;
    let stream: MediaStream | null = null;

    const stopMedia = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
        stream = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };

    setStatus('Ouverture de la caméra...');

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setStatus(
        'Caméra non disponible sur ce navigateur. Utilisez le bouton Coller ci-dessous.',
      );
      return;
    }

    (async () => {
      try {
        const mediaStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          mediaStream.getTracks().forEach((t) => t.stop());
          return;
        }

        stream = mediaStream;
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas) {
          stopMedia();
          return;
        }

        video.srcObject = stream;
        await video.play();
        if (cancelled) {
          stopMedia();
          return;
        }
        setStatus("Visez le QR code avec l'appareil photo...");

        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        let lastScanAt = 0;

        const scanLoop = (ts: number) => {
          if (cancelled || !stream) return;
          if (
            ctx &&
            video.readyState === video.HAVE_ENOUGH_DATA &&
            video.videoWidth > 0 &&
            ts - lastScanAt >= 110
          ) {
            lastScanAt = ts;
            const vw = video.videoWidth;
            const vh = video.videoHeight;
            const side = Math.min(vw, vh);
            const sx = Math.floor((vw - side) / 2);
            const sy = Math.floor((vh - side) / 2);
            canvas.width = side;
            canvas.height = side;
            ctx.drawImage(video, sx, sy, side, side, 0, 0, side, side);
            const imgData = ctx.getImageData(0, 0, side, side);
            const code = jsQR(imgData.data, imgData.width, imgData.height, {
              inversionAttempts: 'attemptBoth',
            });
            if (code && code.data) {
              const raw = code.data.trim();
              stopMedia();
              vibrate([25, 30, 40]);
              onDetectedRef.current(raw);
              return;
            }
          }
          rafId = requestAnimationFrame(scanLoop);
        };

        rafId = requestAnimationFrame(scanLoop);
      } catch {
        if (!cancelled) {
          setStatus(
            'Accès caméra refusé ou HTTP non sécurisé. Utilisez le bouton Coller ci-dessous.',
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      stopMedia();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      id="qr-scanner-modal"
      className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-md"
    >
      <div className="w-full max-w-sm bg-slate-900 border border-white/20 rounded-3xl p-4 shadow-2xl space-y-3">
        <div className="flex items-center justify-between">
          <h3 id="qr-scanner-title" className="font-display font-bold text-lg text-emerald-300">
            {title}
          </h3>
          <button
            id="btn-close-qr-scanner"
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-800 text-slate-300 font-bold flex items-center justify-center"
          >
            ✕
          </button>
        </div>

        <div className="relative w-full aspect-square rounded-2xl overflow-hidden bg-black border border-white/15">
          <video ref={videoRef} id="qr-video" playsInline muted className="w-full h-full object-cover" />
          <canvas ref={canvasRef} id="qr-work-canvas" className="hidden" />
          <div className="absolute inset-6 border-2 border-emerald-400/80 rounded-2xl pointer-events-none">
            <div className="qr-laser-line" />
          </div>
        </div>

        <p id="qr-scanner-status" className="text-xs text-center text-slate-300">
          {status}
        </p>

        <button
          id="btn-scanner-fallback-paste"
          type="button"
          onClick={onFallbackPaste}
          className="btn-3d btn-slate w-full py-2.5 rounded-xl text-xs font-bold"
        >
          📋 Caméra bloquée ? Coller le code texte
        </button>
      </div>
    </div>
  );
}
