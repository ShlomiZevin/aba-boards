const { getDb } = require('./firebase');
const admin = require('firebase-admin');
const { v4: uuidv4 } = require('uuid');

// Goal categories constant
const GOAL_CATEGORIES = [
  { id: 'motor-gross', name: 'Gross Motor', nameHe: 'מוטוריקה גסה', order: 1, color: '#4CAF50' },
  { id: 'motor-fine', name: 'Fine Motor', nameHe: 'מוטוריקה עדינה', order: 2, color: '#2196F3' },
  { id: 'language', name: 'Language/Communication', nameHe: 'שפה/תקשורת', order: 3, color: '#FF9800' },
  { id: 'play-social', name: 'Play/Social', nameHe: 'משחק/חברה', order: 4, color: '#E91E63' },
  { id: 'cognitive', name: 'Cognitive', nameHe: 'קוגנטיבי', order: 5, color: '#9C27B0' },
  { id: 'adl', name: 'ADL', nameHe: 'ADL', order: 6, color: '#00BCD4' },
  { id: 'general', name: 'General', nameHe: 'כללי', order: 7, color: '#607D8B' },
];

// ==================== KIDS ====================

async function getAllKids(adminId) {
  const db = getDb();
  const snapshot = await db.collection('kids')
    .where('adminId', '==', adminId)
    .get();
  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

async function getKidById(kidId) {
  const db = getDb();
  const doc = await db.collection('kids').doc(kidId).get();
  if (!doc.exists) return null;
  return { id: doc.id, ...doc.data() };
}

async function createKid(data, adminId) {
  const db = getDb();
  const name = (data.name || '').trim();
  if (!name) throw new Error('Name is required');

  const kidId = name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9\u0590-\u05FF-]/g, '');
  if (!kidId) throw new Error('Invalid name');

  const existing = await db.collection('kids').doc(kidId).get();
  if (existing.exists) throw new Error('Kid with this name already exists');

  const defaultBoardLayout = {
    items: [
      { id: 1, type: 'bank', label: `קופת החיסכון של ${name}` },
      { id: 2, type: 'progress', title: 'ההתקדמות שלי היום' },
      { id: 3, type: 'header', size: 'medium', text: 'המשימות שלי' },
      { id: 4, type: 'task', taskType: 'regular', taskData: { id: 1, icon: '✅', title: 'משימה לדוגמה', type: 'regular', requiresTestimony: false, trackTime: false, activeDays: [0,1,2,3,4,5,6] }},
      { id: 5, type: 'header', size: 'medium', text: '💰 משימות בונוס 💰' },
      { id: 6, type: 'task', taskType: 'bonus', taskData: { id: 2, icon: '🌟', title: 'משימת בונוס לדוגמה', type: 'bonus', minReward: 1, maxReward: 5, requiresTestimony: false, trackTime: false, activeDays: [0,1,2,3,4,5,6] }},
      { id: 7, type: 'header', size: 'medium', text: '🧘 פינת ההרגעה 🧘' },
      { id: 8, type: 'task', taskType: 'calm-down', taskData: { id: 3, icon: '🎨', title: 'לוח ציור', type: 'calm-down', activityType: 'paint', activeDays: [0,1,2,3,4,5,6] }},
    ]
  };

  const tasks = defaultBoardLayout.items
    .filter(item => item.type === 'task')
    .map(item => item.taskData);

  const kidDoc = {
    name,
    imageName: '',
    tasks,
    boardLayout: defaultBoardLayout,
    completedTasks: [],
    completedBonusTasks: [],
    bonusRewardsEarned: {},
    totalMoney: 0,
    dailyReward: 0.5,
    coinStyle: 'dollar',
    coinImageName: '',
    age: data.age || '',
    gender: data.gender || '',
    colorSchema: 'purple',
    headerLabel: '',
    savingsLabel: '',
    regularTasksHeader: 'המשימות שלי',
    bonusTasksHeader: '💰 משימות בונוס 💰',
    calmDownHeader: '🧘 פינת ההרגעה 🧘',
    builderPin: '1234',
    todayRewardGiven: false,
    lastResetDate: new Date().toDateString(),
    createdAt: new Date(),
    adminId,
  };

  await db.collection('kids').doc(kidId).set(kidDoc);
  return { id: kidId, ...kidDoc };
}

async function deleteKid(kidId) {
  const db = getDb();

  // Check kid exists
  const kidDoc = await db.collection('kids').doc(kidId).get();
  if (!kidDoc.exists) throw new Error('Kid not found');

  // Collect all documents to delete in batches
  // Firestore batches are limited to 500 operations, so we'll commit in chunks
  const refs = [db.collection('kids').doc(kidId)];

  // Kid-Practitioner links and their practitioners
  const linksSnap = await db.collection('kidPractitioners').where('kidId', '==', kidId).get();
  for (const linkDoc of linksSnap.docs) {
    refs.push(linkDoc.ref);
    refs.push(db.collection('practitioners').doc(linkDoc.data().practitionerId));
  }

  // Parents
  const parentsSnap = await db.collection('parents').where('kidId', '==', kidId).get();
  parentsSnap.docs.forEach(doc => refs.push(doc.ref));

  // Goals
  const goalsSnap = await db.collection('goals').where('kidId', '==', kidId).get();
  goalsSnap.docs.forEach(doc => refs.push(doc.ref));

  // Sessions
  const sessionsSnap = await db.collection('sessions').where('kidId', '==', kidId).get();
  sessionsSnap.docs.forEach(doc => refs.push(doc.ref));

  // Forms
  const formsSnap = await db.collection('sessionForms').where('kidId', '==', kidId).get();
  formsSnap.docs.forEach(doc => refs.push(doc.ref));

  // Delete in batches of 500
  for (let i = 0; i < refs.length; i += 500) {
    const batch = db.batch();
    refs.slice(i, i + 500).forEach(ref => batch.delete(ref));
    await batch.commit();
  }
}

async function getAllKidsForSuperAdmin(superAdminId) {
  const db = getDb();
  const snapshot = await db.collection('kids').get();
  const allKids = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

  // Build admin name map
  const adminKeysSnap = await db.collection('adminKeys').get();
  const adminNames = {};
  adminKeysSnap.docs.forEach(doc => {
    const data = doc.data();
    adminNames[data.adminId] = data.name;
  });

  const myKids = [];
  const orphanKids = [];
  const otherAdminKids = [];

  for (const kid of allKids) {
    if (kid.adminId === superAdminId) {
      myKids.push(kid);
    } else if (!kid.adminId) {
      orphanKids.push(kid);
    } else {
      otherAdminKids.push({ ...kid, adminName: adminNames[kid.adminId] || kid.adminId });
    }
  }

  // Sort unassociated kids by createdAt descending (newest first)
  orphanKids.sort((a, b) => {
    const aTime = a.createdAt?.toMillis?.() || a.createdAt?.getTime?.() || 0;
    const bTime = b.createdAt?.toMillis?.() || b.createdAt?.getTime?.() || 0;
    return bTime - aTime;
  });

  return { myKids, orphanKids, otherAdminKids };
}

async function detachKid(kidId, adminId) {
  const db = getDb();
  const doc = await db.collection('kids').doc(kidId).get();
  if (!doc.exists) throw new Error('Kid not found');
  if (doc.data().adminId !== adminId) throw new Error('Kid does not belong to this admin');
  await db.collection('kids').doc(kidId).update({ adminId: null });
}

async function attachKid(kidId, adminId) {
  const db = getDb();
  const doc = await db.collection('kids').doc(kidId).get();
  if (!doc.exists) throw new Error('Kid not found');
  const currentAdminId = doc.data().adminId;
  if (currentAdminId) throw new Error('Kid already belongs to another admin');
  await db.collection('kids').doc(kidId).update({ adminId });
}

// ==================== PRACTITIONERS ====================

async function getKidsForPractitioner(practitionerId) {
  const db = getDb();
  const linksSnapshot = await db.collection('kidPractitioners')
    .where('practitionerId', '==', practitionerId)
    .get();

  if (linksSnapshot.empty) return [];

  const kidIds = linksSnapshot.docs.map(doc => doc.data().kidId);
  const kids = [];
  for (const kidId of kidIds) {
    const kidDoc = await db.collection('kids').doc(kidId).get();
    if (kidDoc.exists) {
      kids.push({ id: kidDoc.id, ...kidDoc.data() });
    }
  }
  return kids;
}

async function getPractitionersForKid(kidId) {
  const db = getDb();

  // Get kid-practitioner links
  const linksSnapshot = await db.collection('kidPractitioners')
    .where('kidId', '==', kidId)
    .get();

  if (linksSnapshot.empty) return [];

  const practitionerIds = linksSnapshot.docs.map(doc => doc.data().practitionerId);

  // Get practitioner details
  const practitioners = [];
  for (const id of practitionerIds) {
    const practDoc = await db.collection('practitioners').doc(id).get();
    if (practDoc.exists) {
      practitioners.push({ id: practDoc.id, ...practDoc.data() });
    }
  }

  return practitioners;
}

async function linkExistingPractitionerToKid(kidId, practitionerId, addedBy) {
  const db = getDb();

  // No-op if already linked
  const existing = await db.collection('kidPractitioners')
    .where('kidId', '==', kidId)
    .where('practitionerId', '==', practitionerId)
    .get();
  if (!existing.empty) return;

  const practDoc = await db.collection('practitioners').doc(practitionerId).get();
  if (!practDoc.exists) throw new Error('Practitioner not found');
  const pract = practDoc.data();

  const linkId = uuidv4();
  await db.collection('kidPractitioners').doc(linkId).set({
    kidId,
    practitionerId,
    role: pract.type === 'מטפלת' ? 'therapist' : 'admin',
    addedAt: new Date(),
    addedBy: addedBy || null,
  });
}

async function addPractitionerToKid(kidId, data, addedBy) {
  const db = getDb();
  const practitionerId = uuidv4();

  // Create practitioner
  const practitioner = {
    name: data.name,
    mobile: data.mobile || null,
    email: data.email || null,
    type: data.type || 'מטפלת',
    isSuperAdmin: false,
    createdAt: new Date(),
    createdBy: addedBy || null,
  };

  await db.collection('practitioners').doc(practitionerId).set(practitioner);

  // Create link
  const linkId = uuidv4();
  await db.collection('kidPractitioners').doc(linkId).set({
    kidId,
    practitionerId,
    role: data.type === 'מטפלת' ? 'therapist' : 'admin',
    addedAt: new Date(),
    addedBy: addedBy || null,
  });

  return { id: practitionerId, ...practitioner };
}

async function createPractitioner(data, createdBy) {
  const db = getDb();
  const practitionerId = uuidv4();
  const practitioner = {
    name: data.name,
    mobile: data.mobile || null,
    email: data.email || null,
    type: data.type || 'מטפלת',
    isSuperAdmin: false,
    createdAt: new Date(),
    createdBy: createdBy || null,
  };
  await db.collection('practitioners').doc(practitionerId).set(practitioner);
  return { id: practitionerId, ...practitioner };
}

async function updatePractitioner(id, data) {
  const db = getDb();
  const updates = {};

  if (data.name !== undefined) updates.name = data.name;
  if (data.mobile !== undefined) updates.mobile = data.mobile;
  if (data.email !== undefined) updates.email = data.email;
  if (data.type !== undefined) updates.type = data.type;

  await db.collection('practitioners').doc(id).update(updates);

  const doc = await db.collection('practitioners').doc(id).get();
  return { id: doc.id, ...doc.data() };
}

async function unlinkPractitioner(kidId, practitionerId) {
  const db = getDb();

  // Only delete the link between this kid and the practitioner
  const linksSnapshot = await db.collection('kidPractitioners')
    .where('kidId', '==', kidId)
    .where('practitionerId', '==', practitionerId)
    .get();

  const batch = db.batch();
  linksSnapshot.docs.forEach(doc => batch.delete(doc.ref));
  await batch.commit();
}

async function deletePractitioner(id) {
  const db = getDb();

  // Delete links
  const linksSnapshot = await db.collection('kidPractitioners')
    .where('practitionerId', '==', id)
    .get();

  const batch = db.batch();
  linksSnapshot.docs.forEach(doc => batch.delete(doc.ref));
  batch.delete(db.collection('practitioners').doc(id));

  await batch.commit();
}

async function getPractitionerById(id) {
  const db = getDb();
  const doc = await db.collection('practitioners').doc(id).get();
  if (!doc.exists) return null;
  return { id: doc.id, ...doc.data() };
}

async function getMyTherapists(adminId) {
  const db = getDb();
  const snapshot = await db.collection('practitioners')
    .where('createdBy', '==', adminId)
    .get();

  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

// ==================== PARENTS ====================

async function getParentsForKid(kidId) {
  const db = getDb();
  const snapshot = await db.collection('parents')
    .where('kidId', '==', kidId)
    .get();

  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

async function addParentToKid(kidId, data) {
  const db = getDb();
  const parentId = uuidv4();

  const parent = {
    kidId,
    name: data.name,
    mobile: data.mobile || null,
    email: data.email || null,
    createdAt: new Date(),
  };

  await db.collection('parents').doc(parentId).set(parent);
  return { id: parentId, ...parent };
}

async function updateParent(id, data) {
  const db = getDb();
  const updates = {};

  if (data.name !== undefined) updates.name = data.name;
  if (data.mobile !== undefined) updates.mobile = data.mobile;
  if (data.email !== undefined) updates.email = data.email;

  await db.collection('parents').doc(id).update(updates);

  const doc = await db.collection('parents').doc(id).get();
  return { id: doc.id, ...doc.data() };
}

async function deleteParent(id) {
  const db = getDb();
  await db.collection('parents').doc(id).delete();
}

// ==================== TREATMENT AGREEMENT ====================
// One signable agreement per kid, stored in `agreements/{kidId}`.
//
// Rules the API enforces (the UI mirrors them, but this is the real gate):
//   * The text is frozen the moment the first party signs. Nobody can change
//     what was already agreed to.
//   * A signature can be re-drawn by its own signer, but never removed — the
//     point of the document is that signing is not reversible.
//   * A parent may only ever write into their own signature slot.

const AGREEMENT_NOTICE_WEEKS = 2;

// How the centre's signer is described on the document. Editable per agreement —
// a centre may be run by a behaviour analyst, a parent guide, or both.
const DEFAULT_ADMIN_ROLE = 'מדריכת הורים ומנתחת התנהגות';

/** Signature slot key — one slot per signer, so signing twice replaces. */
function signatureKey(signerType, signerId) {
  return `${signerType}:${signerId}`;
}

function hasAnySignature(agreement) {
  return !!agreement && Object.keys(agreement.signatures || {}).length > 0;
}

/** Note when each parent was emailed the agreement (shown on the admin's page). */
async function markAgreementEmailed(kidId, parentIds) {
  if (!parentIds.length) return;
  const now = new Date().toISOString();
  const parentEmails = {};
  parentIds.forEach((id) => { parentEmails[id] = now; });
  // merge: true merges into the existing map, keeping earlier sends
  await getDb().collection('agreements').doc(kidId).set({ parentEmails }, { merge: true });
}

async function getAgreement(kidId) {
  const db = getDb();
  const doc = await db.collection('agreements').doc(kidId).get();
  if (!doc.exists) return null;
  return { id: doc.id, ...doc.data() };
}

/**
 * Create the agreement, or edit it while it is still unsigned.
 * Once signed, the text is immutable — callers get a 409 from the route.
 */
async function saveAgreement(kidId, data, adminId) {
  const db = getDb();
  const ref = db.collection('agreements').doc(kidId);
  const existing = await ref.get();
  const now = new Date();

  if (existing.exists && hasAnySignature(existing.data())) {
    const err = new Error('ההסכם כבר נחתם ולא ניתן לשנות את תוכנו');
    err.status = 409;
    throw err;
  }

  const payload = {
    kidId,
    adminId,
    title: data.title || 'הסכם התקשרות לטיפול ABA',
    content: data.content || '',
    noticeWeeks: Number(data.noticeWeeks) > 0 ? Number(data.noticeWeeks) : AGREEMENT_NOTICE_WEEKS,
    adminRole: (data.adminRole || '').trim() || DEFAULT_ADMIN_ROLE,
    startDate: data.startDate || null,
    status: data.status === 'active' ? 'active' : 'draft',
    updatedAt: now,
    createdAt: existing.exists ? existing.data().createdAt : now,
    signatures: existing.exists ? (existing.data().signatures || {}) : {},
  };

  await ref.set(payload, { merge: false });
  return { id: kidId, ...payload };
}

/**
 * Add or replace one signer's signature.
 * `signer` is resolved from the request's auth, never from the body, so a
 * parent link cannot be used to sign on the centre's behalf.
 */
async function signAgreement(kidId, signer, signatureImage) {
  const db = getDb();
  const ref = db.collection('agreements').doc(kidId);
  const doc = await ref.get();

  if (!doc.exists) {
    const err = new Error('לא נמצא הסכם לחתימה');
    err.status = 404;
    throw err;
  }

  const agreement = doc.data();
  if (agreement.status !== 'active') {
    const err = new Error('ההסכם עדיין לא נשלח לחתימה');
    err.status = 409;
    throw err;
  }

  if (typeof signatureImage !== 'string' || !signatureImage.startsWith('data:image/png;base64,')) {
    const err = new Error('חתימה לא תקינה');
    err.status = 400;
    throw err;
  }
  // A drawn signature is a few KB. Anything larger is not a signature.
  if (signatureImage.length > 400_000) {
    const err = new Error('החתימה גדולה מדי');
    err.status = 400;
    throw err;
  }

  // The centre's signer is described by whatever the agreement says, so the
  // stored signature matches the document the parties actually read.
  const role = signer.type === 'admin'
    ? (agreement.adminRole || DEFAULT_ADMIN_ROLE)
    : signer.role;

  const key = signatureKey(signer.type, signer.id);
  const previous = (agreement.signatures || {})[key];
  const now = new Date();

  const entry = {
    signerType: signer.type,
    signerId: signer.id,
    signerName: signer.name || '',
    signerRole: role || '',
    signatureImage,
    // First signing time is kept even when the signature is re-drawn, so the
    // record still shows when this party committed.
    signedAt: previous ? previous.signedAt : now,
    updatedAt: now,
    revision: previous ? (previous.revision || 1) + 1 : 1,
  };

  await ref.set({
    signatures: { ...(agreement.signatures || {}), [key]: entry },
    updatedAt: now,
  }, { merge: true });

  const updated = await ref.get();
  return { id: kidId, ...updated.data() };
}

/** Admin may discard an agreement only while nothing has been signed. */
async function deleteAgreement(kidId) {
  const db = getDb();
  const ref = db.collection('agreements').doc(kidId);
  const doc = await ref.get();
  if (!doc.exists) return;

  if (hasAnySignature(doc.data())) {
    const err = new Error('לא ניתן למחוק הסכם חתום');
    err.status = 409;
    throw err;
  }
  await ref.delete();
}

// ==================== GOALS ====================

async function getGoalsForKid(kidId) {
  const db = getDb();
  const snapshot = await db.collection('goals')
    .where('kidId', '==', kidId)
    .get();

  const goals = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

  // Batch-fetch library templates for goals that have libraryItemId
  const libraryIds = [...new Set(goals.map(g => g.libraryItemId).filter(Boolean))];
  if (libraryIds.length > 0) {
    // Firestore 'in' query supports up to 30 values; chunk if needed
    const chunks = [];
    for (let i = 0; i < libraryIds.length; i += 30) chunks.push(libraryIds.slice(i, i + 30));
    const libDocs = (await Promise.all(
      chunks.map(chunk =>
        db.collection('goalsLibrary').where('__name__', 'in', chunk).get()
          .then(snap => snap.docs.map(d => ({ id: d.id, ...d.data() })))
      )
    )).flat();

    const libMap = {};
    libDocs.forEach(d => { libMap[d.id] = d; });

    return goals.map(g => {
      if (!g.libraryItemId || !libMap[g.libraryItemId]) return g;
      const lib = libMap[g.libraryItemId];
      return {
        ...g,
        learningPlanTemplate: lib.learningPlanTemplate || null,
        dataCollectionTemplate: lib.dataCollectionTemplate || null,
      };
    });
  }

  return goals;
}

async function addGoalToKid(kidId, data) {
  const db = getDb();
  const goalId = uuidv4();

  // Also add to goals library for autocomplete and get/create libraryItemId
  const librarySnapshot = await db.collection('goalsLibrary')
    .where('title', '==', data.title)
    .where('categoryId', '==', data.categoryId)
    .limit(1)
    .get();

  let libraryItemId;
  if (librarySnapshot.empty) {
    libraryItemId = uuidv4();
    await db.collection('goalsLibrary').doc(libraryItemId).set({
      title: data.title,
      categoryId: data.categoryId,
      usageCount: 1,
    });
  } else {
    const libDoc = librarySnapshot.docs[0];
    libraryItemId = libDoc.id;
    await libDoc.ref.update({
      usageCount: (libDoc.data().usageCount || 0) + 1,
    });
  }

  const goal = {
    kidId,
    categoryId: data.categoryId,
    title: data.title,
    libraryItemId,
    isActive: true,
    createdAt: new Date(),
  };

  await db.collection('goals').doc(goalId).set(goal);

  return { id: goalId, ...goal };
}

async function updateGoal(id, data) {
  const db = getDb();
  const updates = {};

  if (data.title !== undefined) updates.title = data.title;
  if (data.isActive !== undefined) {
    updates.isActive = data.isActive;
    if (!data.isActive) {
      updates.deactivatedAt = new Date();
    }
  }

  await db.collection('goals').doc(id).update(updates);

  const doc = await db.collection('goals').doc(id).get();
  return { id: doc.id, ...doc.data() };
}

async function deleteGoal(id) {
  const db = getDb();
  await db.collection('goals').doc(id).delete();
}

async function searchGoalsLibrary(search) {
  const db = getDb();

  // Firestore doesn't support full-text search, so we fetch all and filter
  // In production, consider using Algolia or similar
  const snapshot = await db.collection('goalsLibrary')
    .orderBy('usageCount', 'desc')
    .limit(100)
    .get();

  const searchLower = search.toLowerCase();
  const results = snapshot.docs
    .map(doc => ({ id: doc.id, ...doc.data() }))
    .filter(item => item.title.toLowerCase().includes(searchLower))
    .slice(0, 10);

  return results;
}

async function getAllGoalsLibrary() {
  const db = getDb();
  const [libSnapshot, goalsSnapshot] = await Promise.all([
    db.collection('goalsLibrary').orderBy('usageCount', 'desc').limit(1000).get(),
    db.collection('goals').where('isActive', '==', true).get(),
  ]);

  // Count active goals per "title|categoryId" key
  const activeGoalCounts = {};
  goalsSnapshot.docs.forEach(doc => {
    const g = doc.data();
    const key = `${g.title}|${g.categoryId}`;
    activeGoalCounts[key] = (activeGoalCounts[key] || 0) + 1;
  });

  return libSnapshot.docs.map(doc => {
    const data = doc.data();
    const key = `${data.title}|${data.categoryId}`;
    const activeCount = activeGoalCounts[key] || 0;
    return {
      id: doc.id,
      ...data,
      activeCount,
      isOrphan: activeCount === 0,
    };
  });
}

async function deleteGoalLibraryItem(id) {
  const db = getDb();
  await db.collection('goalsLibrary').doc(id).delete();
}

async function updateGoalLibraryTemplates(id, data) {
  const db = getDb();
  const doc = await db.collection('goalsLibrary').doc(id).get();
  if (!doc.exists) throw new Error('Goal library item not found');

  const updates = {};
  if (data.learningPlanTemplate !== undefined) {
    updates.learningPlanTemplate = data.learningPlanTemplate
      ? { ...data.learningPlanTemplate, updatedAt: new Date() }
      : null;
  }
  if (data.dataCollectionTemplate !== undefined) {
    updates.dataCollectionTemplate = data.dataCollectionTemplate
      ? { ...data.dataCollectionTemplate, updatedAt: new Date() }
      : null;
  }
  if (data.dcPresetName !== undefined) updates.dcPresetName = data.dcPresetName || null;
  if (data.lpPresetName !== undefined) updates.lpPresetName = data.lpPresetName || null;
  if (data.dcPresetSourceId !== undefined) updates.dcPresetSourceId = data.dcPresetSourceId || null;
  if (data.lpPresetSourceId !== undefined) updates.lpPresetSourceId = data.lpPresetSourceId || null;

  await doc.ref.update(updates);
  const updated = await doc.ref.get();
  return { id: updated.id, ...updated.data() };
}

async function bulkApplyTemplate(sourceLibraryId, targetLibraryIds, formType, { replaceTitle } = {}) {
  const db = getDb();
  const sourceDoc = await db.collection('goalsLibrary').doc(sourceLibraryId).get();
  if (!sourceDoc.exists) throw new Error('Source goal not found');
  const templateField = formType === 'lp' ? 'learningPlanTemplate' : 'dataCollectionTemplate';
  const template = sourceDoc.data()[templateField];
  if (!template) throw new Error('Source has no template');

  const sourceField = formType === 'lp' ? 'lpPresetSourceId' : 'dcPresetSourceId';

  // If replaceTitle, fetch target docs to get their titles
  let targetTitles = {};
  if (replaceTitle) {
    const chunks = [];
    for (let i = 0; i < targetLibraryIds.length; i += 30) chunks.push(targetLibraryIds.slice(i, i + 30));
    const targetDocs = (await Promise.all(
      chunks.map(chunk =>
        db.collection('goalsLibrary').where('__name__', 'in', chunk).get()
          .then(snap => snap.docs.map(d => ({ id: d.id, title: d.data().title })))
      )
    )).flat();
    targetDocs.forEach(d => { targetTitles[d.id] = d.title; });
  }

  const batch = db.batch();
  for (const targetId of targetLibraryIds) {
    let tmpl = { ...template, updatedAt: new Date() };
    if (replaceTitle && targetTitles[targetId]) {
      tmpl.tables = (tmpl.tables || []).map(t => ({ ...t, title: targetTitles[targetId] }));
    }
    batch.update(db.collection('goalsLibrary').doc(targetId), {
      [templateField]: tmpl,
      [sourceField]: sourceLibraryId,
    });
  }
  await batch.commit();
  return { applied: targetLibraryIds.length };
}

// ==================== GOAL LEARNING PLANS ====================

async function getGoalLearningPlan(kidId, goalLibraryId) {
  const db = getDb();
  const snapshot = await db.collection('kidGoalLearningPlans')
    .where('kidId', '==', kidId)
    .where('goalLibraryId', '==', goalLibraryId)
    .limit(1)
    .get();

  if (snapshot.empty) return null;
  const doc = snapshot.docs[0];
  return { id: doc.id, ...doc.data() };
}

async function saveGoalLearningPlan(kidId, goalLibraryId, data, updatedBy) {
  const db = getDb();
  const snapshot = await db.collection('kidGoalLearningPlans')
    .where('kidId', '==', kidId)
    .where('goalLibraryId', '==', goalLibraryId)
    .limit(1)
    .get();

  const planData = {
    kidId,
    goalLibraryId,
    goalTitle: data.goalTitle || '',
    tables: data.tables || [],
    updatedAt: new Date(),
    updatedBy: updatedBy || 'unknown',
  };

  if (snapshot.empty) {
    const id = uuidv4();
    await db.collection('kidGoalLearningPlans').doc(id).set(planData);
    return { id, ...planData };
  } else {
    const doc = snapshot.docs[0];
    await doc.ref.update(planData);
    return { id: doc.id, ...planData };
  }
}

// ==================== GOAL LEARNING PLAN VERSIONS ====================

// Helper: find the LP doc for a kid+goal
async function _findLpDoc(kidId, goalLibraryId) {
  const db = getDb();
  const snapshot = await db.collection('kidGoalLearningPlans')
    .where('kidId', '==', kidId)
    .where('goalLibraryId', '==', goalLibraryId)
    .limit(1)
    .get();
  if (snapshot.empty) return null;
  return snapshot.docs[0];
}

async function saveLearningPlanVersion(kidId, goalLibraryId, data, createdBy) {
  const lpDoc = await _findLpDoc(kidId, goalLibraryId);
  if (!lpDoc) throw new Error('Learning plan not found — save the plan first');

  const lpData = lpDoc.data();
  const versionId = uuidv4();
  const version = {
    tables: lpData.tables || [],
    goalTitle: lpData.goalTitle || '',
    createdAt: new Date(),
    createdBy: createdBy || 'unknown',
    versionLabel: data.versionLabel || '',
  };

  await lpDoc.ref.collection('versions').doc(versionId).set(version);
  return { id: versionId, ...version };
}

async function getLearningPlanVersions(kidId, goalLibraryId) {
  const lpDoc = await _findLpDoc(kidId, goalLibraryId);
  if (!lpDoc) return [];

  const snapshot = await lpDoc.ref.collection('versions')
    .orderBy('createdAt', 'desc')
    .get();

  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

async function getLearningPlanVersion(kidId, goalLibraryId, versionId) {
  const lpDoc = await _findLpDoc(kidId, goalLibraryId);
  if (!lpDoc) return null;

  const vDoc = await lpDoc.ref.collection('versions').doc(versionId).get();
  if (!vDoc.exists) return null;
  return { id: vDoc.id, ...vDoc.data() };
}

async function deleteLearningPlanVersion(kidId, goalLibraryId, versionId) {
  const lpDoc = await _findLpDoc(kidId, goalLibraryId);
  if (!lpDoc) throw new Error('Learning plan not found');

  await lpDoc.ref.collection('versions').doc(versionId).delete();
  return { deleted: true };
}

async function restoreLearningPlanVersion(kidId, goalLibraryId, versionId, restoredBy) {
  const lpDoc = await _findLpDoc(kidId, goalLibraryId);
  if (!lpDoc) throw new Error('Learning plan not found');

  const vDoc = await lpDoc.ref.collection('versions').doc(versionId).get();
  if (!vDoc.exists) throw new Error('Version not found');

  const vData = vDoc.data();
  const updateData = {
    tables: vData.tables || [],
    goalTitle: vData.goalTitle || '',
    updatedAt: new Date(),
    updatedBy: restoredBy || 'unknown',
  };

  await lpDoc.ref.update(updateData);
  return { id: lpDoc.id, ...lpDoc.data(), ...updateData };
}

// ==================== CATEGORY LP TEMPLATES ====================

const VALID_CATEGORY_IDS = ['motor-gross', 'motor-fine', 'language', 'play-social', 'cognitive', 'adl', 'general'];

async function getAllCategoryLpTemplates() {
  const db = getDb();
  const snapshot = await db.collection('categoryLpTemplates').get();
  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

async function getCategoryLpTemplate(categoryId) {
  const db = getDb();
  const doc = await db.collection('categoryLpTemplates').doc(categoryId).get();
  if (!doc.exists) return null;
  return { id: doc.id, ...doc.data() };
}

async function saveCategoryLpTemplate(categoryId, data) {
  if (!VALID_CATEGORY_IDS.includes(categoryId)) {
    throw new Error('Invalid category ID');
  }
  const db = getDb();
  const docData = {
    tables: data.tables || [],
    updatedAt: new Date(),
  };
  await db.collection('categoryLpTemplates').doc(categoryId).set(docData, { merge: true });
  return { id: categoryId, ...docData };
}

async function deleteCategoryLpTemplate(categoryId) {
  const db = getDb();
  await db.collection('categoryLpTemplates').doc(categoryId).delete();
}

// ==================== GOAL DATA COLLECTION ====================

async function getGoalDataEntries(kidId, goalLibraryId) {
  const db = getDb();
  const snapshot = await db.collection('kidGoalDataEntries')
    .where('kidId', '==', kidId)
    .where('goalLibraryId', '==', goalLibraryId)
    .orderBy('sessionDate', 'desc')
    .get();

  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

async function addGoalDataEntry(kidId, goalLibraryId, data) {
  const db = getDb();
  const id = uuidv4();
  const entry = {
    kidId,
    goalLibraryId,
    goalTitle: data.goalTitle || '',
    sessionDate: data.sessionDate ? new Date(data.sessionDate) : new Date(),
    practitionerId: data.practitionerId || null,
    tables: data.tables || [],
    status: data.status || 'filled',
    sessionFormId: data.sessionFormId || null,
    createdAt: new Date(),
  };

  await db.collection('kidGoalDataEntries').doc(id).set(entry);
  return { id, ...entry };
}

async function updateGoalDataEntry(kidId, goalLibraryId, entryId, data, requesterId) {
  const db = getDb();
  const doc = await db.collection('kidGoalDataEntries').doc(entryId).get();
  if (!doc.exists) throw new Error('Entry not found');
  const existing = doc.data();
  if (existing.kidId !== kidId || existing.goalLibraryId !== goalLibraryId) {
    throw new Error('Entry does not belong to this kid/goal');
  }
  const updates = {
    tables: data.tables || [],
    status: 'filled',
    updatedAt: new Date(),
    updatedBy: requesterId || null,
  };
  // Set filledBy only on first fill (pending → filled), never overwrite
  if (existing.status === 'pending' && requesterId) {
    updates.filledBy = requesterId;
  }
  await doc.ref.update(updates);
  return { id: entryId, ...existing, ...updates };
}

async function getPendingDcForms(kidId) {
  const db = getDb();
  const snapshot = await db.collection('kidGoalDataEntries')
    .where('kidId', '==', kidId)
    .where('status', '==', 'pending')
    .orderBy('sessionDate', 'desc')
    .get();
  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

async function getAllDcEntries(kidId) {
  const db = getDb();
  const snapshot = await db.collection('kidGoalDataEntries')
    .where('kidId', '==', kidId)
    .orderBy('sessionDate', 'desc')
    .get();
  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

async function bulkAddGoalDataEntries(kidId, goalLibraryId, entries) {
  const db = getDb();
  const saved = [];
  for (const entry of entries) {
    const id = uuidv4();
    const doc = {
      kidId,
      goalLibraryId,
      goalTitle: entry.goalTitle || '',
      sessionDate: entry.sessionDate ? new Date(entry.sessionDate) : new Date(),
      practitionerId: entry.practitionerId || null,
      tables: entry.tables || [],
      createdAt: new Date(),
    };
    await db.collection('kidGoalDataEntries').doc(id).set(doc);
    saved.push({ id, ...doc });
  }
  return saved;
}

// ==================== GOAL LIBRARY LINK MIGRATION ====================
// Finds orphaned goals (missing libraryItemId) and links them by title match.
// ONLY writes libraryItemId — nothing else on the goal is changed.
async function migrateGoalLibraryLinks(kidId) {
  const db = getDb();

  // 1. Fetch all active goals for this kid that are missing libraryItemId
  const goalsSnap = await db.collection('goals')
    .where('kidId', '==', kidId)
    .where('isActive', '==', true)
    .get();

  const orphaned = goalsSnap.docs
    .map(d => ({ id: d.id, ...d.data() }))
    .filter(g => !g.libraryItemId);

  if (orphaned.length === 0) {
    return { matched: [], unmatched: [] };
  }

  // 2. Load the entire goal library (global collection)
  const librarySnap = await db.collection('goalsLibrary').get();
  // Build a lookup: normalised title → libraryItemId
  const titleToLibId = new Map();
  librarySnap.docs.forEach(d => {
    const title = (d.data().title || '').trim().toLowerCase();
    if (title) titleToLibId.set(title, d.id);
  });

  // 3. Match & update
  const matched = [];
  const unmatched = [];

  for (const goal of orphaned) {
    const normalised = (goal.title || '').trim().toLowerCase();
    const libId = titleToLibId.get(normalised);

    if (libId) {
      // SAFE: update ONLY libraryItemId
      await db.collection('goals').doc(goal.id).update({ libraryItemId: libId });
      matched.push({ goalId: goal.id, title: goal.title, libraryItemId: libId });
    } else {
      unmatched.push({ goalId: goal.id, title: goal.title });
    }
  }

  return { matched, unmatched };
}

async function deleteGoalDataEntry(kidId, goalLibraryId, entryId) {
  const db = getDb();
  const doc = await db.collection('kidGoalDataEntries').doc(entryId).get();
  if (!doc.exists) throw new Error('Entry not found');
  const data = doc.data();
  if (data.kidId !== kidId || data.goalLibraryId !== goalLibraryId) {
    throw new Error('Entry does not belong to this kid/goal');
  }
  await doc.ref.delete();
}

// ==================== GOAL FORM FILE UPLOAD (Claude extraction) ====================

const Anthropic = require('@anthropic-ai/sdk');
const mammoth = require('mammoth');

// Normalize a goal form template (handles both old flat {columns:[]} and new {tables:[{id,type,columns}]} format)
function normalizeTemplateBlocks(tmpl) {
  if (!tmpl) return [];
  if (Array.isArray(tmpl.tables) && tmpl.tables.length > 0) return tmpl.tables;
  if (Array.isArray(tmpl.columns) && tmpl.columns.length > 0) {
    return [{ id: 'default', type: 'horizontal', columns: tmpl.columns }];
  }
  return [];
}

async function extractGoalFormFromFile(goalLibraryId, fileBuffer, { formType, updateStructure }) {
  console.log('[upload] extractGoalFormFromFile start', { goalLibraryId, formType, updateStructure });

  // 1. Extract plain text from the .doc/.docx file
  const { value: docText } = await mammoth.extractRawText({ buffer: fileBuffer });

  if (!docText || docText.trim().length < 10) {
    throw new Error('לא ניתן לחלץ טקסט מהקובץ');
  }
  console.log('[upload] extracted text length:', docText.length);

  // 2. Fetch goal library item (or category LP template) to get goal title + current template
  const db = getDb();
  const isCategoryLp = goalLibraryId.startsWith('cat__');
  let goalTitle, currentTemplate;

  if (isCategoryLp) {
    const categoryId = goalLibraryId.slice(5); // remove "cat__"
    const CATEGORY_NAMES = { 'motor-gross': 'מוטוריקה גסה', 'motor-fine': 'מוטוריקה עדינה', 'language': 'שפה/תקשורת', 'play-social': 'משחק/חברה', 'cognitive': 'קוגנטיבי', 'adl': 'ADL', 'general': 'כללי' };
    goalTitle = CATEGORY_NAMES[categoryId] || categoryId;
    const catDoc = await db.collection('categoryLpTemplates').doc(categoryId).get();
    currentTemplate = catDoc.exists ? { tables: catDoc.data().tables || [] } : null;
  } else {
    const libDoc = await db.collection('goalsLibrary').doc(goalLibraryId).get();
    if (!libDoc.exists) throw new Error('Goal library item not found');
    const libData = libDoc.data();
    goalTitle = libData.title || '';
    currentTemplate = formType === 'lp' ? libData.learningPlanTemplate : libData.dataCollectionTemplate;
  }

  // Normalize to blocks — supports both old flat format and new multi-table format
  const templateBlocks = normalizeTemplateBlocks(currentTemplate);

  console.log('[upload] goal:', goalTitle, 'blocks:', templateBlocks.length);

  // 3. Build Claude prompt — describe ALL blocks so Claude can fill both vertical and horizontal
  let blocksDescription;
  if (templateBlocks.length > 0) {
    blocksDescription = `הטבלאות בתבנית הנוכחית:\n${JSON.stringify(templateBlocks.map(b => ({
      id: b.id, type: b.type, title: b.title || '', columns: b.columns
    })), null, 2)}\n\nסוגי טבלאות: vertical = שדות בודדים (שורה אחת, key-value), horizontal = טבלה עם מספר שורות (רשימת פריטים).`;
  } else {
    blocksDescription = 'אין תבנית עמודות קיימת — אתה צריך להציע מבנה חדש.';
  }

  let systemPrompt;
  let userPrompt;

  if (formType === 'lp') {
    systemPrompt = updateStructure
      ? `אתה מחלץ נתונים מתוכנית למידה (LP) של ABA לפי מטרה טיפולית.
${blocksDescription}

החזר JSON בפורמט הבא:
{
  "tables": [
    { "tableId": "block_id", "columns": [/* עמודות מעודכנות אם המבנה שונה */], "rows": [{ "col_id": "ערך", ... }] },
    ...
  ]
}

כל עמודה חדשה: id (string ללא רווחים), label (string עברי), type ("text"|"date"|"options"), options: string[] (רק עבור type options).
טבלת vertical = שורה אחת עם ערכים. טבלת horizontal = מספר שורות.
אם המבנה תואם — השתמש ב-columns הקיימים ללא שינוי (החזר columns: null עבור אותה טבלה).
שים לב: הקובץ כולל בדרך כלל חלק עליון עם שדות (שם, גירוי, תגובה, רמזים) — זו טבלה vertical. ולמטה רשימת פריטים — זו טבלה horizontal.
החזר ONLY JSON תקין, ללא הסברים.`
      : `אתה מחלץ נתונים מתוכנית למידה (LP) של ABA לפי מטרה טיפולית.
${blocksDescription}

החזר JSON בפורמט הבא:
{ "tables": [{ "tableId": "block_id", "rows": [{ "col_id": "ערך", ... }] }, ...] }

השתמש ב-id של הטבלאות והעמודות הקיימות בלבד. שורה ריקה = "".
טבלת vertical = שורה אחת בלבד. טבלת horizontal = מספר שורות.
שים לב: הקובץ כולל בדרך כלל חלק עליון עם שדות (שם, גירוי, תגובה, רמזים) — זו טבלה vertical. ולמטה רשימת פריטים — זו טבלה horizontal.
החזר ONLY JSON תקין.`;

    userPrompt = `מטרה: ${goalTitle}\n\nתוכן הקובץ:\n${docText}`;
  } else {
    // DC keeps the old single-block logic — entries are always horizontal
    const targetBlock = templateBlocks.find(b => b.type === 'horizontal') || templateBlocks[0] || null;
    const targetBlockId = targetBlock ? targetBlock.id : 'uploaded';
    const currentColumns = targetBlock ? (targetBlock.columns || []) : [];
    const columnDescription = currentColumns.length > 0
      ? `העמודות הנוכחיות של הטבלה "${targetBlockId}":\n${JSON.stringify(currentColumns, null, 2)}`
      : 'אין תבנית עמודות קיימת.';

    systemPrompt = updateStructure
      ? `אתה מחלץ רשומות איסוף נתונים (DC) של ABA לפי מטרה טיפולית.
${columnDescription}

החזר JSON בפורמט הבא:
{
  "columns": [/* עמודות מעודכנות אם המבנה שונה */],
  "entries": [{ "sessionDate": "YYYY-MM-DD", "col_id": "ערך", ... }, ...]
}

כל עמודה חדשה: id, label, type ("text"|"date"|"options"), options[].
sessionDate = YYYY-MM-DD. אם חסר תאריך — השתמש בתאריך היום.
החזר ONLY JSON תקין.`
      : `אתה מחלץ רשומות איסוף נתונים (DC) של ABA לפי מטרה טיפולית.
${columnDescription}

החזר JSON בפורמט הבא:
{ "entries": [{ "sessionDate": "YYYY-MM-DD", "col_id": "ערך", ... }, ...] }

השתמש ב-id העמודות הקיימות בלבד. sessionDate = YYYY-MM-DD. החזר ONLY JSON תקין.`;

    userPrompt = `מטרה: ${goalTitle}\n\nתוכן הקובץ:\n${docText}`;
  }

  // 4. Call Claude
  console.log('[upload] calling Claude API...');
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const message = await client.messages.create({
    model: 'claude-sonnet-4-5',
    max_tokens: 4096,
    system: systemPrompt,
    messages: [{ role: 'user', content: userPrompt }],
  });

  const rawText = message.content[0]?.text || '';
  console.log('[upload] Claude response length:', rawText.length, 'preview:', rawText.slice(0, 120));

  // 5. Parse Claude's JSON response (strip markdown fences if present)
  const jsonMatch = rawText.match(/```(?:json)?\s*([\s\S]*?)```/) || rawText.match(/(\{[\s\S]*\})/);
  const jsonText = jsonMatch ? jsonMatch[1] : rawText;

  let parsed;
  try {
    parsed = JSON.parse(jsonText.trim());
  } catch {
    throw new Error('Claude לא החזיר JSON תקין: ' + rawText.slice(0, 200));
  }

  console.log('[upload] parsed keys:', Object.keys(parsed));

  // LP now returns tables array; DC keeps old format
  if (formType === 'lp' && parsed.tables) {
    console.log('[upload] LP tables:', parsed.tables.length, parsed.tables.map(t => ({ id: t.tableId, rows: t.rows?.length })));
    return {
      goalTitle,
      formType,
      tables: parsed.tables,  // [{ tableId, columns?, rows }]
      // Legacy fields for backward compat
      targetBlockId: parsed.tables[0]?.tableId || 'uploaded',
      columns: null,
      rows: null,
      entries: null,
    };
  }

  // Fallback for old single-block LP response or DC
  const targetBlock = templateBlocks.find(b => b.type === 'horizontal') || templateBlocks[0] || null;
  const targetBlockId = targetBlock ? targetBlock.id : 'uploaded';

  return {
    goalTitle,
    formType,
    targetBlockId,
    columns: parsed.columns || null,
    rows: parsed.rows || null,
    entries: parsed.entries || null,
  };
}

async function addGoalLibraryItem(data) {
  const db = getDb();
  const title = (data.title || '').trim();
  if (!title) throw new Error('Title is required');

  const validCatIds = GOAL_CATEGORIES.map(c => c.id);
  if (!validCatIds.includes(data.categoryId)) throw new Error('Invalid categoryId');

  // Check for duplicate
  const existing = await db.collection('goalsLibrary')
    .where('title', '==', title)
    .where('categoryId', '==', data.categoryId)
    .limit(1)
    .get();
  if (!existing.empty) throw new Error('Goal already exists in library');

  const id = uuidv4();
  const item = { title, categoryId: data.categoryId, usageCount: 0 };
  await db.collection('goalsLibrary').doc(id).set(item);
  return { id, ...item };
}

// ==================== SESSIONS ====================

async function getAllSessionsForAdmin(adminId, filters = {}) {
  const db = getDb();
  const kidsSnap = await db.collection('kids').where('adminId', '==', adminId).get();
  const kidIds = kidsSnap.docs.map(d => d.id);

  const byId = {};

  // Sessions linked to admin's kids (covers legacy sessions without adminId field)
  for (let i = 0; i < kidIds.length; i += 30) {
    const batch = kidIds.slice(i, i + 30);
    const snap = await db.collection('sessions').where('kidId', 'in', batch).get();
    for (const d of snap.docs) byId[d.id] = { id: d.id, ...d.data() };
  }

  // Sessions created by this admin (custom/external, may have no kidId)
  const adminSnap = await db.collection('sessions').where('adminId', '==', adminId).get();
  for (const d of adminSnap.docs) byId[d.id] = { id: d.id, ...d.data() };

  const toMs = (v) => v?.seconds ? v.seconds * 1000 : new Date(v).getTime();
  let sessions = Object.values(byId);
  if (filters.from) {
    const fromMs = new Date(filters.from).getTime();
    sessions = sessions.filter(s => toMs(s.scheduledDate) >= fromMs);
  }
  if (filters.to) {
    const toD = new Date(filters.to);
    toD.setHours(23, 59, 59, 999);
    const toMsV = toD.getTime();
    sessions = sessions.filter(s => toMs(s.scheduledDate) <= toMsV);
  }
  return sessions;
}

async function getSessionsForKid(kidId, filters = {}) {
  const db = getDb();
  let query = db.collection('sessions').where('kidId', '==', kidId);

  if (filters.status) {
    query = query.where('status', '==', filters.status);
  }

  const snapshot = await query.get();
  let sessions = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

  // Filter by date range if specified
  if (filters.from) {
    const fromDate = new Date(filters.from);
    sessions = sessions.filter(s => new Date(s.scheduledDate) >= fromDate);
  }
  if (filters.to) {
    const toDate = new Date(filters.to);
    sessions = sessions.filter(s => new Date(s.scheduledDate) <= toDate);
  }

  return sessions;
}

async function scheduleSession(kidId, data, adminId) {
  const db = getDb();
  const sessionId = uuidv4();

  const session = {
    kidId,
    therapistId: data.therapistId || null,
    scheduledDate: new Date(data.scheduledDate),
    type: data.type || 'therapy',
    status: 'scheduled',
    formId: null,
    customTitle: data.customTitle || null,
    title: data.title || null,
    notes: data.notes || null,
    adminId: adminId || null,
    createdAt: new Date(),
  };

  await db.collection('sessions').doc(sessionId).set(session);
  return { id: sessionId, ...session };
}

async function scheduleCustomSession(adminId, data) {
  const db = getDb();
  const base = {
    kidId: data.kidId || null,
    therapistId: data.therapistId || null,
    type: data.type || 'meeting',
    status: 'scheduled',
    formId: null,
    customTitle: data.customTitle || null,
    title: data.title || null,
    notes: data.notes || null,
    adminId: adminId || null,
    createdAt: new Date(),
  };

  if (data.until) {
    const start = new Date(data.scheduledDate);
    const end = new Date(data.until);
    const created = [];
    const cur = new Date(start);
    while (cur <= end) {
      const id = uuidv4();
      const session = { ...base, scheduledDate: new Date(cur) };
      await db.collection('sessions').doc(id).set(session);
      created.push({ id, ...session });
      cur.setDate(cur.getDate() + 7);
    }
    return created;
  }

  const sessionId = uuidv4();
  const session = { ...base, scheduledDate: new Date(data.scheduledDate) };
  await db.collection('sessions').doc(sessionId).set(session);
  return { id: sessionId, ...session };
}

async function scheduleRecurringSessions(kidId, data) {
  const db = getDb();
  const { scheduledDate, type, therapistId, until } = data;

  const start = new Date(scheduledDate);
  const end = new Date(until);
  const weekday = start.getDay(); // 0=Sun … 6=Sat

  const sessions = [];
  const cur = new Date(start);
  while (cur <= end) {
    const sessionId = uuidv4();
    const session = {
      kidId,
      therapistId: therapistId || null,
      scheduledDate: new Date(cur),
      type: type || 'therapy',
      status: 'scheduled',
      formId: null,
      createdAt: new Date(),
    };
    await db.collection('sessions').doc(sessionId).set(session);
    sessions.push({ id: sessionId, ...session });
    // Advance by 7 days to same weekday next week
    cur.setDate(cur.getDate() + 7);
  }
  return sessions;
}

async function updateSession(id, data) {
  const db = getDb();
  const updates = {};

  if (data.therapistId !== undefined) updates.therapistId = data.therapistId;
  if (data.scheduledDate !== undefined) updates.scheduledDate = new Date(data.scheduledDate);
  if (data.status !== undefined) updates.status = data.status;
  if (data.formId !== undefined) updates.formId = data.formId;
  if (data.type !== undefined) updates.type = data.type;
  if (data.customTitle !== undefined) updates.customTitle = data.customTitle;
  if (data.title !== undefined) updates.title = data.title;
  if (data.notes !== undefined) updates.notes = data.notes;
  if (data.kidId !== undefined) updates.kidId = data.kidId;

  await db.collection('sessions').doc(id).update(updates);

  // Sync linked form's sessionDate (and practitionerId) when session changes
  if (data.scheduledDate !== undefined || data.therapistId !== undefined) {
    const formSnap = await db.collection('sessionForms').where('sessionId', '==', id).limit(1).get();
    if (!formSnap.empty) {
      const formUpdates = { updatedAt: new Date() };
      if (data.scheduledDate !== undefined) formUpdates.sessionDate = new Date(data.scheduledDate);
      if (data.therapistId !== undefined) formUpdates.practitionerId = data.therapistId;
      await formSnap.docs[0].ref.update(formUpdates);
    }
    const meetingSnap = await db.collection('meetingForms').where('sessionId', '==', id).limit(1).get();
    if (!meetingSnap.empty && data.scheduledDate !== undefined) {
      await meetingSnap.docs[0].ref.update({ sessionDate: new Date(data.scheduledDate), updatedAt: new Date() });
    }
  }

  const doc = await db.collection('sessions').doc(id).get();
  return { id: doc.id, ...doc.data() };
}

async function deleteSession(id) {
  const db = getDb();

  const sessionDoc = await db.collection('sessions').doc(id).get();
  if (sessionDoc.exists) {
    const { formId, type } = sessionDoc.data();
    if (formId) {
      const collection = type === 'meeting' ? 'meetingForms' : 'sessionForms';
      await db.collection(collection).doc(formId).delete();
    }
  }

  await db.collection('sessions').doc(id).delete();
}

async function getSessionAlerts(adminId) {
  const db = getDb();

  // Get sessions that are past scheduled date but don't have a form
  const now = new Date();

  // Get all kids for this admin to filter sessions
  const kidsSnapshot = await db.collection('kids')
    .where('adminId', '==', adminId)
    .get();
  const kidIds = kidsSnapshot.docs.map(doc => doc.id);

  if (kidIds.length === 0) return [];

  const snapshot = await db.collection('sessions')
    .where('status', 'in', ['scheduled', 'pending_form'])
    .where('kidId', 'in', kidIds.slice(0, 10)) // Firestore 'in' limit is 10
    .get();

  const alerts = snapshot.docs
    .map(doc => ({ id: doc.id, ...doc.data() }))
    .filter(s => new Date(s.scheduledDate) < now);

  return alerts;
}

// ==================== FORMS ====================

async function getFormsForKid(kidId, filters = {}) {
  const db = getDb();
  const snapshot = await db.collection('sessionForms')
    .where('kidId', '==', kidId)
    .get();

  let forms = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

  if (filters.weekOf) {
    const weekDate = new Date(filters.weekOf);
    const dayOfWeek = weekDate.getDay();
    const sunday = new Date(weekDate);
    sunday.setDate(weekDate.getDate() - dayOfWeek);
    sunday.setHours(0, 0, 0, 0);
    const saturday = new Date(sunday);
    saturday.setDate(sunday.getDate() + 6);
    saturday.setHours(23, 59, 59, 999);

    forms = forms.filter(f => {
      const fDate = f.sessionDate?.seconds
        ? new Date(f.sessionDate.seconds * 1000)
        : new Date(f.sessionDate);
      return fDate >= sunday && fDate <= saturday;
    });
  }

  return forms;
}

async function getFormById(id) {
  const db = getDb();
  const doc = await db.collection('sessionForms').doc(id).get();
  if (!doc.exists) return null;
  return { id: doc.id, ...doc.data() };
}

async function getFormForSession(sessionId) {
  const db = getDb();
  const snapshot = await db.collection('sessionForms')
    .where('sessionId', '==', sessionId)
    .limit(1)
    .get();

  if (snapshot.empty) return null;
  const doc = snapshot.docs[0];
  return { id: doc.id, ...doc.data() };
}

async function submitForm(data) {
  const db = getDb();
  const formId = uuidv4();
  const sessionDate = new Date(data.sessionDate);

  let sessionId = data.sessionId;

  // If no session provided, create one automatically
  if (!sessionId) {
    sessionId = uuidv4();
    const session = {
      kidId: data.kidId,
      therapistId: data.practitionerId || null,
      scheduledDate: sessionDate,
      status: 'completed',
      formId,
      createdAt: new Date(),
    };
    await db.collection('sessions').doc(sessionId).set(session);
  }

  const form = {
    sessionId,
    kidId: data.kidId,
    practitionerId: data.practitionerId,
    sessionDate,
    cooperation: data.cooperation,
    sessionDuration: data.sessionDuration,
    sittingDuration: data.sittingDuration,
    mood: data.mood || '',
    concentrationLevel: data.concentrationLevel || '',
    newReinforcers: data.newReinforcers || '',
    wordsProduced: data.wordsProduced || '',
    breakActivities: data.breakActivities || '',
    endOfSessionActivity: data.endOfSessionActivity || '',
    successes: data.successes || '',
    difficulties: data.difficulties || '',
    notes: data.notes || '',
    goalsWorkedOn: data.goalsWorkedOn || [],
    additionalGoals: data.additionalGoals || [],
    customFields: data.customFields || {},
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  await db.collection('sessionForms').doc(formId).set(form);

  // Update session status if it was an existing session
  if (data.sessionId) {
    await db.collection('sessions').doc(data.sessionId).update({
      status: 'completed',
      formId,
    });
  }

  // Auto-create pending DC entries for goals that have DC templates
  const goalsWorkedOn = data.goalsWorkedOn || [];
  if (goalsWorkedOn.length > 0) {
    try {
      const goals = await getGoalsForKid(data.kidId);
      console.log('[submitForm] Auto-DC: goalsWorkedOn=', goalsWorkedOn.length, 'totalGoals=', goals.length);
      for (const snapshot of goalsWorkedOn) {
        const goal = goals.find(g => g.id === snapshot.goalId);
        console.log('[submitForm] Auto-DC: goalId=', snapshot.goalId, 'found=', !!goal, 'libraryItemId=', goal?.libraryItemId, 'hasDcTemplate=', !!goal?.dataCollectionTemplate);
        if (!goal || !goal.libraryItemId) continue;
        const dcBlocks = normalizeTemplateBlocks(goal.dataCollectionTemplate);
        console.log('[submitForm] Auto-DC: dcBlocks=', dcBlocks.length, 'hasColumns=', dcBlocks.some(b => b.columns && b.columns.length > 0));
        if (dcBlocks.length === 0 || !dcBlocks.some(b => b.columns && b.columns.length > 0)) continue;
        console.log('[submitForm] Auto-DC: Creating pending entry for goal', goal.title);
        await addGoalDataEntry(data.kidId, goal.libraryItemId, {
          goalTitle: goal.title,
          sessionDate: data.sessionDate,
          practitionerId: data.practitionerId || null,
          tables: [],
          status: 'pending',
          sessionFormId: formId,
        });
      }
    } catch (err) {
      console.error('[submitForm] Failed to auto-create pending DC entries:', err);
    }
  }

  return { id: formId, ...form };
}

async function createFormLink(kidId, sessionId) {
  const db = getDb();
  const token = uuidv4();

  await db.collection('formTokens').doc(token).set({
    kidId,
    sessionId: sessionId || null,
    createdAt: new Date(),
    used: false,
  });

  return { token, url: `/therapy/form/new?kidId=${kidId}&token=${token}${sessionId ? `&sessionId=${sessionId}` : ''}` };
}

async function updateForm(id, data) {
  const db = getDb();
  const updates = { updatedAt: new Date() };

  const allowedFields = [
    'practitionerId', 'sessionDate', 'cooperation', 'sessionDuration', 'sittingDuration',
    'mood', 'concentrationLevel', 'newReinforcers', 'wordsProduced', 'breakActivities',
    'endOfSessionActivity', 'successes', 'difficulties', 'notes',
    'goalsWorkedOn', 'additionalGoals', 'customFields'
  ];
  for (const field of allowedFields) {
    if (data[field] !== undefined) {
      updates[field] = field === 'sessionDate' ? new Date(data[field]) : data[field];
    }
  }

  await db.collection('sessionForms').doc(id).update(updates);
  const doc = await db.collection('sessionForms').doc(id).get();
  const form = doc.data();

  // Sync linked session's scheduledDate/therapistId when form changes
  if (form.sessionId && (data.sessionDate !== undefined || data.practitionerId !== undefined)) {
    const sessionUpdates = {};
    if (data.sessionDate !== undefined) sessionUpdates.scheduledDate = new Date(data.sessionDate);
    if (data.practitionerId !== undefined) sessionUpdates.therapistId = data.practitionerId;
    await db.collection('sessions').doc(form.sessionId).update(sessionUpdates);
  }

  // Auto-create pending DC entries for any goals that don't already have one for this form
  const goalsWorkedOn = form.goalsWorkedOn || [];
  if (goalsWorkedOn.length > 0) {
    try {
      const goals = await getGoalsForKid(form.kidId);
      // Find existing DC entries linked to this session form
      const existingDcSnap = await db.collection('kidGoalDataEntries')
        .where('sessionFormId', '==', id)
        .get();
      const existingGoalLibIds = new Set(existingDcSnap.docs.map(d => d.data().goalLibraryId));

      for (const snapshot of goalsWorkedOn) {
        const goal = goals.find(g => g.id === snapshot.goalId);
        if (!goal || !goal.libraryItemId) continue;
        // Skip if DC entry already exists for this goal+form
        if (existingGoalLibIds.has(goal.libraryItemId)) continue;
        const dcBlocks = normalizeTemplateBlocks(goal.dataCollectionTemplate);
        if (dcBlocks.length === 0 || !dcBlocks.some(b => b.columns && b.columns.length > 0)) continue;
        console.log('[updateForm] Auto-DC: Creating pending entry for goal', goal.title);
        await addGoalDataEntry(form.kidId, goal.libraryItemId, {
          goalTitle: goal.title,
          sessionDate: form.sessionDate.toDate ? form.sessionDate.toDate() : new Date(form.sessionDate),
          practitionerId: form.practitionerId || null,
          tables: [],
          status: 'pending',
          sessionFormId: id,
        });
      }
    } catch (err) {
      console.error('[updateForm] Failed to auto-create pending DC entries:', err);
    }
  }

  return { id: doc.id, ...form };
}

async function deleteForm(id) {
  const db = getDb();

  const formDoc = await db.collection('sessionForms').doc(id).get();
  if (!formDoc.exists) throw new Error('Form not found');

  const formData = formDoc.data();

  // Clear formId from associated session
  if (formData.sessionId) {
    const sessionDoc = await db.collection('sessions').doc(formData.sessionId).get();
    if (sessionDoc.exists) {
      await db.collection('sessions').doc(formData.sessionId).update({
        formId: null,
        status: 'scheduled',
      });
    }
  }

  await db.collection('sessionForms').doc(id).delete();
}

// Default form template sections
const DEFAULT_FORM_TEMPLATE = [
  { id: 'cooperation', label: 'שיתוף פעולה', type: 'percentage', order: 1, isDefault: true },
  { id: 'sessionDuration', label: 'משך הטיפול (דקות)', type: 'number', order: 2, isDefault: true },
  { id: 'sittingDuration', label: 'משך ישיבה (דקות)', type: 'number', order: 3, isDefault: true },
  { id: 'mood', label: 'מצב רוח', type: 'text', order: 4, isDefault: true },
  { id: 'concentrationLevel', label: 'רמת ריכוז / עייפות', type: 'text', order: 5, isDefault: true },
  { id: 'newReinforcers', label: 'מחזקים (חדשים)', type: 'text', order: 6, isDefault: true },
  { id: 'wordsProduced', label: 'מילים שהפיק', type: 'text', order: 7, isDefault: true },
  { id: 'breakActivities', label: 'פעילות בהפסקות', type: 'text', order: 8, isDefault: true },
  { id: 'endOfSessionActivity', label: 'פעילות סוף שיעור', type: 'text', order: 9, isDefault: true },
  { id: 'successes', label: 'הצלחות', type: 'text', order: 10, isDefault: true },
  { id: 'difficulties', label: 'קשיים', type: 'text', order: 11, isDefault: true },
  { id: 'notes', label: 'הערות', type: 'text', order: 12, isDefault: true },
];

async function getFormTemplate(kidId) {
  const db = getDb();
  const kidDoc = await db.collection('kids').doc(kidId).get();
  if (!kidDoc.exists) throw new Error('Kid not found');

  const kid = kidDoc.data();
  return kid.formTemplate || { sections: DEFAULT_FORM_TEMPLATE };
}

async function updateFormTemplate(kidId, template) {
  const db = getDb();
  if (!template.sections || !Array.isArray(template.sections)) {
    throw new Error('Invalid template: sections array required');
  }
  for (const section of template.sections) {
    if (!section.id || !section.label || !section.type || section.order === undefined) {
      throw new Error('Invalid section: id, label, type, and order are required');
    }
    if (!['text', 'number', 'percentage'].includes(section.type)) {
      throw new Error(`Invalid section type: ${section.type}`);
    }
  }

  await db.collection('kids').doc(kidId).update({
    formTemplate: { ...template, updatedAt: new Date() }
  });

  return { sections: template.sections, updatedAt: new Date() };
}

// ==================== SUMMARIES ====================

async function getSummariesForKid(kidId) {
  const db = getDb();
  const snap = await db.collection('summaries').where('kidId', '==', kidId).get();
  return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

async function getSummaryById(id) {
  const db = getDb();
  const doc = await db.collection('summaries').doc(id).get();
  if (!doc.exists) return null;
  return { id: doc.id, ...doc.data() };
}

async function createSummary(data) {
  const db = getDb();
  const id = uuidv4();
  const now = new Date();
  const summaryDoc = {
    kidId: data.kidId,
    adminId: data.adminId || null,
    title: data.title || '',
    content: data.content,
    fromDate: new Date(data.fromDate),
    toDate: new Date(data.toDate),
    createdAt: now,
    updatedAt: now,
  };
  await db.collection('summaries').doc(id).set(summaryDoc);
  return { id, ...summaryDoc };
}

async function updateSummary(id, data) {
  const db = getDb();
  const updates = {};
  const allowed = ['title', 'content', 'fromDate', 'toDate'];
  for (const key of allowed) {
    if (data[key] !== undefined) {
      updates[key] = (key === 'fromDate' || key === 'toDate') ? new Date(data[key]) : data[key];
    }
  }
  updates.updatedAt = new Date();
  await db.collection('summaries').doc(id).update(updates);
  return { id, ...updates };
}

async function deleteSummary(id) {
  const db = getDb();
  await db.collection('summaries').doc(id).delete();
}

// ==================== BOARD REQUESTS ====================

async function getBoardRequests() {
  const db = getDb();
  const snap = await db.collection('boardRequests').orderBy('submittedAt', 'desc').get();
  return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

async function updateBoardRequest(id, data) {
  const db = getDb();
  const allowed = ['status', 'createdBoardId'];
  const updates = {};
  for (const field of allowed) {
    if (data[field] !== undefined) updates[field] = data[field];
  }
  await db.collection('boardRequests').doc(id).update(updates);
  const doc = await db.collection('boardRequests').doc(id).get();
  return { id: doc.id, ...doc.data() };
}

async function deleteBoardRequest(id) {
  const db = getDb();
  await db.collection('boardRequests').doc(id).delete();
}

// ==================== CREW HOURS ====================

async function getCrewHours(adminId, { from, to, kidId, filterPractitionerId } = {}) {
  const db = getDb();

  // Get admin's kids (or filter to specific kid)
  let kidIds;
  if (kidId) {
    kidIds = [kidId];
  } else {
    const kidsSnap = await db.collection('kids')
      .where('adminId', '==', adminId)
      .get();
    kidIds = kidsSnap.docs.map(d => d.id);
  }

  if (kidIds.length === 0) return [];

  // Firestore 'in' queries are limited to 30 items, batch if needed
  const allForms = [];
  for (let i = 0; i < kidIds.length; i += 30) {
    const batch = kidIds.slice(i, i + 30);
    const snap = await db.collection('sessionForms')
      .where('kidId', 'in', batch)
      .get();
    allForms.push(...snap.docs.map(d => ({ id: d.id, ...d.data() })));
  }

  // Parse dates and filter by range
  const fromDate = from ? new Date(from) : null;
  const toDate = to ? new Date(to) : null;
  if (toDate) toDate.setHours(23, 59, 59, 999);

  const filtered = allForms.filter(f => {
    if (!f.practitionerId || !f.sessionDuration) return false;
    if (filterPractitionerId && f.practitionerId !== filterPractitionerId) return false;
    const d = f.sessionDate?.seconds
      ? new Date(f.sessionDate.seconds * 1000)
      : new Date(f.sessionDate);
    if (fromDate && d < fromDate) return false;
    if (toDate && d > toDate) return false;
    return true;
  });

  // Aggregate by practitioner
  const byPractitioner = {};
  for (const f of filtered) {
    if (!byPractitioner[f.practitionerId]) {
      byPractitioner[f.practitionerId] = { totalMinutes: 0, sessionCount: 0, kids: {}, sessions: [] };
    }
    const entry = byPractitioner[f.practitionerId];
    const duration = Number(f.sessionDuration) || 0;
    const sessionDate = f.sessionDate?.seconds
      ? new Date(f.sessionDate.seconds * 1000)
      : new Date(f.sessionDate);
    entry.totalMinutes += duration;
    entry.sessionCount += 1;
    entry.sessions.push({
      date: sessionDate.toISOString(),
      duration,
      kidId: f.kidId,
    });
    if (!entry.kids[f.kidId]) entry.kids[f.kidId] = { totalMinutes: 0, sessionCount: 0 };
    entry.kids[f.kidId].totalMinutes += duration;
    entry.kids[f.kidId].sessionCount += 1;
  }

  // Fetch practitioner names
  const practitionerIds = Object.keys(byPractitioner);
  const practitionerMap = {};
  for (let i = 0; i < practitionerIds.length; i += 30) {
    const batch = practitionerIds.slice(i, i + 30);
    const snap = await db.getAll(...batch.map(id => db.collection('practitioners').doc(id)));
    for (const doc of snap) {
      if (doc.exists) practitionerMap[doc.id] = { id: doc.id, ...doc.data() };
    }
  }

  // Fetch kid names
  const allKidIds = [...new Set(filtered.map(f => f.kidId))];
  const kidMap = {};
  for (let i = 0; i < allKidIds.length; i += 30) {
    const batch = allKidIds.slice(i, i + 30);
    const snap = await db.getAll(...batch.map(id => db.collection('kids').doc(id)));
    for (const doc of snap) {
      if (doc.exists) kidMap[doc.id] = doc.data().name || doc.id;
    }
  }

  // Build result — group by practitioner name (not ID) so deleted+recreated practitioners merge
  const byName = {};
  for (const pid of practitionerIds) {
    if (!practitionerMap[pid]) continue;
    const name = practitionerMap[pid].name;
    const type = practitionerMap[pid].type || '';
    if (!byName[name]) {
      byName[name] = { practitionerId: pid, practitionerType: type, totalMinutes: 0, sessionCount: 0, kids: {}, sessions: [] };
    }
    const group = byName[name];
    group.totalMinutes += byPractitioner[pid].totalMinutes;
    group.sessionCount += byPractitioner[pid].sessionCount;
    for (const [kid, data] of Object.entries(byPractitioner[pid].kids)) {
      if (!group.kids[kid]) group.kids[kid] = { totalMinutes: 0, sessionCount: 0 };
      group.kids[kid].totalMinutes += data.totalMinutes;
      group.kids[kid].sessionCount += data.sessionCount;
    }
    group.sessions.push(...byPractitioner[pid].sessions);
  }

  return Object.entries(byName).map(([name, group]) => ({
    practitionerId: group.practitionerId,
    practitionerName: name,
    practitionerType: group.practitionerType,
    totalMinutes: group.totalMinutes,
    sessionCount: group.sessionCount,
    kids: Object.entries(group.kids).map(([kid, data]) => ({
      kidId: kid,
      kidName: kidMap[kid] || kid,
      totalMinutes: data.totalMinutes,
      sessionCount: data.sessionCount,
    })),
    sessions: group.sessions
      .map(s => ({ ...s, kidName: kidMap[s.kidId] || s.kidId }))
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()),
  })).sort((a, b) => b.totalMinutes - a.totalMinutes);
}

// ==================== INIT ====================

async function initializeSuperAdmin() {
  const db = getDb();
  const adminId = 'michal-super-admin';

  // Ensure practitioners doc exists
  const doc = await db.collection('practitioners').doc(adminId).get();
  if (!doc.exists) {
    await db.collection('practitioners').doc(adminId).set({
      name: 'מיכל',
      type: 'מנתחת התנהגות',
      isSuperAdmin: true,
      createdAt: new Date(),
    });
    console.log('Created super admin: מיכל');
  }

  // Ensure adminKeys entry exists for the super admin passkey
  const keySnapshot = await db.collection('adminKeys')
    .where('adminId', '==', adminId)
    .limit(1)
    .get();
  if (keySnapshot.empty) {
    await db.collection('adminKeys').add({
      key: '6724',
      adminId,
      name: 'מיכל',
      isSuperAdmin: true,
      active: true,
      createdAt: new Date(),
    });
    console.log('Seeded super admin passkey');
  } else {
    // Fix name if it was seeded as 'Super Admin'
    const keyDoc = keySnapshot.docs[0];
    if (keyDoc.data().name === 'Super Admin') {
      await keyDoc.ref.update({ name: 'מיכל' });
      console.log('Updated super admin name to מיכל');
    }
  }
}

async function initializeGoalCategories() {
  const db = getDb();

  for (const cat of GOAL_CATEGORIES) {
    const doc = await db.collection('goalCategories').doc(cat.id).get();
    if (!doc.exists) {
      await db.collection('goalCategories').doc(cat.id).set(cat);
    }
  }
  console.log('Goal categories initialized');
}

// ==================== UPDATE KID ====================

async function updateKid(id, data) {
  const db = getDb();
  const updates = {};
  const allowedFields = [
    'name', 'age', 'gender', 'imageName',
    // Board layout & tasks
    'boardLayout', 'tasks',
    // Board section labels
    'headerLabel', 'savingsLabel', 'regularTasksHeader', 'bonusTasksHeader', 'calmDownHeader',
    // Kid profile
    'kidDescription', 'behaviorGoals', 'personalInfo',
    // Board settings
    'dailyReward', 'coinStyle', 'coinImageName', 'colorSchema',
    'showDino', 'soundsEnabled', 'builderPin',
    // Mini-games: [{ id, enabled, config }] — see src/games/registry.ts
    'games',
    // Teaching videos: [{ id, enabled }] — see src/videos/registry.ts
    'videos',
  ];
  for (const field of allowedFields) {
    if (data[field] !== undefined) updates[field] = data[field];
  }
  await db.collection('kids').doc(id).update(updates);
  const doc = await db.collection('kids').doc(id).get();
  return { id: doc.id, ...doc.data() };
}

// ==================== MEETING FORMS ====================

async function getMeetingFormsForKid(kidId) {
  const db = getDb();
  const snap = await db.collection('meetingForms').where('kidId', '==', kidId).get();
  return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

async function getMeetingFormById(id) {
  const db = getDb();
  const doc = await db.collection('meetingForms').doc(id).get();
  if (!doc.exists) return null;
  return { id: doc.id, ...doc.data() };
}

async function submitMeetingForm(data) {
  const db = getDb();
  const formId = uuidv4();
  const sessionDate = new Date(data.sessionDate);

  let sessionId = data.sessionId;
  if (!sessionId) {
    sessionId = uuidv4();
    await db.collection('sessions').doc(sessionId).set({
      kidId: data.kidId,
      therapistId: null,
      scheduledDate: sessionDate,
      type: 'meeting',
      status: 'completed',
      formId,
      createdAt: new Date(),
    });
  }

  const form = {
    sessionId,
    kidId: data.kidId,
    sessionDate,
    visibility: normalizeMeetingVisibility(data.visibility),
    attendees: data.attendees || [],
    goalsWorkedOn: data.goalsWorkedOn || [],
    additionalGoals: data.additionalGoals || [],
    generalNotes: data.generalNotes || '',
    behaviorNotes: data.behaviorNotes || '',
    adl: data.adl || '',
    grossMotorPrograms: data.grossMotorPrograms || '',
    programsOutsideRoom: data.programsOutsideRoom || '',
    learningProgramsInRoom: data.learningProgramsInRoom || '',
    tasks: data.tasks || '',
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  await db.collection('meetingForms').doc(formId).set(form);

  if (data.sessionId) {
    await db.collection('sessions').doc(data.sessionId).update({ status: 'completed', formId });
  }

  // Auto-create pending DC entries for goals that have DC templates (unassigned)
  const goalsWorkedOn = data.goalsWorkedOn || [];
  if (goalsWorkedOn.length > 0) {
    try {
      const goals = await getGoalsForKid(data.kidId);
      for (const snapshot of goalsWorkedOn) {
        const goal = goals.find(g => g.id === snapshot.goalId);
        if (!goal || !goal.libraryItemId) continue;
        const dcBlocks = normalizeTemplateBlocks(goal.dataCollectionTemplate);
        if (dcBlocks.length === 0 || !dcBlocks.some(b => b.columns && b.columns.length > 0)) continue;
        await addGoalDataEntry(data.kidId, goal.libraryItemId, {
          goalTitle: goal.title,
          sessionDate: data.sessionDate,
          practitionerId: null,
          tables: [],
          status: 'pending',
          meetingFormId: formId,
        });
      }
    } catch (err) {
      console.error('[submitMeetingForm] Failed to auto-create pending DC entries:', err);
    }
  }

  return { id: formId, ...form };
}

// Normalize a meeting visibility object. Absent/partial → visible to all.
function normalizeMeetingVisibility(vis) {
  return {
    parents: vis?.parents !== false,
    therapists: vis?.therapists !== false,
  };
}

// Build the partial-update shape used by update/autosave/finalize for meeting forms.
function buildMeetingFormUpdates(data, now) {
  const allowed = ['attendees', 'goalsWorkedOn', 'additionalGoals', 'generalNotes', 'behaviorNotes', 'adl',
    'grossMotorPrograms', 'programsOutsideRoom', 'learningProgramsInRoom', 'tasks', 'sessionDate'];
  const updates = { updatedAt: now };
  for (const field of allowed) {
    if (data[field] !== undefined) {
      updates[field] = field === 'sessionDate' ? new Date(data[field]) : data[field];
    }
  }
  if (data.visibility !== undefined) {
    updates.visibility = normalizeMeetingVisibility(data.visibility);
  }
  return updates;
}

async function updateMeetingForm(id, data) {
  const db = getDb();
  const updates = buildMeetingFormUpdates(data, new Date());
  await db.collection('meetingForms').doc(id).update(updates);
  const doc = await db.collection('meetingForms').doc(id).get();
  const form = doc.data();

  // Sync linked session's scheduledDate when meeting form date changes
  if (form.sessionId && data.sessionDate !== undefined) {
    await db.collection('sessions').doc(form.sessionId).update({
      scheduledDate: new Date(data.sessionDate),
    });
  }

  return { id: doc.id, ...form };
}

// Autosave path — upserts a meeting form without finalizing.
// - If `id` provided: update that doc (preserve `status` if already 'completed').
// - Else if a meetingForm already exists for the sessionId: update that one.
// - Else: create a new doc with status='in_progress'. Links session.formId but does NOT
//   mark session as 'completed' and does NOT auto-create DC entries.
async function autosaveMeetingForm(data) {
  const db = getDb();
  const now = new Date();

  let docRef = null;
  let existing = null;
  if (data.id) {
    const doc = await db.collection('meetingForms').doc(data.id).get();
    if (doc.exists) { docRef = doc.ref; existing = doc.data(); }
  }
  if (!docRef && data.sessionId) {
    const snap = await db.collection('meetingForms')
      .where('sessionId', '==', data.sessionId)
      .limit(1)
      .get();
    if (!snap.empty) { docRef = snap.docs[0].ref; existing = snap.docs[0].data(); }
  }

  if (docRef) {
    const updates = buildMeetingFormUpdates(data, now);
    if (existing.status !== 'completed') updates.status = 'in_progress';
    await docRef.update(updates);
    if (existing.sessionId && data.sessionDate !== undefined) {
      await db.collection('sessions').doc(existing.sessionId).update({
        scheduledDate: new Date(data.sessionDate),
      });
    }
    const fresh = await docRef.get();
    return { id: fresh.id, ...fresh.data() };
  }

  // Create new in-progress form
  const formId = uuidv4();
  const sessionDate = data.sessionDate ? new Date(data.sessionDate) : new Date();
  let sessionId = data.sessionId;
  if (!sessionId) {
    sessionId = uuidv4();
    await db.collection('sessions').doc(sessionId).set({
      kidId: data.kidId,
      therapistId: null,
      scheduledDate: sessionDate,
      type: 'meeting',
      status: 'pending_form',
      formId,
      createdAt: now,
    });
  } else {
    // Link existing session to the new form; leave session.status alone.
    await db.collection('sessions').doc(sessionId).update({ formId });
  }

  const form = {
    sessionId,
    kidId: data.kidId,
    sessionDate,
    visibility: normalizeMeetingVisibility(data.visibility),
    attendees: data.attendees || [],
    goalsWorkedOn: data.goalsWorkedOn || [],
    additionalGoals: data.additionalGoals || [],
    generalNotes: data.generalNotes || '',
    behaviorNotes: data.behaviorNotes || '',
    adl: data.adl || '',
    grossMotorPrograms: data.grossMotorPrograms || '',
    programsOutsideRoom: data.programsOutsideRoom || '',
    learningProgramsInRoom: data.learningProgramsInRoom || '',
    tasks: data.tasks || '',
    status: 'in_progress',
    createdAt: now,
    updatedAt: now,
  };
  await db.collection('meetingForms').doc(formId).set(form);
  return { id: formId, ...form };
}

// Finalize path — flips an in-progress form to 'completed', marks the session done,
// and auto-creates pending DC entries. Idempotent: re-finalizing an already-completed
// form just updates fields without redoing side effects.
async function finalizeMeetingForm(id, data) {
  const db = getDb();
  const doc = await db.collection('meetingForms').doc(id).get();
  if (!doc.exists) throw new Error('Meeting form not found');
  const existing = doc.data();
  const wasNotCompleted = existing.status !== 'completed';

  const updates = buildMeetingFormUpdates(data, new Date());
  updates.status = 'completed';
  await doc.ref.update(updates);

  // Keep session.scheduledDate in sync if the date changed
  if (existing.sessionId && data.sessionDate !== undefined) {
    await db.collection('sessions').doc(existing.sessionId).update({
      scheduledDate: new Date(data.sessionDate),
    });
  }

  if (wasNotCompleted && existing.sessionId) {
    await db.collection('sessions').doc(existing.sessionId).update({
      status: 'completed', formId: id,
    });

    const goalsWorkedOn = data.goalsWorkedOn !== undefined ? data.goalsWorkedOn : existing.goalsWorkedOn || [];
    if (goalsWorkedOn.length > 0) {
      try {
        const goals = await getGoalsForKid(existing.kidId);
        for (const snapshot of goalsWorkedOn) {
          const goal = goals.find(g => g.id === snapshot.goalId);
          if (!goal || !goal.libraryItemId) continue;
          const dcBlocks = normalizeTemplateBlocks(goal.dataCollectionTemplate);
          if (dcBlocks.length === 0 || !dcBlocks.some(b => b.columns && b.columns.length > 0)) continue;
          await addGoalDataEntry(existing.kidId, goal.libraryItemId, {
            goalTitle: goal.title,
            sessionDate: data.sessionDate || existing.sessionDate,
            practitionerId: null,
            tables: [],
            status: 'pending',
            meetingFormId: id,
          });
        }
      } catch (err) {
        console.error('[finalizeMeetingForm] Failed to auto-create pending DC entries:', err);
      }
    }
  }

  const fresh = await doc.ref.get();
  return { id: fresh.id, ...fresh.data() };
}

async function deleteMeetingForm(id) {
  const db = getDb();
  const doc = await db.collection('meetingForms').doc(id).get();
  if (doc.exists && doc.data().sessionId) {
    await db.collection('sessions').doc(doc.data().sessionId).update({ status: 'scheduled', formId: null });
  }
  await db.collection('meetingForms').doc(id).delete();
}

// ==================== MEETING DRAFTS ====================

function buildDraftKey({ formId, sessionId, kidId, sessionDate }) {
  if (formId) return `form:${formId}`;
  if (sessionId) return `session:${sessionId}`;
  const datePart = sessionDate ? new Date(sessionDate).toISOString().slice(0, 10) : 'nodate';
  return `adhoc:${kidId}:${datePart}`;
}

async function getMeetingDraft(adminId, opts) {
  const db = getDb();
  const key = buildDraftKey(opts);
  const snap = await db.collection('meetingDrafts')
    .where('adminId', '==', adminId)
    .where('key', '==', key)
    .limit(1)
    .get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  return { id: doc.id, ...doc.data() };
}

async function upsertMeetingDraft(adminId, opts, content) {
  const db = getDb();
  const key = buildDraftKey(opts);
  const snap = await db.collection('meetingDrafts')
    .where('adminId', '==', adminId)
    .where('key', '==', key)
    .limit(1)
    .get();
  const now = new Date();
  if (snap.empty) {
    const id = uuidv4();
    const draft = {
      adminId,
      kidId: opts.kidId || null,
      sessionId: opts.sessionId || null,
      formId: opts.formId || null,
      sessionDate: opts.sessionDate ? new Date(opts.sessionDate) : null,
      key,
      content: content || '',
      createdAt: now,
      updatedAt: now,
    };
    await db.collection('meetingDrafts').doc(id).set(draft);
    return { id, ...draft };
  }
  const doc = snap.docs[0];
  const updates = { content: content || '', updatedAt: now };
  // Back-fill formId when a draft that started session-scoped becomes tied to a saved form
  if (opts.formId && !doc.data().formId) updates.formId = opts.formId;
  await doc.ref.update(updates);
  return { id: doc.id, ...doc.data(), ...updates };
}

async function getMeetingDraftsForKid(adminId, kidId) {
  const db = getDb();
  const snap = await db.collection('meetingDrafts')
    .where('adminId', '==', adminId)
    .where('kidId', '==', kidId)
    .get();
  const drafts = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  drafts.sort((a, b) => {
    const ta = a.updatedAt?.toMillis ? a.updatedAt.toMillis() : new Date(a.updatedAt || 0).getTime();
    const tb = b.updatedAt?.toMillis ? b.updatedAt.toMillis() : new Date(b.updatedAt || 0).getTime();
    return tb - ta;
  });
  return drafts;
}

async function deleteMeetingDraft(adminId, id) {
  const db = getDb();
  const doc = await db.collection('meetingDrafts').doc(id).get();
  if (!doc.exists) return;
  if (doc.data().adminId !== adminId) throw new Error('Forbidden');
  await doc.ref.delete();
}

// ==================== NOTIFICATIONS ====================

async function createNotifications(kidId, adminId, message, targets) {
  const db = getDb();
  const batch = db.batch();
  const now = new Date();
  for (const target of targets) {
    const ref = db.collection('notifications').doc();
    batch.set(ref, {
      kidId,
      adminId,
      message,
      createdAt: now,
      recipientType: target.type,
      recipientId: target.id,
      recipientName: target.name,
      read: false,
      readAt: null,
      dismissed: false,
      dismissedByAdmin: false,
    });
  }
  await batch.commit();
}

async function getMyNotifications(recipientType, recipientId) {
  const db = getDb();
  const snap = await db.collection('notifications')
    .where('recipientType', '==', recipientType)
    .where('recipientId', '==', recipientId)
    .orderBy('createdAt', 'desc')
    .get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(n => !n.dismissed);
}

async function getSentNotifications(kidId, adminId) {
  const db = getDb();
  const snap = await db.collection('notifications')
    .where('kidId', '==', kidId)
    .where('adminId', '==', adminId)
    .orderBy('createdAt', 'desc')
    .get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(n => !n.dismissedByAdmin);
}

async function getAllSentNotifications(adminId, { includeHidden = false } = {}) {
  const db = getDb();
  const snap = await db.collection('notifications')
    .where('adminId', '==', adminId)
    .orderBy('createdAt', 'desc')
    .get();
  const all = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  return includeHidden ? all : all.filter(n => !n.dismissedByAdmin);
}

async function deleteAllNotifications(adminId) {
  const db = getDb();
  const snap = await db.collection('notifications')
    .where('adminId', '==', adminId)
    .get();
  if (snap.empty) return 0;
  const batch = db.batch();
  snap.docs.forEach(d => batch.delete(d.ref));
  await batch.commit();
  return snap.size;
}

async function markNotificationRead(notificationId) {
  const db = getDb();
  await db.collection('notifications').doc(notificationId).update({ read: true, readAt: new Date() });
}

async function markAllNotificationsRead(recipientType, recipientId) {
  const db = getDb();
  const snap = await db.collection('notifications')
    .where('recipientType', '==', recipientType)
    .where('recipientId', '==', recipientId)
    .get();
  const unread = snap.docs.filter(d => !d.data().read);
  if (unread.length === 0) return;
  const batch = db.batch();
  const now = new Date();
  unread.forEach(d => batch.update(d.ref, { read: true, readAt: now }));
  await batch.commit();
}

async function deleteNotification(notificationId, adminId) {
  const db = getDb();
  const doc = await db.collection('notifications').doc(notificationId).get();
  if (!doc.exists) throw new Error('Notification not found');
  if (doc.data().adminId !== adminId) throw new Error('Unauthorized');
  await db.collection('notifications').doc(notificationId).delete();
}

async function dismissNotification(notificationId) {
  const db = getDb();
  await db.collection('notifications').doc(notificationId).update({ dismissed: true });
}

async function dismissNotificationByAdmin(notificationId, adminId) {
  const db = getDb();
  const doc = await db.collection('notifications').doc(notificationId).get();
  if (!doc.exists) throw new Error('Notification not found');
  if (doc.data().adminId !== adminId) throw new Error('Unauthorized');
  await db.collection('notifications').doc(notificationId).update({ dismissedByAdmin: true });
}

// ==================== MINI-GAMES ====================
// Play state lives in its own `kidGames` collection so gameplay never touches
// the kid document, and never mixes with board tasks, coins or progress.

async function getKidGameState(kidId) {
  const db = getDb();
  const doc = await db.collection('kidGames').doc(kidId).get();
  return doc.exists ? doc.data() : {};
}

const GAME_ID_RE = /^[a-z0-9-]{1,40}$/;
const MAX_PIECES = 50;

/** Every field is rebuilt from scratch rather than trusting the request. */
function sanitizeGameState(body) {
  const ints = (value) =>
    Array.isArray(value)
      ? value.filter((n) => Number.isInteger(n) && n >= 1 && n <= MAX_PIECES).slice(0, MAX_PIECES)
      : [];
  const towers = Number(body && body.towersBuilt);
  return {
    placed: ints(body && body.placed),
    tray: ints(body && body.tray),
    towersBuilt: Number.isFinite(towers) ? Math.max(0, Math.min(100000, Math.floor(towers))) : 0,
    updatedAt: new Date().toISOString(),
  };
}

// Lego tower keeps its strict shape. Every other game saves bounded plain data
// (strings, numbers, booleans, small arrays/objects - see sanitizeReportValue),
// so a new game needs no server change. Convention: a game's lifetime tally
// lives under `stats`, which survives a reset.
function sanitizeAnyGameState(gameId, body) {
  if (gameId === 'lego-tower') return sanitizeGameState(body);
  const state = sanitizeReportValue(body || {}, 0) || {};
  if (JSON.stringify(state).length > 20000) {
    const err = new Error('Game state too large');
    err.status = 400;
    throw err;
  }
  state.updatedAt = new Date().toISOString();
  return state;
}

async function saveKidGameState(kidId, gameId, body) {
  if (!GAME_ID_RE.test(gameId)) throw new Error('Invalid game id');
  const db = getDb();
  const state = sanitizeAnyGameState(gameId, body);
  // mergeFields replaces this game's whole map (a deep merge would keep stale keys)
  await db.collection('kidGames').doc(kidId).set({ [gameId]: state }, { mergeFields: [new admin.firestore.FieldPath(gameId)] });
  return { [gameId]: state };
}

async function resetKidGameState(kidId, gameId) {
  const db = getDb();
  const ref = db.collection('kidGames').doc(kidId);
  const doc = await ref.get();
  if (!doc.exists) return {};

  const data = doc.data() || {};
  const previous = data[gameId] || {};
  if (gameId !== 'lego-tower') {
    // Other games: clear the round, keep the lifetime tally under `stats`.
    data[gameId] = { ...(previous.stats ? { stats: previous.stats } : {}), updatedAt: new Date().toISOString() };
    await ref.set({ [gameId]: data[gameId] }, { mergeFields: [new admin.firestore.FieldPath(gameId)] });
    return data;
  }
  // Keep the lifetime tally — only the tower in progress is cleared.
  data[gameId] = {
    placed: [],
    tray: [],
    towersBuilt: previous.towersBuilt || 0,
    updatedAt: new Date().toISOString(),
  };
  await ref.set(data, { merge: true });
  return data;
}

// Per-kid game pictures: kidGameAssets/{kidId}__{gameId}__{name} = { kidId, gameId, name, data (data URL) }
async function getKidGameAssets(kidId, gameId) {
  if (!GAME_ID_RE.test(gameId)) throw Object.assign(new Error('Invalid game id'), { status: 400 });
  const snap = await getDb().collection('kidGameAssets')
    .where('kidId', '==', kidId).where('gameId', '==', gameId).get();
  const out = {};
  snap.docs.forEach((d) => { const x = d.data(); out[x.name] = x.data; });
  return out;
}

// Game rounds: one document per finished (or stopped) round of a measuring game,
// e.g. challenge-room. kidGameRounds/{auto} = { kidId, gameId, createdAt, ...round }.
// The round is rebuilt from flat pieces: top-level primitives, flat `settings` /
// `summary` maps, and a `trials` list of flat objects - never trusted as sent.
const ROUND_KEY_RE = /^[a-zA-Z][a-zA-Z0-9]{0,40}$/;
function flatMap(obj, maxKeys = 80) {
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  for (const [k, v] of Object.entries(obj).slice(0, maxKeys)) {
    if (!ROUND_KEY_RE.test(k)) continue;
    if (typeof v === 'string') out[k] = v.slice(0, 300);
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v;
    else if (v === null) out[k] = null;
  }
  return out;
}
function sanitizeGameRound(body) {
  const b = body || {};
  const round = flatMap(b, 40);
  round.settings = flatMap(b.settings);
  round.summary = flatMap(b.summary);
  round.trials = Array.isArray(b.trials) ? b.trials.slice(0, 800).map((t) => flatMap(t, 30)) : [];
  if (JSON.stringify(round).length > 200000) {
    throw Object.assign(new Error('Round too large'), { status: 400 });
  }
  return round;
}
async function saveKidGameRound(kidId, gameId, body, by) {
  if (!GAME_ID_RE.test(gameId)) throw Object.assign(new Error('Invalid game id'), { status: 400 });
  const round = sanitizeGameRound(body);
  const doc = { ...round, kidId, gameId, by: by || null, createdAt: new Date().toISOString() };
  const ref = await getDb().collection('kidGameRounds').add(doc);
  return { id: ref.id, ...doc };
}
async function getKidGameRounds(kidId, gameId, limit = 300) {
  if (!GAME_ID_RE.test(gameId)) throw Object.assign(new Error('Invalid game id'), { status: 400 });
  // No orderBy in the query (needs no composite index); sorted here.
  const snap = await getDb().collection('kidGameRounds')
    .where('kidId', '==', kidId).where('gameId', '==', gameId).get();
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, limit);
}

/** Deletes a kid's saved rounds of one game (an adult's "reset the data"); returns how many. */
async function deleteKidGameRounds(kidId, gameId) {
  if (!GAME_ID_RE.test(gameId)) throw Object.assign(new Error('Invalid game id'), { status: 400 });
  const db = getDb();
  const snap = await db.collection('kidGameRounds').where('kidId', '==', kidId).where('gameId', '==', gameId).get();
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = db.batch();
    snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
  return { deleted: snap.docs.length };
}

// ==================== DAILY AGENDA (סדר יום) ====================
// A day plan per kid: what happens in the morning, afternoon and evening.
// Independent of the board — no coins, no rewards, no board fields touched.
//
//   kidAgendas/{kidId}                 { routine: { '0'..'6': DayPlan } }
//   kidAgendas/{kidId}/days/{date}     { items: DayPlan | null, done: string[] }
//
// A date without saved `items` follows the routine for its weekday, so a
// family sets up the usual week once and only adjusts the days that differ.

const AGENDA_PERIODS = ['morning', 'noon', 'evening'];
const AGENDA_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const AGENDA_MAX_ITEMS = 15;
const AGENDA_MAX_RANGE_DAYS = 42;

function cleanAgendaText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** Rebuilds a day plan from scratch rather than trusting the request. */
function sanitizeDayPlan(plan) {
  const out = {};
  for (const period of AGENDA_PERIODS) {
    const list = plan && Array.isArray(plan[period]) ? plan[period] : [];
    out[period] = list
      .map((item) => ({
        id: cleanAgendaText(item && item.id, 40).replace(/[^a-zA-Z0-9_-]/g, ''),
        title: cleanAgendaText(item && item.title, 60),
        icon: cleanAgendaText(item && item.icon, 16),
        time: /^\d{2}:\d{2}$/.test(item && item.time) ? item.time : '',
      }))
      .filter((item) => item.id && item.title)
      .slice(0, AGENDA_MAX_ITEMS);
  }
  return out;
}

function assertAgendaDate(date) {
  if (!AGENDA_DATE_RE.test(date) || Number.isNaN(Date.parse(date))) {
    const err = new Error('Invalid date');
    err.status = 400;
    throw err;
  }
}

async function getKidAgenda(kidId, from, to) {
  assertAgendaDate(from);
  assertAgendaDate(to);
  const span = (Date.parse(to) - Date.parse(from)) / 86400000;
  if (span < 0 || span > AGENDA_MAX_RANGE_DAYS) {
    const err = new Error('Invalid date range');
    err.status = 400;
    throw err;
  }

  const db = getDb();
  const ref = db.collection('kidAgendas').doc(kidId);
  const [doc, daysSnap] = await Promise.all([
    ref.get(),
    ref.collection('days')
      .where(admin.firestore.FieldPath.documentId(), '>=', from)
      .where(admin.firestore.FieldPath.documentId(), '<=', to)
      .get(),
  ]);

  const routine = {};
  const stored = (doc.exists && doc.data().routine) || {};
  for (let d = 0; d < 7; d++) routine[d] = sanitizeDayPlan(stored[d]);

  const days = {};
  daysSnap.forEach((dayDoc) => {
    const data = dayDoc.data() || {};
    days[dayDoc.id] = {
      items: data.items ? sanitizeDayPlan(data.items) : null,
      done: Array.isArray(data.done) ? data.done : [],
    };
  });

  return { routine, days };
}

async function saveKidAgendaRoutine(kidId, routineBody) {
  const routine = {};
  for (let d = 0; d < 7; d++) routine[d] = sanitizeDayPlan(routineBody && routineBody[d]);
  const db = getDb();
  await db.collection('kidAgendas').doc(kidId).set(
    { routine, updatedAt: new Date().toISOString() },
    { merge: true }
  );
  return routine;
}

/** `items: null` drops the day's own plan so it follows the routine again. */
async function saveKidAgendaDay(kidId, date, items) {
  assertAgendaDate(date);
  const db = getDb();
  const ref = db.collection('kidAgendas').doc(kidId).collection('days').doc(date);
  const clean = items ? sanitizeDayPlan(items) : null;
  await ref.set({ items: clean, updatedAt: new Date().toISOString() }, { merge: true });
  const doc = await ref.get();
  const data = doc.data() || {};
  return { items: clean, done: Array.isArray(data.done) ? data.done : [] };
}

/** Atomic, so a child ticking on a tablet never races a parent on a phone. */
async function setKidAgendaItemDone(kidId, date, itemId, done) {
  assertAgendaDate(date);
  const id = cleanAgendaText(itemId, 40).replace(/[^a-zA-Z0-9_-]/g, '');
  if (!id) {
    const err = new Error('Invalid item id');
    err.status = 400;
    throw err;
  }
  const db = getDb();
  const ref = db.collection('kidAgendas').doc(kidId).collection('days').doc(date);
  const { FieldValue } = admin.firestore;
  await ref.set(
    { done: done ? FieldValue.arrayUnion(id) : FieldValue.arrayRemove(id), updatedAt: new Date().toISOString() },
    { merge: true }
  );
  const doc = await ref.get();
  const data = doc.data() || {};
  return {
    items: data.items ? sanitizeDayPlan(data.items) : null,
    done: Array.isArray(data.done) ? data.done : [],
  };
}

// ==================== DAILY REPORT (דיווח יומי) ====================
// The school/therapy day report that replaces the paper form: per date, a
// list of lessons, breaks and ABC events.
//
//   kidDailyReports/{kidId}/reports/{YYYY-MM-DD}
//     { date, reporter, lessons: [], breaks: [], abc: [], createdAt, updatedAt }
//
// One document per day keeps a report a single read and a single write. The
// item shapes are owned by the UI (therapy-center/src/utils/dailyReport.ts);
// the server only enforces a safe, bounded shape.

const DR_SECTIONS = ['lessons', 'breaks', 'abc'];
const DR_MAX_ITEMS = 30;
const DR_KEY_RE = /^[a-zA-Z][a-zA-Z0-9]{0,30}$/;

/** Plain data only: short strings, numbers, booleans, small arrays and objects. */
function sanitizeReportValue(value, depth) {
  if (typeof value === 'string') return value.slice(0, 2000);
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((v) => sanitizeReportValue(v, depth + 1)).filter((v) => v !== null && v !== undefined);
  }
  if (value && typeof value === 'object' && depth < 3) {
    const out = {};
    for (const [k, v] of Object.entries(value).slice(0, 60)) {
      if (!DR_KEY_RE.test(k)) continue;
      const clean = sanitizeReportValue(v, depth + 1);
      if (clean !== null && clean !== undefined) out[k] = clean;
    }
    return out;
  }
  return null;
}

function sanitizeReportItem(body) {
  const item = sanitizeReportValue(body || {}, 0) || {};
  // Reject rather than clean: a silently altered id would save under a different item
  item.id = typeof (body && body.id) === 'string' ? body.id : '';
  if (!/^[a-zA-Z0-9_-]{1,40}$/.test(item.id)) {
    const err = new Error('Invalid item id');
    err.status = 400;
    throw err;
  }
  return item;
}

function assertSection(section) {
  if (!DR_SECTIONS.includes(section)) {
    const err = new Error('Invalid section');
    err.status = 400;
    throw err;
  }
}

function dailyReportRef(kidId, date) {
  assertAgendaDate(date);
  return getDb().collection('kidDailyReports').doc(kidId).collection('reports').doc(date);
}

function shapeReport(date, data) {
  return {
    date,
    reporter: data.reporter || '',
    lessons: Array.isArray(data.lessons) ? data.lessons : [],
    breaks: Array.isArray(data.breaks) ? data.breaks : [],
    abc: Array.isArray(data.abc) ? data.abc : [],
    createdAt: data.createdAt || null,
    updatedAt: data.updatedAt || null,
  };
}

/** History list: newest first, counts only — never ships every lesson. */
async function listDailyReports(kidId) {
  const snap = await getDb().collection('kidDailyReports').doc(kidId).collection('reports').get();
  return snap.docs
    .map((doc) => {
      const d = doc.data() || {};
      return {
        date: doc.id,
        reporter: d.reporter || '',
        lessons: Array.isArray(d.lessons) ? d.lessons.length : 0,
        breaks: Array.isArray(d.breaks) ? d.breaks.length : 0,
        abc: Array.isArray(d.abc) ? d.abc.length : 0,
        updatedAt: d.updatedAt || null,
      };
    })
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

/** Full reports between two dates (inclusive), newest first — for the AI chat. */
async function getDailyReportsInRange(kidId, from, to) {
  assertAgendaDate(from);
  assertAgendaDate(to);
  const snap = await getDb().collection('kidDailyReports').doc(kidId).collection('reports')
    .where(admin.firestore.FieldPath.documentId(), '>=', from)
    .where(admin.firestore.FieldPath.documentId(), '<=', to)
    .get();
  return snap.docs
    .map((doc) => shapeReport(doc.id, doc.data() || {}))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

async function getDailyReport(kidId, date) {
  const doc = await dailyReportRef(kidId, date).get();
  return doc.exists ? shapeReport(date, doc.data() || {}) : null;
}

/** Creates the day's report if needed and updates its header fields. */
async function saveDailyReportMeta(kidId, date, body) {
  const ref = dailyReportRef(kidId, date);
  const now = new Date().toISOString();
  const doc = await ref.get();
  const reporter = cleanAgendaText(body && body.reporter, 80);
  if (doc.exists) {
    await ref.set({ reporter, updatedAt: now }, { merge: true });
  } else {
    await ref.set({ date, reporter, lessons: [], breaks: [], abc: [], createdAt: now, updatedAt: now });
  }
  return shapeReport(date, (await ref.get()).data() || {});
}

/** Insert or replace one item; a transaction so two staff can't clobber each other. */
async function saveDailyReportItem(kidId, date, section, body) {
  assertSection(section);
  const item = sanitizeReportItem(body);
  const ref = dailyReportRef(kidId, date);
  const now = new Date().toISOString();
  return getDb().runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    const data = doc.exists ? doc.data() || {} : { date, reporter: '', lessons: [], breaks: [], abc: [], createdAt: now };
    const list = Array.isArray(data[section]) ? [...data[section]] : [];
    const at = list.findIndex((i) => i && i.id === item.id);
    if (at >= 0) list[at] = item;
    else if (list.length >= DR_MAX_ITEMS) {
      const err = new Error('Too many items');
      err.status = 400;
      throw err;
    } else list.push(item);
    const next = { ...data, [section]: list, updatedAt: now };
    tx.set(ref, next);
    return shapeReport(date, next);
  });
}

async function deleteDailyReportItem(kidId, date, section, itemId) {
  assertSection(section);
  const ref = dailyReportRef(kidId, date);
  return getDb().runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (!doc.exists) return null;
    const data = doc.data() || {};
    const list = (Array.isArray(data[section]) ? data[section] : []).filter((i) => i && i.id !== itemId);
    const next = { ...data, [section]: list, updatedAt: new Date().toISOString() };
    tx.set(ref, next);
    return shapeReport(date, next);
  });
}

/**
 * Claim the "new report" mail for this day: returns the report the first time
 * only, and marks it so — a transaction, so two staff saving at once can't both send.
 */
async function claimDailyReportNotification(kidId, date) {
  const ref = dailyReportRef(kidId, date);
  return getDb().runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (!doc.exists) return null;
    const data = doc.data() || {};
    if (data.notifiedAt) return null;
    tx.set(ref, { ...data, notifiedAt: new Date().toISOString() });
    return shapeReport(date, data);
  });
}

/** Undo a claim whose mail didn't go out, so the next save of the day retries. */
async function releaseDailyReportNotification(kidId, date) {
  await dailyReportRef(kidId, date).set({ notifiedAt: null }, { merge: true });
}

async function deleteDailyReport(kidId, date) {
  await dailyReportRef(kidId, date).delete();
}

module.exports = {
  // Daily report
  listDailyReports,
  getDailyReport,
  getDailyReportsInRange,
  saveDailyReportMeta,
  saveDailyReportItem,
  deleteDailyReportItem,
  claimDailyReportNotification,
  releaseDailyReportNotification,
  deleteDailyReport,
  // Daily agenda
  getKidAgenda,
  saveKidAgendaRoutine,
  saveKidAgendaDay,
  setKidAgendaItemDone,
  // Mini-games
  getKidGameState,
  saveKidGameState,
  resetKidGameState,
  saveKidGameRound,
  getKidGameRounds,
  deleteKidGameRounds,
  getKidGameAssets,
  // Kids
  getAllKids,
  getKidById,
  createKid,
  updateKid,
  deleteKid,
  getAllKidsForSuperAdmin,
  detachKid,
  attachKid,
  // Practitioners
  getKidsForPractitioner,
  getPractitionersForKid,
  getPractitionerById,
  addPractitionerToKid,
  createPractitioner,
  linkExistingPractitionerToKid,
  updatePractitioner,
  unlinkPractitioner,
  deletePractitioner,
  getMyTherapists,
  // Parents
  getParentsForKid,
  addParentToKid,
  updateParent,
  deleteParent,
  // Treatment agreement
  getAgreement,
  markAgreementEmailed,
  saveAgreement,
  signAgreement,
  deleteAgreement,
  // Goals
  getGoalsForKid,
  addGoalToKid,
  updateGoal,
  deleteGoal,
  searchGoalsLibrary,
  getAllGoalsLibrary,
  deleteGoalLibraryItem,
  addGoalLibraryItem,
  updateGoalLibraryTemplates,
  bulkApplyTemplate,
  // Goal Learning Plans
  getGoalLearningPlan,
  saveGoalLearningPlan,
  // Goal Learning Plan Versions
  saveLearningPlanVersion,
  getLearningPlanVersions,
  getLearningPlanVersion,
  deleteLearningPlanVersion,
  restoreLearningPlanVersion,
  // Category LP Templates
  getAllCategoryLpTemplates,
  getCategoryLpTemplate,
  saveCategoryLpTemplate,
  deleteCategoryLpTemplate,
  // Goal Data Collection
  getGoalDataEntries,
  addGoalDataEntry,
  updateGoalDataEntry,
  bulkAddGoalDataEntries,
  deleteGoalDataEntry,
  getPendingDcForms,
  getAllDcEntries,
  // Goal Form File Upload
  extractGoalFormFromFile,
  // Goal Library Link Migration
  migrateGoalLibraryLinks,
  // Sessions
  getSessionsForKid,
  getAllSessionsForAdmin,
  scheduleSession,
  scheduleCustomSession,
  scheduleRecurringSessions,
  updateSession,
  deleteSession,
  getSessionAlerts,
  // Meeting Forms
  getMeetingFormsForKid,
  getMeetingFormById,
  submitMeetingForm,
  updateMeetingForm,
  autosaveMeetingForm,
  finalizeMeetingForm,
  deleteMeetingForm,
  // Meeting Drafts
  getMeetingDraft,
  upsertMeetingDraft,
  getMeetingDraftsForKid,
  deleteMeetingDraft,
  // Forms
  getFormsForKid,
  getFormById,
  getFormForSession,
  submitForm,
  updateForm,
  deleteForm,
  createFormLink,
  // Form Template
  getFormTemplate,
  updateFormTemplate,
  // Notifications
  createNotifications,
  getMyNotifications,
  getSentNotifications,
  getAllSentNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  deleteNotification,
  deleteAllNotifications,
  dismissNotification,
  dismissNotificationByAdmin,
  // Summaries
  getSummariesForKid,
  getSummaryById,
  createSummary,
  updateSummary,
  deleteSummary,
  // Board Requests
  getBoardRequests,
  updateBoardRequest,
  deleteBoardRequest,
  // Crew Hours
  getCrewHours,
  // Meeting votes
  recordMeetingVote,
  getMeetingVotes,
  clearMeetingVotes,
  deleteMeetingVote,
  // Init
  initializeSuperAdmin,
  initializeGoalCategories,
  GOAL_CATEGORIES,
};

// ==================== MEETING VOTES ====================
async function recordMeetingVote({ name, contact, dates }) {
  const db = getDb();
  const id = uuidv4();
  const doc = {
    name: name || '',
    contact: contact || '',
    dates: Array.isArray(dates) ? dates : [],
    votedAt: new Date().toISOString(),
  };
  await db.collection('meetingVotes').doc(id).set(doc);
  return { id, ...doc };
}

async function getMeetingVotes() {
  const db = getDb();
  const snapshot = await db.collection('meetingVotes').orderBy('votedAt', 'desc').get();
  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

async function clearMeetingVotes() {
  const db = getDb();
  const snapshot = await db.collection('meetingVotes').get();
  const batch = db.batch();
  snapshot.docs.forEach(doc => batch.delete(doc.ref));
  await batch.commit();
  return { deleted: snapshot.docs.length };
}

async function deleteMeetingVote(voteId) {
  const db = getDb();
  await db.collection('meetingVotes').doc(voteId).delete();
  return { deleted: true };
}
