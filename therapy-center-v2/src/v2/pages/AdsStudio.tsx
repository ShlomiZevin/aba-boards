import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../contexts/AuthContext';
import { adsApi, type Ad, type AdFields, type AdLayout, type AdPalette } from '../../api/client';
import Icon from '../Icon';
import { Recorder } from './Studio';
import StudioSwitch from './StudioSwitch';
import { deliverImages, fontEmbedCss, isHomeScreenApp, safeName, shareFiles, snapshot } from './saveImages';
import './studio.css';
import './cards.css';
import './ads.css';

// מודעות דרושים: Michal writes the job's details freely, Claude fills the ad's fields, Piko paints the children,
// and the app sets every word over a fixed design with real Hebrew fonts (no glitched letters, every word editable).

const LAYOUTS: { id: AdLayout; label: string; hint: string }[] = [
  { id: 'poster', label: 'מודעה', hint: 'לוואטסאפ ולהדפסה' },
  { id: 'story', label: 'סטורי', hint: 'אינסטגרם / סטטוס' },
  { id: 'square', label: 'ריבוע', hint: 'פוסט קצר' },
];
const PALETTES: { id: AdPalette; label: string; dot: string }[] = [
  { id: 'meadow', label: 'מנטה וכחול', dot: 'linear-gradient(135deg, #5DAA6C 50%, #2E7CC6 50%)' },
  { id: 'rose', label: 'ורוד', dot: '#E0607E' },
  { id: 'sky', label: 'כחול', dot: '#2F8FCB' },
  { id: 'mint', label: 'ירוק', dot: '#3FA36B' },
  { id: 'sun', label: 'כתום', dot: '#E8892B' },
  { id: 'teal', label: 'טורקיז', dot: '#1F9C93' },
  { id: 'lavender', label: 'סגול', dot: '#8A63D2' },
  { id: 'coral', label: 'אלמוג', dot: '#EA6A51' },
  { id: 'berry', label: 'פטל', dot: '#C2367A' },
  { id: 'navy', label: 'כחול כהה', dot: 'linear-gradient(135deg, #1F3263 55%, #E2A93B 55%)' },
  { id: 'gold', label: 'זהב ושחור', dot: 'linear-gradient(135deg, #2B2520 55%, #B8862B 55%)' },
];
const EXPORT_W = 1080;
const SIZE: Record<AdLayout, [number, number]> = { poster: [EXPORT_W, Math.round(EXPORT_W * 297 / 210)], story: [EXPORT_W, 1920], square: [EXPORT_W, EXPORT_W] };
const EXAMPLE = 'ילדה בת 4, פעמיים-שלוש בשבוע, שעות אחר הצהריים, מחפשים מישהי לטווח ארוך. תוכנית ביתית בנווה גן, פתח תקווה';

// ---- the painted picture: fetched once with the auth header, kept as an object URL
const imageCache = new Map<string, Promise<string>>();
function useImage(imageId: string | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setUrl(null);
    if (!imageId) return;
    let p = imageCache.get(imageId);
    if (!p) {
      p = adsApi.image(imageId).then(b => URL.createObjectURL(b));
      p.catch(() => imageCache.delete(imageId));
      imageCache.set(imageId, p);
    }
    p.then(u => { if (live) setUrl(u); }).catch(() => {});
    return () => { live = false; };
  }, [imageId]);
  return url;
}

// the faces the ad uses, embedded so the saved picture keeps its fonts
const AD_FONTS = ['Heebo', 'Secular One', 'Playpen Sans Hebrew'];
const adFontCss = () => fontEmbedCss(AD_FONTS);

export default function AdsStudio() {
  const { user } = useAuth();
  const { adId } = useParams();
  if (user && !user.isSuperAdmin) return <Navigate to="/" replace />;
  return adId ? <AdView id={adId} /> : <Home />;
}

// ---------------------------------------------------------------- home: write the details + my ads
function Home() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { data } = useQuery({ queryKey: ['ads'], queryFn: () => adsApi.list() });
  const ads = data?.data || [];

  async function go() {
    if (text.trim().length < 5 || busy) return;
    setBusy(true); setError('');
    const res = await adsApi.create(text.trim());
    setBusy(false);
    if (!res.success || !res.data) { setError(res.error || 'משהו השתבש. נסי שוב.'); return; }
    qc.setQueryData(['ad', res.data.id], res);
    qc.invalidateQueries({ queryKey: ['ads'] });
    nav(`/studio/ads/${res.data.id}`);
  }

  return (
    <div className="cs">
      <header className="st-head">
        <h1 className="nb-h1">סטודיו <mark className="hl-pink">קסם</mark></h1>
      </header>
      <StudioSwitch on="ads" />
      <header className="st-head">
        <h2 className="cs-h2">מודעות <mark className="hl-yellow">דרושים</mark></h2>
        <p className="nb-muted">כתבי או ספרי את פרטי המשרה במילים שלך. אני אכתוב את המודעה, אצייר תמונה ואעצב.</p>
      </header>

      <section className="nb-card cs-new">
        <textarea className="cs-text" rows={4} value={text} disabled={busy} onChange={e => setText(e.target.value)}
          placeholder={`למשל: ${EXAMPLE}`} />
        <div className="cs-new-row">
          <Recorder mode="images" disabled={busy} onText={t => setText(v => (v.trim() ? v.trim() + ' ' : '') + t)} />
          <button type="button" className="nb-btn cs-go" disabled={busy || text.trim().length < 5} onClick={go}>
            <Icon name="sparkle" size={20} /> {busy ? 'כותבת…' : 'צרי מודעה'}
          </button>
        </div>
        {busy && <p className="cs-wait"><Icon name="sparkle" size={18} /> כותבת את המודעה. זה לוקח כחצי דקה, ואחר כך מציירת את התמונה.</p>}
        {error && <p className="cs-err">{error}</p>}
        {!busy && !text && <p className="nb-muted ad-tip">כדאי לכתוב: גיל הילד/ה, איפה, כמה פעמים בשבוע, שעות, ולמי לפנות. מה שלא תכתבי, לא אמציא.</p>}
      </section>

      {ads.length > 0 && (
        <section className="cs-mine">
          <h2 className="cs-h2">המודעות שלי</h2>
          <ul className="cs-sets">
            {ads.map(a => (
              <li key={a.id}>
                <Link to={`/studio/ads/${a.id}`} className="nb-card cs-set" style={{ ['--accent' as string]: (PALETTES.find(p => p.id === a.palette)?.dot || '#E0607E').replace(/^linear.*?(#\w{6}) 55%\)$/, '$1') }}>
                  <Cover imageId={a.cover} />
                  <span className="cs-set-body">
                    <b>{a.title}</b>
                    <small>{[a.sticker, a.place].filter(Boolean).join(' · ')}</small>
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
  return <span className="cs-cover">{url ? <img src={url} alt="" style={{ objectFit: 'cover' }} /> : <Icon name="image" size={26} />}</span>;
}

// ---------------------------------------------------------------- one ad
type EditKey = keyof AdFields | 'titles' | 'contact';

function AdView({ id }: { id: string }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['ad', id],
    queryFn: () => adsApi.get(id),
    refetchInterval: q => {
      const s = q.state.data?.data?.image.status;
      return s === 'wait' || s === 'working' ? 3000 : false;
    },
  });
  const ad = data?.data || null;
  const [change, setChange] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<EditKey | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saved, setSaved] = useState('');
  const exportRef = useRef<HTMLDivElement>(null);
  const picture = useImage(ad?.image.imageId || null);

  async function apply(label: string, call: () => Promise<{ success: boolean; data?: Ad; error?: string }>) {
    setBusy(label); setError('');
    const res = await call();
    setBusy('');
    if (!res.success || !res.data) { setError(res.error || 'משהו השתבש. נסי שוב.'); return false; }
    qc.setQueryData(['ad', res.data.id], res);
    qc.invalidateQueries({ queryKey: ['ads'] });
    return true;
  }

  // The full-size copy (1080px wide) becomes a PNG: shared straight to WhatsApp on a phone, downloaded elsewhere.
  async function makeBlob(pixelRatio = 1) {
    if (!ad || !exportRef.current) throw new Error('no ad');
    await document.fonts.ready;
    const [w, h] = SIZE[ad.layout];
    const node = exportRef.current.firstElementChild as HTMLElement;
    return snapshot(node, { width: w, height: h, pixelRatio, fontEmbedCSS: await adFontCss(), topSelector: '.ad-sticker, .ad-fade' });
  }

  const [ready, setReady] = useState<File[] | null>(null); // made, waiting for one more tap (iPhone)
  async function saveImage() {
    if (!ad || !exportRef.current) return;
    setBusy('image'); setError(''); setSaved(''); setReady(null);
    try {
      const blob = await makeBlob();
      const name = safeName(`${[ad.fields.kicker, ad.fields.role, ad.fields.place].filter(Boolean).join(' ')}`) + '.png';
      const files = [new File([blob], name, { type: 'image/png' })];
      const how = await deliverImages(files);
      if (how === 'needTap') setReady(files);
      if (how === 'downloaded') setSaved('התמונה נשמרה בהורדות.');
    } catch {
      setError('לא הצלחתי לשמור כתמונה. נסי שוב.');
    }
    setBusy('');
  }

  // Prints the same picture "שמירה כתמונה" makes (fitted to the page), so the print never cuts the bottom off.
  const [printUrl, setPrintUrl] = useState('');
  async function print() {
    if (isHomeScreenApp()) return saveImage(); // the iPhone app has no print dialog: the share sheet has "Print"
    setBusy('print'); setError('');
    try {
      const url = URL.createObjectURL(await makeBlob(2));
      setPrintUrl(old => { if (old) URL.revokeObjectURL(old); return url; });
      const img = new Image();
      img.src = url;
      await img.decode().catch(() => {});
      await new Promise(r => setTimeout(r, 150));
      setBusy('');
      window.print();
    } catch {
      setBusy('');
      setError('לא הצלחתי להכין להדפסה. נסי שוב.');
    }
  }

  if (isLoading) return <div className="empty-state"><p>טוען…</p></div>;
  if (!ad) return <div className="empty-state"><p>המודעה לא נמצאה.</p><Link to="/studio/ads">לכל המודעות</Link></div>;
  const drawing = ad.image.status === 'wait' || ad.image.status === 'working';

  return (
    <div className="cs">
      <div className="cs-top">
        <Link to="/studio/ads" className="cs-back"><Icon name="back" size={18} /> כל המודעות</Link>
        {ad.note && <p className="cs-note"><Icon name="sparkle" size={18} /> {ad.note}</p>}
      </div>

      <div className="cs-actions">
        <button type="button" className="nb-btn cs-print" onClick={saveImage} disabled={!!busy}>
          <Icon name="share" size={20} /> {busy === 'image' ? 'מכינה תמונה…' : 'שמירה כתמונה'}
        </button>
        <button type="button" className="nb-btn-ghost" onClick={print} disabled={!!busy}><Icon name="download" size={18} /> הדפסה / PDF</button>
        {ready && (
          <button type="button" className="nb-btn cs-ready" onClick={() => shareFiles(ready).then(() => setReady(null))}>
            <Icon name="share" size={20} /> התמונה מוכנה · לחצי לשמירה
          </button>
        )}
        <span className="cs-status" role="status">
          {drawing ? <><span className="cs-dot" /> מציירת את התמונה…</> : ad.image.status === 'failed' ? 'התמונה לא יצאה. אפשר לנסות שוב למטה.' : saved || 'לחצי על כל מילה במודעה כדי לתקן אותה.'}
        </span>
      </div>

      <section className="nb-card cs-controls">
        <div className="cs-row">
          <span className="st-label">צורה</span>
          <div className="cs-chips" role="radiogroup" aria-label="צורה">
            {LAYOUTS.map(l => (
              <button key={l.id} type="button" role="radio" aria-checked={ad.layout === l.id} title={l.hint}
                className={`cs-chip ${ad.layout === l.id ? 'is-on' : ''}`} disabled={!!busy}
                onClick={() => ad.layout !== l.id && apply('layout', () => adsApi.update(id, { layout: l.id }))}>{l.label}</button>
            ))}
          </div>
        </div>
        <div className="cs-row">
          <span className="st-label">צבעים</span>
          <div className="cs-chips" role="radiogroup" aria-label="צבעים">
            {PALETTES.map(p => {
              const on = !ad.colors && ad.palette === p.id;
              return (
                <button key={p.id} type="button" role="radio" aria-checked={on}
                  className={`cs-chip ad-pal ${on ? 'is-on' : ''}`} disabled={!!busy}
                  onClick={() => !on && apply('palette', () => adsApi.update(id, { palette: p.id }))}>
                  <i style={{ background: p.dot }} /> {p.label}
                </button>
              );
            })}
            {ad.colors && (
              <span className="cs-chip ad-pal is-on" role="radio" aria-checked="true">
                <i style={{ background: ad.colors.accent }} /> הצבעים שביקשת
              </span>
            )}
          </div>
        </div>
        <div className="cs-row">
          <span className="st-label">תמונה</span>
          <button type="button" className="nb-btn-ghost sm" disabled={!!busy || drawing} onClick={() => apply('picture', () => adsApi.update(id, { newPicture: true }))}>
            <Icon name="refresh" size={16} /> תמונה אחרת
          </button>
        </div>
        <div className="cs-change">
          <textarea className="cs-text" rows={2} value={change} disabled={!!busy} onChange={e => setChange(e.target.value)}
            placeholder="לשנות משהו? למשל: שלוש פעמים בשבוע, להוסיף שכר טוב, ילד במקום ילדה" />
          <div className="cs-new-row">
            <Recorder mode="images" disabled={!!busy} onText={t => setChange(v => (v.trim() ? v.trim() + ' ' : '') + t)} />
            <button type="button" className="nb-btn-ghost cs-apply" disabled={!!busy || change.trim().length < 2}
              onClick={async () => { if (await apply('revise', () => adsApi.revise(id, change.trim()))) setChange(''); }}>
              {busy === 'revise' ? 'משנה…' : 'שנה'}
            </button>
          </div>
        </div>
        {error && <p className="cs-err">{error}</p>}
      </section>

      <div className="ad-preview">
        <AdSheet ad={ad} picture={picture} drawing={drawing} onEdit={setEditing} />
      </div>

      <div className="cs-foot">
        <button type="button" className="nb-btn-ghost sm" disabled={!!busy}
          onClick={async () => {
            setBusy('copy');
            const res = await adsApi.duplicate(id);
            setBusy('');
            if (!res.success || !res.data) { setError(res.error || 'משהו השתבש. נסי שוב.'); return; }
            qc.setQueryData(['ad', res.data.id], res);
            qc.invalidateQueries({ queryKey: ['ads'] });
            nav(`/studio/ads/${res.data.id}`);
            window.scrollTo({ top: 0 });
          }}>
          <Icon name="plus" size={16} /> מודעה חדשה מהמודעה הזאת
        </button>
        {confirmDelete ? (
          <span className="cs-confirm">
            למחוק? <button type="button" className="cs-danger" onClick={async () => { await adsApi.remove(id); qc.invalidateQueries({ queryKey: ['ads'] }); nav('/studio/ads'); }}>כן, למחוק</button>
            <button type="button" className="nb-btn-ghost sm" onClick={() => setConfirmDelete(false)}>ביטול</button>
          </span>
        ) : (
          <button type="button" className="nb-btn-ghost sm" onClick={() => setConfirmDelete(true)}><Icon name="trash" size={16} /> מחיקה</button>
        )}
      </div>

      {editing && (
        <EditSheet key={editing} k={editing} fields={ad.fields} busy={!!busy} onClose={() => setEditing(null)}
          onSave={patch => apply('field', () => adsApi.update(id, { fields: patch })).then(ok => { if (ok) setEditing(null); })} />
      )}

      {/* full size, off screen: the source of the saved picture */}
      {createPortal(<div className="ad-export" ref={exportRef} aria-hidden="true"><AdSheet ad={ad} picture={picture} exportSize={SIZE[ad.layout]} /></div>, document.body)}
      {createPortal(<div className="cs-print-root ad-print-root">{printUrl && <img src={printUrl} alt="" className={`ad-print-img ad-print-${ad.layout}`} />}</div>, document.body)}
    </div>
  );
}

// ---------------------------------------------------------------- the ad itself (screen, export and print share it)
function AdSheet({ ad, picture, drawing, onEdit, exportSize }: {
  ad: Ad; picture: string | null; drawing?: boolean; onEdit?: (k: EditKey) => void; exportSize?: [number, number];
}) {
  const f = ad.fields;
  // a tappable piece of text on screen; plain text in the export / print
  const E = ({ k, className, children, as: Tag = 'div' }: { k: EditKey; className: string; children: React.ReactNode; as?: 'div' | 'span' | 'p' }) =>
    onEdit ? <Tag className={`${className} ad-e`} role="button" tabIndex={0} onClick={() => onEdit(k)} onKeyDown={e => { if (e.key === 'Enter') onEdit(k); }}>{children}</Tag>
      : <Tag className={className}>{children}</Tag>;

  const pic = (
    <div className="ad-pic">
      <div className="ad-pic-frame">
        {picture ? <img src={picture} alt="" /> : <span className={`ad-pic-wait ${drawing ? 'is-busy' : ''}`}>{drawing ? 'מציירת…' : ''}</span>}
      </div>
      {picture && <div className="ad-fade" aria-hidden="true" />}
      {f.sticker && <E k="sticker" className="ad-sticker" as="span"><svg viewBox="0 0 24 22" aria-hidden="true"><path d="M12 20.5s-8.6-5-10.6-10C-.2 6.2 2.4 1.6 6.6 1.6c2.3 0 4 1.3 5.4 3.2 1.4-1.9 3.1-3.2 5.4-3.2 4.2 0 6.8 4.6 5.2 8.9-2 5-10.6 10-10.6 10z" /></svg>{f.sticker}</E>}
    </div>
  );
  const titles = (
    <div className="ad-titles">
      {f.kicker && <E k="kicker" className="ad-kicker">{f.kicker}<svg className="ad-deco" viewBox="0 0 40 40" aria-hidden="true"><path d="M16 34s-9-5.4-11.4-10.8C2.8 19.2 5.3 14.6 9.6 14.6c2.5 0 4.3 1.4 6.4 3.6 2.1-2.2 3.9-3.6 6.4-3.6 4.3 0 6.8 4.6 5 8.6C25 28.6 16 34 16 34z" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" /><path d="M27 9l3-6M32 13l6-3M22 7l-1-6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg></E>}
      {f.role && <E k="role" className="ad-role">{f.role}</E>}
      {(f.sub || f.place) && (
        <E k="titles" className="ad-sub">
          {f.sub && <span>{f.sub}</span>}
          {f.place && <span className="ad-place"><svg className="ad-mini" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.2 5.3 3.1 1.7-1.9 3.2-3.1 5.3-3.1 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z" /></svg>{f.place}<svg className="ad-mini" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.2 5.3 3.1 1.7-1.9 3.2-3.1 5.3-3.1 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z" /></svg></span>}
        </E>
      )}
      {f.tagline && ad.layout !== 'square' && <E k="tagline" className="ad-tagline">{f.tagline}</E>}
    </div>
  );
  const contact = (f.phone || f.contactName) && (
    <E k="contact" className="ad-contact">
      <span className="ad-contact-label">{f.contactLabel}</span>
      <span className="ad-contact-line"><span>{f.contactName}{f.contactName && f.phone ? ' - ' : ''}<span className="ad-phone">{f.phone}</span></span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25c1.1.37 2.3.57 3.6.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg></span>
    </E>
  );
  const suits = f.suits && (
    <E k="suits" className="ad-suits">
      <p><Highlight text={f.suits} word={f.suitsHighlight} /></p>
      <svg className="ad-heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.2 5.3 3.1 1.7-1.9 3.2-3.1 5.3-3.1 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z" /></svg>
    </E>
  );
  const scope = f.scope.length > 0 && (
    <E k="scope" className="ad-box">
      <span className="ad-box-title">{f.scopeTitle}</span>
      <ul className="ad-scope">
        {f.scope.map((s, i) => <li key={i}><span><b>{s.title}</b>{s.text && <small>{s.text}</small>}</span><span className="ad-ico">{s.icon}</span></li>)}
      </ul>
    </E>
  );
  const works = f.works.length > 0 && (
    <E k="works" className="ad-box">
      <span className="ad-box-title">{f.worksTitle}</span>
      {f.worksLead && <span className="ad-works-lead">{f.worksLead}</span>}
      <ul className="ad-works">{f.works.map((w, i) => <li key={i}><span>{w.label}</span><span className="ad-ico sm">{w.icon}</span></li>)}</ul>
    </E>
  );

  // Shrink the type a little until everything fits the page (a long ad never spills or overlaps).
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      let k = 1;
      el.style.setProperty('--k', '1');
      while (el.scrollHeight > el.clientHeight + 1 && k > 0.62) {
        k = Math.round((k - 0.03) * 100) / 100;
        el.style.setProperty('--k', String(k));
      }
    };
    fit();
    document.fonts.ready.then(fit);
    const ro = new ResizeObserver(() => fit());
    ro.observe(el);
    return () => ro.disconnect();
  }, [ad, picture]);

  // her own colours (when no palette fits what she asked) override the palette's
  const c = ad.colors;
  const colorVars: Record<string, string> = c?.accent ? {
    '--accent': c.accent, '--band': c.band || c.accent, '--bg': c.bg || '#FFFCF7',
    '--soft': `color-mix(in srgb, ${c.accent} 13%, white)`, '--line': `color-mix(in srgb, ${c.accent} 32%, white)`,
  } : {};
  const style = { ...colorVars, ...(exportSize ? { width: exportSize[0], height: exportSize[1] } : {}) } as CSSProperties;
  return (
    <div ref={ref} className={`ad-sheet ad-${ad.layout} pal-${ad.palette} ${exportSize ? 'is-export' : 'is-screen'}`} style={style}>
      <div className="ad-in">
      {ad.layout === 'square' ? (
        <>
          <div className="ad-sq-text">
            {titles}
            {f.scope.length > 0 && <E k="scope" className="ad-sq-scope" as="div">{f.scope.map((s, i) => <span key={i}>{s.icon} {s.title}</span>)}</E>}
            {contact}
          </div>
          {pic}
        </>
      ) : (
        <>
          <div className="ad-head">{pic}{titles}</div>
          {f.intro && <E k="intro" className="ad-intro" as="p">{f.intro}</E>}
          {f.homeLine && <E k="homeLine" className="ad-home" as="p"><span>{f.homeLine}</span><span className="ad-ico">🏠</span></E>}
          {f.band && <E k="band" className="ad-band"><span>{f.band}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.2 5.3 3.1 1.7-1.9 3.2-3.1 5.3-3.1 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z" /></svg></E>}
          {(scope || works) && <div className="ad-boxes">{scope}{works}</div>}
          {suits}
          {contact}
        </>
      )}
      </div>
    </div>
  );
}

function Highlight({ text, word }: { text: string; word: string }) {
  const i = word ? text.indexOf(word) : -1;
  if (i < 0) return <>{text}</>;
  return <>{text.slice(0, i)}<mark>{word}</mark>{text.slice(i + word.length)}</>;
}

// ---------------------------------------------------------------- fix any text by hand
const LABELS: Partial<Record<EditKey, string>> = {
  kicker: 'המילה הגדולה', role: 'התפקיד', sticker: 'המדבקה על התמונה', tagline: 'שורת המשפט', intro: 'הפסקה',
  homeLine: 'שורת הבית', band: 'הפס הכהה', suits: 'למי זה מתאים',
};

function EditSheet({ k, fields, busy, onClose, onSave }: {
  k: EditKey; fields: AdFields; busy: boolean; onClose: () => void; onSave: (patch: Partial<AdFields>) => void;
}) {
  const [f, setF] = useState<AdFields>(() => JSON.parse(JSON.stringify(fields)));
  const set = (patch: Partial<AdFields>) => setF(v => ({ ...v, ...patch }));
  const long = k === 'intro' || k === 'homeLine' || k === 'band' || k === 'suits';

  let body: React.ReactNode;
  let patch: () => Partial<AdFields>;
  if (k === 'titles') {
    body = <>
      <Field label="מתחת לתפקיד" value={f.sub} onChange={v => set({ sub: v })} />
      <Field label="המקום" value={f.place} onChange={v => set({ place: v })} />
    </>;
    patch = () => ({ sub: f.sub, place: f.place });
  } else if (k === 'contact') {
    body = <>
      <Field label="שורה" value={f.contactLabel} onChange={v => set({ contactLabel: v })} />
      <Field label="שם" value={f.contactName} onChange={v => set({ contactName: v })} />
      <Field label="טלפון" value={f.phone} onChange={v => set({ phone: v })} ltr />
    </>;
    patch = () => ({ contactLabel: f.contactLabel, contactName: f.contactName, phone: f.phone });
  } else if (k === 'scope') {
    body = <>
      <Field label="כותרת" value={f.scopeTitle} onChange={v => set({ scopeTitle: v })} />
      {f.scope.map((s, i) => (
        <div key={i} className="ad-ed-row">
          <input className="ad-ed-ico" value={s.icon} onChange={e => set({ scope: f.scope.map((x, j) => j === i ? { ...x, icon: e.target.value } : x) })} aria-label="אייקון" />
          <input value={s.title} onChange={e => set({ scope: f.scope.map((x, j) => j === i ? { ...x, title: e.target.value } : x) })} placeholder="כותרת" />
          <button type="button" className="kp-icon-btn" aria-label="הסרה" onClick={() => set({ scope: f.scope.filter((_, j) => j !== i) })}><Icon name="trash" size={16} /></button>
          <input className="ad-ed-wide" value={s.text} onChange={e => set({ scope: f.scope.map((x, j) => j === i ? { ...x, text: e.target.value } : x) })} placeholder="שורה קטנה (לא חובה)" />
        </div>
      ))}
      {f.scope.length < 3 && <button type="button" className="nb-btn-ghost sm" onClick={() => set({ scope: [...f.scope, { icon: '⭐', title: '', text: '' }] })}><Icon name="plus" size={16} /> שורה</button>}
    </>;
    patch = () => ({ scopeTitle: f.scopeTitle, scope: f.scope.filter(s => s.title.trim()) });
  } else if (k === 'works') {
    body = <>
      <Field label="כותרת" value={f.worksTitle} onChange={v => set({ worksTitle: v })} />
      <Field label="שורת פתיחה" value={f.worksLead} onChange={v => set({ worksLead: v })} />
      {f.works.map((w, i) => (
        <div key={i} className="ad-ed-row">
          <input className="ad-ed-ico" value={w.icon} onChange={e => set({ works: f.works.map((x, j) => j === i ? { ...x, icon: e.target.value } : x) })} aria-label="אייקון" />
          <input value={w.label} onChange={e => set({ works: f.works.map((x, j) => j === i ? { ...x, label: e.target.value } : x) })} />
          <button type="button" className="kp-icon-btn" aria-label="הסרה" onClick={() => set({ works: f.works.filter((_, j) => j !== i) })}><Icon name="trash" size={16} /></button>
        </div>
      ))}
      {f.works.length < 6 && <button type="button" className="nb-btn-ghost sm" onClick={() => set({ works: [...f.works, { icon: '⭐', label: '' }] })}><Icon name="plus" size={16} /> שורה</button>}
    </>;
    patch = () => ({ worksTitle: f.worksTitle, worksLead: f.worksLead, works: f.works.filter(w => w.label.trim()) });
  } else if (k === 'suits') {
    const words = f.suits.split(/\s+/).filter(Boolean);
    body = <>
      <Field label={LABELS.suits!} value={f.suits} onChange={v => set({ suits: v })} long />
      <Field label="המילים בצבע (מתוך המשפט)" value={f.suitsHighlight} onChange={v => set({ suitsHighlight: v })} />
      {words.length > 0 && !f.suits.includes(f.suitsHighlight) && <small className="cs-err">המילים בצבע צריכות להופיע במשפט.</small>}
    </>;
    patch = () => ({ suits: f.suits, suitsHighlight: f.suitsHighlight });
  } else {
    const key = k as keyof AdFields;
    body = <Field label={LABELS[k] || 'טקסט'} value={String(f[key] ?? '')} onChange={v => set({ [key]: v } as Partial<AdFields>)} long={long} />;
    patch = () => ({ [key]: f[key] } as Partial<AdFields>);
  }

  return (
    <div className="cs-modal" role="dialog" aria-modal="true" aria-label="תיקון טקסט" onClick={onClose}>
      <div className="cs-modal-box nb-card" onClick={e => e.stopPropagation()}>
        <button type="button" className="cs-x" onClick={onClose} aria-label="סגירה"><Icon name="close" size={20} /></button>
        <h3 className="cs-h2">תיקון</h3>
        {body}
        <button type="button" className="nb-btn block" disabled={busy} onClick={() => onSave(patch())}>{busy ? 'שומרת…' : 'שמירה'}</button>
        <small className="nb-muted">כדי להוריד שורה, מחקי את כל הטקסט שלה.</small>
      </div>
    </div>
  );
}

function Field({ label, value, onChange, long, ltr }: { label: string; value: string; onChange: (v: string) => void; long?: boolean; ltr?: boolean }) {
  return (
    <label className="cs-field">
      <span className="st-label">{label}</span>
      {long
        ? <textarea className="cs-text" rows={3} value={value} onChange={e => onChange(e.target.value)} />
        : <input value={value} onChange={e => onChange(e.target.value)} dir={ltr ? 'ltr' : undefined} />}
    </label>
  );
}
