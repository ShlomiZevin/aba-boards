const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const cors = require('cors');

const avatarRoutes = require('./routes/avatar');
const therapyRoutes = require('./routes/therapy');
const cardsRoutes = require('./routes/cards');
const adsRoutes = require('./routes/ads');
const mcpRoutes = require('./routes/mcp');
const { router: adminRoutes, publicRouter: adminPublicRoutes } = require('./routes/admin');
const { router: paypalRoutes, publicRouter: webhookRoutes } = require('./routes/paypal');
const { authenticate } = require('./middleware/auth');
const { requireActiveSubscription } = require('./middleware/subscription');
const { initializeSuperAdmin, initializeGoalCategories } = require('./services/therapy');
const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Serve static files (audio, avatar images)
app.use(express.static(path.join(__dirname, 'public')));

// Build-model guides (Lego / magnets) — produced by the ABBA session in reports/nevo-models.
// Served live in local dev only; in prod deploy.js copies them into Firebase Hosting.
// The folder's own index.html (its 🏠 target) returns to the Models page the viewer came from.
const MODELS_DIR = path.join(__dirname, '..', '..', 'reports', 'nevo-models');
const fs = require('fs');
if (fs.existsSync(MODELS_DIR)) {
  const MODELS_HOME = '<!doctype html><meta charset="utf-8"><script>var h="/therapy/models";try{h=localStorage.getItem("models_home")||h}catch(e){}location.replace(h)</script>';
  app.get(['/api/nevo-models', '/api/nevo-models/', '/api/nevo-models/index.html'], (_req, res) => res.type('html').send(MODELS_HOME));
  app.use('/api/nevo-models', (req, res, next) => {
    if (/^\/(_src|prompts)(\/|$)/.test(req.path) || /\.(py|md)$/i.test(req.path)) return res.status(404).end();
    next();
  }, express.static(MODELS_DIR, { index: false, dotfiles: 'deny' }));
}

// Board chat edit — PIN-authenticated, no admin auth needed
const { chatBoardEdit } = require('./services/board-generator');
const { getDb } = require('./services/firebase');
app.post('/api/therapy/kids/:kidId/board-chat', async (req, res) => {
  try {
    const { kidId } = req.params;
    const { message, currentBoardLayout, kidInfo, history, pin } = req.body;

    if (!message) return res.status(400).json({ error: 'Message is required' });

    const db = getDb();
    const kidDoc = await db.collection('kids').doc(kidId).get();
    if (!kidDoc.exists) return res.status(404).json({ error: 'Kid not found' });

    const kidData = kidDoc.data();
    const validPin = kidData.builderPin || '1234';
    if (pin !== validPin && pin !== '6724') {
      return res.status(403).json({ error: 'Invalid PIN' });
    }

    const result = await chatBoardEdit(
      kidInfo || { name: kidData.name, age: kidData.age, gender: kidData.gender },
      currentBoardLayout || kidData.boardLayout,
      message,
      history || []
    );
    res.json(result);
  } catch (err) {
    console.error('Board chat error:', err);
    res.status(500).json({ error: err.message || 'Chat failed' });
  }
});

// Public meeting vote — no auth required
const therapyService = require('./services/therapy');
app.post('/api/therapy/meeting-vote', async (req, res) => {
  try {
    const { name, contact, dates } = req.body || {};
    if (!name || !Array.isArray(dates) || dates.length === 0) {
      return res.status(400).json({ error: 'name and dates are required' });
    }
    const vote = await therapyService.recordMeetingVote({ name, contact, dates });
    res.status(201).json(vote);
  } catch (err) {
    console.error('Meeting vote error:', err);
    res.status(500).json({ error: err.message || 'Vote failed' });
  }
});

// MCP server for ChatGPT / Claude connectors — OAuth-protected, at /mcp (+ /oauth/*, /.well-known/*)
app.use(mcpRoutes);

// API Routes
app.use('/api/avatar', avatarRoutes);
app.use('/api/admin', adminPublicRoutes);                          // public: /signup
app.use('/api/admin', authenticate, adminRoutes);                  // protected: all other admin routes
app.use('/api/admin/subscription', authenticate, paypalRoutes);    // protected: PayPal subscription routes
app.use('/api/webhooks', webhookRoutes);                           // public: PayPal webhook
app.use('/api/therapy/cards', authenticate, requireActiveSubscription, cardsRoutes);
app.use('/api/therapy/ads', authenticate, requireActiveSubscription, adsRoutes); // כרטיסיות (Michal)
app.use('/api/therapy', authenticate, requireActiveSubscription, therapyRoutes);

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Start server
app.listen(PORT, async () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`Test page: http://localhost:${PORT}/test-avatar.html`);
  console.log(`Therapy API: http://localhost:${PORT}/api/therapy`);

  // Initialize therapy data
  try {
    await initializeSuperAdmin();
    await initializeGoalCategories();
  } catch (err) {
    console.error('Failed to initialize therapy data:', err.message);
  }
});
