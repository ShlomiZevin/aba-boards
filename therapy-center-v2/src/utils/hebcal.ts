// Month grid + Hebrew dates for העוזרת האישית (her paper month board: Sunday first, Hebrew date in each cell,
// holidays printed). The browser's Hebrew calendar gives the month names; the letters (כ״ג, תשפ״ז) are ours.

export const MONTHS_HE = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
export const WEEKDAYS_HE = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
export const WEEKDAYS_SHORT = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];

const ONES = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'];
const TENS = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'];
const HUNDREDS = ['', 'ק', 'ר', 'ש', 'ת'];

/** 23 -> כ״ג, 15 -> ט״ו, 5787 -> תשפ״ז (thousands dropped, as printed calendars do) */
export function gematria(n: number): string {
  n %= 1000;
  let s = '';
  let h = Math.floor(n / 100);
  while (h > 4) { s += 'ת'; h -= 4; }
  s += HUNDREDS[h];
  const r = n % 100;
  if (r === 15) s += 'טו';
  else if (r === 16) s += 'טז';
  else s += TENS[Math.floor(r / 10)] + ONES[r % 10];
  return s.length === 1 ? `${s}׳` : `${s.slice(0, -1)}״${s.slice(-1)}`;
}

const hebFmt = new Intl.DateTimeFormat('he-u-ca-hebrew', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export interface HebDate { day: number; month: string; year: number }
export function hebDate(y: number, m: number, d: number): HebDate {
  const parts = hebFmt.formatToParts(new Date(Date.UTC(y, m - 1, d)));
  const get = (t: string) => parts.find(p => p.type === t)?.value || '';
  return { day: Number(get('day')) || 0, month: get('month'), year: Number(get('year')) || 0 };
}

export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const weekdayOf = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

/** the small date in a cell: כ״ג, and on the first of a Hebrew month "א׳ שבט" */
export function hebLabel(h: HebDate): string {
  if (!h.day) return '';
  return h.day === 1 ? `א׳ ${h.month}` : gematria(h.day);
}

/** "טבת - שבט תשפ״ז" (or "אלול תשפ״ו - תשרי תשפ״ז" across a Hebrew new year) */
export function hebMonthRange(y: number, m: number): string {
  const a = hebDate(y, m, 1);
  const b = hebDate(y, m, daysInMonth(y, m));
  if (!a.year) return '';
  if (a.month === b.month) return `${a.month} ${gematria(a.year)}`;
  if (a.year === b.year) return `${a.month} - ${b.month} ${gematria(b.year)}`;
  return `${a.month} ${gematria(a.year)} - ${b.month} ${gematria(b.year)}`;
}

/** Jewish holidays and Israeli memorial days, with the weekday moves (Yom HaAtzmaut, HaShoah, Tisha B'Av). */
export function holidayOf(h: HebDate, wd: number): string {
  const { month: hm, day: hd } = h;
  if (hm === 'תשרי') {
    if (hd === 1 || hd === 2) return 'ראש השנה';
    if (hd === 9) return 'ערב יום כיפור';
    if (hd === 10) return 'יום כיפור';
    if (hd === 14) return 'ערב סוכות';
    if (hd === 15) return 'סוכות';
    if (hd === 21) return 'הושענא רבה';
    if (hd === 22) return 'שמחת תורה';
  }
  if (hm === 'כסלו' && hd === 25) return 'חנוכה';
  if (hm === 'שבט' && hd === 15) return 'ט״ו בשבט';
  if ((hm === 'אדר' || hm === 'אדר ב׳') && hd === 14) return 'פורים';
  if ((hm === 'אדר' || hm === 'אדר ב׳') && hd === 15) return 'שושן פורים';
  if (hm === 'ניסן') {
    if (hd === 14) return 'ערב פסח';
    if (hd === 15) return 'פסח';
    if (hd === 21) return 'שביעי של פסח';
    if ((hd === 27 && wd !== 5 && wd !== 0) || (hd === 26 && wd === 4) || (hd === 28 && wd === 1)) return 'יום השואה';
  }
  if (hm === 'אייר') {
    // Yom HaAtzmaut is 5 Iyar, moved to Thursday when it falls on Fri/Sat and to Tuesday when it falls on Monday
    if ((hd === 5 && wd === 3) || (hd === 4 && wd === 4) || (hd === 3 && wd === 4) || (hd === 6 && wd === 2)) return 'יום העצמאות';
    if ((hd === 4 && wd === 2) || (hd === 3 && wd === 3) || (hd === 2 && wd === 3) || (hd === 5 && wd === 1)) return 'יום הזיכרון';
    if (hd === 18) return 'ל״ג בעומר';
  }
  if (hm === 'סיוון') {
    if (hd === 5) return 'ערב שבועות';
    if (hd === 6) return 'שבועות';
  }
  if (hm === 'אב' && ((hd === 9 && wd !== 6) || (hd === 10 && wd === 0))) return 'תשעה באב';
  if (hm === 'אלול' && hd === 29) return 'ערב ראש השנה';
  return '';
}

export interface DayCell { day: number; weekday: number; heb: string; holiday: string }
/** weeks of the month, Sunday first; null = a cell outside the month */
export function monthWeeks(y: number, m: number): (DayCell | null)[][] {
  const n = daysInMonth(y, m);
  const lead = weekdayOf(y, m, 1);
  const cells: (DayCell | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= n; d++) {
    const wd = weekdayOf(y, m, d);
    const h = hebDate(y, m, d);
    cells.push({ day: d, weekday: wd, heb: hebLabel(h), holiday: holidayOf(h, wd) });
  }
  while (cells.length % 7) cells.push(null);
  const weeks: (DayCell | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export const monthKey = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit' }).format(d);
export const todayKey = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
export function shiftMonth(key: string, by: number): string {
  const [y, m] = key.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`;
}
export const parseMonth = (key: string) => { const [y, m] = key.split('-').map(Number); return { y, m }; };
