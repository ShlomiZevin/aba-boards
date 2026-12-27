// העוזרת האישית — Michal's own month board. Mounted at /api/therapy/assistant behind authenticate +
// requireActiveSubscription; see services/assistant.js. Super admin only for now.
const express = require('express');
const { requireAdmin, requireSuperAdmin } = require('../middleware/auth');
const assistant = require('../services/assistant');

const router = express.Router();
router.use(requireAdmin, requireSuperAdmin);

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof assistant.AssistantError) return res.status(err.status).json({ error: err.message });
    console.error('[assistant]', err);
    res.status(500).json({ error: 'משהו השתבש. אפשר לנסות שוב.' });
  }
};

router.get('/calendar/:month', handle(async (req, res) => {
  res.json(await assistant.getMonth(req.adminId, req.params.month));
}));

router.put('/calendar/:month', handle(async (req, res) => {
  const by = req.body?.source === 'photo' ? 'photo' : 'app';
  res.json(await assistant.saveMonth(req.adminId, req.params.month, req.body?.days, by));
}));

// Reads a photo of her paper board and returns what it says. Saves nothing: she reviews it, then PUTs.
router.post('/calendar/read', handle(async (req, res) => {
  res.json(await assistant.readPhoto(req.adminId, req.body?.image, req.body?.month));
}));

module.exports = router;
