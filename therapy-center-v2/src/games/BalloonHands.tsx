import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { kidsApi } from '../api/client';
import type { GameComponentProps, GameConfigValues, GamePlayState } from '../types';
import { getGame } from './registry';
import GameSettingsSheet from './GameSettingsSheet';
import { PoseEye, SideMove, armAngle, handsUp, legLift } from './balloon-hands/pose';
import type { Body, Hands } from './balloon-hands/pose';
import { useBalloonSound } from './balloon-hands/sound';
import { HeroFilm, IDLE_URL, TIP, goesAside, liftOf } from './balloon-hands/hero';
import type { Limb, Side } from './balloon-hands/hero';
import titleArt from './balloon-hands/art/title.webp';
import bRed from './balloon-hands/art/balloon-red.webp';
import bBlue from './balloon-hands/art/balloon-blue.webp';
import bYellow from './balloon-hands/art/balloon-yellow.webp';
import bGreen from './balloon-hands/art/balloon-green.webp';
import bPurple from './balloon-hands/art/balloon-purple.webp';
import './lego-tower.css'; // the shared settings sheet's styles
import './balloon-hands.css';

/**
 * ימין ושמאל - a motion game. The tablet's front camera watches the child (on the
 * device only, nothing is recorded); a superhero does what the child does, with the same hand (right = HIS own right).
 * A balloon rises, the voice says "raise your RIGHT hand", the child raises it and
 * the balloon pops. The wrong hand gets a gentle "oops" and the right side lights up.
 * Four kinds of moves - raise a hand, raise a leg, a side step, a side jump - and a round uses any of
 * them. Every balloon asks for ONE, and then only that is looked at (in a foot turn the hands are ignored...).
 * After a step or a jump the child (and the hero) goes back to the middle.
 * Errorless: reminders, then the hero shows the move; an adult can tap the balloon.
 *
 * Prompt fading by level: 1 = the balloon on that side + the right side glows + a glowing gold
 * band on his right wrist; 2 = the balloon in the middle, the band stays;
 * 3 = words only.
 */

const GAME_ID = 'balloon-hands';
type Phase = 'start' | 'explainQ' | 'demo' | 'find' | 'nocam' | 'play' | 'end';
const BALLOONS = [bRed, bBlue, bYellow, bGreen, bPurple];
const ALL_ART = [titleArt, ...BALLOONS];

/**
 * NOT a mirror (Shlomi, 2026-12-26): the child's right hand moves the hero's OWN right
 * hand. He faces us, so his right side is on the LEFT of the screen.
 * `Side` is always the body's side; ON_SCREEN says where that side is drawn.
 */
const ON_SCREEN: Record<Side, Side> = { right: 'left', left: 'right' };
/** hero picture, fully raised (see HeroFilm.step) */
const UP = 2;

export const LEVEL_NAMES: Record<number, string> = {
  1: 'בלון בצד, אור וצמיד זוהר',
  2: 'בלון באמצע, עם צמיד זוהר',
  3: 'רק מילים',
};
/** For the adults: how a round counts as passed, and when the level goes up. */
export const PASS_RULE = 'סבב עובר = 80% מהבלונים בפעם הראשונה, בלי עזרה. שני סבבים עוברים ברצף = עולים רמה.';
const PASSES_TO_LEVEL = 2;

const KINDS: { id: Limb; label: string; icon: string }[] = [
  { id: 'hand', label: 'ידיים', icon: '✋' },
  { id: 'foot', label: 'רגליים', icon: '🦶' },
  { id: 'step', label: 'צעדים', icon: '👣' },
  { id: 'jump', label: 'קפיצות', icon: '🦘' },
];
/** The chosen kinds as one word, for the saved state: 'hands', 'feet', 'both' (the first names), else 'hand_step'... */
type Moves = string;
const OLD_NAMES: Record<string, Moves> = { hand: 'hands', foot: 'feet', hand_foot: 'both' };
const nameOf = (kinds: Limb[]): Moves => { const k = kinds.join('_'); return OLD_NAMES[k] ?? k; };
function kindsOf(moves: unknown): Limb[] {
  const key = Object.keys(OLD_NAMES).find((k) => OLD_NAMES[k] === moves) ?? String(moves ?? '');
  const kinds = KINDS.map((k) => k.id).filter((id) => key.split('_').includes(id));
  return kinds.length ? kinds : ['hand'];
}
/** one balloon: which move, which side */
interface Trial { limb: Limb; side: Side }

interface RoundLog { at: string; moves?: Moves; level: number; n: number; first: number; help: number }
interface SavedState {
  level?: number;
  streak?: number;
  /** what was played last; level + streak above are the hands', every other choice has its own */
  moves?: Moves;
  modes?: Partial<Record<Moves, { level: number; streak: number }>>;
  tutorialSeen?: boolean;
  history?: RoundLog[];
  stats?: { rounds?: number; balloons?: number };
}

interface Balloon { key: number; limb: Limb; side: Side; spot: 'right' | 'left' | 'mid'; art: string; state: 'rising' | 'float' | 'pop' }

function makeSequence(n: number, kinds: Limb[]): Trial[] {
  const half = Array.from({ length: n }, (_, i): Trial => ({
    side: i % 2 ? 'left' : 'right',
    limb: kinds[Math.floor(i / 2) % kinds.length],
  }));
  const three = (i: number, k: 'side' | 'limb') => i >= 2 && half[i - 1][k] === half[i][k] && half[i - 2][k] === half[i][k];
  for (let k = 0; k < 50; k++) {
    for (let i = half.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [half[i], half[j]] = [half[j], half[i]]; }
    if (!half.some((_, i) => three(i, 'side') || (kinds.length > 1 && three(i, 'limb')))) break;
  }
  return half;
}

/** A body for tests: hands and feet up or down; x = moved to the side, y = off the floor (both in body lengths). */
interface FakeMoves { right?: boolean; left?: boolean; footRight?: boolean; footLeft?: boolean; x?: number; y?: number }
function fakeBody(h: FakeMoves): Body {
  const p = (x: number, y: number) => ({ x: x + ((h.x ?? 0) * 0.15 * 3) / 4, y: y - (h.y ?? 0) * 0.15, v: 1 });
  return {
    rs: p(0.62, 0.5), ls: p(0.38, 0.5),
    rw: h.right ? p(0.68, 0.2) : p(0.66, 0.8),
    lw: h.left ? p(0.32, 0.2) : p(0.34, 0.8),
    nose: p(0.5, 0.35), aspect: 4 / 3,
    rh: p(0.56, 0.65), lh: p(0.44, 0.65),
    rk: h.footRight ? p(0.64, 0.74) : p(0.56, 0.78), lk: h.footLeft ? p(0.36, 0.74) : p(0.44, 0.78),
    ra: h.footRight ? p(0.72, 0.82) : p(0.56, 0.92), la: h.footLeft ? p(0.28, 0.82) : p(0.44, 0.92),
  };
}

const callOf = (limb: Limb, side: Side) => {
  const s = side === 'right' ? 'ימין' : 'שמאל';
  return limb === 'step' ? `צעד ל${s}!` : limb === 'jump' ? `קפיצה ל${s}!` : `${limb === 'foot' ? 'רגל' : 'יד'} ${s}!`;
};
/** the balloon pops when the hero gets there */
const POP_AFTER: Record<Limb, number> = { hand: 0, foot: 0, step: 0.4, jump: 0.5 };

/* a debounced on/off: changes only after it has held for `need` seconds */
interface Deb { v: boolean; t: number }
function settle(d: Deb, raw: boolean, dt: number, needOn: number, needOff: number) {
  if (raw === d.v) { d.t = 0; return; }
  d.t += dt;
  if (d.t >= (raw ? needOn : needOff)) { d.v = raw; d.t = 0; }
}

export default function BalloonHands({ config, state, canEdit, onSaveState, onSaveConfig, onExit, kid }: GameComponentProps) {
  const def = getGame(GAME_ID)!;
  const { kidId } = useParams<{ kidId: string }>();

  /* ------------------------------ config ------------------------------ */
  const total = Math.max(4, Math.min(12, Number(config.balloons ?? 8)));
  const fixedLevel = ['1', '2', '3'].includes(String(config.level)) ? Number(config.level) : 0;
  const showCamera = config.showCamera === true;
  const saved = (state || {}) as unknown as SavedState;
  const [kinds, setKinds] = useState<Limb[]>(() => kindsOf(saved.moves));
  const moves = nameOf(kinds);
  const progress = moves === 'hands' ? { level: Number(saved.level) || 1, streak: Number(saved.streak) || 0 } : saved.modes?.[moves] ?? { level: 1, streak: 0 };
  const level = fixedLevel || Math.max(1, Math.min(3, Number(progress.level) || 1));

  const kidQuery = useQuery({
    queryKey: ['kid', kidId],
    queryFn: () => kidsApi.getById(kidId!),
    enabled: !!kidId && !kid,
  });
  const girl = (kid?.gender ?? kidQuery.data?.data?.gender) === 'girl';
  const g = useCallback((m: string, f: string) => (girl ? f : m), [girl]);

  const [muted, setMuted] = useState(() => {
    try { return localStorage.getItem(`balloonMuted:${kidId}`) === '1'; } catch { return false; }
  });
  const sound = useBalloonSound(config.sound !== false && !muted, config.voice !== false && !muted);

  /* ------------------------------ screen state ------------------------------ */
  const [phase, setPhase] = useState<Phase>('start');
  const [ready, setReady] = useState(false); // all art decoded
  const [cam, setCam] = useState<'off' | 'loading' | 'ok' | 'fail'>('off');
  const [touchMode, setTouchMode] = useState(false);
  const [balloon, setBalloon] = useState<Balloon | null>(null);
  const [caption, setCaption] = useState<{ text: string; side?: Side } | null>(null);
  const [glow, setGlow] = useState<Side | null>(null);
  const [armFx, setArmFx] = useState<{ side: Side; kind: 'good' | 'bad'; key: number } | null>(null);
  const [popped, setPopped] = useState(0);
  const [away, setAway] = useState(false);
  const [seenFlash, setSeenFlash] = useState(false);
  const [endInfo, setEndInfo] = useState<{ first: number; help: number; passed: boolean; newLevel: number; streak: number } | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [size, setSize] = useState({ w: 360, h: 640 });

  /* ------------------------------ refs: the game's own clock ------------------------------ */
  const eyeRef = useRef<PoseEye | null>(null);
  const fakeRef = useRef<Body | null>(null);
  const timers = useRef<{ at: number; fn: () => void }[]>([]);
  const clock = useRef(0);
  const later = useCallback((sec: number, fn: () => void) => { timers.current.push({ at: clock.current + sec, fn }); }, []);
  const clearLater = useCallback(() => { timers.current = []; }, []);
  const phaseRef = useRef<Phase>('start');
  phaseRef.current = phase;
  const touchRef = useRef(false);
  touchRef.current = touchMode;
  const levelRef = useRef(level);
  levelRef.current = level;
  const demoArm = useRef<{ right: number | null; left: number | null }>({ right: null, left: null });
  const [hero] = useState(() => new HeroFilm());
  const heroCv = useRef<HTMLCanvasElement | null>(null);
  const bandEl = useRef<SVGSVGElement | null>(null);
  const fxEl = useRef<HTMLDivElement | null>(null);
  const fxSide = useRef<Side>('right');
  const whoosh = useRef({ right: true, left: true, at: -9 });
  const camBox = useRef<HTMLDivElement | null>(null);
  const kindsRef = useRef(kinds);
  kindsRef.current = kinds;
  const limb = useRef<Limb>(kinds[0]); // the move of this moment: the only one that is looked at
  const [aside] = useState(() => new SideMove());
  const deb = useRef({ r: { v: false, t: 0 } as Deb, l: { v: false, t: 0 } as Deb, seen: { v: false, t: 0 } as Deb });
  const game = useRef({
    mode: 'idle' as 'idle' | 'ready' | 'rising' | 'ask' | 'pop',
    t: 0, i: 0, seq: [] as Trial[], wrong: false, armed: true, helped: false,
    saidDown: false, saidOne: false, oneT: 0, remind: 0, awayT: 0, awaySaid: -99,
    rebase: false, home: null as number | null, noJump: 0,
    first: 0, help: 0, key: 1, goodAlt: 0, findT: 0, found: false,
  });

  /* ------------------------------ full screen, art, size ------------------------------ */
  useEffect(() => {
    document.body.classList.add('lego-open', 'bh-open');
    return () => document.body.classList.remove('lego-open', 'bh-open');
  }, []);

  useEffect(() => {
    let alive = true;
    Promise.all([hero.load(), ...ALL_ART.map((src) => { const im = new Image(); im.src = src; return im.decode().catch(() => {}); })])
      .then(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, [hero]);

  useEffect(() => {
    hero.keep(kinds.slice(0, 2)); // more than two kinds: loaded as their turn comes
  }, [hero, kinds]);

  useLayoutEffect(() => {
    const measure = () => {
      const vw = window.innerWidth, vh = window.innerHeight;
      setSize({ w: Math.min(vw, vh * 0.5625), h: vh });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  /* the hero picture is 9:16, as tall as the screen, centred (a narrow phone crops its sides) */
  const picX = (x: number) => size.w / 2 + (x - 0.5) * size.h * 0.5625;
  const dpr = Math.min(2, window.devicePixelRatio || 1);

  /* ------------------------------ camera ------------------------------ */
  const fakeCam = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('fakecam');

  const startCamera = useCallback(() => {
    if (fakeCam) { setCam('ok'); return; }
    if (!eyeRef.current) eyeRef.current = new PoseEye();
    setCam('loading');
    eyeRef.current.start().then(() => setCam('ok')).catch(() => setCam('fail'));
  }, [fakeCam]);

  const stopCamera = useCallback(() => { eyeRef.current?.stop(); }, []);

  useEffect(() => () => { eyeRef.current?.dispose(); eyeRef.current = null; }, []);

  // the camera picture for the adult (find screen, or a small corner if the setting is on)
  useEffect(() => {
    const box = camBox.current;
    const v = eyeRef.current?.video;
    if (box && v && v.parentElement !== box) box.appendChild(v);
  });

  // hidden page = no camera, no sound, the clock stops; back = the camera again
  useEffect(() => {
    const onVis = () => {
      if (document.hidden) { sound.pause(); stopCamera(); }
      else if (cam === 'ok' && !fakeCam && !touchRef.current && ['find', 'play', 'explainQ', 'demo'].includes(phaseRef.current)) {
        eyeRef.current?.start().catch(() => setCam('fail'));
      }
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onVis);
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pagehide', onVis); };
  }, [cam, fakeCam, sound, stopCamera]);

  /* ------------------------------ the round ------------------------------ */
  /** a voice line of the current move: foot-..., step-... / jump-..., or move-... for both of these */
  const line = (name: string) => {
    const l = limb.current;
    if (!goesAside(l)) return l === 'foot' ? `foot-${name}` : name;
    if (name === 'stand') return 'foot-stand';
    return name === 'good-right' || name === 'good-left' ? `${l}-${name}` : `move-${name}`;
  };
  const sayCommand = useCallback((side: Side) => {
    if (goesAside(limb.current)) { sound.say(`${limb.current}-${side}`); return; }
    sound.say(line(side === 'right' ? g('right-m', 'right-f') : g('left-m', 'left-f')));
  }, [g, sound]);

  const finish = useCallback(() => {
    const G = game.current;
    G.mode = 'idle';
    const passed = G.first >= Math.ceil(total * 0.8);
    const prevStreak = Number(progress.streak) || 0;
    let streak = passed ? prevStreak + 1 : 0;
    let newLevel = levelRef.current;
    if (!fixedLevel && streak >= PASSES_TO_LEVEL && newLevel < 3) { newLevel += 1; streak = 0; }
    const log: RoundLog = { at: new Date().toISOString(), moves, level: levelRef.current, n: total, first: G.first, help: G.help };
    const next: SavedState = {
      ...saved,
      moves,
      ...(moves === 'hands'
        ? { level: fixedLevel ? progress.level : newLevel, streak }
        : { modes: { ...saved.modes, [moves]: { level: fixedLevel ? progress.level : newLevel, streak } } }),
      tutorialSeen: true,
      history: [...(saved.history || []), log].slice(-30),
      stats: { rounds: (saved.stats?.rounds || 0) + 1, balloons: (saved.stats?.balloons || 0) + total },
    };
    onSaveState(next as unknown as GamePlayState);
    setEndInfo({ first: G.first, help: G.help, passed, newLevel, streak });
    setBalloon(null);
    setCaption(null);
    setGlow(null);
    setPhase('end');
    sound.play('finale');
    sound.say('end', () => { if (newLevel > levelRef.current) sound.say('level-up'); });
  }, [fixedLevel, moves, onSaveState, progress.level, progress.streak, saved, sound, total]);

  const nextTrial = useCallback(() => {
    const G = game.current;
    Object.assign(G, { mode: 'ready', t: 0, wrong: false, armed: true, helped: false, saidDown: false, saidOne: false, oneT: 0, remind: 0, rebase: false, noJump: 0 });
    limb.current = G.seq[G.i].limb;
    aside.clear();
    if (kindsRef.current.length > 2) hero.keep([limb.current, G.seq[G.i + 1]?.limb ?? limb.current]);
    setBalloon(null);
    setGlow(null);
    setCaption(null);
    demoArm.current = { right: null, left: null };
  }, [aside, hero]);

  const success = useCallback((helped: boolean) => {
    const G = game.current;
    const side = G.seq[G.i].side;
    const wait = POP_AFTER[limb.current];
    G.mode = 'pop';
    G.t = -wait;
    if (!G.wrong && !helped) G.first += 1;
    if (helped) G.help += 1;
    const n = G.i + 1;
    const pop = () => {
      setBalloon((b) => (b ? { ...b, state: 'pop' } : b));
      fxSide.current = side; setArmFx({ side, kind: 'good', key: G.key++ });
      setCaption({ text: 'יופי!', side });
      setPopped(n);
      sound.play('pop');
    };
    if (wait) later(wait, pop); else pop();
    setGlow(null);
    const good = side === 'right' ? (G.goodAlt % 2 ? 'good-right2' : 'good-right') : (G.goodAlt % 2 ? 'good-left2' : 'good-left');
    G.goodAlt += 1;
    const left = total - (G.i + 1);
    sound.say(line(good), left === 2 ? () => sound.say('soon') : undefined);
  }, [later, sound, total]);

  const wrong = useCallback(() => {
    const G = game.current;
    const side = G.seq[G.i].side;
    const other: Side = side === 'right' ? 'left' : 'right';
    G.wrong = true;
    G.armed = false;
    if (goesAside(limb.current)) { // he goes there too, comes back, and the next try starts from where the child is
      G.rebase = true;
      demoArm.current[other] = UP;
      later(1.2, () => { demoArm.current[other] = null; });
    }
    fxSide.current = other;
    setArmFx({ side: other, kind: 'bad', key: G.key++ });
    setGlow(side);
    sound.play('oops');
    sound.say(line(other === 'left' ? 'oops-left' : 'oops-right'), () => sayCommand(side));
  }, [later, sayCommand, sound]);

  const startRound = useCallback(() => {
    clearLater();
    const G = game.current;
    Object.assign(G, { i: 0, first: 0, help: 0, seq: makeSequence(total, kindsRef.current), goodAlt: 0, home: null });
    setPopped(0);
    setEndInfo(null);
    setPhase('play');
    nextTrial();
  }, [clearLater, nextTrial, total]);

  /* one step of the game: the clock, the camera, the puppet and the rules */
  const advance = useCallback((dt: number, now: number) => {
    clock.current += dt;
    const due = timers.current.filter((t) => t.at <= clock.current);
    if (due.length) { timers.current = timers.current.filter((t) => t.at > clock.current); due.forEach((t) => t.fn()); }

    eyeRef.current?.tick(now);
    const body = fakeRef.current ?? eyeRef.current?.body ?? null;
    const foot = limb.current === 'foot';
    const legs = legLift(body);
    const D = deb.current;
    // only the limb of this turn is read; a leg that is up stays up until it is clearly lower
    const moving = goesAside(limb.current);
    aside.update(body, clock.current);
    if (game.current.rebase && aside.still) { game.current.rebase = false; aside.setBase(); }
    const across = moving && !game.current.rebase;
    const raw: Hands = moving ? { right: across && aside.right >= 1, left: across && aside.left >= 1, seen: legs.seen } : foot ? { right: legs.right > (D.r.v ? 0.6 : 1), left: legs.left > (D.l.v ? 0.6 : 1), seen: legs.seen } : handsUp(body);
    if (phaseRef.current === 'find' && kindsRef.current.includes('hand') && kindsRef.current.length > 1) raw.seen = raw.seen && handsUp(body).seen;
    settle(D.r, raw.right, dt, 0.18, 0.2);
    settle(D.l, raw.left, dt, 0.18, 0.2);
    settle(D.seen, raw.seen, dt, 0.5, 1.5);

    /* the hero does what the child does */
    const ph = phaseRef.current;
    if (ph === 'start' || ph === 'end') { // he shows what this round is about
      const ks = kindsRef.current, turn = Math.floor(clock.current / (ph === 'start' ? 6 : 4.8));
      if (limb.current !== ks[turn % ks.length]) {
        limb.current = ks[turn % ks.length];
        if (ks.length > 2) hero.keep([limb.current, ks[(turn + 1) % ks.length]]);
      }
    }
    const lift: Record<Side, number> = { right: 0, left: 0 };
    (['right', 'left'] as Side[]).forEach((side) => {
      const demo = demoArm.current[side];
      if (demo !== null) lift[side] = demo;
      else if (ph === 'start') lift[side] = side === 'right' && clock.current % 6 > 2 && clock.current % 6 < 4.4 ? UP : 0;
      else if (ph === 'end') lift[side] = clock.current % 2.4 < 1.5 && Math.floor(clock.current / 2.4) % 2 === (side === 'right' ? 0 : 1) ? UP : 0;
      else if (moving) { // a step follows the child's body; a jump is played whole, when it has happened
        const G = game.current;
        if (ph === 'play' && G.mode === 'pop') lift[side] = side === G.seq[G.i].side ? UP : 0;
        else if (ph === 'play' && G.mode === 'ask' && across && limb.current === 'step') lift[side] = Math.max(0, side === 'right' ? aside.lean : -aside.lean);
      } else if ((ph === 'find' || ph === 'play') && !touchRef.current && body) {
        lift[side] = (side === 'right' ? D.r.v : D.l.v) ? UP : foot ? Math.max(0, Math.min(1, legs[side] - 0.25)) : liftOf(armAngle(body, side));
      }
    });
    /* a whoosh as an arm goes up: once per raise, only when a raise is asked for */
    const W = whoosh.current;
    const listening = ph === 'demo' || (ph === 'play' && (touchRef.current || game.current.mode === 'ask'));
    (['right', 'left'] as Side[]).forEach((side) => {
      if (lift[side] < 0.1) W[side] = true;
      else if (lift[side] > 0.35 && W[side]) {
        W[side] = false;
        if (listening && clock.current - W.at > 0.6) { W.at = clock.current; sound.play('lift'); }
      }
    });
    hero.step(dt, limb.current, lift);
    const cv = heroCv.current;
    if (cv) {
      hero.draw(cv);
      const H = cv.clientHeight;
      const place = (el: HTMLElement | SVGSVGElement | null, { p, deg }: ReturnType<HeroFilm['joint']>, turn: boolean) => {
        if (!el) return;
        el.style.transform = `translate(${cv.clientWidth / 2 + (p[0] - 0.5) * H * 0.5625}px, ${p[1] * H}px) translate(-50%, -50%)${turn ? ` rotate(${deg}deg)` : ''}`;
      };
      place(bandEl.current, hero.band(limb.current), true);
      place(fxEl.current, hero.joint(limb.current, fxSide.current), false);
    }

    const G = game.current;
    /* finding the child */
    if (ph === 'find' && !G.found) {
      if (D.seen.v) {
        G.found = true;
        setSeenFlash(true);
        sound.play('seen');
        sound.say('seen');
        later(1.6, () => { setSeenFlash(false); startRound(); });
      }
      return;
    }
    if (ph !== 'play') return;
    G.t += dt;

    /* the child stepped away (camera mode only) */
    if (!touchRef.current && (G.mode === 'ready' || G.mode === 'ask')) {
      if (!D.seen.v) {
        G.awayT += dt;
        if (G.awayT > 1.2) {
          setAway(true);
          if (clock.current - G.awaySaid > 9) { G.awaySaid = clock.current; sound.say(line('stand')); }
        }
        return;
      }
      if (G.awayT > 0) { G.awayT = 0; setAway(false); }
    }

    const r = touchRef.current ? false : D.r.v;
    const l = touchRef.current ? false : D.l.v;
    const lvl = levelRef.current;
    const side = G.seq[G.i].side;

    if (G.mode === 'ready') {
      let go = !r && !l;
      if (moving && !touchRef.current) { // standing quietly, back in the middle - but never stuck on it
        const at = aside.place;
        const mid = (body?.aspect ?? 4 / 3) / 2;
        const back = !!at && (G.home === null ? Math.abs(at.x - mid) < mid * 0.5 : Math.abs(at.x - G.home) < at.size * 0.45);
        const fine = !!at && Math.abs(at.x - mid) < mid * 0.55;
        go = !!at && aside.still && (back || (G.t > 5 && fine) || G.t > 11);
        if (go && at) { G.home = at.x; aside.setBase(); }
        else if (!back && G.t > 1.2 && !G.saidDown) { G.saidDown = true; setCaption({ text: 'חוזרים לאמצע' }); sound.say('move-back'); }
      }
      if (go) {
        G.mode = 'rising';
        G.t = 0;
        setCaption(null);
        const spot = lvl === 1 ? side : 'mid';
        setBalloon({ key: G.key++, limb: limb.current, side, spot, art: BALLOONS[(G.i + Math.floor(Math.random() * 2)) % BALLOONS.length], state: 'rising' });
        if (lvl === 1) setGlow(side);
        sound.play('rise');
      } else if (!moving && G.t > 2 && !G.saidDown) {
        G.saidDown = true;
        setCaption({ text: foot ? 'רגליים על הרצפה' : 'ידיים למטה' });
        sound.say(line('down'));
      }
    } else if (G.mode === 'rising') {
      if (G.t >= 1.1) {
        G.mode = 'ask';
        G.t = 0;
        setBalloon((b) => (b ? { ...b, state: 'float' } : b));
        setCaption({ text: callOf(limb.current, side), side });
        sayCommand(side);
      }
    } else if (G.mode === 'ask') {
      const tgt = side === 'right' ? r : l;
      const oth = side === 'right' ? l : r;
      if (tgt && !oth) {
        if (limb.current !== 'jump' || touchRef.current || aside.jumped) { success(G.helped); return; }
        // the right side, but walked there: "now in a jump", measured again from here
        G.noJump += dt;
        if (G.noJump > 0.35) { G.noJump = 0; G.rebase = true; setCaption({ text: 'עכשיו בקפיצה!', side }); sound.say('jump-hint'); }
        return;
      }
      if (tgt && oth) {
        G.oneT += dt;
        if (G.oneT > 0.8 && !G.saidOne) { G.saidOne = true; sound.say('one-hand'); }
      } else G.oneT = 0;
      if (oth && !tgt && G.armed) wrong();
      if (!oth) G.armed = true;
      // never stall: a reminder, the light, then the hero shows the move
      if (G.remind === 0 && G.t > 7) {
        G.remind = 1;
        setGlow(side);
        if (moving && (side === 'left' || lvl === 3)) sayCommand(side);
        else sound.say(line(side === 'right' && lvl < 3 ? 'star-hint' : side === 'right' ? 'where-right' : 'where-left'));
      } else if (G.remind === 1 && G.t > 14) {
        G.remind = 2;
        sayCommand(side);
      } else if (G.remind === 2 && G.t > 21) {
        G.remind = 3;
        G.helped = true;
        demoArm.current[side] = UP;
        sayCommand(side);
        later(2.2, () => { demoArm.current[side] = null; });
      } else if (G.remind === 3 && G.t > 29) {
        G.remind = 2;
        G.t = 15;
      }
    } else if (G.mode === 'pop') {
      if (G.t > 1.7) {
        if (G.i + 1 >= total) finish();
        else { G.i += 1; nextTrial(); }
      }
    }
  }, [aside, finish, hero, later, nextTrial, sayCommand, sound, startRound, success, total, wrong]);

  const advanceRef = useRef(advance);
  advanceRef.current = advance;

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.max(0, Math.min(0.1, (now - last) / 1000)); // the first frame's time can be before `last`
      last = now;
      if (!document.hidden) advanceRef.current(dt, now);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  /* ------------------------------ taps ------------------------------ */
  const onPlay = () => {
    sound.unlock();
    sound.play('tap');
    startCamera();
    setPhase('explainQ');
    sound.say(g('explain-q-m', 'explain-q-f'));
  };

  const goFind = useCallback(() => {
    clearLater();
    demoArm.current = { right: null, left: null };
    setBalloon(null);
    setGlow(null);
    setCaption(null);
    if (touchRef.current) { startRound(); return; }
    game.current.found = false;
    limb.current = kindsRef.current.find((k) => k !== 'hand') ?? 'hand'; // with legs in the round, the whole body must be seen
    aside.clear();
    setPhase('find');
    sound.say(line('stand'));
  }, [aside, clearLater, sound, startRound]);

  useEffect(() => { if (cam === 'fail' && (phase === 'find')) setPhase('nocam'); }, [cam, phase]);

  const runDemo = () => {
    sound.unlock();
    clearLater();
    setPhase('demo');
    sound.say(moves === 'both' ? 'both-howto' : kinds.length > 1 ? 'mix-howto' : kinds[0] === 'hand' ? 'howto' : `${kinds[0]}-howto`);
    limb.current = kinds[0];
    if (kinds.length > 2) hero.keep(kinds); // all of them are shown now
    const show = (what: Limb, side: Side, at: number) => {
      later(at, () => { limb.current = what; setBalloon({ key: game.current.key++, limb: what, side, spot: side, art: side === 'right' ? bRed : bBlue, state: 'rising' }); setGlow(side); sound.play('rise'); });
      later(at + 1.1, () => setBalloon((b) => (b ? { ...b, state: 'float' } : b)));
      later(at + 1.4, () => { demoArm.current[side] = UP; setCaption({ text: callOf(what, side), side }); });
      later(at + 1.9 + POP_AFTER[what] * 0.5, () => { setBalloon((b) => (b ? { ...b, state: 'pop' } : b)); sound.play('pop'); fxSide.current = side; setArmFx({ side, kind: 'good', key: game.current.key++ }); setGlow(null); });
      later(at + 2.9, () => { demoArm.current[side] = null; setBalloon(null); setCaption(null); });
    };
    const shows = kinds.length > 1 ? kinds : [kinds[0], kinds[0]];
    shows.forEach((k, i) => show(k, i % 2 ? 'left' : 'right', 0.6 + i * 3.6));
    later(0.4 + shows.length * 3.6, () => goFind());
  };

  const tapBalloon = () => {
    sound.unlock();
    if (touchRef.current && balloon && balloon.spot !== 'mid') { tapSide(balloon.side); return; } // no camera: the balloon is on the side to tap
    if (phase === 'play' && game.current.mode === 'ask') success(true); // the adult's help
  };

  /** touch mode: the child taps the right or the left half of the screen */
  const tapSide = (side: Side) => {
    sound.unlock();
    const G = game.current;
    if (!touchRef.current || phase !== 'play' || G.mode !== 'ask') return;
    if (side === G.seq[G.i].side) { demoArm.current[side] = UP; later(1.2, () => { demoArm.current[side] = null; }); success(false); }
    else if (G.armed) { wrong(); later(1.2, () => { game.current.armed = true; }); }
  };

  const exit = () => { clearLater(); sound.stopVoice(); eyeRef.current?.dispose(); eyeRef.current = null; onExit(); };

  const toggleMute = () => {
    const m = !muted;
    setMuted(m);
    try { localStorage.setItem(`balloonMuted:${kidId}`, m ? '1' : '0'); } catch { /* private mode */ }
  };

  const saveSettings = (values: GameConfigValues) => { onSaveConfig(values); setShowSettings(false); };

  /* ------------------------------ test hook ------------------------------ */
  useEffect(() => {
    (window as unknown as Record<string, unknown>).BALLOON_HANDS = {
      get state() {
        const G = game.current;
        return { phase: phaseRef.current, mode: G.mode, i: G.i, target: G.seq[G.i]?.side, limb: G.seq[G.i]?.limb, looking: limb.current, moves: nameOf(kindsRef.current), aside: { right: +aside.right.toFixed(2), left: +aside.left.toFixed(2), jumped: aside.jumped, still: aside.still, x: aside.place?.x }, first: G.first, help: G.help, seq: G.seq.map((t) => `${t.limb}-${t.side}`), cam, level: levelRef.current, costMs: eyeRef.current?.costMs ?? 0, body: !!eyeRef.current?.body, hands: handsUp(eyeRef.current?.body ?? null), legs: legLift(eyeRef.current?.body ?? null), hero: hero.info };
      },
      /** pretend moves: {right, left, footRight, footLeft, x, y}, or null to give the camera back */
      fake(h: FakeMoves | null) { fakeRef.current = h ? fakeBody(h) : null; },
      /** fast-forward the game's clock */
      ff(sec: number) { for (let t = 0; t < sec; t += 0.05) advanceRef.current(0.05, performance.now()); },
    };
  }, [aside, cam, hero]);

  /* ------------------------------ drawing ------------------------------ */
  // the balloon waits right above the raised fist (or boot), so the hero really pops it;
  // in the middle: above his head, or between his boots for a foot. After a step or a jump: over his head there
  const balloonH = size.h * 0.13;
  const balloonStyle = (b: Balloon): React.CSSProperties => {
    const edge = balloonH * 0.38; // half a balloon: never cut by the edge of a narrow phone
    const x = b.spot === 'mid' ? size.w / 2 : Math.max(edge, Math.min(size.w - edge, picX(TIP[b.limb][b.spot][0])));
    const bottom = goesAside(b.limb) ? (b.limb === 'jump' ? 0.27 : 0.3) : b.limb === 'foot' ? (b.spot === 'mid' ? 0.8 : TIP.foot[b.spot][1] - 0.02) : b.spot === 'mid' ? 0.29 : 0.235;
    return { left: x, top: size.h * bottom - balloonH, height: balloonH };
  };
  const legsNeeded = moves !== 'hands';
  const asideNeeded = kinds.some(goesAside);
  /** each kind on or off; at least one stays on */
  const pickKind = (id: Limb) => {
    const next = KINDS.map((k) => k.id).filter((k) => (k === id ? !kinds.includes(k) : kinds.includes(k)));
    if (!next.length) return;
    sound.unlock();
    sound.play('tap');
    setKinds(next);
    onSaveState({ ...saved, moves: nameOf(next) } as unknown as GamePlayState);
  };
  const bandOn = level < 3;
  const showCamBox = phase === 'find' || (showCamera && phase === 'play' && !touchMode);

  const ui = (
    <div className="bh-root" dir="rtl">
      <div className={`bh-stage${ready ? ' is-ready' : ''}`} style={{ width: size.w, height: size.h, backgroundImage: `url(${IDLE_URL})` }}>
        {/* the hero: whole-body frames on one canvas */}
        <div key={armFx?.kind === 'bad' ? `x${armFx.key}` : 'ok'} className={`bh-hero${armFx?.kind === 'bad' ? ' is-shake' : ''}`} dir="ltr">
          <canvas ref={heroCv} width={Math.round(size.w * dpr)} height={Math.round(size.h * dpr)} />
          <svg ref={bandEl} className="bh-band" viewBox="0 0 40 26" style={{ width: size.h * 0.034, opacity: bandOn ? 1 : 0 }} aria-hidden>
            <defs><linearGradient id="bhGold" x1="0" x2="1"><stop offset="0" stopColor="#b9770a" /><stop offset=".3" stopColor="#ffe27a" /><stop offset=".5" stopColor="#fffbe0" /><stop offset=".75" stopColor="#ffc93c" /><stop offset="1" stopColor="#a86400" /></linearGradient></defs>
            <path d="M1 5 Q20 12 39 5 L39 17 Q20 25 1 17 Z" fill="url(#bhGold)" stroke="#fff3b0" strokeWidth="1" />
          </svg>
          <div ref={fxEl} className="bh-fx" style={{ width: size.h * 0.2, height: size.h * 0.2 }}>
            {armFx && <i key={armFx.key} className={`is-${armFx.kind}`} />}
          </div>
        </div>

        {/* the halves: light for the side to use; taps in touch mode */}
        <div className="bh-halves" dir="ltr">
          <div className={`bh-half bh-left${glow && ON_SCREEN[glow] === 'left' ? ' is-lit' : ''}`} onPointerDown={() => tapSide(ON_SCREEN.left)} />
          <div className={`bh-half bh-right${glow && ON_SCREEN[glow] === 'right' ? ' is-lit' : ''}`} onPointerDown={() => tapSide(ON_SCREEN.right)} />
        </div>

        {/* the balloon */}
        {balloon && (
          <div key={balloon.key} className={`bh-balloon is-${balloon.state}`} style={balloonStyle(balloon)} onPointerDown={tapBalloon}>
            <img src={balloon.art} alt="" draggable={false} />
            {balloon.state === 'pop' && (
              <div className="bh-burst">
                <b className="bh-power" />
                <b className="bh-ring" />
                {Array.from({ length: 8 }, (_, i) => <i key={i} style={{ ['--a' as string]: `${i * 45 + 22}deg`, ['--r' as string]: `${i % 2 ? 10.5 : 14}vh`, ['--s' as string]: `${i % 2 ? 2.6 : 3.8}vh` }} />)}
              </div>
            )}
          </div>
        )}

        {/* the words */}
        {caption && phase !== 'start' && (
          <div className={`bh-caption${caption.side ? ` is-${caption.side}` : ''}`} key={caption.text}>{caption.text}</div>
        )}

        {/* progress */}
        {(phase === 'play') && (
          <div className="bh-progress" dir="ltr">
            {Array.from({ length: total }, (_, i) => (
              <img key={i} src={BALLOONS[i % BALLOONS.length]} alt="" className={i < popped ? 'is-done' : ''} draggable={false} />
            ))}
          </div>
        )}

        {/* the camera, for the adult */}
        {/* always mounted: a <video> taken out of the page is paused by the browser, and the game goes blind */}
        <div ref={camBox} className={`bh-cam${phase === 'find' ? ' is-big' : ''}${showCamBox && cam !== 'fail' ? '' : ' is-hidden'}`} />

        {/* ------------------- screens ------------------- */}
        {phase === 'start' && (
          <div className="bh-start">
            <img className="bh-title" src={titleArt} alt="ימין ושמאל" draggable={false} />
            <div className="bh-moves" role="group" aria-label="במה משחקים">
              {KINDS.map((m) => (
                <button key={m.id} className={kinds.includes(m.id) ? 'is-on' : ''} aria-pressed={kinds.includes(m.id)} onClick={() => pickKind(m.id)}><span>{m.icon}</span>{m.label}</button>
              ))}
            </div>
            <button className="bh-play" onClick={onPlay}>{g('בוא נשחק', 'בואי נשחק')}</button>
          </div>
        )}

        {phase === 'explainQ' && (
          <div className="bh-panel">
            <div className="bh-panel-q">{g('רוצה', 'רוצה')} לראות הסבר?</div>
            <div className="bh-panel-row">
              <button className="bh-btn" onClick={runDemo}>כן, להסביר</button>
              <button className="bh-btn is-main" onClick={() => { sound.unlock(); goFind(); }}>לא, לשחק!</button>
            </div>
          </div>
        )}

        {phase === 'find' && (
          <div className="bh-find">
            <div className="bh-find-text">{seenFlash ? 'הגיבור רואה אותך!' : cam === 'loading' ? 'פותחים את המצלמה...' : legsNeeded ? 'עומדים קצת רחוק' : 'עומדים מול המסך'}</div>
            <div className="bh-find-adult">למבוגר: הטאבלט עומד, {legsNeeded ? 'הילד במרחק 2-3 מטר, רואים את כל הגוף עד כפות הרגליים.' + (asideNeeded ? ' צריך מקום פנוי בשני הצדדים.' : '') : 'הילד במרחק 1-2 מטר, רואים ראש, כתפיים וידיים.'} התמונה לא נשמרת ולא נשלחת.</div>
            <button className="bh-link" onClick={() => { setTouchMode(true); touchRef.current = true; stopCamera(); startRound(); }}>לשחק בלי מצלמה</button>
          </div>
        )}

        {phase === 'nocam' && (
          <div className="bh-panel">
            <div className="bh-panel-q">המצלמה לא נפתחה</div>
            <div className="bh-panel-note">צריך לאשר לדפדפן גישה למצלמה. אפשר גם לשחק בנגיעה: נוגעים בצד הנכון.</div>
            <div className="bh-panel-row">
              <button className="bh-btn" onClick={() => { sound.unlock(); startCamera(); setPhase('find'); game.current.found = false; }}>לנסות שוב</button>
              <button className="bh-btn is-main" onClick={() => { sound.unlock(); setTouchMode(true); touchRef.current = true; startRound(); }}>לשחק בנגיעה</button>
            </div>
          </div>
        )}

        {away && phase === 'play' && <div className="bh-away">איפה {g('אתה', 'את')}? {legsNeeded ? 'עומדים קצת רחוק, שיראו את הרגליים' : 'עומדים מול המסך'}</div>}

        {phase === 'end' && endInfo && (
          <div className="bh-end">
            <div className="bh-confetti">{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ ['--x' as string]: `${(i * 37) % 100}%`, ['--d' as string]: `${(i % 6) * 0.25}s`, ['--c' as string]: ['#ff6b6b', '#4dabf7', '#ffd43b', '#69db7c', '#b197fc'][i % 5] }} />)}</div>
            <div className="bh-end-card">
              <div className="bh-end-big">כל הבלונים התפוצצו!</div>
              <div className="bh-end-level">
                {endInfo.newLevel > level ? `עלית לרמה ${endInfo.newLevel}!` : fixedLevel ? `רמה ${level}` : level >= 3 ? 'רמה 3 - הכי גבוהה!' : endInfo.passed ? `עוד סבב מוצלח אחד לרמה ${level + 1}` : `רמה ${level}`}
              </div>
              <div className="bh-end-adult">
                {endInfo.first} מתוך {total} בפעם הראשונה{endInfo.help ? ` · ${endInfo.help} עם עזרה` : ''} · {LEVEL_NAMES[endInfo.newLevel > level ? endInfo.newLevel : level]}
              </div>
              <div className="bh-panel-row">
                <button className="bh-btn is-main" onClick={() => { sound.unlock(); touchMode ? startRound() : goFind(); }}>שוב</button>
                <button className="bh-btn" onClick={exit}>סיימתי</button>
              </div>
            </div>
          </div>
        )}

        {/* corner buttons */}
        <div className="bh-corner bh-corner-end">
          <button className="bh-round" onClick={exit} aria-label="יציאה">✕</button>
        </div>
        <div className="bh-corner bh-corner-start">
          <button className="bh-round" onClick={toggleMute} aria-label="צלילים">{muted ? '🔇' : '🔊'}</button>
          {phase === 'start' && <button className="bh-round" onClick={() => { sound.unlock(); startCamera(); runDemo(); }} aria-label="הסבר">?</button>}
          {canEdit && phase === 'start' && <button className="bh-round" onClick={() => setShowSettings(true)} aria-label="הגדרות">⚙</button>}
        </div>
        {phase === 'start' && canEdit && (
          <div className="bh-level-tag">רמה {level}: {LEVEL_NAMES[level]}{!fixedLevel && level < 3 ? ` · ${Number(progress.streak) || 0}/${PASSES_TO_LEVEL} לרמה הבאה` : ''}</div>
        )}
      </div>

      <div className="bh-turn">סובבו את הטלפון לעמידה 📱</div>

      {showSettings && (
        <GameSettingsSheet settings={def.settings} values={config} onCancel={() => setShowSettings(false)} onSave={saveSettings} />
      )}
    </div>
  );

  return createPortal(ui, document.body);
}
