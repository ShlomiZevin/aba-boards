// סטודיו — Michal's (super admin) picture / video maker for the kids' builds.
// She shares a photo (kids next to what they built from magnets, Lego...) and says or writes a wish.
// Claude looks at the photo, suggests ideas and writes the final prompt; Piko makes the media.
// Settings are fixed here, she never chooses them:
//   pictures → two at once: flare + sunburst, medium quality, story 9:16
//   video    → 6 s, 480p, 9:16, with sound, the photo is the first frame.
//              The one choice she has: 'fast' (faithful faces, the default) or 'mini' (cheap draft).
//   prompts: one short English sentence, like a person types by hand (see writePrompt).
//   transformation videos (the kid turns into a creature / hero): Claude spots them in the wish; known
//              characters are blocked by the models, so they get a few plain words for an original look.
//              'end' (default): first a picture of the final creature in the same place, then the video goes
//              from the photo to it. 'words': the video model gets only the description.
//
// Firestore: studioCreations/{id} = { adminId, mode, wish, prompt, description, thumb, items[], usd, diagnosis, createdAt, updatedAt }
//            studioSources/{id}  = { adminId, image }  the full photo of a video, private (a child's photo: never in
//            git or a public URL). Kept only while the video can still fail; deleted when it is done or removed.
// When a video fails (the model often refuses photos with a known character, a superhero toy, a logo or a printed
// shirt), Claude looks at the photo + the model's error and tells Michal in plain Hebrew why and what to do
// (diagnosis); if the photo is the problem it can offer to clean it (an image edit that swaps those things for
// plain ones) and she makes the video again from the clean photo.
//   items[] = { jobId, kind: 'image'|'video', model, status (queued → working → running → saving → done | failed), progress, url, poster, urlAt, w, h, dur, usd, error }
// Files stay on Piko; a done item's 6-hour url is refreshed from GET /jobs/:id when it gets old.

const Anthropic = require('@anthropic-ai/sdk');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('./firebase');
const piko = require('./piko');

const MODEL = 'claude-sonnet-5-5';
const COLLECTION = 'studioCreations';
const URL_TTL_MS = 5 * 60 * 60 * 1000; // Piko links live 6 h; refresh after 5
const MAX_IMAGE = 12 * 1024 * 1024;
const SOURCES = 'studioSources';
const MAX_SOURCE_CHARS = 950 * 1024; // a Firestore doc holds 1 MB
const DIAGNOSE_DAYS = 14;            // older failures get no analysis
const diagnosing = new Set();

const IMAGE_SETUP = { models: ['flare', 'sunburst'], size: 'story', quality: 'medium' };
const VIDEO_SETUP = { duration: 6, quality: '480p', ratio: '9:16' };
const VIDEO_MODELS = ['fast', 'mini'];
const DEFAULT_VIDEO_MODEL = 'fast';

class StudioError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

let client = null;
const claude = () => (client ||= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }));

function parseImage(dataUrl) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(dataUrl || '');
  if (!m) throw new StudioError(400, 'צריך לצרף תמונה');
  if (m[2].length * 0.75 > MAX_IMAGE) throw new StudioError(413, piko.friendly('image_too_big'));
  return { mediaType: m[1], data: m[2] };
}

function parseJson(text) {
  const m = /\{[\s\S]*\}/.exec(text || '');
  if (!m) throw new Error('no JSON in model reply');
  return JSON.parse(m[0]);
}

async function askClaude(image, instructions, maxTokens = 1500) {
  const { mediaType, data } = parseImage(image);
  const res = await claude().messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: mediaType, data } },
        { type: 'text', text: instructions },
      ],
    }],
  });
  const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
  console.log(`[studio] claude ${res.usage?.input_tokens}in/${res.usage?.output_tokens}out`);
  return parseJson(text);
}

const CONTEXT = `The photo comes from an ABA therapy center for young children. The therapist (Michal) photographs
the kids with things they built themselves (magnet tiles, Lego, blocks, cardboard...) and turns the photo into a short
magical video or picture as a reward for the kids: the build comes alive and does what it is meant to do
(a hot-air balloon flies with the kids in its basket, a ship sails at sea, a rocket launches, a house becomes a real house...).`;

// Look at the photo: what is in it + ideas she can tap.
async function understand(image) {
  const out = await askClaude(image, `${CONTEXT}

Look at the photo and answer ONLY with JSON:
{
  "description": "<one short Hebrew sentence: who is in the photo and what they built, e.g. 'שני ילדים ליד כדור פורח שבנו ממגנטים'>",
  "build": "<English: exactly what the build is, its shape, colours and material>",
  "video": ["<3 short Hebrew wishes for a 6-second video, written as Michal would ask, each under 12 words>"],
  "images": ["<3 short Hebrew wishes for a picture, each under 12 words>"]
}
The first idea of each list is the most natural one: the kids get into / onto the build and it does its job for real.
Keep everything joyful, gentle and safe for small children.`);
  return {
    description: String(out.description || ''),
    build: String(out.build || ''),
    ideas: {
      video: (out.video || []).slice(0, 3).map(String),
      images: (out.images || []).slice(0, 3).map(String),
    },
  };
}

const HEBREW = /[֐-׿]/;

// Prompts are kept SHORT on purpose: one plain sentence, the way a person types it by hand
// ("put the two kids in the car and make them drive"). The photo already shows the faces, clothes
// and the build, so describing them in words only fights the photo and confuses the model.
// One short sentence about the faces is added to every prompt.
const FACES = 'Keep the faces exactly as in the photo.';
const FACES_START = 'Keep the face exactly as in the photo until the change.';

// Turn her wish (Hebrew, maybe spoken) + the photo into what Piko gets:
//   { prompt, transform, endPrompt, note }  (endPrompt only for a transformation video).
// Prompts are always English: the video model reads only English, so a video prompt
// with any Hebrew left in it is never sent (one more try, then an error).
async function composePrompt(image, opts, attempt = 1) {
  const out = await writePrompt(image, opts, attempt > 1);
  if (HEBREW.test(out.prompt + out.endPrompt)) {
    console.warn(`[studio] prompt had Hebrew (attempt ${attempt})`);
    if (attempt < 2) return composePrompt(image, opts, attempt + 1);
    if (opts.mode === 'video') throw new StudioError(500, piko.friendly('prompt'));
  }
  return { ...out, prompt: `${out.prompt} ${out.transform ? FACES_START : FACES}` };
}

async function writePrompt(image, { mode, wish }, strict) {
  const isVideo = mode === 'video';
  const out = await askClaude(image, `${CONTEXT}

Michal's wish: "${wish || ''}"

Write the prompt for ${isVideo ? 'an image-to-video model (the photo is the first frame)' : 'an image model (the photo is the reference)'}.
Write it the way a person types it by hand: ONE short, simple English sentence, under 20 words.
Just say what happens, e.g. "Put the two kids in the car and make them drive away."
"The kids sail away on the ship they built." "The balloon flies up into the sky with the kids in the basket."
- Say "the kids" / "the boy" / "the girl" / "the build". Do NOT describe faces, hair, clothes, colours, the room,
  the camera, the light, timing or sound: the model sees the photo.
- Translate the wish faithfully, add nothing she did not ask for. If the wish is empty, write the most natural one:
  the kids get into / onto what they built and it does its job.
- English only, no Hebrew letter.${strict ? ' Your previous answer had Hebrew: write it in English.' : ''}

Known characters (Pikachu, Spider-Man, Elsa, Disney, Marvel...) are blocked by the models. Never name one; use a
few plain words for an original look-alike in spirit instead (e.g. "a small yellow electric creature",
"a red-and-blue superhero"), and set "note" to one short Hebrew sentence for Michal saying so.
${isVideo ? `
Transformation: if someone TURNS INTO / BECOMES a creature, hero or animal, set "transform": true,
"prompt": "<who> transforms into <what> with a magic flash." and
"endPrompt": one short sentence for an image model that draws the last frame from the photo:
"The same photo, but the <who> is now <what>, standing in the same place." Otherwise "transform": false, "endPrompt": "".` : ''}
Answer ONLY with JSON: { "prompt": "...", ${isVideo ? '"transform": false, "endPrompt": "", ' : ''}"note": "" }`, 400);
  const prompt = String(out.prompt || '').trim();
  if (!prompt) throw new StudioError(500, piko.friendly('prompt'));
  const transform = isVideo && out.transform === true && !!String(out.endPrompt || '').trim();
  return { prompt, transform, endPrompt: transform ? String(out.endPrompt).trim() : '', note: String(out.note || '').trim().slice(0, 300) };
}

// Draws the last frame of a transformation and gives it back as a data URL for the video's `end`.
async function drawEndFrame(image, endPrompt) {
  const [job] = await piko.createImages({ prompt: endPrompt, refs: [image], model: 'flare', size: IMAGE_SETUP.size, quality: 'low', count: 1 });
  const done = await piko.waitForJob(job.id, { timeoutMs: 3 * 60 * 1000 });
  if (done.status !== 'done' || !done.url) throw new StudioError(500, piko.friendly('failed'));
  const res = await fetch(done.url);
  if (!res.ok) throw new StudioError(502, piko.friendly('network'));
  const type = res.headers.get('content-type') || 'image/png';
  return { jobId: job.id, usd: done.usd || 0, dataUrl: `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}` };
}

const toIso = (v) => (v && typeof v.toDate === 'function' ? v.toDate().toISOString() : v || null);

function serialize(id, d) {
  return {
    id, mode: d.mode, wish: d.wish || '', prompt: d.prompt || '', description: d.description || '',
    thumb: d.thumb || null, usd: d.usd || 0, createdAt: toIso(d.createdAt), note: d.note || '', transform: d.transform || null, endPrompt: d.endPrompt || null,
    diagnosis: d.diagnosis ? {
      status: d.diagnosis.status, reason: d.diagnosis.reason || '', tips: d.diagnosis.tips || [], canClean: !!d.diagnosis.canClean,
    } : null,
    items: (d.items || []).map(i => ({
      jobId: i.jobId, kind: i.kind, model: i.model || null, status: i.status,
      url: i.url || null, poster: i.poster || null, w: i.w || null, h: i.h || null, dur: i.dur || null,
      progress: i.progress || 0, usd: i.usd || 0, error: i.error || null,
    })),
  };
}

const isFinal = (s) => s === 'done' || s === 'failed';

async function create(req, { image, thumb, wish, mode, description, videoModel, transform: how }) {
  if (mode !== 'video' && mode !== 'images') throw new StudioError(400, 'mode must be video or images');
  const model = VIDEO_MODELS.includes(videoModel) ? videoModel : DEFAULT_VIDEO_MODEL;
  if (!piko.configured()) throw new StudioError(500, piko.friendly('auth'));
  parseImage(image);
  const cleanWish = String(wish || '').slice(0, 1000).trim();
  const { prompt, transform, endPrompt, note } = await composePrompt(image, { mode, wish: cleanWish });
  const withFrame = transform && how !== 'words';

  let items;
  let frame = null;
  if (mode === 'video') {
    if (withFrame) {
      frame = await drawEndFrame(image, endPrompt);
      console.log(`[studio] end frame ${frame.jobId} usd=${frame.usd}`);
    }
    const job = await piko.createVideo({ prompt, start: image, ...(frame ? { end: frame.dataUrl } : {}), model, ...VIDEO_SETUP });
    items = [{ jobId: job.id, kind: 'video', model: job.params?.model || model, status: job.status || 'queued' }];
  } else {
    const batches = await Promise.all(IMAGE_SETUP.models.map(model =>
      piko.createImages({ prompt, refs: [image], model, size: IMAGE_SETUP.size, quality: IMAGE_SETUP.quality, count: 1 })
        .then(jobs => jobs.map(j => ({ jobId: j.id, kind: 'image', model, status: j.status || 'queued' })))));
    items = batches.flat();
  }

  const id = uuidv4();
  const now = new Date();
  const doc = {
    adminId: req.adminId, mode, wish: cleanWish, prompt, description: String(description || '').slice(0, 300),
    note, transform: transform ? (withFrame ? 'end' : 'words') : null, endPrompt: endPrompt || null,
    frame: frame ? { jobId: frame.jobId, usd: frame.usd } : null,
    thumb: typeof thumb === 'string' && thumb.length < 120 * 1024 ? thumb : null,
    items, usd: frame?.usd || 0, createdAt: now, updatedAt: now,
  };
  await getDb().collection(COLLECTION).doc(id).set(doc);
  if (mode === 'video' && image.length <= MAX_SOURCE_CHARS) {
    await getDb().collection(SOURCES).doc(id).set({ adminId: req.adminId, image }).catch(err => console.error(`[studio] ${id} source not kept:`, err.message));
  }
  console.log(`[studio] ${id} ${mode} started: ${items.map(i => `${i.model}:${i.jobId}`).join(', ')}`);
  return serialize(id, doc);
}

// Brings unfinished items up to date and renews old links. Saves only when something changed.
async function refresh(id, d) {
  let changed = false;
  const items = await Promise.all((d.items || []).map(async (item) => {
    const stale = item.status === 'done' && (!item.urlAt || Date.now() - item.urlAt > URL_TTL_MS);
    if (isFinal(item.status) && !stale) return item;
    try {
      const job = await piko.getJob(item.jobId);
      const next = { ...item, status: job.status, progress: job.progress || 0 };
      if (job.status === 'done') {
        Object.assign(next, { url: job.url, poster: job.poster || null, urlAt: Date.now(), w: job.w || null, h: job.h || null, dur: job.dur || null, usd: job.usd || item.usd || 0 });
        if (item.status !== 'done') console.log(`[studio] ${id} ${item.model}:${item.jobId} done usd=${next.usd}`);
      } else if (job.status === 'failed') {
        next.error = piko.friendly('failed');
        next.reason = String(job.error || '').slice(0, 500);
        console.log(`[studio] ${id} ${item.model}:${item.jobId} failed: ${job.error || ''}`);
      }
      if (next.status !== item.status || next.url !== item.url || next.progress !== item.progress) changed = true;
      return next;
    } catch (err) {
      console.error(`[studio] refresh ${item.jobId}:`, err.message);
      return item;
    }
  }));
  if (!changed) return afterRefresh(id, d);
  const usd = Math.round((items.reduce((s, i) => s + (i.usd || 0), 0) + (d.frame?.usd || 0)) * 10000) / 10000;
  const next = { ...d, items, usd, updatedAt: new Date() };
  await getDb().collection(COLLECTION).doc(id).update({ items, usd, updatedAt: next.updatedAt });
  if (items.every(i => isFinal(i.status))) console.log(`[studio] ${id} ${d.mode} finished, total usd=${usd}`);
  return afterRefresh(id, next);
}

// Once a video is final and done, its private photo is no longer needed.
function afterRefresh(id, d) {
  if (d.mode !== 'video' || !(d.items || []).length || !d.items.every(i => isFinal(i.status))) return d;
  if (d.items.some(i => i.status === 'done')) {
    if (!d.sourceGone) {
      d.sourceGone = true;
      getDb().collection(SOURCES).doc(id).delete()
        .then(() => getDb().collection(COLLECTION).doc(id).update({ sourceGone: true }))
        .catch(() => {});
    }
  }
  return d;
}

// A failed video (recent) without a finished analysis. Run inside the request: Cloud Run gives no CPU
// to work left running after the response, so get() waits for it (~10 s).
function needsDiagnosis(d) {
  if (d.mode !== 'video' || !(d.items || []).length || !d.items.every(i => i.status === 'failed')) return false;
  const created = d.createdAt && typeof d.createdAt.toDate === 'function' ? d.createdAt.toDate() : new Date(d.createdAt || 0);
  if (Date.now() - created.getTime() > DIAGNOSE_DAYS * 864e5) return false;
  if (!d.diagnosis) return true;
  return d.diagnosis.status === 'pending' && Date.now() - (d.diagnosis.at || 0) > 2 * 60 * 1000;
}

async function sourceOf(id, d) {
  const snap = await getDb().collection(SOURCES).doc(id).get();
  return snap.exists ? snap.data().image : d.thumb;
}

// Why did the video fail, and what can Michal do? Saved on the creation as `diagnosis`.
async function diagnose(id) {
  if (diagnosing.has(id)) return;
  diagnosing.add(id);
  try {
    const ref = getDb().collection(COLLECTION).doc(id);
    const d = (await ref.get()).data();
    if (!d || d.diagnosis?.status === 'ready') return;
    await ref.update({ diagnosis: { status: 'pending', at: Date.now() } });
    const image = await sourceOf(id, d);
    const reasons = await Promise.all((d.items || []).map(async i => i.reason || (await piko.getJob(i.jobId).catch(() => null))?.error || ''));
    const errors = [...new Set(reasons.filter(Boolean))].join(' | ') || '(no message)';
    let diagnosis;
    try {
      const out = await askClaude(image, `${CONTEXT}

An image-to-video model was asked to make a 6-second video from this photo (the photo is the first frame) and it FAILED.
The model's error: "${errors}"
Michal's wish (Hebrew): "${d.wish || ''}"
The prompt that was sent: "${d.prompt || ''}"${d.endPrompt ? `\nThe last frame was drawn from: "${d.endPrompt}"` : ''}

Explain to Michal why it most likely failed and what she can do. She is a therapist, not technical: plain, warm, short Hebrew.
The usual reason is that the video model refuses anything that may be copyrighted or a trademark: a known character or
superhero (as a toy, a figure, a picture, a costume), famous-brand toys, cartoon or brand prints, logos or printed words
and graphics on clothes, bags or the wall, a celebrity, or a wish that names a known character.
Look closely at the WHOLE photo (backgrounds, shelves, clothes) and name the exact things you see, e.g.
"דמות של איירון מן שעומדת בין הדינוזאורים", "הכיתוב והציורים המודפסים על החולצה של הילדה".
If the error is not about content (a timeout, a server problem), say it was probably a passing problem and to try again.

If the problem is something in the photo that an image editor can swap for something plain while the kids' faces,
bodies, poses, the build and the room stay the same, set "canClean": true and write "cleanPrompt": an English
instruction for the image editor, like: "Keep this photo exactly the same: the same people, faces, expressions, poses,
the build and the room. Only change this: replace the Iron Man figure with a plain grey toy robot; make the girl's
shirt plain pink with no print, picture or text. No text or logos anywhere."

Answer ONLY with JSON:
{
  "reason": "<1-2 short Hebrew sentences: why it failed, naming exactly what is in the photo>",
  "tips": ["<1-3 short Hebrew things she can do HERSELF, e.g. 'לחתוך את התמונה בלי הדמות', 'לצלם שוב בלי החולצה המודפסת', 'לכתוב את הבקשה בלי שם של דמות'. Do not mention cleaning the photo: a button offers that.>"],
  "canClean": true,
  "cleanPrompt": "<English, only when canClean>"
}`, 700);
      const canClean = out.canClean === true && !!String(out.cleanPrompt || '').trim();
      diagnosis = {
        status: 'ready', at: Date.now(),
        reason: String(out.reason || '').slice(0, 400),
        tips: (Array.isArray(out.tips) ? out.tips : []).slice(0, 3).map(t => String(t).slice(0, 160)),
        canClean, cleanPrompt: canClean ? String(out.cleanPrompt).trim().slice(0, 1200) : '',
      };
    } catch (err) {
      console.error(`[studio] ${id} diagnose failed:`, err.message);
      diagnosis = { status: 'ready', at: Date.now(), reason: 'לא הצלחתי לבדוק למה זה נכשל.', tips: ['לנסות שוב', 'לנסות תמונה אחרת'], canClean: false, cleanPrompt: '' };
    }
    await ref.update({ diagnosis });
    console.log(`[studio] ${id} diagnosis canClean=${diagnosis.canClean}: ${diagnosis.reason}`);
  } finally {
    diagnosing.delete(id);
  }
}

// Swaps what the diagnosis found (a character, a logo, a printed shirt) for plain things and gives back the clean
// photo as a data URL. Michal sees it first and then makes the video from it (a new creation).
async function clean(req, id) {
  const snap = await getOwned(req, id);
  const d = snap.data();
  if (!d.diagnosis?.canClean || !d.diagnosis.cleanPrompt) throw new StudioError(400, 'אין מה לנקות בתמונה הזאת');
  if (!piko.configured()) throw new StudioError(500, piko.friendly('auth'));
  const image = await sourceOf(id, d);
  if (!image) throw new StudioError(404, 'התמונה המקורית כבר לא שמורה. בחרי אותה שוב.');
  const [job] = await piko.createImages({ prompt: d.diagnosis.cleanPrompt, refs: [image], model: 'flare', size: IMAGE_SETUP.size, quality: 'medium', count: 1 });
  const done = await piko.waitForJob(job.id, { timeoutMs: 3 * 60 * 1000 });
  if (done.status !== 'done' || !done.url) throw new StudioError(500, 'לא הצלחתי לנקות את התמונה. אפשר לנסות שוב.');
  const res = await fetch(done.url);
  if (!res.ok) throw new StudioError(502, piko.friendly('network'));
  const type = res.headers.get('content-type') || 'image/png';
  const usd = done.usd || 0;
  await snap.ref.update({ usd: Math.round(((d.usd || 0) + usd) * 10000) / 10000, cleanedAt: new Date() });
  console.log(`[studio] ${id} cleaned ${job.id} usd=${usd}`);
  return { image: `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`, usd, fromThumb: !(await getDb().collection(SOURCES).doc(id).get()).exists };
}

async function getOwned(req, id) {
  const snap = await getDb().collection(COLLECTION).doc(id).get();
  if (!snap.exists || snap.data().adminId !== req.adminId) throw new StudioError(404, 'היצירה לא נמצאה');
  return snap;
}

async function get(req, id) {
  const snap = await getOwned(req, id);
  let d = await refresh(id, snap.data());
  if (needsDiagnosis(d)) {
    await diagnose(id).catch(err => console.error(`[studio] ${id} diagnose:`, err.message));
    d = { ...d, diagnosis: (await snap.ref.get()).data()?.diagnosis || null };
  }
  return serialize(id, d);
}

async function list(req) {
  const snap = await getDb().collection(COLLECTION).where('adminId', '==', req.adminId).get();
  const docs = snap.docs
    .map(s => ({ id: s.id, d: s.data() }))
    .sort((a, b) => (toIso(b.d.createdAt) || '').localeCompare(toIso(a.d.createdAt) || ''))
    .slice(0, 40);
  const fresh = await Promise.all(docs.map(({ id, d }) => refresh(id, d).then(nd => serialize(id, nd))));
  return fresh;
}

// The finished file itself, through this server: Piko's storage links don't allow the browser to
// fetch them, and the phone needs the bytes to offer "save to Photos".
async function file(req, id, jobId) {
  const snap = await getOwned(req, id);
  const d = await refresh(id, snap.data());
  const item = (d.items || []).find(i => i.jobId === jobId && i.status === 'done' && i.url);
  if (!item) throw new StudioError(404, 'הקובץ לא נמצא');
  const res = await fetch(item.url);
  if (!res.ok) throw new StudioError(502, piko.friendly('network'));
  return { res, kind: item.kind };
}

async function remove(req, id) {
  const snap = await getOwned(req, id);
  await snap.ref.delete();
  await getDb().collection(SOURCES).doc(id).delete().catch(() => {});
}

async function transcribe({ audio, mime, mode }) {
  if (!audio || !mime) throw new StudioError(400, 'חסרה הקלטה');
  const out = await piko.transcribe({ audio, mime, mode: mode === 'video' ? 'video' : 'image', hasStart: mode === 'video', refs: mode === 'video' ? 0 : 1 });
  console.log(`[studio] transcribe ${mime} ${Math.round(audio.length * 0.75 / 1024)}KB heard: ${out?.text || ''}`);
  return { text: out?.text || '' };
}

async function balance() {
  return piko.getBalance();
}

// The two video choices with today's price for our fixed setup, read from Piko's GET /config (never hardcoded).
let optionsCache = null;
async function options() {
  if (optionsCache && Date.now() - optionsCache.at < 10 * 60 * 1000) return optionsCache.data;
  const cfg = await piko.getConfig();
  const models = (cfg?.video?.models || []).filter(m => VIDEO_MODELS.includes(m.id));
  const data = {
    defaultVideoModel: DEFAULT_VIDEO_MODEL,
    video: VIDEO_MODELS.map(id => {
      const m = models.find(x => x.id === id);
      const perSec = m?.usdPerSecond?.[VIDEO_SETUP.quality];
      return { id, usd: perSec ? Math.round(perSec * VIDEO_SETUP.duration * 100) / 100 : null };
    }),
  };
  optionsCache = { at: Date.now(), data };
  return data;
}

module.exports = { StudioError, understand, composePrompt, create, get, list, file, remove, clean, transcribe, balance, options, IMAGE_SETUP, VIDEO_SETUP };
