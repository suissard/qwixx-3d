import { useMemo } from 'react';
import { buildQrSvgString } from '../net';

export interface QrCodeSvgProps {
  id?: string;
  payload: string;
  className?: string;
  label?: string;
}

export function QrCodeSvg({ id, payload, className = '', label = 'QR code' }: QrCodeSvgProps) {
  const svgMarkup = useMemo(() => {
    if (!payload) return null;
    try {
      return buildQrSvgString(payload);
    } catch {
      return null;
    }
  }, [payload]);

  return (
    <div id={id} role="img" aria-label={label} className={`qr-svg-container ${className}`}>
      {svgMarkup ? (
        <div className="w-full h-full" dangerouslySetInnerHTML={{ __html: svgMarkup }} />
      ) : (
        <div className="text-slate-900 font-bold text-xs p-2 break-all text-center">
          Utilisez Copier/Coller
        </div>
      )}
    </div>
  );
}
