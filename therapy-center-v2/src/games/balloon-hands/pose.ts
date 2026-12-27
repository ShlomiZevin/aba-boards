/**
 * The camera eye of the balloon game - light on purpose (phones and tablets):
 *  - front camera at low resolution (~320x240, 15 fps);
 *  - Google MediaPipe Pose Landmarker "lite", run on the device (GPU, CPU fallback),
 *    loaded only when the game starts, from our own hosting (/therapy/pose/);
 *  - at most ~12 checks a second, none while the page is hidden;
 *  - nothing is recorded or sent anywhere: the picture lives only in this tab.
 *
 * It reports the child's body as the child sees it in a MIRROR: `right` is the
 * child's own right hand, drawn on the right side of the screen.
 */

export interface Pt { x: number; y: number; v: number }
/** One reading, in mirrored screen coordinates (0..1, x grows to the right). */
export interface Body {
  /** shoulders and wrists of the child's own right / left side */
  rs: Pt; ls: Pt; rw: Pt; lw: Pt;
  nose: Pt;
  /** hips, knees and ankles, for the leg moves */
  rh: Pt; lh: Pt; rk: Pt; lk: Pt; ra: Pt; la: Pt;
  /** video width / height, to make angles true */
  aspect: number;
}

type Landmarker = {
  detectForVideo: (v: HTMLVideoElement, t: number) => { landmarks: { x: number; y: number; visibility?: number }[][] };
  close: () => void;
};

const CHECK_EVERY_MS = 80;

export class PoseEye {
  video: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private lm: Landmarker | null = null;
  private lastCheck = 0;
  private lastVideoTime = -1;
  private lastPlay = 0;
  private stopped = false;
  /** the latest body (null = nobody seen in the last reading) */
  body: Body | null = null;
  seenAt = 0;
  /** how long a check takes on this device (ms, smoothed) - for the adult's info */
  costMs = 0;

  constructor() {
    const v = document.createElement('video');
    v.setAttribute('playsinline', '');
    v.setAttribute('muted', '');
    v.muted = true;
    v.autoplay = true;
    this.video = v;
  }

  /** Call from a tap (iPhone). Resolves when the camera and the model are ready. */
  async start(): Promise<void> {
    this.stopped = false;
    const camera = navigator.mediaDevices?.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15, max: 20 } },
    });
    if (!camera) throw new Error('no-camera');
    const model = this.lm ? Promise.resolve(this.lm) : loadModel();
    const [stream, lm] = await Promise.all([camera, model]);
    if (this.stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
    this.stream?.getTracks().forEach((t) => t.stop()); // a second start never leaves a camera running
    this.stream = stream;
    this.lm = lm;
    this.video.srcObject = stream;
    await this.video.play().catch(() => {});
  }

  /** Called from the game's frame loop; checks at most every CHECK_EVERY_MS. */
  tick(now: number) {
    if (!this.lm || !this.stream || document.hidden) return;
    if (now - this.lastCheck < CHECK_EVERY_MS) return;
    const v = this.video;
    // never blind: a stopped video is started again, and an old reading is not trusted
    if (this.body && now - this.seenAt > 1500) this.body = null;
    if (v.paused && now - this.lastPlay > 500) { this.lastPlay = now; v.play().catch(() => {}); }
    if (v.readyState < 2 || v.currentTime === this.lastVideoTime) return;
    this.lastCheck = now;
    this.lastVideoTime = v.currentTime;
    const t0 = performance.now();
    let res;
    try { res = this.lm.detectForVideo(v, t0); } catch { return; }
    this.costMs = this.costMs * 0.9 + (performance.now() - t0) * 0.1;
    const p = res.landmarks?.[0];
    if (!p) { this.body = null; return; }
    // MediaPipe names sides by the person's own body: 11/12 shoulders, 15/16 wrists (left/right).
    // The camera picture is not mirrored, so x is flipped to draw it like a mirror.
    const m = (i: number): Pt => ({ x: 1 - p[i].x, y: p[i].y, v: p[i].visibility ?? 1 });
    this.body = {
      ls: m(11), rs: m(12), lw: m(15), rw: m(16), nose: m(0),
      lh: m(23), rh: m(24), lk: m(25), rk: m(26), la: m(27), ra: m(28),
      aspect: (v.videoWidth || 4) / (v.videoHeight || 3),
    };
    this.seenAt = now;
  }

  stop() {
    this.stopped = true;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.body = null;
  }

  dispose() {
    this.stop();
    try { this.lm?.close(); } catch { /* already closed */ }
    this.lm = null;
  }
}

async function loadModel(): Promise<Landmarker> {
  const base = `${import.meta.env.BASE_URL}pose/`;
  const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
  const files = await FilesetResolver.forVisionTasks(base);
  const make = (delegate: 'GPU' | 'CPU') => PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: `${base}pose_landmarker_lite.task`, delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  try { return (await make('GPU')) as unknown as Landmarker; } catch { return (await make('CPU')) as unknown as Landmarker; }
}

/* ------------------------------ reading the body ------------------------------ */

export type Hands = { right: boolean; left: boolean; seen: boolean };

/**
 * Which hands are UP: the wrist clearly above its shoulder. Kind on purpose -
 * a hand at head height counts; an unseen wrist counts as down.
 */
export function handsUp(b: Body | null): Hands {
  if (!b) return { right: false, left: false, seen: false };
  const shoulderW = Math.abs(b.rs.x - b.ls.x) * b.aspect || 0.2;
  const margin = Math.max(0.02, shoulderW * 0.25); // in y units, scaled to the child's size
  const up = (w: Pt, s: Pt) => w.v > 0.35 && s.v > 0.35 && w.y < s.y - margin;
  const seen = b.rs.v > 0.5 && b.ls.v > 0.5;
  return { right: up(b.rw, b.rs), left: up(b.lw, b.ls), seen };
}

/**
 * How far each leg is lifted: 1 = counts as UP, 0 = on the floor. A leg is compared with the
 * OTHER leg (its ankle or its knee is higher), so it works for a lift to the side, a lift to
 * the front and a bent knee, and never for both legs at once. The arms play no part.
 */
export function legLift(b: Body | null): { right: number; left: number; seen: boolean } {
  if (!b) return { right: 0, left: 0, seen: false };
  const inFrame = (p: Pt) => p.v > 0.5 && p.y < 1.01;
  const seen = b.rh.v > 0.5 && b.lh.v > 0.5 && b.rk.v > 0.5 && b.lk.v > 0.5 && (inFrame(b.ra) || inFrame(b.la));
  const leg = Math.max(b.ra.y - b.rh.y, b.la.y - b.lh.y, Math.abs(b.rs.x - b.ls.x) * b.aspect * 1.6, 0.12);
  const ankles = b.ra.v > 0.4 && b.la.v > 0.4 ? (b.la.y - b.ra.y) / leg / 0.1 : 0; // + = the right one is higher
  const knees = b.rk.v > 0.4 && b.lk.v > 0.4 ? (b.lk.y - b.rk.y) / leg / 0.11 : 0;
  const d = Math.abs(ankles) > Math.abs(knees) ? ankles : knees;
  return { right: Math.max(0, d), left: Math.max(0, -d), seen };
}

/** The angle of an arm for the puppet: 0 = straight up, +90deg = out to the screen's right. */
export function armAngle(b: Body, side: 'right' | 'left'): number | null {
  const s = side === 'right' ? b.rs : b.ls;
  const w = side === 'right' ? b.rw : b.lw;
  if (s.v < 0.35 || w.v < 0.35) return null;
  const dx = (w.x - s.x) * b.aspect;
  const dy = w.y - s.y;
  return Math.atan2(dx, -dy);
}
