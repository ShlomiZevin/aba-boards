// מודעות דרושים - therapist-wanted ads (Michal only for now). Mounted at /api/therapy/ads behind
// authenticate + requireActiveSubscription; see services/ads.js.
const express = require('express');
const { requireAdmin, requireSuperAdmin } = require('../middleware/auth');
const ads = require('../services/ads');
const { PikoError, friendly } = require('../services/piko');

const router = express.Router();
router.use(requireAdmin, requireSuperAdmin);

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof ads.AdsError) return res.status(err.status).json({ error: err.message });
    if (err instanceof PikoError) {
      console.error('[ads] piko:', err.message);
      return res.status(err.status >= 400 && err.status < 600 ? err.status : 500).json({ error: friendly(err.code) });
    }
    console.error('[ads]', err);
    res.status(500).json({ error: 'משהו השתבש. נסי שוב.' });
  }
};

router.get('/', handle(async (req, res) => res.json(await ads.list(req))));
router.post('/', handle(async (req, res) => res.json(await ads.create(req, req.body || {}))));
router.get('/images/:imageId', handle(async (req, res) => {
  const { type, buf } = await ads.image(req, req.params.imageId);
  res.set({ 'Content-Type': type, 'Cache-Control': 'private, max-age=31536000, immutable' });
  res.send(buf);
}));
router.get('/:id', handle(async (req, res) => res.json(await ads.get(req, req.params.id))));
router.patch('/:id', handle(async (req, res) => res.json(await ads.update(req, req.params.id, req.body || {}))));
router.post('/:id/revise', handle(async (req, res) => res.json(await ads.revise(req, req.params.id, req.body || {}))));
router.post('/:id/duplicate', handle(async (req, res) => res.json(await ads.duplicate(req, req.params.id))));
router.delete('/:id', handle(async (req, res) => { await ads.remove(req, req.params.id); res.json({ ok: true }); }));

module.exports = router;
