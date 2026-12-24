interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  decay: number;
  rotation: number;
  vRot: number;
  shape: 'rect' | 'circle';
}

interface Ring {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  alpha: number;
}

class FxEngineController {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private particles: Particle[] = [];
  private rings: Ring[] = [];
  private running = false;
  private rafId: number | null = null;
  private resizeListener: (() => void) | null = null;

  attach(canvas: HTMLCanvasElement | null): void {
    this.detach();
    if (!canvas) return;
    this.canvas = canvas;
    try {
      this.ctx = canvas.getContext('2d');
    } catch {
      this.ctx = null;
    }
    this.resize();
    this.resizeListener = () => this.resize();
    window.addEventListener('resize', this.resizeListener);
  }

  detach(): void {
    if (this.resizeListener) {
      window.removeEventListener('resize', this.resizeListener);
      this.resizeListener = null;
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.running = false;
    this.canvas = null;
    this.ctx = null;
  }

  resize(): void {
    if (!this.canvas || !this.ctx || typeof window === 'undefined') return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = window.innerWidth * dpr;
    this.canvas.height = window.innerHeight * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  burst(x: number, y: number, colors: string[], count = 28, spread = 8): void {
    if (!this.ctx) return;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = (0.4 + Math.random() * 0.9) * spread;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 2.2,
        size: 4 + Math.random() * 5,
        color: colors[Math.floor(Math.random() * colors.length)],
        alpha: 1,
        decay: 0.018 + Math.random() * 0.015,
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.25,
        shape: Math.random() > 0.45 ? 'rect' : 'circle',
      });
    }
    this.rings.push({
      x,
      y,
      radius: 8,
      maxRadius: 68,
      color: colors[0] || '#fde047',
      alpha: 0.9,
    });
    this.ensureLoop();
  }

  fireworks(
    colors: string[] = ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#ffffff'],
    waves = 3,
  ): void {
    if (!this.ctx || typeof window === 'undefined') return;
    for (let w = 0; w < waves; w++) {
      setTimeout(() => {
        const x = window.innerWidth * (0.2 + Math.random() * 0.6);
        const y = window.innerHeight * (0.2 + Math.random() * 0.35);
        this.burst(x, y, colors, 45, 11);
      }, w * 230);
    }
  }

  private ensureLoop(): void {
    if (this.running || !this.ctx) return;
    this.running = true;
    const step = () => {
      if (!this.ctx) {
        this.running = false;
        return;
      }
      this.ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      for (let i = this.rings.length - 1; i >= 0; i--) {
        const r = this.rings[i];
        r.radius += (r.maxRadius - r.radius) * 0.18;
        r.alpha -= 0.055;
        if (r.alpha <= 0) {
          this.rings.splice(i, 1);
          continue;
        }
        this.ctx.save();
        this.ctx.beginPath();
        this.ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
        this.ctx.strokeStyle = r.color;
        this.ctx.globalAlpha = Math.max(0, r.alpha);
        this.ctx.lineWidth = 3;
        this.ctx.stroke();
        this.ctx.restore();
      }

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.24;
        p.vx *= 0.985;
        p.rotation += p.vRot;
        p.alpha -= p.decay;
        if (p.alpha <= 0) {
          this.particles.splice(i, 1);
          continue;
        }
        this.ctx.save();
        this.ctx.translate(p.x, p.y);
        this.ctx.rotate(p.rotation);
        this.ctx.globalAlpha = Math.max(0, p.alpha);
        this.ctx.fillStyle = p.color;
        if (p.shape === 'rect') {
          this.ctx.fillRect(-p.size / 2, -p.size * 0.35, p.size, p.size * 0.7);
        } else {
          this.ctx.beginPath();
          this.ctx.arc(0, 0, p.size * 0.45, 0, Math.PI * 2);
          this.ctx.fill();
        }
        this.ctx.restore();
      }

      if (this.particles.length > 0 || this.rings.length > 0) {
        this.rafId = requestAnimationFrame(step);
      } else {
        this.running = false;
        this.rafId = null;
      }
    };
    this.rafId = requestAnimationFrame(step);
  }
}

export const fxEngine = new FxEngineController();

export function showFloatingPopup(
  x: number,
  y: number,
  text: string,
  color = '#fde047',
  sizeClass = 'text-xl',
): void {
  if (typeof document === 'undefined') return;
  const el = document.createElement('div');
  el.className = `float-popup ${sizeClass}`;
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.style.color = color;
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1200);
}
