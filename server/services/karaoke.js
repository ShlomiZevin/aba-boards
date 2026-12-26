// חדר הקריוקי — YouTube search + a kid's saved songs and singing history.
// The songs themselves stay on YouTube; the room only embeds them.
// kidKaraoke/{kidId} = { songs: Song[], history: Play[] }
const { getDb } = require('./firebase');
const admin = require('firebase-admin');

const MAX_SONGS = 300;
const MAX_HISTORY = 200;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });

// Plain text, bounded.
const clean = (s, max = 200) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

// YouTube returns titles HTML-escaped ("&quot;", "&#39;").
const decode = (s) => String(s || '')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** A YouTube link (watch, youtu.be, shorts, embed) or a bare id → the video id, else null. */
function parseVideoId(text) {
  const t = String(text || '').trim();
  if (VIDEO_ID.test(t)) return t;
  const m = t.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

const thumbOf = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

// Searches cost 100 of the daily 10,000 quota units, so the same query is served from memory for 6h.
const cache = new Map();
const CACHE_MS = 6 * 3600 * 1000;

async function search(q) {
  const query = clean(q, 120);
  if (!query) return [];

  // A pasted link is looked up directly (cheap, and works for any video).
  const linkId = parseVideoId(query);
  if (linkId) {
    const one = await lookup(linkId);
    return one ? [one] : [];
  }

  const key = process.env.YOUTUBE_API_KEY;
  if (!key) throw fail('החיפוש עוד לא מוגדר בשרת. אפשר להדביק קישור מיוטיוב.', 503);

  const hit = cache.get(query);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.items;

  const params = new URLSearchParams({
    part: 'snippet', type: 'video', maxResults: '18', q: query,
    videoEmbeddable: 'true', safeSearch: 'strict', regionCode: 'IL', relevanceLanguage: 'he', key,
  });
  const r = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error('[karaoke] search failed', r.status, data && data.error && data.error.message);
    const quota = r.status === 403 && JSON.stringify(data).includes('quota');
    throw fail(quota ? 'נגמרה מכסת החיפושים להיום. אפשר להדביק קישור מיוטיוב.' : 'החיפוש ביוטיוב נכשל', 502);
  }
  const items = (data.items || [])
    .filter((it) => it.id && VIDEO_ID.test(it.id.videoId || ''))
    .map((it) => ({
      videoId: it.id.videoId,
      title: clean(decode(it.snippet.title)),
      channel: clean(decode(it.snippet.channelTitle), 100),
      thumb: thumbOf(it.id.videoId),
    }));
  cache.set(query, { at: Date.now(), items });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return items;
}

/** Title and channel of one video, through oEmbed (no key, no quota). */
async function lookup(videoId) {
  const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`);
  if (!r.ok) return null;
  const d = await r.json().catch(() => null);
  if (!d) return null;
  return { videoId, title: clean(d.title), channel: clean(d.author_name, 100), thumb: thumbOf(videoId) };
}

function songFrom(body) {
  const videoId = String((body && body.videoId) || '');
  if (!VIDEO_ID.test(videoId)) throw fail('קישור לא תקין');
  return {
    videoId,
    title: clean(body.title) || 'שיר',
    channel: clean(body.channel, 100),
    thumb: thumbOf(videoId),
  };
}

/** Who is in the room, for the history line: "מיכל", "הורה"… */
async function whoIs(req) {
  if (req.authType === 'parent') return { role: 'parent', name: 'הורה' };
  if (req.authType === 'therapist') {
    try {
      const doc = await getDb().collection('practitioners').doc(req.practitionerId).get();
      return { role: 'therapist', name: clean(doc.exists && doc.data().name, 60) || 'מטפל/ת' };
    } catch { return { role: 'therapist', name: 'מטפל/ת' }; }
  }
  return { role: 'admin', name: clean(req.adminName, 60) || 'מנהל/ת' };
}

const ref = (kidId) => getDb().collection('kidKaraoke').doc(kidId);

async function get(kidId) {
  const doc = await ref(kidId).get();
  const d = doc.exists ? doc.data() : {};
  return { songs: d.songs || [], history: d.history || [] };
}

// Read-modify-write in a transaction, so two phones saving at once never lose a song.
async function change(kidId, fn) {
  const db = getDb();
  return db.runTransaction(async (tx) => {
    const doc = await tx.get(ref(kidId));
    const d = doc.exists ? doc.data() : {};
    const next = fn({ songs: d.songs || [], history: d.history || [] });
    tx.set(ref(kidId), { ...next, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    return next;
  });
}

async function saveSong(kidId, body, by) {
  const song = songFrom(body);
  return change(kidId, ({ songs, history }) => {
    if (songs.some((s) => s.videoId === song.videoId)) return { songs, history };
    return { songs: [{ ...song, addedAt: new Date().toISOString(), addedBy: by.name }, ...songs].slice(0, MAX_SONGS), history };
  });
}

async function removeSong(kidId, videoId) {
  return change(kidId, ({ songs, history }) => ({ songs: songs.filter((s) => s.videoId !== videoId), history }));
}

async function logPlay(kidId, body, by) {
  const song = songFrom(body);
  return change(kidId, ({ songs, history }) => {
    const now = new Date().toISOString();
    // Pressing play twice on the same song within 10 minutes is one singing.
    const last = history[0];
    if (last && last.videoId === song.videoId && Date.now() - Date.parse(last.at) < 10 * 60 * 1000) {
      return { songs, history };
    }
    return { songs, history: [{ ...song, at: now, by: by.name }, ...history].slice(0, MAX_HISTORY) };
  });
}

async function clearHistory(kidId) {
  return change(kidId, ({ songs }) => ({ songs, history: [] }));
}

module.exports = { search, get, saveSong, removeSong, logPlay, clearHistory, whoIs, parseVideoId };
