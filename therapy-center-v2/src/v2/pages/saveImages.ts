// Turning a designed page (an ad, a sheet of cards) into pictures, and handing them over:
// on a phone the share sheet (iPhone: "Save N Images" to Photos, or Print), elsewhere a download.

// html-to-image can't read Google Fonts' CSS (cross-origin), so the faces are fetched and inlined once per font set.
const fontCache = new Map<string, Promise<string>>();
export function fontEmbedCss(families: string[]): Promise<string> {
  const key = families.join('|');
  const hit = fontCache.get(key);
  if (hit) return hit;
  const job = (async () => {
    const link = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].find(l => l.href.includes('fonts.googleapis.com'));
    if (!link) return '';
    const css = await (await fetch(link.href)).text();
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
