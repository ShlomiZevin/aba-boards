// מודעות דרושים - Michal's (super admin) "therapist wanted" ads. The template is her Ramat Gan ad (2026-12-29):
// mint page, the photo in the top-right corner, a blue ribbon, a heart sticker, two green boxes.
// The hard part of such a poster is Hebrew typography: an image model writes it beautifully but glitches once
// there is a lot of text. So the work is split:
//   - Claude turns her free words into the ad's fields (headline, place, sticker, boxes, contact...);
//   - Piko (GPT Image) makes ONLY the picture: a realistic photo of a child by default, no text at all;
//   - the app lays every word out over a fixed design with real Hebrew fonts, so text is always right and
//     every word can be fixed with a tap. Saved as a picture (WhatsApp) or printed, on the client.
// No real child's photo goes into an ad: the child is always made by the image model.
//
// Firestore:
//   studioAds/{id} = { adminId, request, layout, palette, fields{}, imagePrompt, image{status,jobId,imageId}, note, usd, createdAt, updatedAt }
//   adImages/{id}  = { adminId, data (jpeg data URL), usd, createdAt }

const Anthropic = require('@anthropic-ai/sdk');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('./firebase');
const piko = require('./piko');

const MODEL = 'claude-sonnet-5-5';
const ADS = 'studioAds';
const IMAGES = 'adImages';
const LAYOUTS = ['poster', 'story', 'square'];
const PALETTES = ['meadow', 'rose', 'sky', 'mint', 'sun', 'teal', 'lavender', 'coral', 'navy', 'gold', 'berry'];
const IMAGE_SETUP = { model: 'flare', size: 'portrait', quality: 'medium' };
// The look (art style + place) is hers to change in words; the rules after it always hold.
const DEFAULT_LOOK = 'A bright, natural, realistic photograph, soft daylight, a cosy light playroom with white walls and soft '
  + 'pastel toys, the background softly blurred (shallow depth of field), warm and clean like a good stock photo';
const PICTURE_RULES = 'The children smile naturally and look happy and loved. Portrait framing, the children a little to the right '
  + 'of centre, from the chest up, some room above their heads, a plain light background on the left. Plain clothes without '
  + 'prints. Absolutely no text, letters, numbers, logos or signs anywhere in the picture.';
// Emoji every phone and computer draws (newer ones show as an empty box on some screens).
const ICONS = ['📅','🗓️','🕒','⏰','🌱','🌳','👥','🤝','🏠','🧩','📖','📚','✏️','📝','✋','💪','🎨','🎵','🎲','⚽','🧸','🍎',
  '🍽️','🛁','👕','🦷','🗣️','💬','❤️','💗','⭐','🌟','✨','🎯','🧠','😊','🙌','👍','🌈','🎈','🏫','🚌','🎓','⚖️','🔁','💼','📍','☀️','🌙'];
const ICON_FIX = { '🪥': '🛁', '🧑‍🏫': '🎓', '👩‍🏫': '🎓', '🫶': '❤️', '🪀': '🎲', '🧘': '😊', '🧘‍♀️': '😊' };
const icon = (v) => { const t = clean(v, 8); const f = ICON_FIX[t] || t; return ICONS.includes(f) ? f : '⭐'; };
const HEX = /^#[0-9a-fA-F]{6}$/;
function normaliseColors(c) {
  if (!c || typeof c !== 'object') return null;
  const out = {};
  for (const k of ['accent', 'band', 'bg']) if (HEX.test(String(c[k] || ''))) out[k] = String(c[k]).toUpperCase();
  return out.accent ? out : null;
}

class AdsError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

let client = null;
const claude = () => (client ||= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }));

async function ask(prompt, maxTokens = 3000) {
  const res = await claude().messages.create({ model: MODEL, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] });
  const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
  console.log(`[ads] claude ${res.usage?.input_tokens}in/${res.usage?.output_tokens}out`);
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) throw new AdsError(500, 'לא הצלחתי להבין את הבקשה. נסי לכתוב אותה קצת אחרת.');
  try { return JSON.parse(m[0]); } catch { throw new AdsError(500, 'לא הצלחתי להבין את הבקשה. נסי שוב.'); }
}

// Her template ad (Ramat Gan, 2026-12-29), as fields: the model of tone, length and structure.
const EXAMPLE = {
  kicker: 'דרושה', role: 'תרפיסטית', sub: 'לתוכנית ביתית', place: 'ברמת גן',
  tagline: 'לילד מתוק בן 8, על הרצף האוטיסטי ברמת גן', sticker: 'לילד מתוק בן 8 עולה לכיתה ב׳',
  intro: 'לילד מתוק בן 8, על הרצף האוטיסטי, דרושה תרפיסטית רגישה, אחראית ונעימה, שרוצה להיות חלק מתהליך משמעותי וארוך טווח.',
  homeLine: 'התוכנית מתקיימת בבית המשפחה ברמת גן, בליווי והדרכה של מנתחת התנהגות.',
  band: 'אנחנו מחפשים מישהי עם לב, סבלנות ורצון ללמוד ולצמוח איתנו בדרך.',
  scopeTitle: 'היקף המשרה',
  scope: [{ icon: '📅', title: 'פעמיים בשבוע', text: '' }, { icon: '☀️', title: 'בשעות אחר הצהריים', text: '' },
    { icon: '👥', title: 'אחת לשבועיים', text: 'מתקיימת הדרכת צוות מקצועית עם מנתחת התנהגות.' }],
  worksTitle: 'העבודה כוללת', worksLead: 'קידום מיומנויות בתחומי החיים השונים:',
  works: [{ icon: '🧩', label: 'משחק' }, { icon: '📖', label: 'למידה' }, { icon: '🤝', label: 'מיומנויות חברתיות ותקשורתיות' }, { icon: '✋', label: 'מוטוריקה, עצמאות ומיומנויות יום־יום' }],
  suits: 'מתאים למישהי עם לב גדול, סבלנות, רצון ללמוד ויכולת להתחייב לתהליך משמעותי.', suitsHighlight: 'לב גדול',
  contactLabel: 'לפרטים נוספים:', contactName: 'מיכל', phone: '054-2801162',
};

const RULES = `You write "therapist wanted" ads (מודעות דרושים) for Michal, a behaviour analyst (מנתחת התנהגות) in Israel who runs
ABA home programmes for young children. She writes the details freely; you turn them into the fields of her fixed ad design.
An ad she loved, as fields (match its warmth, its plain Israeli Hebrew and its LENGTHS - the design has room for about that much):
${JSON.stringify(EXAMPLE)}

Rules:
- Hebrew, no niqqud, warm and professional, feminine address (she looks for a woman therapist unless she says otherwise).
- Use only what she said plus gentle, generic wording like the example. Never invent facts: no salary, no hours, no
  requirements, no age or place she did not give. If something is missing just leave it out.
- "kicker" is the big hand-written word ("דרושה" / "דרוש/ה" / "דרושות"), "role" the job ("תרפיסטית", "מטפלת", "סייעת").
- "place": with the word ב ("בנווה גן, פתח תקווה"). "sticker": the child in a few loving words ("לילדה מתוקה בת 4").
- "scope": 1-3 items (icon = one emoji, title = short, text = optional one line). "works": 3-5 items (emoji + 1-3 words).
  Icons ONLY from this list: ${ICONS.join(' ')}
- "suitsHighlight": 1-3 words that appear exactly inside "suits".
- "contactName" / "phone": what she gave; else the contact from her previous ad (given below); else "".
- "tagline" is the ribbon under the title: the child and the place in one line, like the example.
- "imagePrompt": English, ONE sentence describing only the children in the picture, true to the ad: how many, age, girl/boy,
  what they hold, e.g. "A sweet smiling 4-year-old girl with light brown hair in pigtails, holding a wooden rainbow toy".
  Never a real person.
- "look": English, the picture's style and place. By default exactly: "${DEFAULT_LOOK}". Change it only when she
  asks (an illustration, watercolour, a garden, a park...).
- "palette": meadow (her template: mint page, blue and green - the default) | rose (pinks and purple) | sky (blues) | mint (greens) | sun (warm orange) | teal (turquoise)
  | lavender (purple) | coral (coral / peach) | navy (dark blue with gold) | gold (gold and black) | berry (raspberry / magenta). meadow by default.
- "colors": null, unless she asks for colours none of the palettes give (her logo's colours, a specific shade, "יותר כהה"):
  then {"accent":"#hex" (titles, highlights), "band":"#hex" (the strong band, dark enough for white text), "bg":"#hex"
  (the page, very light)}. Picking a palette sets "colors" back to null.
- "note": one short Hebrew sentence to Michal (feminine) about what you did, e.g. what was missing and left out.`;

const SHAPE = `Answer ONLY with JSON: {"fields":{...same keys as the example...},"imagePrompt":"...","look":"...","palette":"meadow","colors":null,"note":"..."}`;

const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

function normaliseFields(f, prev = {}) {
  f = f || {};
  const pick = (k, n) => (f[k] !== undefined ? clean(f[k], n) : clean(prev[k], n));
  const list = (arr, max, map) => (Array.isArray(arr) ? arr : []).slice(0, max).map(map).filter(Boolean);
  const out = {
    kicker: pick('kicker', 20) || 'דרושה', role: pick('role', 30), sub: pick('sub', 40), place: pick('place', 50),
    tagline: pick('tagline', 70), sticker: pick('sticker', 40), intro: pick('intro', 320), homeLine: pick('homeLine', 160),
    band: pick('band', 130), scopeTitle: pick('scopeTitle', 30) || 'היקף המשרה',
    scope: list(f.scope ?? prev.scope, 3, s => (s && s.title ? { icon: icon(s.icon), title: clean(s.title, 40), text: clean(s.text, 90) } : null)),
    worksTitle: pick('worksTitle', 30) || 'העבודה כוללת', worksLead: pick('worksLead', 60),
    works: list(f.works ?? prev.works, 6, w => (w && w.label ? { icon: icon(w.icon), label: clean(w.label, 44) } : null)),
    suits: pick('suits', 170), suitsHighlight: pick('suitsHighlight', 30),
    contactLabel: pick('contactLabel', 30) || 'לפרטים נוספים:', contactName: pick('contactName', 30), phone: pick('phone', 20),
  };
  if (out.suitsHighlight && !out.suits.includes(out.suitsHighlight)) out.suitsHighlight = '';
  return out;
}

const toIso = (v) => (v && typeof v.toDate === 'function' ? v.toDate().toISOString() : v instanceof Date ? v.toISOString() : v || null);

function serialize(id, d) {
  return {
    id, request: d.request || '', layout: d.layout, palette: d.palette, colors: d.colors || null, fields: d.fields, note: d.note || '',
    image: { status: d.image?.status || 'wait', imageId: d.image?.imageId || null },
    usd: d.usd || 0, createdAt: toIso(d.createdAt), updatedAt: toIso(d.updatedAt),
  };
}

// The picture: start a job when needed, store it when done. Runs inside the request (Cloud Run).
async function advance(id, d) {
  const img = d.image || { status: 'wait' };
  if (img.status === 'done' || img.status === 'failed') return d;
  const db = getDb();
  let next = null;
  try {
    if (img.status === 'wait') {
      const [job] = await piko.createImages({ prompt: `${d.imagePrompt}. ${d.look || DEFAULT_LOOK}. ${PICTURE_RULES}`, ...IMAGE_SETUP, count: 1 });
      next = { status: 'working', jobId: job.id, imageId: img.imageId || null };
    } else if (img.status === 'working' && img.jobId) {
      const job = await piko.getJob(img.jobId);
      if (job.status === 'failed') {
        console.log(`[ads] ${id} picture failed: ${job.error || ''}`);
        next = { status: 'failed', jobId: null, imageId: img.imageId || null };
      } else if (job.status === 'done' && job.url) {
        const res = await fetch(job.url);
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          const imageId = uuidv4();
          await db.collection(IMAGES).doc(imageId).set({ adminId: d.adminId, data: `data:${res.headers.get('content-type') || 'image/jpeg'};base64,${buf.toString('base64')}`, usd: job.usd || 0, createdAt: new Date() });
          next = { status: 'done', jobId: null, imageId };
          d = { ...d, usd: Math.round(((d.usd || 0) + (job.usd || 0)) * 10000) / 10000 };
        }
      }
    }
  } catch (err) {
    console.error(`[ads] ${id} picture:`, err.message);
    if (err.code === 'balance' || err.code === 'auth') next = { status: 'failed', jobId: null, imageId: img.imageId || null };
  }
  if (!next) return d;
  const out = { ...d, image: next, updatedAt: new Date() };
  await db.collection(ADS).doc(id).update({ image: next, usd: out.usd || 0, updatedAt: out.updatedAt });
  return out;
}

async function getOwned(req, id) {
  const snap = await getDb().collection(ADS).doc(String(id)).get();
  if (!snap.exists || snap.data().adminId !== req.adminId) throw new AdsError(404, 'המודעה לא נמצאה');
  return snap.data();
}

async function lastContact(adminId) {
  const snap = await getDb().collection(ADS).where('adminId', '==', adminId).get();
  const last = snap.docs.map(s => s.data()).filter(d => d.fields?.phone)
    .sort((a, b) => (toIso(b.createdAt) || '').localeCompare(toIso(a.createdAt) || ''))[0];
  return last ? { contactName: last.fields.contactName, phone: last.fields.phone } : null;
}

async function create(req, { request }) {
  const text = clean(request, 2500);
  if (text.length < 5) throw new AdsError(400, 'כתבי את פרטי המשרה');
  if (!piko.configured()) throw new AdsError(500, piko.friendly('auth'));
  const contact = await lastContact(req.adminId);
  const out = await ask(`${RULES}\n\nContact from her previous ad: ${contact ? JSON.stringify(contact) : 'none'}\n\nHer request:\n"""${text}"""\n\n${SHAPE}`);
  const id = uuidv4();
  const now = new Date();
  const doc = {
    adminId: req.adminId, request: text, layout: 'poster',
    palette: PALETTES.includes(out.palette) ? out.palette : 'meadow',
    colors: normaliseColors(out.colors), look: clean(out.look, 400) || DEFAULT_LOOK,
    fields: normaliseFields(out.fields), imagePrompt: clean(out.imagePrompt, 400) || 'A sweet smiling young child',
    note: clean(out.note, 300), image: { status: 'wait' }, usd: 0, createdAt: now, updatedAt: now,
  };
  await getDb().collection(ADS).doc(id).set(doc);
  console.log(`[ads] ${id} created`);
  return serialize(id, await advance(id, doc));
}

// A change in words: "three times a week", "another picture", "more blue". Returns the whole ad.
async function revise(req, id, { instruction }) {
  const text = clean(instruction, 1500);
  if (text.length < 2) throw new AdsError(400, 'כתבי מה לשנות');
  const d = await getOwned(req, id);
  const out = await ask(`${RULES}

The ad as it is now:
${JSON.stringify({ fields: d.fields, imagePrompt: d.imagePrompt, look: d.look || DEFAULT_LOOK, palette: d.palette, colors: d.colors || null })}

She asks for this change:
"""${text}"""

Return the WHOLE ad after the change. Keep everything she did not ask to change exactly as it is, word for word.
Colours: a palette name when one fits, else "colors". The picture: change "imagePrompt" (the children) and / or "look"
(style, place) to what she asked, and set "newPicture": true whenever the picture should change - another picture,
different children, another style or place, "יותר ריאליסטי", "בגינה". Text or colour changes alone keep the picture.
"note": one short Hebrew sentence (feminine) on what you changed.
Answer ONLY with JSON: {"fields":{...},"imagePrompt":"...","look":"...","palette":"meadow","colors":null,"newPicture":false,"note":"..."}`);
  const patch = {
    fields: normaliseFields(out.fields, d.fields),
    palette: PALETTES.includes(out.palette) ? out.palette : d.palette,
    colors: out.colors === undefined ? (d.colors || null) : normaliseColors(out.colors),
    note: clean(out.note, 300), updatedAt: new Date(),
  };
  if (out.newPicture === true) {
    patch.imagePrompt = clean(out.imagePrompt, 400) || d.imagePrompt;
    patch.look = clean(out.look, 400) || d.look || DEFAULT_LOOK;
    patch.image = { status: 'wait', imageId: d.image?.imageId || null };
  }
  const next = { ...d, ...patch };
  await getDb().collection(ADS).doc(id).update(patch);
  return serialize(id, await advance(id, next));
}

// Taps: layout, colours, one field typed by hand, a new picture.
async function update(req, id, body) {
  const d = await getOwned(req, id);
  const patch = { updatedAt: new Date() };
  if (LAYOUTS.includes(body.layout)) patch.layout = body.layout;
  if (PALETTES.includes(body.palette)) { patch.palette = body.palette; patch.colors = null; }
  if (body.fields && typeof body.fields === 'object') patch.fields = normaliseFields({ ...d.fields, ...body.fields }, d.fields);
  if (body.newPicture) patch.image = { status: 'wait', imageId: d.image?.imageId || null };
  const next = { ...d, ...patch };
  await getDb().collection(ADS).doc(id).update(patch);
  return serialize(id, await advance(id, next));
}

async function get(req, id) {
  return serialize(id, await advance(id, await getOwned(req, id)));
}

async function list(req) {
  const snap = await getDb().collection(ADS).where('adminId', '==', req.adminId).get();
  return snap.docs.map(s => ({ id: s.id, d: s.data() }))
    .sort((a, b) => (toIso(b.d.createdAt) || '').localeCompare(toIso(a.d.createdAt) || ''))
    .slice(0, 60)
    .map(({ id, d }) => ({
      id, title: [d.fields?.kicker, d.fields?.role].filter(Boolean).join(' '), place: d.fields?.place || '',
      sticker: d.fields?.sticker || '', palette: d.palette, cover: d.image?.imageId || null, createdAt: toIso(d.createdAt),
    }));
}

// A copy to start the next ad from: same design and contact, she changes the details.
async function duplicate(req, id) {
  const d = await getOwned(req, id);
  const nid = uuidv4();
  const now = new Date();
  const doc = { ...d, note: '', usd: 0, createdAt: now, updatedAt: now };
  await getDb().collection(ADS).doc(nid).set(doc);
  return serialize(nid, doc);
}

async function remove(req, id) {
  await getOwned(req, id);
  await getDb().collection(ADS).doc(String(id)).delete();
}

async function image(req, imageId) {
  const snap = await getDb().collection(IMAGES).doc(String(imageId)).get();
  if (!snap.exists || snap.data().adminId !== req.adminId) throw new AdsError(404, 'התמונה לא נמצאה');
  const m = /^data:([^;]+);base64,(.+)$/.exec(snap.data().data || '');
  if (!m) throw new AdsError(404, 'התמונה לא נמצאה');
  return { type: m[1], buf: Buffer.from(m[2], 'base64') };
}

module.exports = { AdsError, create, revise, update, get, list, duplicate, remove, image, LAYOUTS, PALETTES };
