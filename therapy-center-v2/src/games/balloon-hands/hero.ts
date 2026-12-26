/**
 * The hero: one real motion, frame by frame (no puppet parts - Shlomi, 2026-12-26).
 * art/hero: idle.webp, up-<side>.webp (sharp stills) and <side>-NN.webp (the whole body moving).
 * The first `raise` frames are evenly spaced by the arm's angle, so the hero's arm follows the
 * child's arm; the rest is the cape settling. Built by game-assets/balloon-hands/hero/build.py.
 * `side` = the body's own side (his right hand is on the LEFT of the screen).
 */
import film from './hero-film.json';

export type Side = 'right' | 'left';
type P = [number, number];
interface Clip { n: number; raise: number; wrist: P[]; up: P; fist: P; ang: number[] }
const FILM = film as unknown as { right: Clip; left: Clip; idle: { right: P; left: P } };
export const FIST: Record<Side, P> = { right: FILM.right.fist, left: FILM.left.fist };

const URLS: Record<string, string> = {};
Object.entries(import.meta.glob('./art/hero/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>)
  .forEach(([p, u]) => { URLS[p.replace('./art/hero/', '').replace('.webp', '')] = u; });
export const IDLE_URL = URLS.idle;

/** How far the child's arm is raised, 0..1, from its angle (0 = straight up, PI = down). */
export function liftOf(angle: number | null): number {
  if (angle === null) return 0;
  const deg = (Math.abs(angle) * 180) / Math.PI;
  return Math.max(0, Math.min(1, (135 - (deg > 180 ? 360 - deg : deg)) / 100));
}

export class HeroFilm {
  private img: Record<string, HTMLImageElement> = {};
  private side: Side = 'right';
  /** 0 = arms down, 1..n = the motion, n+1 = the arm fully up */
  private pos = 0;
  private drawn = '';

  /** Resolves when the first picture can be shown; the motion keeps loading behind it. */
  async load() {
    const get = (k: string) => { const i = new Image(); i.src = URLS[k]; return i.decode().then(() => { this.img[k] = i; this.drawn = ''; }).catch(() => {}); };
    await get('idle');
    void Promise.all(Object.keys(URLS).filter((k) => k !== 'idle').map(get));
  }

  /** `lift` per side, 0..1; 2 = fully up. */
  step(dt: number, lift: Record<Side, number>) {
    const other: Side = this.side === 'right' ? 'left' : 'right';
    if (this.pos <= 0 && lift[other] > lift[this.side]) this.side = other;
    const c = FILM[this.side];
    const l = lift[this.side];
    // the other hand is the one that is up now: bring this one down first
    const target = l < 0.05 || (lift[other] >= 2 && l < 2) ? 0 : l >= 2 ? c.n + 1 : l * c.raise * 0.72;
    if (this.pos < target) this.pos = Math.min(target, this.pos + dt * (this.pos < c.raise ? 46 : 14));
    else if (this.pos > target) this.pos = Math.max(target, this.pos - dt * (this.pos > c.raise ? 90 : 46));
  }

  /** Where a wrist is now (0..1 of the picture) and how the forearm leans (degrees, 0 = up). */
  wrist(side: Side): { p: P; deg: number } {
    const sign = side === 'right' ? -1 : 1;
    const i = Math.round(this.pos);
    if (side !== this.side || i <= 0) return { p: FILM.idle[side], deg: sign * 172 };
    const c = FILM[side];
    if (i > c.n) return { p: c.up, deg: sign * 6 };
    return { p: c.wrist[i - 1], deg: sign * c.ang[i - 1] };
  }

  get info() { return { side: this.side, pos: +this.pos.toFixed(1), n: FILM[this.side].n, loaded: Object.keys(this.img).length, all: Object.keys(URLS).length }; }

  draw(cv: HTMLCanvasElement) {
    const c = FILM[this.side];
    let i = Math.round(this.pos);
    const name = (k: number) => (k <= 0 ? 'idle' : k > c.n ? `up-${this.side}` : `${this.side}-${String(k - 1).padStart(2, '0')}`);
    while (i > 0 && !this.img[name(i)]) i -= 1; // still loading: the nearest picture we have
    const im = this.img[name(i)];
    const key = `${name(i)}|${cv.width}x${cv.height}`;
    if (!im || key === this.drawn) return;
    this.drawn = key;
    const w = cv.height * (9 / 16);
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(im, (cv.width - w) / 2, 0, w, cv.height);
  }
}
