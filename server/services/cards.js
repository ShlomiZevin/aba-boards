// כרטיסיות - Michal's (super admin) printable picture cards.
// She writes freely what she needs ("colour cards: red, blue... 10 objects each"); Claude plans the set
// (pages, cards, labels, layout, style); Piko draws every picture (GPT Image, same as סטודיו קסם);
// the app lays the pages out on A4 for printing and laminating.
//
// Firestore:
//   cardSets/{id}   = { adminId, request, kind, title, note, style, perPage, labels, cutLine, pages[], usd, createdAt, updatedAt }
//     kind: 'cards' (one picture a card) | 'whyBecause' (למה-כי: a card in two halves, the result "למה...?" on top
//     and the cause "כי..." below, each half its own picture; card.b holds the כי half, same fields as a card)
//     pages[] = { id, title, accent, cards[] }
//     cards[] = { id, label, highlight, subject, status: wait|working|done|failed, jobId, imageId, force }
//   cardImages/{id} = { adminId, key, data (jpeg data URL, ~50KB), usd, createdAt }   - one picture
//   cardLibrary/{sha1(adminId|key)} = { imageId }                                     - "red ball, toy style" made once
// key = style|subject. A redo makes a new picture and points the library at it; older sets keep theirs.
// Pictures are drawn a few at a time (MAX_INFLIGHT); every GET moves the set forward.

const crypto = require('crypto');
const Anthropic = require('@anthropic-ai/sdk');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('./firebase');
const piko = require('./piko');

const MODEL = 'claude-sonnet-5-5';
const SETS = 'cardSets';
const IMAGES = 'cardImages';
const LIBRARY = 'cardLibrary';
const MAX_INFLIGHT = 8;
const MAX_PAGES = 12;
const MAX_CARDS = 120;
const PER_PAGE = [1, 2, 4, 6, 8, 9, 10, 12];
const PAIR_PER_PAGE = [2, 6, 8]; // למה-כי: square picture cards a page, each situation is two cards (למה + כי) side by side
const IMAGE_SETUP = { model: 'flare', size: 'square', quality: 'low' };

const STYLES = {
  toy: 'glossy 3D toy render, like a smooth plastic children\'s toy, soft studio light, bright saturated colours',
  flat: 'simple flat vector illustration, bold clean shapes, soft thick outlines, cheerful children\'s picture-book style',
  photo: 'realistic photograph, natural soft light, true-to-life',
  line: 'black and white line drawing, thick clean outlines, no shading, no colour fill, for colouring in',
};

class CardsError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

let client = null;
const claude = () => (client ||= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }));

async function ask(prompt, maxTokens = 8000) {
  const res = await claude().messages.create({ model: MODEL, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] });
  const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
  console.log(`[cards] claude ${res.usage?.input_tokens}in/${res.usage?.output_tokens}out`);
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) throw new CardsError(500, 'לא הצלחתי להבין את הבקשה. נסי לכתוב אותה קצת אחרת.');
  try { return JSON.parse(m[0]); } catch { throw new CardsError(500, 'לא הצלחתי להבין את הבקשה. נסי שוב.'); }
}

const PLAN_RULES = `You plan printable picture cards for an ABA therapy centre for young children in Israel.
The therapist (Michal) prints them on A4, laminates them and uses them in therapy: naming, colours, categories,
matching, sequences, verbs, emotions, choices. She writes freely in Hebrew; turn it into the best-fitting set.

A set that worked perfectly for her: 5 pages (red, blue, yellow, green, pink), each with 10 cards in a 2x5 grid,
each card one glossy toy-like object on white with a label like "כדור אדום" where the colour word is in the colour,
and the page titled with the colour. Use that as the model of quality and clarity.

Rules:
- Labels in Hebrew, short (1-3 words), no niqqud, spelled as an Israeli therapist writes. Gender-neutral where possible.
- "highlight": the word inside the label that is the concept being taught (the colour, the category, the verb), or "" if none.
- Each page gets a title (or "" if a title would not help) and an "accent" colour (hex) for the frames: the page's colour
  when the page is about a colour, otherwise a clear friendly colour; keep one accent for a whole set unless pages differ.
- "subject": an English description of exactly ONE picture for the card, concrete and simple, saying the colour when it
  matters ("a red toy car"). People or actions show a generic young child, never a real person.
- Do what she asked: if she gives a number of cards, pages or a layout, keep it exactly.
- "perPage": cards per A4 page, one of 1, 2, 4, 6, 8, 9, 10, 12. 10 is the usual for vocabulary; fewer and bigger for
  very young children, sequences, emotions or when she asks for big cards; 1 for a single big card per page.
- "style": toy (default, like the example) | flat (drawing / illustration) | photo (real photos, "תמונות אמיתיות") |
  line (outline for colouring, "לצביעה").
- "labels": true unless she asks for pictures only.
- At most ${MAX_PAGES} pages and ${MAX_CARDS} cards.
- "kind": "cards" normally. When she asks for למה-כי cards (why-because, cause and effect, סיבה ותוצאה, "כי ולמה"):
  "kind": "whyBecause". Every item is one situation printed as TWO separate cards side by side: the למה card and the
  כי card. "label" is the question about the result, starting with למה and ending with ?, VERY short, 2-4 words
  ("למה דני עצוב?"); "subject" the picture of the result; "because" = {"label": the answer starting with כי, short,
  3-5 words ("כי לא שיתפו אותו"), "subject": the picture of the cause}. The cards are PICTURES ONLY (the words are
  never printed, the therapist asks them aloud), so each picture must tell its half of the story by itself.
  The children are 7-8 years old (second grade) and the situations are SOCIAL, from their real life with other
  children: being left out of a game, taking turns, sharing, losing or winning a game, a friend grabbing a toy, being
  invited to a birthday, a friend who helps, an accidental bump, a broken tower, saying sorry, being teased, a new kid
  in class, a compliment from the teacher, waiting in line, a friend who moved away. Not toddler situations.
  Each subject is a FULL SCENE, never a child alone on an empty background: where it happens (a classroom, the school
  yard, a birthday party, a living room with a friend, a playground), the other children and the objects that tell the
  story, and what is happening, so the child can read the cause from the picture alone. E.g. result: "a 7-year-old boy
  with short brown hair in a blue t-shirt sits alone on a bench in the school yard looking sad, other children playing
  ball together in the background"; cause: "the same boy in the blue t-shirt standing beside three children playing
  ball in the school yard, one of them turning away from him with a hand raised, not letting him join". The two
  pictures show the SAME child (same hair, same clothes, described the same way in both). Keep conflict gentle (a toy
  pulled away, a child turning away, never hitting, blood or wounds). "style" for whyBecause is always "photo"
  (realistic). perPage 2, 6 or 8 = square cards per page, the למה and its כי side by side (6 by default, 3 situations a page);
  highlight ""; ONE page with all the situations, its "title" "" (no titles on these pages).
- "note": one short Hebrew sentence to her about what you made and any choice you made for her (feminine, warm, plain).`;

const PLAN_SHAPE = `Answer ONLY with JSON:
{"kind":"cards","title":"short Hebrew name of the set","note":"...","style":"toy","perPage":10,"labels":true,
 "pages":[{"title":"אדום","accent":"#e53935","cards":[{"label":"כדור אדום","highlight":"אדום","subject":"a red ball"}]}]}
For whyBecause a card is {"label":"למה...?","highlight":"","subject":"...","because":{"label":"כי ...","subject":"..."}}.`;

const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const HEX = /^#[0-9a-f]{6}$/i;

// Claude's plan -> a stored set. Cards keep their id (and picture) when the same subject survives a revision.
function normalise(plan, prev) {
  const kind = plan.kind === 'whyBecause' ? 'whyBecause' : 'cards';
  let style = STYLES[plan.style] ? plan.style : (prev?.style || 'toy');
  if (kind === 'whyBecause' && style !== 'flat' && style !== 'line') style = 'photo'; // a situation is realistic unless she asked for drawings
  const sizes = kind === 'whyBecause' ? PAIR_PER_PAGE : PER_PAGE;
  const perPage = sizes.includes(Number(plan.perPage)) ? Number(plan.perPage) : (kind === 'whyBecause' ? 6 : 10);
  const old = new Map();
  for (const p of prev?.pages || []) for (const c of p.cards) {
    old.set(c.subject.toLowerCase(), c);
    if (c.b) old.set(c.b.subject.toLowerCase(), c.b);
  }
  // one picture slot (a card, or a half of a למה-כי card) keeps its picture when its subject survives
  const slot = (label, highlight, subject) => {
    const was = style === prev?.style ? old.get(subject.toLowerCase()) : null;
    if (was && (was.status === 'done' || was.status === 'working')) return { ...was, label, highlight };
    return { label, highlight, subject, status: 'wait', jobId: null, imageId: null };
  };
  let count = 0;
  const pages = (Array.isArray(plan.pages) ? plan.pages : []).slice(0, MAX_PAGES).map(p => ({
    id: uuidv4().slice(0, 8),
    title: kind === 'whyBecause' ? '' : clean(p.title, 40), // למה-כי pages have no title: the cards get the room
    accent: HEX.test(p.accent || '') ? p.accent : '#7c5cff',
    cards: (Array.isArray(p.cards) ? p.cards : []).filter(c => c && c.subject && (kind !== 'whyBecause' || c.because?.subject)).map(c => {
      const label = clean(c.label, 40);
      const highlight = kind === 'whyBecause' ? '' : (label.includes(clean(c.highlight, 20)) ? clean(c.highlight, 20) : '');
      const main = slot(label, highlight, clean(c.subject, kind === 'whyBecause' ? 420 : 200));
      const id = main.id || uuidv4().slice(0, 8);
      delete main.b;
      if (kind !== 'whyBecause') return { ...main, id };
      const b = slot(clean(c.because.label, 40), '', clean(c.because.subject, 420));
      delete b.id; delete b.b;
      return { ...main, id, b };
    }),
  })).filter(p => p.cards.length);
  for (const p of pages) { p.cards = p.cards.slice(0, Math.max(0, MAX_CARDS - count)); count += p.cards.length; }
  const kept = pages.filter(p => p.cards.length);
  // למה-כי: no titles, so all the situations are one stream (the sheets fill up perPage cards at a time)
  if (kind === 'whyBecause' && kept.length > 1) kept.splice(0, kept.length, { ...kept[0], cards: kept.flatMap(p => p.cards) });
  if (!kept.length) throw new CardsError(400, 'לא הצלחתי להבין אילו כרטיסים ליצור. נסי לפרט קצת יותר.');
  return {
    title: clean(plan.title, 60) || (kind === 'whyBecause' ? 'כרטיסיות למה-כי' : 'כרטיסיות'),
    note: clean(plan.note, 300),
    kind, style, perPage, labels: kind === 'whyBecause' ? false : plan.labels !== false, pages: kept, // למה-כי cards are pictures only
  };
}

const toIso = (v) => (v && typeof v.toDate === 'function' ? v.toDate().toISOString() : v instanceof Date ? v.toISOString() : v || null);

// a למה-כי set from before the square picture cards may say 1 or 4 cards a page: 1 -> 2, 4 -> 6
const perPageOf = (d) => (d.kind === 'whyBecause' && !PAIR_PER_PAGE.includes(d.perPage) ? (d.perPage === 1 ? 2 : 6) : d.perPage);

function serialize(id, d) {
  return {
    id, request: d.request || '', kind: d.kind || 'cards', title: d.title, note: d.note || '', style: d.style, perPage: perPageOf(d),
    labels: d.kind === 'whyBecause' ? false : d.labels !== false, cutLine: d.cutLine !== false, usd: d.usd || 0, createdAt: toIso(d.createdAt), updatedAt: toIso(d.updatedAt),
    pages: d.pages.map(p => ({
      id: p.id, title: d.kind === 'whyBecause' ? '' : p.title, accent: p.accent,
      cards: p.cards.map(c => ({
        id: c.id, label: c.label, highlight: c.highlight, subject: c.subject, status: c.status, imageId: c.imageId || null,
        ...(c.b ? { b: { label: c.b.label, subject: c.b.subject, status: c.b.status, imageId: c.b.imageId || null } } : {}),
      })),
    })),
  };
}

const libKey = (adminId, style, subject) => crypto.createHash('sha1').update(`${adminId}|${style}|${subject.toLowerCase()}`).digest('hex');
const promptFor = (style, subject, scene) => scene
  // a למה-כי half: the whole situation, to the edges, so the cause can be read from the picture
  ? `${subject}. ${STYLES[style]}. A complete everyday scene that fills the whole frame, with its real setting, the people and the objects that tell what is happening, clear and easy to read for a young child, natural expressions, gentle and safe for young children (no blood, no wounds, nothing scary or violent), the child is a generic child (not a real person), no text, no letters, no numbers, no border or frame.`
  : `${subject}. ${STYLES[style]}. One single subject, centred, filling about 70% of the frame with a wide even white margin around it, pure white background, no text, no letters, no numbers, no border or frame.`;
// a scene and a single object with the same words are different pictures
const subjectKey = (d, c) => (d.kind === 'whyBecause' ? `scene:${c.subject}` : c.subject);

// Every picture of a set: a card, or both halves of a למה-כי card.
const slotsOf = (d) => d.pages.flatMap(p => p.cards).flatMap(c => (c.b ? [c, c.b] : [c]));

// Moves a set forward: finished jobs become stored pictures, waiting cards take a picture from the library or
// start a job, at most MAX_INFLIGHT at a time. One run per set at a time (polls from two tabs share it).
const running = new Map();
function advance(id, d) {
  if (running.has(id)) return running.get(id);
  const p = doAdvance(id, d).finally(() => running.delete(id));
  running.set(id, p);
  return p;
}

async function doAdvance(id, d) {
  const db = getDb();
  const cards = slotsOf(d);
  if (cards.every(c => c.status === 'done' || c.status === 'failed')) return d;
  let changed = false;
  let usd = d.usd || 0;

  await Promise.all(cards.filter(c => c.status === 'working' && c.jobId).map(async (c) => {
    try {
      const job = await piko.getJob(c.jobId);
      if (job.status === 'failed') { c.status = 'failed'; changed = true; console.log(`[cards] ${id} ${c.id} failed: ${job.error || ''}`); return; }
      if (job.status !== 'done' || !job.url) return;
      const res = await fetch(job.url);
      if (!res.ok) return;
      const buf = Buffer.from(await res.arrayBuffer());
      const type = res.headers.get('content-type') || 'image/jpeg';
      const imageId = uuidv4();
      const key = `${d.style}|${subjectKey(d, c).toLowerCase()}`;
      await db.collection(IMAGES).doc(imageId).set({ adminId: d.adminId, key, data: `data:${type};base64,${buf.toString('base64')}`, usd: job.usd || 0, createdAt: new Date() });
      await db.collection(LIBRARY).doc(libKey(d.adminId, d.style, subjectKey(d, c))).set({ imageId, updatedAt: new Date() });
      Object.assign(c, { status: 'done', imageId, jobId: null, force: false });
      usd += job.usd || 0;
      changed = true;
    } catch (err) {
      console.error(`[cards] ${id} job ${c.jobId}:`, err.message);
    }
  }));

  // waiting cards: library first (free and instant), then new pictures up to the in-flight limit
  const waiting = cards.filter(c => c.status === 'wait');
  if (waiting.length) {
    const lib = await Promise.all(waiting.map(c => c.force ? null : db.collection(LIBRARY).doc(libKey(d.adminId, d.style, subjectKey(d, c))).get()));
    waiting.forEach((c, i) => {
      const imageId = lib[i]?.exists ? lib[i].data().imageId : null;
      if (imageId) { Object.assign(c, { status: 'done', imageId }); changed = true; }
    });
    let free = MAX_INFLIGHT - cards.filter(c => c.status === 'working').length;
    const toStart = cards.filter(c => c.status === 'wait').slice(0, Math.max(0, free));
    await Promise.all(toStart.map(async (c) => {
      try {
        const [job] = await piko.createImages({ prompt: promptFor(d.style, c.subject, d.kind === 'whyBecause'), ...IMAGE_SETUP, count: 1 });
        Object.assign(c, { status: 'working', jobId: job.id });
        changed = true;
      } catch (err) {
        console.error(`[cards] ${id} start ${c.id || 'half'}:`, err.message);
        if (err.code === 'balance' || err.code === 'auth') { c.status = 'failed'; changed = true; }
      }
    }));
  }

  if (!changed) return d;
  usd = Math.round(usd * 10000) / 10000;
  const next = { ...d, usd, updatedAt: new Date() };
  await db.collection(SETS).doc(id).update({ pages: d.pages, usd, updatedAt: next.updatedAt });
  if (cards.every(c => c.status === 'done' || c.status === 'failed')) console.log(`[cards] ${id} finished, total usd=${usd}`);
  return next;
}

async function getOwned(req, id) {
  const snap = await getDb().collection(SETS).doc(id).get();
  if (!snap.exists || snap.data().adminId !== req.adminId) throw new CardsError(404, 'הסט לא נמצא');
  return snap.data();
}

async function create(req, { request }) {
  const text = clean(request, 3000);
  if (text.length < 3) throw new CardsError(400, 'כתבי מה צריך');
  if (!piko.configured()) throw new CardsError(500, piko.friendly('auth'));
  const plan = await ask(`${PLAN_RULES}\n\nHer request:\n"""${text}"""\n\n${PLAN_SHAPE}`);
  const set = normalise(plan, null);
  const id = uuidv4();
  const now = new Date();
  const doc = { adminId: req.adminId, request: text, ...set, usd: 0, createdAt: now, updatedAt: now };
  await getDb().collection(SETS).doc(id).set(doc);
  console.log(`[cards] ${id} planned: ${set.pages.length} pages, ${set.pages.reduce((n, p) => n + p.cards.length, 0)} cards, ${set.style}`);
  return serialize(id, await advance(id, doc));
}

// A change in her own words ("add purple", "bigger cards", "instead of a bottle, a cup").
async function revise(req, id, { instruction }) {
  const text = clean(instruction, 2000);
  if (text.length < 2) throw new CardsError(400, 'כתבי מה לשנות');
  const d = await getOwned(req, id);
  const current = {
    title: d.title, style: d.style, perPage: d.perPage, labels: d.labels !== false,
    kind: d.kind || 'cards',
    pages: d.pages.map(p => ({ title: p.title, accent: p.accent, cards: p.cards.map(c => ({ label: c.label, highlight: c.highlight, subject: c.subject, ...(c.b ? { because: { label: c.b.label, subject: c.b.subject } } : {}) })) })),
  };
  const plan = await ask(`${PLAN_RULES}

Her original request:
"""${d.request}"""

The set as it is now:
${JSON.stringify(current)}

Now she asks for this change:
"""${text}"""

Return the WHOLE set after the change (same "kind" unless she asks otherwise). Keep everything she did not ask to change exactly as it is (same labels,
same subjects word for word, same order), so the pictures already made are kept.

${PLAN_SHAPE}`);
  const set = normalise(plan, d);
  const next = { ...d, ...set, updatedAt: new Date() };
  await getDb().collection(SETS).doc(id).update({ ...set, updatedAt: next.updatedAt });
  return serialize(id, await advance(id, next));
}

async function get(req, id) {
  const d = await getOwned(req, id);
  return serialize(id, await advance(id, d));
}

async function list(req) {
  const snap = await getDb().collection(SETS).where('adminId', '==', req.adminId).get();
  return snap.docs
    .map(s => ({ id: s.id, d: s.data() }))
    .sort((a, b) => (toIso(b.d.createdAt) || '').localeCompare(toIso(a.d.createdAt) || ''))
    .slice(0, 60)
    .map(({ id, d }) => {
      const cards = d.pages.flatMap(p => p.cards);
      const slots = slotsOf(d);
      const first = cards.find(c => c.imageId);
      return {
        id, kind: d.kind || 'cards', title: d.title, style: d.style, createdAt: toIso(d.createdAt), usd: d.usd || 0,
        pages: d.pages.length, cards: cards.length, done: Math.floor(slots.filter(c => c.status === 'done').length * cards.length / Math.max(1, slots.length)),
        cover: first?.imageId || null, accent: d.pages[0]?.accent || null,
      };
    });
}

// Settings she taps: style, cards per page, labels on/off, a page's title / colour.
async function update(req, id, body) {
  const d = await getOwned(req, id);
  const patch = {};
  if (body.title !== undefined) patch.title = clean(body.title, 60) || d.title;
  const sizes = d.kind === 'whyBecause' ? PAIR_PER_PAGE : PER_PAGE;
  if (body.perPage !== undefined && sizes.includes(Number(body.perPage))) patch.perPage = Number(body.perPage);
  if (body.labels !== undefined) patch.labels = !!body.labels;
  if (body.cutLine !== undefined) patch.cutLine = !!body.cutLine;
  if (body.style !== undefined && STYLES[body.style] && body.style !== d.style) {
    patch.style = body.style;
    const reset = (c) => ({ ...c, status: 'wait', jobId: null, imageId: null, force: false });
    patch.pages = d.pages.map(p => ({ ...p, cards: p.cards.map(c => ({ ...reset(c), ...(c.b ? { b: reset(c.b) } : {}) })) }));
  }
  if (Array.isArray(body.pages)) {
    const base = patch.pages || d.pages;
    patch.pages = base.map(p => {
      const e = body.pages.find(x => x && x.id === p.id);
      if (!e) return p;
      return { ...p, ...(e.title !== undefined ? { title: clean(e.title, 40) } : {}), ...(HEX.test(e.accent || '') ? { accent: e.accent } : {}) };
    });
  }
  const next = { ...d, ...patch, updatedAt: new Date() };
  await getDb().collection(SETS).doc(id).update({ ...patch, updatedAt: next.updatedAt });
  return serialize(id, await advance(id, next));
}

function findCard(d, cardId) {
  for (const p of d.pages) for (const c of p.cards) if (c.id === cardId) return c;
  throw new CardsError(404, 'הכרטיס לא נמצא');
}

// One card: change its words, delete it, or draw its picture again (optionally "as ..." in her words).
async function updateCard(req, id, cardId, body) {
  const d = await getOwned(req, id);
  const card = findCard(d, cardId);
  const c = body.half === 'b' && card.b ? card.b : card; // the כי half of a למה-כי card
  if (body.remove) {
    d.pages = d.pages.map(p => ({ ...p, cards: p.cards.filter(x => x.id !== cardId) })).filter(p => p.cards.length);
    if (!d.pages.length) throw new CardsError(400, 'זה הכרטיס האחרון בסט');
  } else {
    if (body.label !== undefined) c.label = clean(body.label, 40) || c.label;
    if (body.highlight !== undefined) c.highlight = c.label.includes(clean(body.highlight, 20)) ? clean(body.highlight, 20) : '';
    if (body.redo) {
      const hint = clean(body.hint, 300);
      if (hint) {
        const out = await ask(`A printable picture card for young children, label "${c.label}", picture now: "${c.subject}".
The therapist wants the picture changed: """${hint}"""
Answer ONLY with JSON: {"subject":"${card.b ? 'new English description of the full scene (setting, people, objects, what happens), the same child as before' : 'new English description of exactly one picture, concrete and simple'}"}`, 300);
        if (out.subject) c.subject = clean(out.subject, card.b ? 420 : 200);
      }
      Object.assign(c, { status: 'wait', jobId: null, imageId: null, force: true });
    }
  }
  const next = { ...d, updatedAt: new Date() };
  await getDb().collection(SETS).doc(id).update({ pages: d.pages, updatedAt: next.updatedAt });
  return serialize(id, await advance(id, next));
}

async function remove(req, id) {
  await getOwned(req, id);
  await getDb().collection(SETS).doc(id).delete();
}

async function image(req, imageId) {
  const snap = await getDb().collection(IMAGES).doc(String(imageId)).get();
  if (!snap.exists || snap.data().adminId !== req.adminId) throw new CardsError(404, 'התמונה לא נמצאה');
  const m = /^data:([^;]+);base64,(.+)$/.exec(snap.data().data || '');
  if (!m) throw new CardsError(404, 'התמונה לא נמצאה');
  return { type: m[1], buf: Buffer.from(m[2], 'base64') };
}

module.exports = { CardsError, create, revise, get, list, update, updateCard, remove, image, STYLES: Object.keys(STYLES), PER_PAGE };
