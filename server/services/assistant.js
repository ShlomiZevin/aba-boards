// העוזרת האישית — Michal's own month board (which kids she sees on which day), the way she keeps it on paper.
// It is HERS only and touches nothing else in the system (not sessions, not kids, not the calendar of the centre).
// Firestore: assistantCalendars/{adminId}__{YYYY-MM} = { adminId, month, days: { "1": ["קרני", "דוד"], ... },
//            updatedAt, updatedBy: 'app' | 'photo' | 'chat', photoAt }
// The board is filled three ways: typed in the app, read from a photo of her paper board (Claude vision), or changed
// by the assistant in the chat after she approved the change.
const Anthropic = require('@anthropic-ai/sdk');
const admin = require('firebase-admin');
const { getDb } = require('./firebase');

const COLLECTION = 'assistantCalendars';
const MODEL = 'claude-sonnet-5-5';
const MAX_IMAGE = 12 * 1024 * 1024;
const MAX_PER_DAY = 10;
const MAX_TEXT = 60;
const HE_WEEKDAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

class AssistantError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

let client = null;
const claude = () => (client ||= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }));

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
function assertMonth(month) {
  if (!MONTH_RE.test(String(month || ''))) throw new AssistantError(400, 'חודש לא תקין');
  return month;
}
function daysIn(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
const docId = (adminId, month) => `${String(adminId).replace(/\//g, '_')}__${month}`;

function cleanEntry(t) {
  return String(t ?? '').replace(/\s+/g, ' ').replace(/^[\s\-–—]+|[\s\-–—]+$/g, '').trim().slice(0, MAX_TEXT);
}

// { "3": ["קרני", "דוד"] } -> same shape, only real days of the month, no empty lines, at most 10 a day.
function cleanDays(month, days) {
  const n = daysIn(month);
  const out = {};
  for (const [k, list] of Object.entries(days || {})) {
    const d = Number(k);
    if (!Number.isInteger(d) || d < 1 || d > n || !Array.isArray(list)) continue;
    const entries = list.map(cleanEntry).filter(Boolean).slice(0, MAX_PER_DAY);
    if (entries.length) out[String(d)] = entries;
  }
  return out;
}

const toIso = (ts) => (ts && typeof ts.toDate === 'function' ? ts.toDate().toISOString() : null);

async function getMonth(adminId, month) {
  assertMonth(month);
  const snap = await getDb().collection(COLLECTION).doc(docId(adminId, month)).get();
  const d = snap.exists ? snap.data() : {};
  return {
    month,
    days: cleanDays(month, d.days),
    updatedAt: toIso(d.updatedAt),
    updatedBy: d.updatedBy || null,
    photoAt: toIso(d.photoAt),
  };
}

async function saveMonth(adminId, month, days, by = 'app') {
  assertMonth(month);
  const clean = cleanDays(month, days);
  const now = admin.firestore.Timestamp.now();
  const ref = getDb().collection(COLLECTION).doc(docId(adminId, month));
  const prev = (await ref.get()).data() || {};
  // a plain set (no merge): `days` is replaced whole, so a removed day really goes away
  await ref.set({ adminId, month, days: clean, updatedAt: now, updatedBy: by, photoAt: by === 'photo' ? now : (prev.photoAt || null) });
  return getMonth(adminId, month);
}

// Replace only the listed days (the chat changes a few days at a time). An empty list clears that day.
async function setDays(adminId, month, changes, by = 'chat') {
  const cur = await getMonth(adminId, month);
  const next = { ...cur.days };
  const n = daysIn(month);
  for (const [k, list] of Object.entries(changes || {})) {
    const d = Number(k);
    if (!Number.isInteger(d) || d < 1 || d > n) continue;
    next[String(d)] = Array.isArray(list) ? list : [];
  }
  return saveMonth(adminId, month, next, by);
}

// The board as plain lines for the chat: "2027-01-03 (ראשון): קרני, דוד".
function describeMonth(m) {
  const n = daysIn(m.month);
  const [y, mo] = m.month.split('-').map(Number);
  const lines = [];
  const free = [];
  for (let d = 1; d <= n; d++) {
    const wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
    const date = `${m.month}-${String(d).padStart(2, '0')}`;
    const list = m.days[String(d)];
    if (list?.length) lines.push(`${date} (${HE_WEEKDAYS[wd]}): ${list.join(', ')}`);
    else if (wd !== 6) free.push(`${date} (${HE_WEEKDAYS[wd]})`);
  }
  return {
    month: m.month,
    updatedAt: m.updatedAt,
    updatedBy: m.updatedBy,
    days: lines.length ? lines : ['(הלוח של החודש הזה ריק)'],
    freeDays: free,
  };
}

function parseImage(dataUrl) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(dataUrl || '');
  if (!m) throw new AssistantError(400, 'צריך לצרף תמונה של הלוח');
  if (m[2].length * 0.75 > MAX_IMAGE) throw new AssistantError(413, 'התמונה גדולה מדי');
  return { mediaType: m[1], data: m[2] };
}

// Names she might write: every first name and surname of her kids, so the model can read her handwriting.
async function kidNames(adminId) {
  const snap = await getDb().collection('kids').where('adminId', '==', adminId).get();
  const words = new Set();
  for (const doc of snap.docs) {
    const name = String(doc.data().name || '').trim();
    if (!name) continue;
    words.add(name);
    name.split(/[\s\-]+/).filter(w => w.length > 1).forEach(w => words.add(w));
  }
  return [...words].slice(0, 200);
}

// Read a photo of her paper board. Returns what the photo says; nothing is saved here (she reviews it first).
async function readPhoto(adminId, image, month) {
  assertMonth(month);
  const { mediaType, data } = parseImage(image);
  const [names, current] = await Promise.all([kidNames(adminId), getMonth(adminId, month)]);
  const known = [...new Set(Object.values(current.days).flat())];
  const instructions = `This is a photo of Michal's paper month calendar. Michal is a behaviour analyst in Israel who works in
children's homes; on this board she writes, by hand, which children she sees on each day.
The calendar is Hebrew and right-to-left: weeks start on Sunday (ראשון) on the RIGHT and end on Saturday (שבת) on the LEFT.
Each day cell has a printed day number (bold), often a small printed Hebrew date (like כ"ג) and sometimes a printed holiday
name. The handwriting in the cells is what matters: mostly a child's first name or surname, sometimes a short note.

Read every handwritten entry, day by day. Answer ONLY with JSON:
{
  "month": "YYYY-MM",   // the month and year printed in the header (e.g. "ינואר 2027" -> "2027-01"); if none is printed, "${month}"
  "days": { "<day number>": ["<entry>", "..."] },   // only days that have handwriting
  "unsure": [ { "day": <day number>, "text": "<the entry you are not sure about>" } ],
  "note": "<one short Hebrew sentence to Michal (address her in the feminine), e.g. what was hard to read>"
}

Rules:
- Use the printed day number of the cell the writing is in. Check it against the column (weekday) so a word is never put in the
  cell next to it.
- One entry per handwritten line or name, written the way she wrote it. Drop dashes / separators at the end of a word. Keep a
  leading "+" (or other mark) that belongs to the entry, e.g. "+קרני".
- Never include printed text: day numbers, printed Hebrew dates, printed holiday names, the month header.
- Crossed-out writing is not an entry.
- Names she may write (use them to read the letters, then write the form she wrote): ${names.join(', ') || '(none)'}.
${known.length ? `- Entries already on her board this month (likely to appear again): ${known.join(', ')}.\n` : ''}- If a word cannot be read with confidence, write your best guess AND list it in "unsure".`;

  const res = await claude().messages.create({
    model: MODEL,
    max_tokens: 3000,
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: mediaType, data } },
        { type: 'text', text: instructions },
      ],
    }],
  });
  const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
  console.log(`[assistant] read photo ${res.usage?.input_tokens}in/${res.usage?.output_tokens}out`);
  const mt = /\{[\s\S]*\}/.exec(text);
  if (!mt) throw new AssistantError(502, 'לא הצלחתי לקרוא את הלוח מהתמונה. אפשר לצלם שוב, ישר ומקרוב.');
  let out;
  try { out = JSON.parse(mt[0]); } catch { throw new AssistantError(502, 'לא הצלחתי לקרוא את הלוח מהתמונה. אפשר לצלם שוב.'); }
  const readMonth = MONTH_RE.test(String(out.month || '')) ? out.month : month;
  return {
    month: readMonth,
    days: cleanDays(readMonth, out.days),
    unsure: (Array.isArray(out.unsure) ? out.unsure : [])
      .map(u => ({ day: Number(u?.day), text: cleanEntry(u?.text) }))
      .filter(u => Number.isInteger(u.day) && u.text)
      .slice(0, 40),
    note: String(out.note || '').slice(0, 300),
  };
}

module.exports = { AssistantError, getMonth, saveMonth, setDays, describeMonth, readPhoto, assertMonth };
