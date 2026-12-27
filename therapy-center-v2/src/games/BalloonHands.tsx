import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { kidsApi } from '../api/client';
import type { GameComponentProps, GameConfigValues, GamePlayState } from '../types';
import { getGame } from './registry';
import GameSettingsSheet from './GameSettingsSheet';
import { PoseEye, armAngle, handsUp } from './balloon-hands/pose';
import type { Body, Hands } from './balloon-hands/pose';
import { useBalloonSound } from './balloon-hands/sound';
import { FIST, HeroFilm, IDLE_URL, liftOf } from './balloon-hands/hero';
import type { Side } from './balloon-hands/hero';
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

interface RoundLog { at: string; level: number; n: number; first: number; help: number }
interface SavedState {
  level?: number;
  streak?: number;
  tutorialSeen?: boolean;
  history?: RoundLog[];
  stats?: { rounds?: number; balloons?: number };
}

interface Balloon { key: number; side: Side; spot: 'right' | 'left' | 'mid'; art: string; state: 'rising' | 'float' | 'pop' }

function makeSequence(n: number): Side[] {
  const half = Array.from({ length: n }, (_, i) => (i % 2 ? 'left' : 'right') as Side);
  for (let k = 0; k < 50; k++) {
    for (let i = half.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [half[i], half[j]] = [half[j], half[i]]; }
    if (!half.some((s, i) => i >= 2 && half[i - 1] === s && half[i - 2] === s)) break;
  }
  return half;
}

/** A body for tests and for the touch mode: hands up or down. */
function fakeBody(h: { right: boolean; left: boolean }): Body {
  const p = (x: number, y: number) => ({ x, y, v: 1 });
  return {
    rs: p(0.62, 0.5), ls: p(0.38, 0.5),
    rw: h.right ? p(0.68, 0.2) : p(0.66, 0.8),
    lw: h.left ? p(0.32, 0.2) : p(0.34, 0.8),
    nose: p(0.5, 0.35), aspect: 4 / 3,
  };
}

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
  const level = fixedLevel || Math.max(1, Math.min(3, Number(saved.level) || 1));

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
  const deb = useRef({ r: { v: false, t: 0 } as Deb, l: { v: false, t: 0 } as Deb, seen: { v: false, t: 0 } as Deb });
  const game = useRef({
    mode: 'idle' as 'idle' | 'ready' | 'rising' | 'ask' | 'pop',
    t: 0, i: 0, seq: [] as Side[], wrong: false, armed: true, helped: false,
    saidDown: false, saidOne: false, oneT: 0, remind: 0, awayT: 0, awaySaid: -99,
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
  const sayCommand = useCallback((side: Side) => {
    sound.say(side === 'right' ? g('right-m', 'right-f') : g('left-m', 'left-f'));
  }, [g, sound]);

  const finish = useCallback(() => {
    const G = game.current;
    G.mode = 'idle';
    const passed = G.first >= Math.ceil(total * 0.8);
    const prevStreak = Number(saved.streak) || 0;
    let streak = passed ? prevStreak + 1 : 0;
    let newLevel = levelRef.current;
    if (!fixedLevel && streak >= PASSES_TO_LEVEL && newLevel < 3) { newLevel += 1; streak = 0; }
    const log: RoundLog = { at: new Date().toISOString(), level: levelRef.current, n: total, first: G.first, help: G.help };
    const next: SavedState = {
      ...saved,
      level: fixedLevel ? (Number(saved.level) || 1) : newLevel,
      streak,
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
  }, [fixedLevel, onSaveState, saved, sound, total]);

  const nextTrial = useCallback(() => {
    const G = game.current;
    Object.assign(G, { mode: 'ready', t: 0, wrong: false, armed: true, helped: false, saidDown: false, saidOne: false, oneT: 0, remind: 0 });
    setBalloon(null);
    setGlow(null);
    setCaption(null);
    demoArm.current = { right: null, left: null };
  }, []);

  const success = useCallback((helped: boolean) => {
    const G = game.current;
    const side = G.seq[G.i];
    G.mode = 'pop';
    G.t = 0;
    if (!G.wrong && !helped) G.first += 1;
    if (helped) G.help += 1;
    setBalloon((b) => (b ? { ...b, state: 'pop' } : b));
    fxSide.current = side; setArmFx({ side, kind: 'good', key: G.key++ });
   
    setGlow(null);
    setCaption({ text: 'יופי!', side });
    setPopped(G.i + 1);
    sound.play('pop');
    const line = side === 'right' ? (G.goodAlt % 2 ? 'good-right2' : 'good-right') : (G.goodAlt % 2 ? 'good-left2' : 'good-left');
    G.goodAlt += 1;
    const left = total - (G.i + 1);
    sound.say(line, left === 2 ? () => sound.say('soon') : undefined);
  }, [sound, total]);

  const wrong = useCallback(() => {
    const G = game.current;
    const side = G.seq[G.i];
    const other: Side = side === 'right' ? 'left' : 'right';
    G.wrong = true;
    G.armed = false;
    fxSide.current = other;
    setArmFx({ side: other, kind: 'bad', key: G.key++ });
    setGlow(side);
    sound.play('oops');
    sound.say(other === 'left' ? 'oops-left' : 'oops-right', () => sayCommand(side));
  }, [sayCommand, sound]);

  const startRound = useCallback(() => {
    clearLater();
    const G = game.current;
    Object.assign(G, { i: 0, first: 0, help: 0, seq: makeSequence(total), goodAlt: 0 });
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
    const raw: Hands = handsUp(body);
    const D = deb.current;
    settle(D.r, raw.right, dt, 0.18, 0.2);
    settle(D.l, raw.left, dt, 0.18, 0.2);
    settle(D.seen, raw.seen, dt, 0.5, 1.5);

    /* the hero does what the child does */
    const ph = phaseRef.current;
    const lift: Record<Side, number> = { right: 0, left: 0 };
    (['right', 'left'] as Side[]).forEach((side) => {
      const demo = demoArm.current[side];
      if (demo !== null) lift[side] = demo;
      else if (ph === 'start') lift[side] = side === 'right' && clock.current % 6 > 2 && clock.current % 6 < 4.4 ? UP : 0;
      else if (ph === 'end') lift[side] = Math.floor(clock.current / 1.6) % 2 === (side === 'right' ? 0 : 1) ? UP : 0;
      else if ((ph === 'find' || ph === 'play') && !touchRef.current && body) {
        lift[side] = (side === 'right' ? D.r.v : D.l.v) ? UP : liftOf(armAngle(body, side));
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
    hero.step(dt, lift);
    const cv = heroCv.current;
    if (cv) {
      hero.draw(cv);
      const H = cv.clientHeight;
      const place = (el: HTMLElement | SVGSVGElement | null, side: Side, turn: boolean) => {
        if (!el) return;
        const { p, deg } = hero.wrist(side);
        el.style.transform = `translate(${cv.clientWidth / 2 + (p[0] - 0.5) * H * 0.5625}px, ${p[1] * H}px) translate(-50%, -50%)${turn ? ` rotate(${deg}deg)` : ''}`;
      };
      place(bandEl.current, 'right', true);
      place(fxEl.current, fxSide.current, false);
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
          if (clock.current - G.awaySaid > 9) { G.awaySaid = clock.current; sound.say('stand'); }
        }
        return;
      }
      if (G.awayT > 0) { G.awayT = 0; setAway(false); }
    }

    const r = touchRef.current ? false : D.r.v;
    const l = touchRef.current ? false : D.l.v;
    const lvl = levelRef.current;
    const side = G.seq[G.i];

    if (G.mode === 'ready') {
      if (!r && !l) {
        G.mode = 'rising';
        G.t = 0;
        setCaption(null);
        const spot = lvl === 1 ? side : 'mid';
        setBalloon({ key: G.key++, side, spot, art: BALLOONS[(G.i + Math.floor(Math.random() * 2)) % BALLOONS.length], state: 'rising' });
        if (lvl === 1) setGlow(side);
        sound.play('rise');
      } else if (G.t > 2 && !G.saidDown) {
        G.saidDown = true;
        setCaption({ text: 'ידיים למטה' });
        sound.say('down');
      }
    } else if (G.mode === 'rising') {
      if (G.t >= 1.1) {
        G.mode = 'ask';
        G.t = 0;
        setBalloon((b) => (b ? { ...b, state: 'float' } : b));
        setCaption({ text: side === 'right' ? 'יד ימין!' : 'יד שמאל!', side });
        sayCommand(side);
      }
    } else if (G.mode === 'ask') {
      const tgt = side === 'right' ? r : l;
      const oth = side === 'right' ? l : r;
      if (tgt && !oth) { success(G.helped); return; }
      if (tgt && oth) {
        G.oneT += dt;
        if (G.oneT > 0.8 && !G.saidOne) { G.saidOne = true; sound.say('one-hand'); }
      } else G.oneT = 0;
      if (oth && !tgt && G.armed) wrong();
      if (!oth) G.armed = true;
      // never stall: a reminder, the light, then the bear shows the move
      if (G.remind === 0 && G.t > 7) {
        G.remind = 1;
        setGlow(side);
        sound.say(side === 'right' && lvl < 3 ? 'star-hint' : side === 'right' ? 'where-right' : 'where-left');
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
  }, [finish, hero, later, nextTrial, sayCommand, sound, startRound, success, total, wrong]);

  const advanceRef = useRef(advance);
  advanceRef.current = advance;

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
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
    setPhase('find');
    sound.say('stand');
  }, [clearLater, sound, startRound]);

  useEffect(() => { if (cam === 'fail' && (phase === 'find')) setPhase('nocam'); }, [cam, phase]);

  const runDemo = () => {
    sound.unlock();
    clearLater();
    setPhase('demo');
    sound.say('howto');
    const show = (side: Side, at: number) => {
      later(at, () => { setBalloon({ key: game.current.key++, side, spot: side, art: side === 'right' ? bRed : bBlue, state: 'rising' }); setGlow(side); sound.play('rise'); });
      later(at + 1.1, () => setBalloon((b) => (b ? { ...b, state: 'float' } : b)));
      later(at + 1.4, () => { demoArm.current[side] = UP; setCaption({ text: side === 'right' ? 'יד ימין!' : 'יד שמאל!', side }); });
      later(at + 1.9, () => { setBalloon((b) => (b ? { ...b, state: 'pop' } : b)); sound.play('pop'); fxSide.current = side; setArmFx({ side, kind: 'good', key: game.current.key++ }); setGlow(null); });
      later(at + 2.8, () => { demoArm.current[side] = null; setBalloon(null); setCaption(null); });
    };
    show('right', 0.6);
    show('left', 3.8);
    later(7.2, () => goFind());
  };

  const tapBalloon = () => {
    sound.unlock();
    if (phase === 'play' && game.current.mode === 'ask') success(true); // the adult's help
  };

  /** touch mode: the child taps the right or the left half of the screen */
  const tapSide = (side: Side) => {
    sound.unlock();
    const G = game.current;
    if (!touchRef.current || phase !== 'play' || G.mode !== 'ask') return;
    if (side === G.seq[G.i]) { demoArm.current[side] = UP; later(1.2, () => { demoArm.current[side] = null; }); success(false); }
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
        return { phase: phaseRef.current, mode: G.mode, i: G.i, target: G.seq[G.i], first: G.first, help: G.help, seq: G.seq, cam, level: levelRef.current, costMs: eyeRef.current?.costMs ?? 0, body: !!eyeRef.current?.body, hands: handsUp(eyeRef.current?.body ?? null), hero: hero.info };
      },
      /** pretend hands: {right, left} or null to give the camera back */
      fake(h: { right: boolean; left: boolean } | null) { fakeRef.current = h ? fakeBody(h) : null; },
      /** fast-forward the game's clock */
      ff(sec: number) { for (let t = 0; t < sec; t += 0.05) advanceRef.current(0.05, performance.now()); },
    };
  }, [cam, hero]);

  /* ------------------------------ drawing ------------------------------ */
  // the balloon waits right above the raised fist, so the hero really pops it
  const balloonH = size.h * 0.13;
  const balloonStyle = (b: Balloon): React.CSSProperties => {
    const x = b.spot === 'mid' ? 0.5 : FIST[b.spot][0];
    return { left: picX(x), top: size.h * (b.spot === 'mid' ? 0.29 : 0.235) - balloonH, height: balloonH };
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
            <div className="bh-find-text">{seenFlash ? 'הגיבור רואה אותך!' : cam === 'loading' ? 'פותחים את המצלמה...' : 'עומדים מול המסך'}</div>
            <div className="bh-find-adult">למבוגר: הטאבלט עומד, הילד במרחק 1-2 מטר, רואים ראש, כתפיים וידיים. התמונה לא נשמרת ולא נשלחת.</div>
            <button className="bh-link" onClick={() => { setTouchMode(true); touchRef.current = true; stopCamera(); startRound(); }}>לשחק בלי מצלמה</button>
          </div>
        )}

        {phase === 'nocam' && (
          <div className="bh-panel">
            <div className="bh-panel-q">המצלמה לא נפתחה</div>
            <div className="bh-panel-note">צריך לאשר לדפדפן גישה למצלמה. אפשר גם לשחק בנגיעה: נוגעים בצד של היד.</div>
            <div className="bh-panel-row">
              <button className="bh-btn" onClick={() => { sound.unlock(); startCamera(); setPhase('find'); game.current.found = false; }}>לנסות שוב</button>
              <button className="bh-btn is-main" onClick={() => { sound.unlock(); setTouchMode(true); touchRef.current = true; startRound(); }}>לשחק בנגיעה</button>
            </div>
          </div>
        )}

        {away && phase === 'play' && <div className="bh-away">איפה {g('אתה', 'את')}? עומדים מול המסך</div>}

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
          <div className="bh-level-tag">רמה {level}: {LEVEL_NAMES[level]}{!fixedLevel && level < 3 ? ` · ${Number(saved.streak) || 0}/${PASSES_TO_LEVEL} לרמה הבאה` : ''}</div>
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
