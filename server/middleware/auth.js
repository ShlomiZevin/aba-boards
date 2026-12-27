const { getDb } = require('../services/firebase');

// In-memory auth cache — avoids hitting Firestore on every request
const AUTH_CACHE_TTL = 5 * 60 * 1000; // 5 minutes
const authCache = new Map(); // cacheKey → { data, expiresAt }

function getCached(key) {
  const entry = authCache.get(key);
  if (entry && Date.now() < entry.expiresAt) return entry.data;
  authCache.delete(key);
  return null;
}

function setCache(key, data) {
  authCache.set(key, { data, expiresAt: Date.now() + AUTH_CACHE_TTL });
}

async function authenticate(req, res, next) {
  const key = req.headers['x-admin-key'];
  const practitionerId = req.headers['x-practitioner-id'];
  const rawKidId = req.headers['x-kid-id'];
  const kidViewId = rawKidId ? decodeURIComponent(rawKidId) : undefined;

  try {
    const db = getDb();

    if (key) {
      // --- Admin passkey auth ---
      const cacheKey = `admin:${key}`;
      let adminData = getCached(cacheKey);
      if (!adminData) {
        const snapshot = await db.collection('adminKeys')
          .where('key', '==', key)
          .limit(1)
          .get();
        if (snapshot.empty) return res.status(401).json({ error: 'Invalid access key' });
        adminData = snapshot.docs[0].data();
        setCache(cacheKey, adminData);
      }
      if (adminData.active === false) return res.status(401).json({ error: 'Access key is inactive' });
      req.adminId = adminData.adminId;
      req.isSuperAdmin = adminData.isSuperAdmin || false;
      req.adminName = adminData.name;
      req.authType = 'admin';

    } else if (practitionerId) {
      // --- Therapist auth (practitioner ID in header, set by frontend) ---
      const cacheKey = `therapist:${practitionerId}`;
      let pData = getCached(cacheKey);
      if (!pData) {
        const pDoc = await db.collection('practitioners').doc(practitionerId).get();
        if (!pDoc.exists) return res.status(401).json({ error: 'Invalid practitioner' });
        pData = pDoc.data();
        setCache(cacheKey, pData);
      }
      req.adminId = pData.createdBy;
      req.practitionerId = practitionerId;
      req.authType = 'therapist';

    } else if (kidViewId) {
      // --- Parent read-only auth (kidId in header) ---
      const cacheKey = `kid:${kidViewId}`;
      let kData = getCached(cacheKey);
      if (!kData) {
        const kDoc = await db.collection('kids').doc(kidViewId).get();
        if (!kDoc.exists) return res.status(404).json({ error: 'Kid not found' });
        kData = kDoc.data();
        setCache(cacheKey, kData);
      }
      req.adminId = kData.adminId;
      req.kidViewId = kidViewId;
      req.authType = 'parent';

    } else {
      return res.status(401).json({ error: 'Missing access credentials' });
    }

    next();
  } catch (err) {
    console.error('Auth error:', err);
    return res.status(500).json({ error: 'Authentication failed' });
  }
}

function requireSuperAdmin(req, res, next) {
  if (!req.isSuperAdmin) {
    return res.status(403).json({ error: 'Super admin access required' });
  }
  next();
}

// Block write operations for non-admin auth
function requireAdmin(req, res, next) {
  if (req.authType !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

// סטודיו קסם: Michal (super admin) always; a therapist only while linked to a kid whose team has the studio
// (kids/{id}.studioForTeam = true). A therapist's creations are their own: on studio routes req.adminId becomes
// "therapist:<practitionerId>", so nothing of Michal's (or another therapist's) is listed or opened.
const studioCache = new Map();
async function therapistHasStudio(practitionerId) {
  const hit = studioCache.get(practitionerId);
  if (hit && hit.expiresAt > Date.now()) return hit.ok;
  const db = getDb();
  const links = await db.collection('kidPractitioners').where('practitionerId', '==', practitionerId).get();
  let ok = false;
  for (const l of links.docs) {
    const k = await db.collection('kids').doc(l.data().kidId).get();
    if (k.exists && k.data().studioForTeam === true) { ok = true; break; }
  }
  studioCache.set(practitionerId, { ok, expiresAt: Date.now() + AUTH_CACHE_TTL });
  return ok;
}

async function studioAccess(req) {
  if (req.isSuperAdmin) return true;
  if (req.authType === 'therapist' && req.practitionerId) return therapistHasStudio(req.practitionerId);
  return false;
}

async function requireStudio(req, res, next) {
  try {
    if (!(await studioAccess(req))) return res.status(403).json({ error: 'Studio access required' });
    if (req.authType === 'therapist') { req.adminId = `therapist:${req.practitionerId}`; req.studioTherapist = true; }
    next();
  } catch (err) {
    console.error('Studio access error:', err);
    res.status(500).json({ error: 'Authentication failed' });
  }
}

module.exports = { authenticate, requireSuperAdmin, requireAdmin, requireStudio, studioAccess };
