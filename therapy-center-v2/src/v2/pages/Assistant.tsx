import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../contexts/AuthContext';
import { assistantApi, type AssistantDays, type AssistantMonth, type AssistantReading } from '../../api/client';
import Icon from '../Icon';
import {
  MONTHS_HE, WEEKDAYS_HE, WEEKDAYS_SHORT, gematria, hebDate, hebMonthRange, monthKey, monthWeeks, parseMonth,
  shiftMonth, todayKey, weekdayOf, holidayOf,
} from '../../utils/hebcal';
import { deliverImages, fontEmbedCss, isHomeScreenApp, shareFiles, snapshot } from './saveImages';
import './assistant.css';

// העוזרת האישית: Michal's month board, the one she keeps on paper (which kids she sees on which day).
// Print it (A4 landscape, like her printed calendar), write on it by hand, photograph it and the board here updates,
// ask the assistant about it in the chat. It is hers only and changes nothing else in the system.

const pad = (n: number) => String(n).padStart(2, '0');
const sameList = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((x, i) => x === b[i]);

function ago(iso: string | null): string {
  if (!iso) return '';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 2) return 'עכשיו';
  if (min < 60) return `לפני ${min} דקות`;
  const h = Math.round(min / 60);
  if (h < 24) return h === 1 ? 'לפני שעה' : h === 2 ? 'לפני שעתיים' : `לפני ${h} שעות`;
  const d = Math.round(h / 24);
  if (d === 1) return 'אתמול';
  if (d < 7) return `לפני ${d} ימים`;
  return new Date(iso).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric' });
}
const BY: Record<string, string> = { photo: 'מצילום הלוח', app: 'כאן באפליקציה', chat: 'בשיחה עם העוזרת' };

// a phone photo -> a JPEG small enough to send, big enough to read handwriting
async function toJpeg(file: File, max = 2000): Promise<string> {
  let src: CanvasImageSource;
  let w: number;
  let h: number;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    src = bmp; w = bmp.width; h = bmp.height;
  } catch {
    const img = new Image();
    img.src = URL.createObjectURL(file);
    await img.decode();
    src = img; w = img.naturalWidth; h = img.naturalHeight;
  }
  const k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

export default function Assistant() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const month = /^\d{4}-\d{2}$/.test(params.get('m') || '') ? params.get('m')! : monthKey();
  const setMonth = (m: string) => setParams(m === monthKey() ? {} : { m }, { replace: true });
  const { y, m } = parseMonth(month);

  const { data, isLoading } = useQuery({
    queryKey: ['assistant-cal', month],
    queryFn: () => assistantApi.get(month),
    enabled: !!user?.isSuperAdmin,
  });
  const board = data?.data;
  const days = board?.days || {};

  const [openDay, setOpenDay] = useState<number | null>(null);
  const [printing, setPrinting] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [flash, setFlash] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  if (user && !user.isSuperAdmin) return <Navigate to="/" replace />;

  async function save(mk: string, next: AssistantDays, source: 'app' | 'photo' = 'app') {
    const res = await assistantApi.save(mk, next, source);
    if (res.success && res.data) qc.setQueryData(['assistant-cal', mk], res);
    return res;
  }

  const filled = Object.keys(days).length;
  const isCurrent = month === monthKey();

  return (
    <div className="as">
      <header className="as-head">
        <h1 className="nb-h1">העוזרת <mark className="hl-lilac">האישית</mark></h1>
        <p className="nb-muted">הלוח החודשי שלך, תמיד בטלפון. מדפיסים, כותבים ביד כרגיל, מצלמים, והעוזרת מכירה אותו.</p>
      </header>

      <div className="as-actions">
        <button type="button" className="as-act tone-yellow" onClick={() => setPrinting(true)}>
          <span className="as-act-ic"><Icon name="print" /></span>
          <b>הדפסת הלוח</b>
          <small>דף A4 לרוחב, כמו הלוח שלך</small>
        </button>
        <button type="button" className="as-act tone-sky" onClick={() => fileRef.current?.click()}>
          <span className="as-act-ic"><Icon name="camera" /></span>
          <b>צילום הלוח</b>
          <small>כתבת ביד? צלמי ואעדכן כאן</small>
        </button>
        <Link className="as-act tone-lilac" to="/chat?mode=assistant">
          <span className="as-act-ic"><Icon name="chat" /></span>
          <b>לשאול את העוזרת</b>
          <small>בכתב או בקול: מה יש לי, מה להזיז</small>
        </Link>
      </div>
      <input
        ref={fileRef} type="file" accept="image/*" hidden
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setPhoto(f); }}
      />

      {flash && <p className="as-flash" role="status"><Icon name="check" size={18} /> {flash}</p>}

      <section className="nb-card as-board" aria-label="הלוח החודשי">
        <div className="as-monthbar">
          <button type="button" className="as-nav" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="החודש הקודם">›</button>
          <div className="as-month">
            <h2>{MONTHS_HE[m - 1]} <span>{y}</span></h2>
            <small>{hebMonthRange(y, m)}</small>
          </div>
          <button type="button" className="as-nav" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="החודש הבא">‹</button>
        </div>
        <div className="as-sub">
          <p className="as-status">
            {isLoading ? 'טוען…'
              : board?.updatedAt ? <>עודכן {ago(board.updatedAt)} {BY[board.updatedBy || ''] || ''} · {filled} ימים בלוח</>
              : 'הלוח של החודש הזה עוד ריק. צלמי את הלוח שכתבת, או לחצי על יום כדי להוסיף.'}
          </p>
          {!isCurrent && <button type="button" className="nb-btn-ghost sm" onClick={() => setMonth(monthKey())}>לחודש הנוכחי</button>}
        </div>
        <MonthGrid month={month} days={days} onDay={setOpenDay} />
      </section>

      {openDay != null && (
        <DaySheet
          month={month} day={openDay} days={days}
          onClose={() => setOpenDay(null)}
          onSave={async list => {
            const res = await save(month, { ...days, [openDay]: list });
            if (res.success) setOpenDay(null);
            return res.success ? '' : res.error || 'לא נשמר. אפשר לנסות שוב.';
          }}
        />
      )}
      {printing && <PrintSheet month={month} days={days} onClose={() => setPrinting(false)} />}
      {photo && (
        <PhotoSheet
          file={photo} month={month} board={board}
          onClose={() => setPhoto(null)}
          onSave={async (mk, next) => {
            const res = await save(mk, next, 'photo');
            if (res.success) {
              setPhoto(null);
              setMonth(mk);
              setFlash(`הלוח של ${MONTHS_HE[parseMonth(mk).m - 1]} עודכן מהתמונה`);
              setTimeout(() => setFlash(''), 6000);
            }
            return res.success ? '' : res.error || 'לא נשמר. אפשר לנסות שוב.';
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the month on screen (tap a day to edit it)
function MonthGrid({ month, days, onDay }: { month: string; days: AssistantDays; onDay: (d: number) => void }) {
  const { y, m } = parseMonth(month);
  const weeks = useMemo(() => monthWeeks(y, m), [y, m]);
  const today = todayKey();
  return (
    <div className="as-grid">
      <div className="as-wd" aria-hidden="true">
        {WEEKDAYS_HE.map((w, i) => <div key={w}><span className="l">{w}</span><span className="s">{WEEKDAYS_SHORT[i]}</span></div>)}
      </div>
      {weeks.map((w, i) => (
        <div className="as-week" key={i}>
          {w.map((c, j) => {
            if (!c) return <div key={j} className="as-cell is-out" aria-hidden="true" />;
            const list = days[c.day] || [];
            const isToday = `${month}-${pad(c.day)}` === today;
            return (
              <button
                key={j} type="button" onClick={() => onDay(c.day)}
                className={`as-cell${c.weekday === 6 ? ' is-sat' : ''}${isToday ? ' is-today' : ''}${list.length ? ' has' : ''}`}
                aria-label={`יום ${WEEKDAYS_HE[c.weekday]} ${c.day} ב${MONTHS_HE[m - 1]}${list.length ? `: ${list.join(', ')}` : ', ריק'}`}
              >
                <span className="as-top"><span className="as-num">{c.day}</span><span className="as-heb">{c.heb}</span></span>
                {c.holiday && <span className="as-hol">{c.holiday}</span>}
                <span className="as-entries">{list.map((e, k) => <span key={k}>{e}</span>)}</span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- a bottom sheet
function Sheet({ title, sub, onClose, children, wide }: { title: string; sub?: React.ReactNode; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="nb-sheet-wrap" onClick={onClose}>
      <div className={`nb-sheet as-sheet${wide ? ' is-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <div className="nb-sheet-grip" />
        <div className="as-sheet-head">
          <div>
            <h2 className="nb-sheet-title">{title}</h2>
            {sub && <p className="as-sheet-sub">{sub}</p>}
          </div>
          <button type="button" className="as-x" onClick={onClose} aria-label="סגירה"><Icon name="close" size={20} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- one day
function DaySheet({ month, day, days, onClose, onSave }: {
  month: string; day: number; days: AssistantDays; onClose: () => void; onSave: (list: string[]) => Promise<string>;
}) {
  const { y, m } = parseMonth(month);
  const wd = weekdayOf(y, m, day);
  const h = hebDate(y, m, day);
  const holiday = holidayOf(h, wd);
  const start = days[day] || [];
  const [list, setList] = useState<string[]>(start);
  const [add, setAdd] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // names she already uses this month, the most frequent first
  const suggestions = useMemo(() => {
    const count = new Map<string, number>();
    Object.values(days).flat().forEach(e => count.set(e, (count.get(e) || 0) + 1));
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([e]) => e).filter(e => !list.includes(e)).slice(0, 12);
  }, [days, list]);

  const clean = list.map(s => s.trim()).filter(Boolean);
  const changed = !sameList(clean, start);
  const push = (t: string) => { const v = t.trim(); if (v) setList(l => [...l, v]); setAdd(''); };

  async function go() {
    setBusy(true); setError('');
    const err = await onSave(clean);
    setBusy(false);
    if (err) setError(err);
  }

  return (
    <Sheet
      title={`יום ${WEEKDAYS_HE[wd]}, ${day} ב${MONTHS_HE[m - 1]}`}
      sub={<>{h.day ? `${gematria(h.day)} ${h.month}` : ''}{holiday ? ` · ${holiday}` : ''}</>}
      onClose={onClose}
    >
      <div className="as-day">
        {list.length === 0 && <p className="nb-muted as-empty">אין עדיין כלום ביום הזה.</p>}
        {list.map((e, i) => (
          <div className="as-line" key={i}>
            <input
              className="as-input" value={e} maxLength={60} aria-label={`שורה ${i + 1}`}
              onChange={ev => setList(l => l.map((x, k) => (k === i ? ev.target.value : x)))}
            />
            <button type="button" className="as-del" onClick={() => setList(l => l.filter((_, k) => k !== i))} aria-label={`מחיקת ${e}`}>
              <Icon name="trash" size={18} />
            </button>
          </div>
        ))}
        <div className="as-line">
          <input
            className="as-input is-new" value={add} maxLength={60} placeholder="להוסיף שם או הערה"
            onChange={ev => setAdd(ev.target.value)}
            onKeyDown={ev => { if (ev.key === 'Enter') push(add); }}
          />
          <button type="button" className="nb-btn-ghost sm" onClick={() => push(add)} disabled={!add.trim()}><Icon name="plus" size={16} /> הוספה</button>
        </div>
        {suggestions.length > 0 && (
          <div className="as-sugg">
            <span className="nb-muted">מהחודש:</span>
            {suggestions.map(s => <button key={s} type="button" className="as-chip" onClick={() => push(s)}>{s}</button>)}
          </div>
        )}
        {error && <p className="as-err">{error}</p>}
        <div className="as-foot">
          <button type="button" className="nb-btn" onClick={go} disabled={!changed || busy}>{busy ? 'שומרת…' : 'שמירה'}</button>
          <button type="button" className="nb-btn-ghost" onClick={onClose}>ביטול</button>
        </div>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- the paper month (print + picture)
function PaperMonth({ month, days, blank }: { month: string; days: AssistantDays; blank?: boolean }) {
  const { y, m } = parseMonth(month);
  const weeks = monthWeeks(y, m);
  return (
    <div className="as-paper">
      <div className="as-p-in">
        <header className="as-p-head">
          <h1><b>{MONTHS_HE[m - 1]}</b> <span>{y}</span></h1>
          <small>{hebMonthRange(y, m)}</small>
        </header>
        <div className="as-p-wd">{WEEKDAYS_HE.map(w => <div key={w}>{w}</div>)}</div>
        <div className="as-p-grid" style={{ gridTemplateRows: `repeat(${weeks.length}, 1fr)` }}>
          {weeks.flat().map((c, i) => (c ? (
            <div key={i} className="as-p-cell">
              <div className="as-p-top"><b>{c.day}</b><small>{c.heb}</small></div>
              {c.holiday && <em>{c.holiday}</em>}
              {!blank && (() => { const list = days[c.day] || []; const two = list.length >= (weeks.length > 5 ? 3 : 4); return <ul className={`${two ? 'is-two' : ''}${list.length > 6 ? ' is-many' : ''}`}>{list.map((e, k) => <li key={k}>{e}</li>)}</ul>; })()}
            </div>
          ) : <div key={i} className="as-p-cell is-out" />))}
        </div>
      </div>
    </div>
  );
}

function PrintSheet({ month, days, onClose }: { month: string; days: AssistantDays; onClose: () => void }) {
  const { y, m } = parseMonth(month);
  const hasEntries = Object.keys(days).length > 0;
  const [blank, setBlank] = useState(!hasEntries);
  const [busy, setBusy] = useState<'' | 'image'>('');
  const [ready, setReady] = useState<File[] | null>(null);
  const [msg, setMsg] = useState('');
  const exportRef = useRef<HTMLDivElement>(null);
  const homeApp = isHomeScreenApp();
  const cleanup = useRef<() => void>(() => {});
  useEffect(() => () => cleanup.current(), []);

  async function print() {
    if (homeApp) return saveImage(); // the iPhone home-screen app has no print dialog: the share sheet has "Print"
    // landscape only while the board prints (the cards' own print setting is portrait)
    const style = document.createElement('style');
    style.textContent = '@page { size: A4 landscape; margin: 0; }';
    document.head.appendChild(style);
    document.body.classList.add('as-printing');
    const done = () => { document.body.classList.remove('as-printing'); style.remove(); window.removeEventListener('afterprint', done); };
    cleanup.current = done;
    window.addEventListener('afterprint', done);
    await document.fonts.ready;
    window.print();
  }

  async function saveImage() {
    const node = exportRef.current?.querySelector<HTMLElement>('.as-paper');
    if (!node) return;
    setBusy('image'); setMsg(''); setReady(null);
    try {
      await document.fonts.ready;
      const css = await fontEmbedCss(['Heebo']);
      const blob = await snapshot(node, { width: 1754, height: 1240, fontEmbedCSS: css });
      const file = new File([blob], `לוח ${MONTHS_HE[m - 1]} ${y}.png`, { type: 'image/png' });
      const r = await deliverImages([file]);
      if (r === 'needTap') setReady([file]);
      else if (r === 'downloaded') setMsg('התמונה ירדה למחשב.');
    } catch {
      setMsg('לא הצלחתי ליצור תמונה. אפשר לנסות שוב.');
    }
    setBusy('');
  }

  return (
    <Sheet title="הדפסת הלוח" sub={`${MONTHS_HE[m - 1]} ${y} · דף A4 לרוחב`} onClose={onClose} wide>
      <div className="as-print">
        <div className="as-preview"><PaperMonth month={month} days={days} blank={blank} /></div>
        <div className="as-seg" role="group" aria-label="מה להדפיס">
          <button type="button" className={!blank ? 'is-on' : ''} aria-pressed={!blank} onClick={() => setBlank(false)} disabled={!hasEntries}>עם מה שכבר בלוח</button>
          <button type="button" className={blank ? 'is-on' : ''} aria-pressed={blank} onClick={() => setBlank(true)}>דף ריק לכתיבה</button>
        </div>
        {homeApp && <p className="nb-muted as-hint">באפליקציה מהמסך הבית אין הדפסה ישירה: הלוח נפתח כתמונה בתפריט השיתוף, ושם יש "הדפסה".</p>}
        <div className="as-foot">
          <button type="button" className="nb-btn" onClick={print} disabled={!!busy}><Icon name="print" size={18} /> הדפסה</button>
          {!homeApp && <button type="button" className="nb-btn-ghost" onClick={saveImage} disabled={!!busy}><Icon name="image" size={18} /> {busy ? 'מכינה…' : 'שמירה כתמונה'}</button>}
        </div>
        {ready && <button type="button" className="nb-btn block" onClick={() => shareFiles(ready).then(() => setReady(null))}>פתיחת תפריט השיתוף</button>}
        {msg && <p className="nb-muted as-hint">{msg}</p>}
      </div>
      {createPortal(<div className="as-print-root"><PaperMonth month={month} days={days} blank={blank} /></div>, document.body)}
      {createPortal(<div className="as-export" ref={exportRef} aria-hidden="true"><PaperMonth month={month} days={days} blank={blank} /></div>, document.body)}
    </Sheet>
  );
}

// ---------------------------------------------------------------- photo of the paper board -> review -> save
interface Row { day: number; before: string[]; after: string[] }

function PhotoSheet({ file, month, board, onClose, onSave }: {
  file: File; month: string; board?: AssistantMonth; onClose: () => void; onSave: (month: string, days: AssistantDays) => Promise<string>;
}) {
  const [preview, setPreview] = useState('');
  const [reading, setReading] = useState<AssistantReading | null>(null);
  const [base, setBase] = useState<AssistantDays>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const img = await toJpeg(file);
        if (!live) return;
        setPreview(img);
        const res = await assistantApi.read(img, month);
        if (!live) return;
        if (!res.success || !res.data) { setError(res.error || 'לא הצלחתי לקרוא את הלוח. אפשר לנסות שוב.'); return; }
        const r = res.data;
        let cur = board?.days || {};
        if (r.month !== month) cur = (await assistantApi.get(r.month)).data?.days || {};
        if (!live) return;
        setBase(cur);
        setReading(r);
      } catch {
        if (live) setError('לא הצלחתי לפתוח את התמונה. אפשר לנסות תמונה אחרת.');
      }
    })();
    return () => { live = false; };
  }, [file, month, board]);

  const rows: Row[] = useMemo(() => {
    if (!reading) return [];
    const keys = new Set([...Object.keys(base), ...Object.keys(reading.days)]);
    return [...keys].map(Number).sort((a, b) => a - b).map(d => ({ day: d, before: base[d] || [], after: reading.days[d] || [] }));
  }, [reading, base]);
  const changes = rows.filter(r => !sameList(r.before, r.after));
  const shown = showAll ? rows : changes;
  const { y, m } = parseMonth(reading?.month || month);
  const isUnsure = (d: number, t: string) => !!reading?.unsure.some(u => u.day === d && u.text === t);

  async function go() {
    if (!reading) return;
    setBusy(true); setError('');
    const err = await onSave(reading.month, reading.days);
    setBusy(false);
    if (err) setError(err);
  }

  const title = reading ? `מה ראיתי בתמונה` : 'קוראת את הלוח…';
  return (
    <Sheet title={title} sub={reading ? `${MONTHS_HE[m - 1]} ${y}${reading.month !== month ? ' · חודש אחר ממה שפתוח' : ''}` : undefined} onClose={onClose} wide>
      <div className="as-photo">
        {preview && <img className="as-thumb" src={preview} alt="הלוח שצילמת" />}
        {!reading && !error && (
          <p className="as-wait"><span className="as-spin" aria-hidden="true" /> קוראת את כתב היד, יום אחרי יום. זה לוקח כחצי דקה.</p>
        )}
        {error && <p className="as-err">{error}</p>}
        {reading && (
          <>
            {reading.note && <p className="as-note"><Icon name="sparkle" size={18} /> {reading.note}</p>}
            {Object.keys(reading.days).length === 0 ? (
              <p className="as-err">לא מצאתי כתב יד בתמונה. כדאי לצלם את הדף ישר, מלמעלה ובאור טוב.</p>
            ) : changes.length === 0 ? (
              <p className="as-same"><Icon name="check" size={18} /> הלוח כבר מעודכן, לא מצאתי שינויים.</p>
            ) : (
              <p className="as-count">{changes.length === 1 ? 'יום אחד השתנה' : `${changes.length} ימים השתנו`} מתוך {Object.keys(reading.days).length} ימים כתובים</p>
            )}
            {shown.length > 0 && (
              <ul className="as-rows">
                {shown.map(r => {
                  const wd = weekdayOf(y, m, r.day);
                  const removed = r.before.filter(e => !r.after.includes(e));
                  return (
                    <li key={r.day} className={sameList(r.before, r.after) ? 'is-same' : ''}>
                      <span className="as-rday">{WEEKDAYS_HE[wd]} <b>{r.day}.{m}</b></span>
                      <span className="as-rchips">
                        {r.after.map(e => (
                          <span key={`a${e}`} className={`as-rc${r.before.includes(e) ? '' : ' is-add'}${isUnsure(r.day, e) ? ' is-unsure' : ''}`}>
                            {!r.before.includes(e) && '+ '}{e}{isUnsure(r.day, e) && ' ?'}
                          </span>
                        ))}
                        {removed.map(e => <span key={`r${e}`} className="as-rc is-del">{e}</span>)}
                        {r.after.length === 0 && removed.length === 0 && <span className="nb-muted">ריק</span>}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            {rows.length > changes.length && changes.length > 0 && (
              <button type="button" className="as-link" onClick={() => setShowAll(v => !v)}>{showAll ? 'רק מה שהשתנה' : 'להציג את כל הימים'}</button>
            )}
            {reading.unsure.length > 0 && <p className="nb-muted as-hint">מילה עם ? היא מילה שלא הייתי בטוחה בה. אחרי העדכון אפשר לתקן בלחיצה על היום.</p>}
            <div className="as-foot">
              {changes.length > 0 && <button type="button" className="nb-btn" onClick={go} disabled={busy}>{busy ? 'מעדכנת…' : 'לעדכן את הלוח'}</button>}
              <button type="button" className="nb-btn-ghost" onClick={onClose}>{changes.length > 0 ? 'ביטול' : 'סגירה'}</button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}
