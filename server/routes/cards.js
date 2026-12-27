// כרטיסיות - printable picture cards (Michal + therapists of kids with studioForTeam). Mounted at /api/therapy/cards behind
// authenticate + requireActiveSubscription; see services/cards.js.
const express = require('express');
const { requireStudio } = require('../middleware/auth');
const cards = require('../services/cards');
const { PikoError, friendly } = require('../services/piko');

const router = express.Router();
router.use(requireStudio); // Michal, or a therapist of a kid with the studio on

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof cards.CardsError) return res.status(err.status).json({ error: err.message });
    if (err instanceof PikoError) {
      console.error('[cards] piko:', err.message);
      return res.status(err.status >= 400 && err.status < 600 ? err.status : 500).json({ error: friendly(err.code) });
    }
    console.error('[cards]', err);
    res.status(500).json({ error: 'משהו השתבש. נסי שוב.' });
  }
};

router.get('/sets', handle(async (req, res) => res.json(await cards.list(req))));
router.post('/sets', handle(async (req, res) => res.json(await cards.create(req, req.body || {}))));
router.get('/sets/:id', handle(async (req, res) => res.json(await cards.get(req, req.params.id))));
router.patch('/sets/:id', handle(async (req, res) => res.json(await cards.update(req, req.params.id, req.body || {}))));
router.post('/sets/:id/revise', handle(async (req, res) => res.json(await cards.revise(req, req.params.id, req.body || {}))));
router.patch('/sets/:id/cards/:cardId', handle(async (req, res) => res.json(await cards.updateCard(req, req.params.id, req.params.cardId, req.body || {}))));
router.delete('/sets/:id', handle(async (req, res) => { await cards.remove(req, req.params.id); res.json({ ok: true }); }));
router.get('/images/:imageId', handle(async (req, res) => {
  const { type, buf } = await cards.image(req, req.params.imageId);
  res.set({ 'Content-Type': type, 'Cache-Control': 'private, max-age=31536000, immutable' });
  res.send(buf);
}));

module.exports = router;
