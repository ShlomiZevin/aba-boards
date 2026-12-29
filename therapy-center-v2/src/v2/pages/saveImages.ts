// Turning a designed page (an ad, a sheet of cards) into pictures, and handing them over:
// on a phone the share sheet (iPhone: "Save N Images" to Photos, or Print), elsewhere a download.

// html-to-image can't read Google Fonts' CSS (cross-origin), so the faces are fetched and inlined once per font set.
const STUDIO_FONTS = import.meta.env.DEV ? '/api/studio-fonts.css'
  : 'https://avatar-server-1018338671074.me-west1.run.app/api/studio-fonts.css';
const fontCache = new Map<string, Promise<string>>();
export function fontEmbedCss(families: string[]): Promise<string> {
  const key = families.join('|');
  const hit = fontCache.get(key);
  if (hit) return hit;
  const job = (async () => {
    // our server's copy has one file per weight (Safari drops the weights of Google's variable file in a picture)
    let css = await fetch(STUDIO_FONTS).then(r => (r.ok ? r.text() : ''), () => '');
    if (!/@font-face/.test(css)) {
      const link = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].find(l => l.href.includes('fonts.googleapis.com'));
      if (!link) return '';
      css = await (await fetch(link.href)).text();
    }
    const faces = css.match(/@font-face\s*{[^}]*}/g) || [];
    const wanted = faces.filter(f => families.some(n => f.includes(`'${n}'`)) && /unicode-range:[^;]*(U\+0590|U\+0000-00FF)/i.test(f));
    const out = await Promise.all(wanted.map(async f => {
      const url = /url\((https:[^)]+)\)/.exec(f)?.[1];
      if (!url) return '';
      const buf = await (await fetch(url)).blob();
      const data = await new Promise<string>(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result)); fr.readAsDataURL(buf); });
      return f.replace(url, data);
    }));
    return out.join('\n');
  })();
  fontCache.set(key, job);
  job.catch(() => fontCache.delete(key));
  return job;
}

export const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); // iPadOS reports a Mac

// Opened from the home-screen icon: iPhone gives such an app no print dialog at all (window.print does nothing).
export const isHomeScreenApp = () => (navigator as Navigator & { standalone?: boolean }).standalone === true
  || window.matchMedia?.('(display-mode: standalone)').matches;

type ShareNav = Navigator & { canShare?: (d: { files: File[] }) => boolean };
export const canShareFiles = (files: File[]) => isPhone() && !!(navigator as ShareNav).canShare?.({ files }) && !!navigator.share;

// 'shared' (or she closed the sheet), 'downloaded', or 'needTap': the phone wants a fresh tap to open the
// share sheet (iPhone refuses navigator.share after a few seconds of preparing) - show a button that calls shareFiles.
export async function deliverImages(files: File[]): Promise<'shared' | 'downloaded' | 'needTap'> {
  if (canShareFiles(files)) {
    try {
      await navigator.share({ files });
      return 'shared';
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return 'shared';
      return 'needTap';
    }
  }
  files.forEach((f, i) => setTimeout(() => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, i * 350));
  return 'downloaded';
}

// The second tap: called straight from a click, so the phone opens the sheet.
export function shareFiles(files: File[]) {
  return navigator.share({ files }).then(() => true, () => false);
}

export const safeName = (s: string) => s.replace(/[\\/:*?"<>|]/g, '').trim() || 'תמונה';

// ---------------------------------------------------------------- a page -> one PNG, iPhone-safe
// html-to-image draws the page through an SVG, and Safari (every browser on iPhone) leaves the <img>s inside it
// blank. So: (1) the page without its pictures, (2) each picture drawn straight onto the canvas where it sits
// (object-fit / object-position / the rounded frame kept), (3) anything that lies over a picture (topSelector,
// e.g. the ad's sticker) drawn again on top.
const SNAP_CSS = `.snap-noimg img{visibility:hidden!important}
.snap-top{background:transparent!important;box-shadow:none!important}
.snap-top *{visibility:hidden!important}
.snap-top [data-snap-top],.snap-top [data-snap-top] *{visibility:visible!important}`;
let snapStyle = false;
function ensureSnapStyle() {
  if (snapStyle) return;
  const el = document.createElement('style');
  el.textContent = SNAP_CSS;
  document.head.appendChild(el);
  snapStyle = true;
}

const px = (v: string) => parseFloat(v) || 0;
const pos = (v: string, free: number) => (v.endsWith('%') ? free * (px(v) / 100) : px(v));

export async function snapshot(node: HTMLElement, o: { width: number; height: number; pixelRatio?: number; fontEmbedCSS?: string; topSelector?: string }): Promise<Blob> {
  ensureSnapStyle();
  const { toCanvas } = await import('html-to-image');
  const pr = o.pixelRatio || 1;
  const opts = { width: o.width, height: o.height, pixelRatio: pr, cacheBust: false, fontEmbedCSS: o.fontEmbedCSS };

  node.classList.add('snap-noimg');
  let canvas: HTMLCanvasElement;
  const bg = getComputedStyle(node).backgroundColor;
  try { canvas = await toCanvas(node, { ...opts, backgroundColor: bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent' ? bg : '#ffffff' }); } finally { node.classList.remove('snap-noimg'); }
  const ctx = canvas.getContext('2d')!;
  const nr = node.getBoundingClientRect();
  const sx = (canvas.width / pr) / nr.width; // the node may be laid out at its export size already (then 1)

  for (const img of [...node.querySelectorAll('img')]) {
    if (!img.src) continue;
    await img.decode().catch(() => {});
    if (!img.naturalWidth) continue;
    const r = img.getBoundingClientRect();
    const cs = getComputedStyle(img);
    const box = { x: (r.left - nr.left) * sx, y: (r.top - nr.top) * sx, w: r.width * sx, h: r.height * sx };
    const k = cs.objectFit === 'cover' ? Math.max(box.w / img.naturalWidth, box.h / img.naturalHeight)
      : cs.objectFit === 'fill' ? 0 : Math.min(box.w / img.naturalWidth, box.h / img.naturalHeight);
    const dw = k ? img.naturalWidth * k : box.w;
    const dh = k ? img.naturalHeight * k : box.h;
    const [ox = '50%', oy = '50%'] = (cs.objectPosition || '50% 50%').split(' ');
    const dx = box.x + pos(ox, box.w - dw);
    const dy = box.y + pos(oy, box.h - dh);
    // clip to the frame that holds it (a parent with overflow hidden and round corners), else to the img box
    const parent = img.parentElement;
    const pcs = parent ? getComputedStyle(parent) : null;
    let clip = box;
    let radius = px(cs.borderTopLeftRadius) * sx;
    if (parent && pcs && pcs.overflow === 'hidden') {
      const p = parent.getBoundingClientRect();
      clip = { x: (p.left - nr.left) * sx, y: (p.top - nr.top) * sx, w: p.width * sx, h: p.height * sx };
      radius = px(pcs.borderTopLeftRadius) * sx;
    }
    ctx.save();
    ctx.scale(pr, pr);
    ctx.beginPath();
    if (radius && ctx.roundRect) ctx.roundRect(clip.x, clip.y, clip.w, clip.h, radius); else ctx.rect(clip.x, clip.y, clip.w, clip.h);
    ctx.clip();
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
  }

  const tops = o.topSelector ? [...node.querySelectorAll(o.topSelector)] : [];
  if (tops.length) {
    tops.forEach(e => e.setAttribute('data-snap-top', ''));
    node.classList.add('snap-top');
    try {
      const top = await toCanvas(node, opts);
      ctx.drawImage(top, 0, 0);
    } finally {
      node.classList.remove('snap-top');
      tops.forEach(e => e.removeAttribute('data-snap-top'));
    }
  }
  return new Promise((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error('no image'))), 'image/png'));
}
