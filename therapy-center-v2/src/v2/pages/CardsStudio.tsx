import { useEffect, useMemo, useRef, useState } from 'react';
import { toBlob } from 'html-to-image';
import { createPortal } from 'react-dom';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../contexts/AuthContext';
import { cardsApi, type CardHalf, type CardItem, type CardPage, type CardSet, type CardStyle } from '../../api/client';
import Icon from '../Icon';
import { Recorder } from './Studio';
import StudioSwitch from './StudioSwitch';
import { deliverImages, fontEmbedCss, isHomeScreenApp, safeName, shareFiles } from './saveImages';
import './studio.css';
import './cards.css';

// כרטיסיות: Michal writes (or says) what cards she needs, Claude plans the set, Piko draws the pictures,
// and the pages come out on A4 ready to print and laminate. Changes are asked for in words too.

const STYLES: { id: CardStyle; label: string; hint: string }[] = [
  { id: 'toy', label: 'צעצוע', hint: 'מבריק, כמו צעצוע' },
  { id: 'flat', label: 'איור', hint: 'ציור פשוט וברור' },
  { id: 'photo', label: 'צילום', hint: 'כמו תמונה אמיתית' },
  { id: 'line', label: 'לצביעה', hint: 'קווים בשחור לבן' },
];
const PER_PAGE = [1, 2, 4, 6, 8, 9, 10, 12];
const PAIR_PER_PAGE = [1, 2, 4, 6];
const GRID: Record<number, [number, number]> = { 1: [1, 1], 2: [1, 2], 4: [2, 2], 6: [2, 3], 8: [2, 4], 9: [3, 3], 10: [2, 5], 12: [3, 4] };
const EXAMPLES = [
  'כרטיסי צבעים: אדום, כחול, צהוב, ירוק, ורוד. 10 חפצים לכל צבע',
  'רגשות: שמח, עצוב, כועס, מפחד, מופתע. כרטיסים גדולים',
  'רצף מקלחת ב־6 שלבים, עם מספרים',
  'פעלים: אוכל, שותה, ישן, רץ, קופץ, צובע, רוחץ ידיים, מתלבש',
  'חיות בחווה, 12 כרטיסים בלי מילים',
  'למה-כי: 8 כרטיסיות על רגשות ומה גורם להם',
];

// ---- pictures: fetched once with the auth header, kept as object URLs for the whole visit
const imageCache = new Map<string, Promise<string>>();
function imageUrl(imageId: string) {
  let p = imageCache.get(imageId);
  if (!p) {
    p = cardsApi.image(imageId).then(b => URL.createObjectURL(b));
    p.catch(() => imageCache.delete(imageId));
    imageCache.set(imageId, p);
  }
  return p;
}
function useImage(imageId: string | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setUrl(null);
    if (imageId) imageUrl(imageId).then(u => { if (live) setUrl(u); }).catch(() => {});
    return () => { live = false; };
  }, [imageId]);
  return url;
}

// A light frame colour (yellow) still needs readable text: darken it for words only.
function textColor(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (lum < 0.62) return hex;
  const k = 0.62;
  return `rgb(${Math.round(r * k)}, ${Math.round(g * k)}, ${Math.round(b * k * 0.8)})`;
}

const isFinal = (c: CardItem | CardHalf) => c.status === 'done' || c.status === 'failed';
const allCards = (s?: CardSet | null) => (s?.pages || []).flatMap(p => p.cards);
// every picture: a card, or both halves of a למה-כי card
const allSlots = (s?: CardSet | null): (CardItem | CardHalf)[] => allCards(s).flatMap(c => (c.b ? [c, c.b] : [c]));

export default function CardsStudio() {
  const { user } = useAuth();
  const { setId } = useParams();
  if (user && !user.isSuperAdmin) return <Navigate to="/" replace />;
  return setId ? <SetView id={setId} /> : <Home />;
}

// ---------------------------------------------------------------- home: write a request + my sets
function Home() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { data } = useQuery({ queryKey: ['card-sets'], queryFn: () => cardsApi.list() });
  const sets = data?.data || [];

  async function go() {
    if (text.trim().length < 3 || busy) return;
    setBusy(true); setError('');
    const res = await cardsApi.create(text.trim());
    setBusy(false);
    if (!res.success || !res.data) { setError(res.error || 'משהו השתבש. נסי שוב.'); return; }
    qc.setQueryData(['card-set', res.data.id], res);
    qc.invalidateQueries({ queryKey: ['card-sets'] });
    nav(`/studio/cards/${res.data.id}`);
  }

  return (
    <div className="cs">
      <header className="st-head">
        <h1 className="nb-h1">סטודיו <mark className="hl-pink">קסם</mark></h1>
      </header>
      <StudioSwitch on="cards" />
      <header className="st-head">
        <h2 className="cs-h2">כרטיסיות <mark className="hl-yellow">להדפסה</mark></h2>
        <p className="nb-muted">כתבי או ספרי במילים שלך אילו כרטיסים צריך. אני אתכנן, אצייר ואסדר לדפי A4.</p>
      </header>

      <section className="nb-card cs-new">
        <textarea
          className="cs-text" rows={4} value={text} disabled={busy}
          onChange={e => setText(e.target.value)}
          placeholder="למשל: כרטיסי צבעים, אדום כחול וצהוב, 10 חפצים לכל צבע"
        />
        <div className="cs-new-row">
          <Recorder mode="images" disabled={busy} onText={t => setText(v => (v.trim() ? v.trim() + ' ' : '') + t)} />
          <button type="button" className="nb-btn cs-go" disabled={busy || text.trim().length < 3} onClick={go}>
            <Icon name="sparkle" size={20} /> {busy ? 'מתכננת…' : 'צרי כרטיסיות'}
          </button>
        </div>
        {busy && <p className="cs-wait"><Icon name="sparkle" size={18} /> חושבת על הכרטיסים, הדפים והסגנון. זה לוקח כחצי דקה.</p>}
        {error && <p className="cs-err">{error}</p>}
        {!busy && !text && (
          <div className="st-ideas">
            <span className="st-label">רעיונות:</span>
            {EXAMPLES.map(t => <button key={t} type="button" className="st-idea" onClick={() => setText(t)}>{t}</button>)}
          </div>
        )}
      </section>

      {sets.length > 0 && (
        <section className="cs-mine">
          <h2 className="cs-h2">הכרטיסיות שלי</h2>
          <ul className="cs-sets">
            {sets.map(s => (
              <li key={s.id}>
                <Link to={`/studio/cards/${s.id}`} className="nb-card cs-set" style={{ ['--accent' as string]: s.accent || '#6B4FD8' }}>
                  <Cover imageId={s.cover} />
                  <span className="cs-set-body">
                    <b>{s.title}</b>
                    <small>{s.kind === 'whyBecause' ? 'למה-כי · ' : ''}{s.cards} כרטיסים · {s.pages} {s.pages === 1 ? 'דף' : 'דפים'}{s.done < s.cards ? ` · מציירת ${s.done}/${s.cards}` : ''}</small>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Cover({ imageId }: { imageId: string | null }) {
  const url = useImage(imageId);
  return <span className="cs-cover">{url ? <img src={url} alt="" /> : <Icon name="image" size={26} />}</span>;
}

// ---------------------------------------------------------------- one set: settings, change in words, pages, print
function SetView({ id }: { id: string }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['card-set', id],
    queryFn: () => cardsApi.get(id),
    refetchInterval: q => (allSlots(q.state.data?.data).every(isFinal) ? false : 3000),
  });
  const set = data?.data || null;
  const [change, setChange] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [openCard, setOpenCard] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const cards = allCards(set);
  const slots = allSlots(set);
  const done = slots.filter(c => c.status === 'done').length;
  const failed = slots.filter(c => c.status === 'failed').length;
  const drawing = slots.length - done - failed;
  const pair = set?.kind === 'whyBecause';

  async function apply(label: string, call: () => Promise<{ success: boolean; data?: CardSet; error?: string }>) {
    setBusy(label); setError('');
    const res = await call();
    setBusy('');
    if (!res.success || !res.data) { setError(res.error || 'משהו השתבש. נסי שוב.'); return false; }
    qc.setQueryData(['card-set', id], res);
    qc.invalidateQueries({ queryKey: ['card-sets'] });
    return true;
  }

  // Every A4 sheet as a picture (1240x1754, A4 at 150dpi): iPhone's share sheet saves them to Photos or prints them.
  const exportRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState<File[] | null>(null);
  const [saved, setSaved] = useState('');
  async function saveImages() {
    const root = exportRef.current;
    if (!set || !root) return;
    setBusy('images'); setError(''); setSaved(''); setReady(null);
    try {
      // wait until every finished picture is on the off-screen sheets
      const want = slots.filter(c => c.status === 'done' && c.imageId).length;
      for (let t = 0; t < 60 && root.querySelectorAll('img').length < want; t++) await new Promise(r => setTimeout(r, 250));
      await Promise.all([...root.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
      await document.fonts.ready;
      const fontCss = await fontEmbedCss(['Heebo', 'Secular One']);
      const sheets = [...root.querySelectorAll<HTMLElement>('.cs-sheet')];
      const files: File[] = [];
      for (let i = 0; i < sheets.length; i++) {
        const blob = await toBlob(sheets[i], { width: 1240, height: 1754, pixelRatio: 1, cacheBust: false, backgroundColor: '#ffffff', fontEmbedCSS: fontCss });
        if (!blob) throw new Error('no image');
        files.push(new File([blob], `${safeName(set.title)}${sheets.length > 1 ? ` ${i + 1}` : ''}.png`, { type: 'image/png' }));
      }
      const how = await deliverImages(files);
      if (how === 'needTap') setReady(files);
      if (how === 'downloaded') setSaved(files.length > 1 ? `${files.length} תמונות נשמרו בהורדות.` : 'התמונה נשמרה בהורדות.');
    } catch {
      setError('לא הצלחתי לשמור לתמונות. נסי שוב.');
    }
    setBusy('');
  }

  async function print() {
    if (isHomeScreenApp()) return saveImages(); // the iPhone app has no print dialog: the share sheet has "Print"
    setBusy('print');
    // every picture loaded before the print dialog opens
    await Promise.all(slots.filter(c => c.imageId).map(c => imageUrl(c.imageId!).catch(() => null)));
    await new Promise(r => setTimeout(r, 300));
    setBusy('');
    window.print();
  }

  if (isLoading) return <div className="empty-state"><p>טוען…</p></div>;
  if (!set) return <div className="empty-state"><p>הסט לא נמצא.</p><Link to="/studio/cards">לכל הכרטיסיות</Link></div>;

  const card = openCard ? cards.find(c => c.id === openCard) || null : null;
  const page = card ? set.pages.find(p => p.cards.some(c => c.id === card.id))! : null;

  return (
    <div className="cs">
      <div className="cs-top">
        <Link to="/studio/cards" className="cs-back"><Icon name="back" size={18} /> כל הכרטיסיות</Link>
        <h1 className="nb-h1 cs-title">{set.title}</h1>
        {set.note && <p className="cs-note"><Icon name="sparkle" size={18} /> {set.note}</p>}
      </div>

      <div className="cs-actions">
        <button type="button" className="nb-btn cs-print" onClick={saveImages} disabled={busy === 'images' || busy === 'print'}>
          <Icon name="share" size={20} /> {busy === 'images' ? 'מכינה תמונות…' : 'שמירה לתמונות'}
        </button>
        <button type="button" className="nb-btn-ghost" onClick={print} disabled={busy === 'images' || busy === 'print'}>
          <Icon name="download" size={18} /> {busy === 'print' ? 'מכינה…' : 'הדפסה / PDF'}
        </button>
        {ready && (
          <button type="button" className="nb-btn cs-ready" onClick={() => shareFiles(ready).then(() => setReady(null))}>
            <Icon name="share" size={20} /> {ready.length > 1 ? `${ready.length} התמונות מוכנות` : 'התמונה מוכנה'} · לחצי לשמירה
          </button>
        )}
        <span className="cs-status" role="status">
          {saved && !drawing ? saved : drawing > 0 ? <><span className="cs-dot" /> מציירת {done} מתוך {slots.length}…</> : failed ? `${failed} תמונות לא יצאו. לחצי עליהן לנסות שוב.` : `${cards.length} כרטיסים · ${set.pages.length} ${set.pages.length === 1 ? 'דף' : 'דפים'} · מוכן`}
        </span>
      </div>

      <section className="nb-card cs-controls">
        <div className="cs-row">
          <span className="st-label">סגנון</span>
          <div className="cs-chips" role="radiogroup" aria-label="סגנון">
            {STYLES.map(s => (
              <button key={s.id} type="button" role="radio" aria-checked={set.style === s.id} title={s.hint}
                className={`cs-chip ${set.style === s.id ? 'is-on' : ''}`} disabled={!!busy}
                onClick={() => set.style !== s.id && apply('style', () => cardsApi.update(id, { style: s.id }))}>{s.label}</button>
            ))}
          </div>
        </div>
        <div className="cs-row">
          <span className="st-label">בכל דף</span>
          <div className="cs-chips" role="radiogroup" aria-label="כרטיסים בכל דף">
            {(pair ? PAIR_PER_PAGE : PER_PAGE).map(n => (
              <button key={n} type="button" role="radio" aria-checked={set.perPage === n}
                className={`cs-chip num ${set.perPage === n ? 'is-on' : ''}`} disabled={!!busy}
                onClick={() => set.perPage !== n && apply('layout', () => cardsApi.update(id, { perPage: n }))}>{n}</button>
            ))}
          </div>
        </div>
        <label className="cs-row cs-switch">
          <input type="checkbox" checked={set.labels} disabled={!!busy} onChange={e => apply('labels', () => cardsApi.update(id, { labels: e.target.checked }))} />
          <span>{pair ? 'מילים בכל חצי' : 'מילים מתחת לתמונה'}</span>
        </label>
        {pair && (
          <label className="cs-row cs-switch">
            <input type="checkbox" checked={set.cutLine} disabled={!!busy} onChange={e => apply('cut', () => cardsApi.update(id, { cutLine: e.target.checked }))} />
            <span>קו גזירה באמצע (למשחק התאמה)</span>
          </label>
        )}
        <div className="cs-change">
          <textarea className="cs-text" rows={2} value={change} disabled={!!busy} onChange={e => setChange(e.target.value)}
            placeholder="לשנות משהו? למשל: תוסיפי סגול, במקום בקבוק כוס, כרטיסים גדולים יותר" />
          <div className="cs-new-row">
            <Recorder mode="images" disabled={!!busy} onText={t => setChange(v => (v.trim() ? v.trim() + ' ' : '') + t)} />
            <button type="button" className="nb-btn-ghost cs-apply" disabled={!!busy || change.trim().length < 2}
              onClick={async () => { if (await apply('revise', () => cardsApi.revise(id, change.trim()))) setChange(''); }}>
              {busy === 'revise' ? 'משנה…' : 'שנה'}
            </button>
          </div>
        </div>
        {error && <p className="cs-err">{error}</p>}
      </section>

      <div className="cs-preview">
        {set.pages.map(p => <PageSheets key={p.id} page={p} set={set} onCard={setOpenCard} />)}
      </div>

      <div className="cs-foot">
        {confirmDelete ? (
          <span className="cs-confirm">
            למחוק את הסט? <button type="button" className="cs-danger" onClick={async () => { await cardsApi.remove(id); qc.invalidateQueries({ queryKey: ['card-sets'] }); nav('/studio/cards'); }}>כן, למחוק</button>
            <button type="button" className="nb-btn-ghost sm" onClick={() => setConfirmDelete(false)}>ביטול</button>
          </span>
        ) : (
          <button type="button" className="nb-btn-ghost sm" onClick={() => setConfirmDelete(true)}><Icon name="trash" size={16} /> מחיקת הסט</button>
        )}
      </div>

      {card && page && (
        <CardSheet key={card.id} card={card} page={page} set={set} busy={!!busy} onClose={() => setOpenCard(null)}
          onSave={(patch) => apply('card', () => cardsApi.updateCard(id, card.id, patch)).then(ok => { if (ok) setOpenCard(null); })} />
      )}

      {/* full size, off screen: the source of the saved pictures */}
      {createPortal(<div className="cs-export" ref={exportRef} aria-hidden="true">{set.pages.map(p => <PageSheets key={p.id} page={p} set={set} print />)}</div>, document.body)}
      {createPortal(<div className="cs-print-root">{set.pages.map(p => <PageSheets key={p.id} page={p} set={set} print />)}</div>, document.body)}
    </div>
  );
}

// One page of the plan may need several A4 sheets (perPage at a time).
function PageSheets({ page, set, onCard, print }: { page: CardPage; set: CardSet; onCard?: (id: string) => void; print?: boolean }) {
  const chunks = useMemo(() => {
    const out: CardItem[][] = [];
    for (let i = 0; i < page.cards.length; i += set.perPage) out.push(page.cards.slice(i, i + set.perPage));
    return out;
  }, [page.cards, set.perPage]);
  const [cols, rows] = GRID[set.perPage] || [2, 5];
  return (
    <>
      {chunks.map((chunk, i) => (
        <div key={i} className={`cs-sheet n${set.perPage} ${set.kind === 'whyBecause' ? 'is-pair' : ''} ${set.cutLine ? 'has-cut' : ''} ${print ? '' : 'is-screen'}`} style={{ ['--accent' as string]: page.accent, ['--accent-text' as string]: textColor(page.accent), ['--cols' as string]: cols, ['--rows' as string]: rows }}>
          {page.title && <div className="cs-sheet-title"><i />{page.title}</div>}
          <div className="cs-grid">
            {chunk.map(c => <Card key={c.id} card={c} labels={set.labels} onClick={onCard ? () => onCard(c.id) : undefined} />)}
          </div>
        </div>
      ))}
    </>
  );
}

function Label({ card }: { card: CardItem }) {
  const i = card.highlight ? card.label.indexOf(card.highlight) : -1;
  if (i < 0) return <>{card.label}</>;
  return <>{card.label.slice(0, i)}<span className="cs-hl">{card.highlight}</span>{card.label.slice(i + card.highlight.length)}</>;
}

// a picture of one card or one half
function Pic({ slot, alt }: { slot: CardItem | CardHalf; alt: string }) {
  const url = useImage(slot.status === 'done' ? slot.imageId : null);
  return (
    <span className="cs-pic">
      {url ? <img src={url} alt={alt} />
        : slot.status === 'failed' ? <span className="cs-pic-msg">לא יצא · לחצי לנסות שוב</span>
        : <span className="cs-pic-wait" aria-label="מציירת" />}
    </span>
  );
}

// "למה" / "כי" in the accent colour, the rest plain
function PairLabel({ text }: { text: string }) {
  const m = /^(למה|כי)(\s)/.exec(text);
  if (!m) return <>{text}</>;
  return <><span className="cs-hl">{m[1]}</span>{text.slice(m[1].length)}</>;
}

function Card({ card, labels, onClick }: { card: CardItem; labels: boolean; onClick?: () => void }) {
  const url = useImage(!card.b && card.status === 'done' ? card.imageId : null);
  const Tag = onClick ? 'button' : 'div';
  if (card.b) {
    return (
      <Tag type={onClick ? 'button' : undefined} className={`cs-card cs-pair ${labels ? '' : 'no-label'}`} onClick={onClick}>
        <span className="cs-half">
          <Pic slot={card} alt={card.label} />
          {labels && <span className="cs-label"><PairLabel text={card.label} /></span>}
        </span>
        <span className="cs-cut" aria-hidden="true" />
        <span className="cs-half">
          <Pic slot={card.b} alt={card.b.label} />
          {labels && <span className="cs-label"><PairLabel text={card.b.label} /></span>}
        </span>
      </Tag>
    );
  }
  return (
    <Tag type={onClick ? 'button' : undefined} className={`cs-card ${labels ? '' : 'no-label'}`} onClick={onClick}>
      <span className="cs-pic">
        {url ? <img src={url} alt={card.label} />
          : card.status === 'failed' ? <span className="cs-pic-msg">לא יצא · לחצי לנסות שוב</span>
          : <span className="cs-pic-wait" aria-label="מציירת" />}
      </span>
      {labels && <span className="cs-label"><Label card={card} /></span>}
    </Tag>
  );
}

function CardSheet({ card, page, set, busy, onClose, onSave }: {
  card: CardItem; page: CardPage; set: CardSet; busy: boolean; onClose: () => void;
  onSave: (patch: { half?: 'b'; label?: string; highlight?: string; redo?: boolean; hint?: string; remove?: boolean }) => void;
}) {
  if (card.b) return <PairSheet card={card} page={page} set={set} busy={busy} onClose={onClose} onSave={onSave} />;
  return <OneSheet card={card} page={page} set={set} busy={busy} onClose={onClose} onSave={onSave} />;
}

function OneSheet({ card, page, set, busy, onClose, onSave }: {
  card: CardItem; page: CardPage; set: CardSet; busy: boolean; onClose: () => void;
  onSave: (patch: { label?: string; highlight?: string; redo?: boolean; hint?: string; remove?: boolean }) => void;
}) {
  const [label, setLabel] = useState(card.label);
  const [highlight, setHighlight] = useState(card.highlight);
  const [hint, setHint] = useState('');
  const words = label.split(/\s+/).filter(Boolean);
  const dirty = label.trim() !== card.label || highlight !== card.highlight;
  const preview: CardItem = { ...card, label: label.trim() || card.label, highlight: label.includes(highlight) ? highlight : '' };

  return (
    <div className="cs-modal" role="dialog" aria-modal="true" aria-label="עריכת כרטיס" onClick={onClose}>
      <div className="cs-modal-box nb-card" onClick={e => e.stopPropagation()}>
        <button type="button" className="cs-x" onClick={onClose} aria-label="סגירה"><Icon name="close" size={20} /></button>
        <div className="cs-sheet n1 cs-one" style={{ ['--accent' as string]: page.accent, ['--accent-text' as string]: textColor(page.accent), ['--cols' as string]: 1, ['--rows' as string]: 1 }}>
          <div className="cs-grid"><Card card={preview} labels={set.labels} /></div>
        </div>

        <label className="cs-field">
          <span className="st-label">המילים</span>
          <input value={label} onChange={e => setLabel(e.target.value)} maxLength={40} />
        </label>
        {words.length > 1 && (
          <div className="cs-row">
            <span className="st-label">מילה בצבע</span>
            <div className="cs-chips">
              <button type="button" className={`cs-chip ${!highlight ? 'is-on' : ''}`} onClick={() => setHighlight('')}>בלי</button>
              {words.map(w => <button key={w} type="button" className={`cs-chip ${highlight === w ? 'is-on' : ''}`} onClick={() => setHighlight(w)}>{w}</button>)}
            </div>
          </div>
        )}
        {dirty && <button type="button" className="nb-btn block" disabled={busy} onClick={() => onSave({ label: label.trim(), highlight })}>שמירה</button>}

        <div className="cs-redo">
          <span className="st-label">תמונה אחרת</span>
          <input value={hint} onChange={e => setHint(e.target.value)} maxLength={300} placeholder="אפשר להגיד איך, למשל: כוס במקום בקבוק" />
          <button type="button" className="nb-btn-ghost" disabled={busy} onClick={() => onSave({ redo: true, hint: hint.trim() })}>
            <Icon name="refresh" size={18} /> לצייר מחדש
          </button>
        </div>

        <button type="button" className="cs-remove" disabled={busy} onClick={() => onSave({ remove: true })}><Icon name="trash" size={16} /> להוריד את הכרטיס מהסט</button>
      </div>
    </div>
  );
}

// a למה-כי card: the words of each half, and each half's picture again
function PairSheet({ card, page, set, busy, onClose, onSave }: {
  card: CardItem; page: CardPage; set: CardSet; busy: boolean; onClose: () => void;
  onSave: (patch: { half?: 'b'; label?: string; redo?: boolean; hint?: string; remove?: boolean }) => void;
}) {
  const b = card.b!;
  const [why, setWhy] = useState(card.label);
  const [because, setBecause] = useState(b.label);
  const [hint, setHint] = useState('');
  const [half, setHalf] = useState<'a' | 'b'>('a');
  const preview: CardItem = { ...card, label: why.trim() || card.label, b: { ...b, label: because.trim() || b.label } };
  const save = async () => {
    if (why.trim() && why.trim() !== card.label) await onSave({ label: why.trim() });
    if (because.trim() && because.trim() !== b.label) onSave({ half: 'b', label: because.trim() });
  };
  const dirty = why.trim() !== card.label || because.trim() !== b.label;

  return (
    <div className="cs-modal" role="dialog" aria-modal="true" aria-label="עריכת כרטיס למה-כי" onClick={onClose}>
      <div className="cs-modal-box nb-card" onClick={e => e.stopPropagation()}>
        <button type="button" className="cs-x" onClick={onClose} aria-label="סגירה"><Icon name="close" size={20} /></button>
        <div className={`cs-sheet n1 is-pair cs-one ${set.cutLine ? 'has-cut' : ''}`} style={{ ['--accent' as string]: page.accent, ['--accent-text' as string]: textColor(page.accent), ['--cols' as string]: 1, ['--rows' as string]: 1 }}>
          <div className="cs-grid"><Card card={preview} labels={set.labels} /></div>
        </div>

        <label className="cs-field">
          <span className="st-label">למה (התוצאה)</span>
          <input value={why} onChange={e => setWhy(e.target.value)} maxLength={70} />
        </label>
        <label className="cs-field">
          <span className="st-label">כי (הסיבה)</span>
          <input value={because} onChange={e => setBecause(e.target.value)} maxLength={70} />
        </label>
        {dirty && <button type="button" className="nb-btn block" disabled={busy} onClick={save}>שמירה</button>}

        <div className="cs-redo">
          <span className="st-label">תמונה אחרת</span>
          <div className="cs-chips">
            <button type="button" className={`cs-chip ${half === 'a' ? 'is-on' : ''}`} onClick={() => setHalf('a')}>של הלמה</button>
            <button type="button" className={`cs-chip ${half === 'b' ? 'is-on' : ''}`} onClick={() => setHalf('b')}>של הכי</button>
          </div>
          <input value={hint} onChange={e => setHint(e.target.value)} maxLength={300} placeholder="אפשר להגיד איך, למשל: הילד יושב על הרצפה" />
          <button type="button" className="nb-btn-ghost" disabled={busy} onClick={() => onSave({ ...(half === 'b' ? { half: 'b' as const } : {}), redo: true, hint: hint.trim() })}>
            <Icon name="refresh" size={18} /> לצייר מחדש
          </button>
        </div>

        <button type="button" className="cs-remove" disabled={busy} onClick={() => onSave({ remove: true })}><Icon name="trash" size={16} /> להוריד את הכרטיס מהסט</button>
      </div>
    </div>
  );
}
