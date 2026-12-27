/**
 * The hero: one real motion, frame by frame (no puppet parts - Shlomi, 2026-12-26).
 * art/hero: idle.webp, up-<side>.webp (sharp stills) and <side>-NN.webp (the whole body moving).
 * The first `raise` frames are evenly spaced by the arm's angle, so the hero's arm follows the
 * child's arm; the rest is the cape settling. Built by game-assets/balloon-hands/hero/build.py.
 * `side` = the body's own side (his right hand is on the LEFT of the screen).
 */
import film from './hero-film.json';

export type Side = 'right' | 'left';
/** what the child does: raises a hand or a foot, or goes to the side in a step or a jump. One at a time. */
export type Limb = 'hand' | 'foot' | 'step' | 'jump';
const LIMBS: Limb[] = ['hand', 'foot', 'step', 'jump'];
export const goesAside = (l: Limb) => l === 'step' || l === 'jump';
type P = [number, number];
interface Clip { n: number; raise: number; wrist: P[]; up: P; fist: P; ang: number[];
  /** step / jump: `wrist` + `ang` follow his RIGHT wrist (the gold band), pictures a second */
  fps?: number }
const FILM = film as unknown as Record<string, Clip>;
const IDLE = (film as unknown as { idle: Record<string, P> }).idle;
const clipKey = (limb: Limb, side: Side) => (limb === 'hand' ? side : `${limb}-${side}`);
const limbOf = (file: string): Limb => LIMBS.find((l) => file.includes(l)) ?? 'hand';
/** the fist / the boot when it is fully up; the top of his head after a step or a jump */
export const TIP: Record<Limb, Record<Side, P>> = {
  hand: { right: FILM.right.fist, left: FILM.left.fist },
  foot: { right: FILM['foot-right'].fist, left: FILM['foot-left'].fist },
  step: { right: FILM['step-right'].fist, left: FILM['step-left'].fist },
  jump: { right: FILM['jump-right'].fist, left: FILM['jump-left'].fist },
};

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
  private limb: Limb = 'hand';
  private asked: Partial<Record<Limb, boolean>> = {};
  /** 0 = arms down, 1..n = the motion, n+1 = the arm fully up */
  private pos = 0;
  private drawn = '';

  /** Resolves when the first picture can be shown; the motion keeps loading behind it. */
  async load() { await this.get('idle'); }

  /** Keeps exactly these motions in memory: loads what is missing, lets go of the rest (phones have little memory). */
  keep(limbs: Limb[]) {
    LIMBS.forEach((limb) => {
      const on = limbs.includes(limb);
      if (on === !!this.asked[limb]) return;
      this.asked[limb] = on;
      Object.keys(URLS).filter((k) => k !== 'idle' && limbOf(k) === limb).forEach((k) => { if (on) void this.get(k); else delete this.img[k]; });
    });
  }

  private get(k: string) {
    const i = new Image();
    i.src = URLS[k];
    return i.decode().then(() => { if (k === 'idle' || this.asked[limbOf(k)]) { this.img[k] = i; this.drawn = ''; } }).catch(() => {});
  }

  /** `lift` per side, 0..1; 2 = fully up. */
  step(dt: number, limb: Limb, want: Record<Side, number>) {
    if (this.pos <= 0) this.limb = limb;
    const lift = this.limb === limb ? want : { right: 0, left: 0 }; // the other limb comes down first
    const other: Side = this.side === 'right' ? 'left' : 'right';
    if (this.pos <= 0 && lift[other] > lift[this.side]) this.side = other;
    const c = FILM[clipKey(this.limb, this.side)];
    const l = lift[this.side];
    // the other hand is the one that is up now: bring this one down first
    const target = l < 0.05 || (lift[other] >= 2 && l < 2) ? 0 : l >= 2 ? c.n + 1 : l * c.raise * 0.72;
    if (c.fps) { // a step or a jump plays at its own speed, and back again
      this.pos = this.pos < target ? Math.min(target, this.pos + dt * c.fps) : Math.max(target, this.pos - dt * c.fps * 1.4);
    } else if (this.pos < target) this.pos = Math.min(target, this.pos + dt * (this.pos < c.raise ? 46 : 14));
    else if (this.pos > target) this.pos = Math.max(target, this.pos - dt * (this.pos > c.raise ? 90 : 46));
  }

  /** Where a wrist / an ankle is now (0..1 of the picture) and how a band around it is turned (degrees). */
  joint(limb: Limb, side: Side): { p: P; deg: number } {
    if (goesAside(limb)) return { p: [TIP[limb][side][0], 0.8], deg: 0 }; // where his boots land
    if (limb === 'foot') {
      const s = side === 'right' ? 1 : -1;
      const k = clipKey('foot', side), f = FILM[k], j = Math.round(this.pos);
      if (this.limb !== 'foot' || side !== this.side || j <= 0) return { p: IDLE[k], deg: 0 };
      return j > f.n ? { p: f.up, deg: s * f.ang[f.n - 1] } : { p: f.wrist[j - 1], deg: s * f.ang[j - 1] };
    }
    const sign = side === 'right' ? -1 : 1;
    const i = Math.round(this.pos);
    if (this.limb !== 'hand' || side !== this.side || i <= 0) return { p: IDLE[side], deg: sign * 172 };
    const c = FILM[side];
    if (i > c.n) return { p: c.up, deg: sign * 6 };
    return { p: c.wrist[i - 1], deg: sign * c.ang[i - 1] };
  }

  /** The gold band: always on his own right side - the ankle in a foot turn, else the wrist. */
  band(limb: Limb): { p: P; deg: number } {
    if (!goesAside(limb)) return this.joint(limb, 'right');
    const c = FILM[clipKey(this.limb, this.side)], i = Math.round(this.pos);
    if (this.limb !== limb || i <= 0) return { p: IDLE.right, deg: -172 };
    return i > c.n ? { p: c.up, deg: -172 } : { p: c.wrist[i - 1], deg: -c.ang[i - 1] };
  }

  get info() { return { limb: this.limb, side: this.side, pos: +this.pos.toFixed(1), n: FILM[clipKey(this.limb, this.side)].n, loaded: Object.keys(this.img).length, all: Object.keys(URLS).length }; }

  draw(cv: HTMLCanvasElement) {
    const clip = clipKey(this.limb, this.side);
    const c = FILM[clip];
    let i = Math.round(this.pos);
    const name = (k: number) => (k <= 0 ? 'idle' : k > c.n ? `up-${clip}` : `${clip}-${String(k - 1).padStart(2, '0')}`);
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
