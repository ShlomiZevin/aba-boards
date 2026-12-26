import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import bgArt from './balloon-hands/art/bg.webp';
import bodyArt from './balloon-hands/art/bear-body.webp';
import armArt from './balloon-hands/art/bear-arm.webp';
import braceletArt from './balloon-hands/art/bracelet.webp';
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
 * device only, nothing is recorded); a painted bear does what the child does, with the same hand (right = its own right).
 * A balloon rises, the voice says "raise your RIGHT hand", the child raises it and
 * the balloon pops. The wrong hand gets a gentle "oops" and the right side lights up.
 * Errorless: reminders, then the bear shows the move; an adult can tap the balloon.
 *
 * Prompt fading by level: 1 = the balloon on that side + the right side glows + a gold
 * star bracelet on the right hand; 2 = the balloon in the middle, the bracelet stays;
 * 3 = words only.
 */

const GAME_ID = 'balloon-hands';
type Side = 'right' | 'left';
type Phase = 'start' | 'explainQ' | 'demo' | 'find' | 'nocam' | 'play' | 'end';
const BALLOONS = [bRed, bBlue, bYellow, bGreen, bPurple];
const ALL_ART = [bgArt, bodyArt, armArt, braceletArt, titleArt, ...BALLOONS];

/* the painted puppet, in the art's own pixels */
const BODY = { w: 462, h: 900, shoulder: { right: { x: 343, y: 402 }, left: { x: 120, y: 402 } } };
const ARM = { w: 231, h: 508, px: 75, py: 452, tilt: (10 * Math.PI) / 180 };
/**
 * NOT a mirror (Shlomi, 2026-12-26): the child's right hand moves the character's OWN right
 * hand. The character faces us, so its right side is on the LEFT of the screen.
 * `Side` is always the body's side; ON_SCREEN says where that side is drawn.
 */
const ON_SCREEN: Record<Side, Side> = { right: 'left', left: 'right' };
const REST = { right: 2.75, left: -2.75 };
const UP = { right: 0.2, left: -0.2 };

export const LEVEL_NAMES: Record<number, string> = {
  1: 'בלון בצד, אור וצמיד כוכב',
  2: 'בלון באמצע, עם צמיד כוכב',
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
  const [bounce, setBounce] = useState(0);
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
  const angles = useRef({ right: REST.right, left: REST.left });
  const armEl = useRef<{ right: HTMLDivElement | null; left: HTMLDivElement | null }>({ right: null, left: null });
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
    Promise.all(ALL_ART.map((src) => { const im = new Image(); im.src = src; return im.decode().catch(() => {}); }))
      .then(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, []);

  useLayoutEffect(() => {
    const measure = () => {
      const vw = window.innerWidth, vh = window.innerHeight;
      setSize({ w: Math.min(vw, vh * 0.5625), h: vh });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  /* the puppet's place on the screen */
  const L = useMemo(() => {
    const { w, h } = size;
    const bearH = Math.min(h * 0.5, w * 0.66 * (BODY.h / BODY.w));
    const s = bearH / BODY.h;
    const bearW = BODY.w * s;
    const left = (w - bearW) / 2;
    const top = h * 0.875 - bearH;
    const arm = (side: Side) => ({
      left: left + BODY.shoulder[ON_SCREEN[side]].x * s - ARM.px * s,
      top: top + BODY.shoulder[ON_SCREEN[side]].y * s - ARM.py * s,
      width: ARM.w * s, height: ARM.h * s,
      transformOrigin: `${ARM.px * s}px ${ARM.py * s}px`,
    });
    return { s, bearH, bearW, left, top, arm };
  }, [size]);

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
    setArmFx({ side, kind: 'good', key: G.key++ });
    setBounce((x) => x + 1);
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

    /* the puppet */
    const ph = phaseRef.current;
    (['right', 'left'] as Side[]).forEach((side) => {
      let target: number;
      const demo = demoArm.current[side];
      if (demo !== null) target = demo;
      else if (ph === 'start' || ph === 'explainQ' || ph === 'end' || ph === 'nocam' || touchRef.current) {
        target = side === 'right' ? 0.55 + Math.sin(clock.current * 3) * 0.35 * (ph === 'end' ? 1 : 0.4) : REST.left;
        if (ph === 'end' && side === 'left') target = -0.55 - Math.sin(clock.current * 3 + 1) * 0.35;
        if (ph === 'start' || ph === 'explainQ' || ph === 'nocam') target = side === 'right' ? 0.45 + Math.sin(clock.current * 2.4) * 0.25 : REST.left;
        if (touchRef.current && ph === 'play') target = REST[side];
      } else {
        const a = body ? armAngle(body, side) : null;
        if (a === null) target = REST[side];
        else if (side === 'right') target = Math.max(-0.6, Math.min(3.6, a < -Math.PI / 2 ? a + Math.PI * 2 : a));
        else target = Math.max(-3.6, Math.min(0.6, a > Math.PI / 2 ? a - Math.PI * 2 : a));
      }
      const cur = angles.current[side];
      const next = cur + (target - cur) * Math.min(1, dt * 12);
      angles.current[side] = next;
      const el = armEl.current[side];
      // `next` is the angle as in a mirror; on the character's own side it is the opposite angle
      if (el) el.style.transform = ON_SCREEN[side] === 'right' ? `rotate(${-next - ARM.tilt}rad)` : `rotate(${-next + ARM.tilt}rad) scaleX(-1)`;
    });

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
        demoArm.current[side] = UP[side];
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
  }, [finish, later, nextTrial, sayCommand, sound, startRound, success, total, wrong]);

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
      later(at + 1.4, () => { demoArm.current[side] = UP[side]; setCaption({ text: side === 'right' ? 'יד ימין!' : 'יד שמאל!', side }); });
      later(at + 1.9, () => { setBalloon((b) => (b ? { ...b, state: 'pop' } : b)); sound.play('pop'); setArmFx({ side, kind: 'good', key: game.current.key++ }); setBounce((x) => x + 1); setGlow(null); });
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
    if (side === G.seq[G.i]) { demoArm.current[side] = UP[side]; later(1.2, () => { demoArm.current[side] = null; }); success(false); }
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
        return { phase: phaseRef.current, mode: G.mode, i: G.i, target: G.seq[G.i], first: G.first, help: G.help, seq: G.seq, cam, level: levelRef.current, costMs: eyeRef.current?.costMs ?? 0, body: !!eyeRef.current?.body, hands: handsUp(eyeRef.current?.body ?? null) };
      },
      /** pretend hands: {right, left} or null to give the camera back */
      fake(h: { right: boolean; left: boolean } | null) { fakeRef.current = h ? fakeBody(h) : null; },
      /** fast-forward the game's clock */
      ff(sec: number) { for (let t = 0; t < sec; t += 0.05) advanceRef.current(0.05, performance.now()); },
    };
  }, [cam]);

  /* ------------------------------ drawing ------------------------------ */
  const balloonH = size.h * 0.2;
  const balloonStyle = (b: Balloon): React.CSSProperties => {
    const x = b.spot === 'mid' ? 0.5 : ON_SCREEN[b.spot] === 'right' ? 0.78 : 0.22;
    const y = b.spot === 'mid' ? 0.165 : 0.17;
    return { left: size.w * x - balloonH * 0.21, top: size.h * y, height: balloonH };
  };
  const braceletOn = level < 3;
  const s = L.s;
  const showCamBox = phase === 'find' || (showCamera && phase === 'play' && !touchMode);

  const ui = (
    <div className="bh-root" dir="rtl">
      <div className={`bh-stage${ready ? ' is-ready' : ''}`} style={{ width: size.w, height: size.h, backgroundImage: `url(${bgArt})` }}>
        {/* the halves: light for the side to use; taps in touch mode */}
        <div className="bh-halves" dir="ltr">
          <div className={`bh-half bh-left${glow && ON_SCREEN[glow] === 'left' ? ' is-lit' : ''}`} onPointerDown={() => tapSide(ON_SCREEN.left)} />
          <div className={`bh-half bh-right${glow && ON_SCREEN[glow] === 'right' ? ' is-lit' : ''}`} onPointerDown={() => tapSide(ON_SCREEN.right)} />
        </div>

        {/* the bear */}
        <div className="bh-puppet" dir="ltr">
          <img key={`b${bounce}`} className={`bh-body${bounce ? ' is-bounce' : ''}`} src={bodyArt} alt=""
            style={{ left: L.left, top: L.top, width: L.bearW, height: L.bearH }} draggable={false} />
          {(['left', 'right'] as Side[]).map((side) => (
            <div key={side} ref={(el) => { armEl.current[side] = el; }} className="bh-arm" style={L.arm(side)}>
              <div key={armFx?.side === side ? armFx.key : 0}
                className={`bh-arm-in${armFx?.side === side ? ` is-${armFx.kind}` : ''}`}>
                <img src={armArt} alt="" draggable={false} />
                {side === 'right' && (
                  <img className="bh-bracelet" src={braceletArt} alt="" draggable={false}
                    style={{ left: 50 * s, top: 125 * s, width: 150 * s, opacity: braceletOn ? 1 : 0 }} />
                )}
              </div>
            </div>
          ))}
        </div>

        {/* the balloon */}
        {balloon && (
          <div key={balloon.key} className={`bh-balloon is-${balloon.state}`} style={balloonStyle(balloon)} onPointerDown={tapBalloon}>
            <img src={balloon.art} alt="" draggable={false} />
            {balloon.state === 'pop' && (
              <div className="bh-burst">{Array.from({ length: 12 }, (_, i) => <i key={i} style={{ ['--a' as string]: `${i * 30}deg`, ['--c' as string]: ['#ff6b6b', '#4dabf7', '#ffd43b', '#69db7c', '#b197fc'][i % 5] }} />)}</div>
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
            <div className="bh-find-text">{seenFlash ? 'דובי רואה אותך!' : cam === 'loading' ? 'פותחים את המצלמה...' : 'עומדים מול המסך'}</div>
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
          <div className="bh-level-tag">רמה {level}: {LEVEL_NAMES[level]}{!fixedLevel ? ` · ${Number(saved.streak) || 0}/${PASSES_TO_LEVEL} לרמה הבאה` : ''}</div>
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
