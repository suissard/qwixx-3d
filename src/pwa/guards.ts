export interface LocationLike {
  protocol: string;
  hostname?: string;
}

export function isSwSupportedContext(loc?: LocationLike | null): boolean {
  if (!loc) return false;
  const proto = loc.protocol;
  const host = loc.hostname || '';
  if (proto === 'file:') return false;
  if (proto === 'https:') return true;
  if (proto === 'http:' && (host === 'localhost' || host === '127.0.0.1' || host === '[::1]')) {
    return true;
  }
  return false;
}

export function shouldSwBypassUrl(urlStr: string): boolean {
  try {
    const url = new URL(urlStr);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return true;
    if (url.hostname === '0.peerjs.com' || url.hostname.endsWith('.peerjs.com')) return true;
    if (/\/peerjs(\/|$)/.test(url.pathname)) return true;
    return false;
  } catch {
    return true;
  }
}
