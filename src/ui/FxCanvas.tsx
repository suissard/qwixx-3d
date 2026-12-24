import { useEffect, useRef } from 'react';
import { fxEngine } from '../three/fxEngine';

export function FxCanvas() {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    fxEngine.attach(ref.current);
    return () => fxEngine.detach();
  }, []);

  return <canvas id="fx-canvas" ref={ref} />;
}
