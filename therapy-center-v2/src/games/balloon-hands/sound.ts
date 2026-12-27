/**
 * Sounds for the balloon game (same pattern as the shower game):
 * effects decoded into WebAudio on the first tap; Hebrew voice lines through ONE
 * <audio> element first played inside a tap, so iPhone keeps letting it speak.
 */
import { useCallback, useEffect, useRef } from 'react';

function urls(files: Record<string, string>, dir: string) {
  const out: Record<string, string> = {};
  Object.entries(files).forEach(([p, url]) => { out[p.replace(`./${dir}/`, '').replace('.mp3', '')] = url; });
  return out;
}
const VOICES = urls(import.meta.glob('./voice/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>, 'voice');
const EFFECTS = urls(import.meta.glob('./sfx/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>, 'sfx');

export type Sfx = 'pop' | 'lift' | 'rise' | 'oops' | 'seen' | 'finale' | 'tap';
const TAKES: Partial<Record<Sfx, number>> = { pop: 3, lift: 2 };
const VOLUME: Partial<Record<string, number>> = { tap: 0.5, rise: 0.55, oops: 0.7 };

export function useBalloonSound(soundOn: boolean, voiceOn: boolean) {
  const ctxRef = useRef<AudioContext | null>(null);
  const buffers = useRef<Record<string, AudioBuffer>>({});
  const loading = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const timers = useRef<number[]>([]);
  const lastTake = useRef<Record<string, number>>({});

  /** Call from EVERY tap: wakes WebAudio (iPhone), loads the effects, blesses the voice element. */
  const unlock = useCallback(() => {
    try {
      const nav = navigator as unknown as { audioSession?: { type: string } };
      if (nav.audioSession) nav.audioSession.type = 'playback'; // iPhone silent switch
    } catch { /* not supported */ }
    if (!ctxRef.current || ctxRef.current.state === 'closed') {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AC) ctxRef.current = new AC();
    }
    const ctx = ctxRef.current;
    if (ctx && ctx.state !== 'running') {
      void ctx.resume();
      const b = ctx.createBuffer(1, 1, 22050);
      const s = ctx.createBufferSource();
      s.buffer = b; s.connect(ctx.destination); s.start(0);
    }
    if (ctx && !loading.current) {
      loading.current = true;
      Object.entries(EFFECTS).forEach(([name, url]) => {
        fetch(url).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b))
          .then((buf) => { buffers.current[name] = buf; }).catch(() => {});
      });
    }
    if (!audioRef.current) {
      const a = new Audio();
      a.preload = 'auto';
      audioRef.current = a;
      a.src = VOICES.seen || '';
      a.volume = 0;
      a.play().then(() => { a.pause(); a.volume = 1; }).catch(() => { a.volume = 1; });
    }
  }, []);

  const stopVoice = useCallback(() => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    const a = audioRef.current;
    if (a) { a.onended = null; a.pause(); }
  }, []);

  /** Say a line now (cuts a line still talking); `onEnd` runs when it has finished. */
  const say = useCallback((name: string, onEnd?: () => void) => {
    const a = audioRef.current;
    const url = VOICES[name];
    const done = () => { if (a) a.onended = null; onEnd?.(); };
    if (!voiceOn || !a || !url) { if (onEnd) timers.current.push(window.setTimeout(onEnd, 600)); return; }
    a.onended = null;
    a.pause();
    a.src = url;
    a.volume = 1;
    a.currentTime = 0;
    if (onEnd) {
      a.onended = done;
      timers.current.push(window.setTimeout(() => { if (a.onended === done) done(); }, 4500));
    }
    a.play().catch(() => { if (onEnd && a.onended === done) done(); });
  }, [voiceOn]);

  const play = useCallback((name: Sfx, rate = 1) => {
    if (!soundOn) return;
    const ctx = ctxRef.current;
    if (!ctx) return;
    let key: string = name;
    const takes = TAKES[name];
    if (takes) { // several takes, never the same one twice in a row
      let i = Math.floor(Math.random() * takes);
      if (i === lastTake.current[name]) i = (i + 1) % takes;
      lastTake.current[name] = i;
      key = `${name}${i + 1}`;
    }
    const buf = buffers.current[key];
    if (!buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = VOLUME[name] ?? 0.85;
    src.connect(g).connect(ctx.destination);
    src.start();
  }, [soundOn]);

  const pause = useCallback(() => { stopVoice(); void ctxRef.current?.suspend(); }, [stopVoice]);

  useEffect(() => () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    audioRef.current?.pause();
    void ctxRef.current?.close();
  }, []);

  return { unlock, play, say, stopVoice, pause };
}
