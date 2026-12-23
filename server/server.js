const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
let compression = null;
try {
  compression = require('compression');
} catch {
  compression = null;
}

const stateRoutes = require('./routes/state');
const trackRoutes = require('./routes/tracks');
const playlistRoutes = require('./routes/playlists');
const historyRoutes = require('./routes/history');
const aiRoutes = require('./routes/ai');
const jamendoRoutes = require('./routes/jamendo');
const discoverRoutes = require('./routes/discover');
const youtubeRoutes = require('./routes/youtube');
const statsRoutes = require('./routes/stats');
const videoRoutes = require('./routes/videos');
const mcpRoutes = require('./routes/mcp');
const partyRoutes = require('./routes/party');
const {
  router: oauthRoutes,
  buildProtectedResourceMetadata,
  buildAuthorizationServerMetadata,
} = require('./routes/oauth');
const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const { requireAuth, requireMcpAuth, requireAdmin, requirePermission } = require('./middleware/auth');
const { seedDefaultAdmin } = require('./utils/seedAdmin');

const app = express();
const PORT = process.env.PORT || 5000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/aura_music';

app.set('trust proxy', 1);
if (compression) {
  app.use(
    compression({
      filter: (req, res) => {
        // Never buffer/compress SSE streams or binary audio/video range streams
        if (
          req.path === '/api/mcp/events' ||
          req.path.endsWith('/events') ||
          req.path.endsWith('/stream')
        ) {
          return false;
        }
        return compression.filter(req, res);
      },
    })
  );
}
const allowedOrigins = process.env.CLIENT_ORIGIN
  ? process.env.CLIENT_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
  : null;
app.use(
  cors({
    origin: allowedOrigins && allowedOrigins.length > 0 ? allowedOrigins : true,
    credentials: true,
    exposedHeaders: ['Mcp-Session-Id', 'WWW-Authenticate'],
  })
);
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(
  '/uploads/covers',
  express.static(path.join(__dirname, 'uploads', 'covers'), { maxAge: '7d' })
);
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), { maxAge: '1d' }));

app.get('/api/health', (req, res) => {
  const readyMap = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };
  res.json({
    status: 'ok',
    mongoState: readyMap[mongoose.connection.readyState] || 'unknown',
    uptime: process.uptime(),
  });
});

app.get('/api/config', (req, res) => {
  res.json({
    googleApiKeyConfigured: Boolean(process.env.GOOGLE_API_KEY),
    googleClientId: process.env.GOOGLE_CLIENT_ID || '',
    jamendoConfigured: Boolean(process.env.JAMENDO_CLIENT_ID),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEYS),
  });
});

// Ensure database is ready before hitting Mongo-backed routes
function requireDb(req, res, next) {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      error: 'MongoDB is not connected. Start MongoDB or check MONGODB_URI in server/.env.',
    });
  }
  next();
}

app.use('/api/auth', requireDb, authRoutes);
app.use('/api/admin', requireDb, requireAuth, requireAdmin, adminRoutes);
app.use('/api/state', requireDb, requireAuth, stateRoutes);
app.use('/api/tracks', requireDb, (req, res, next) => {
  // Allow native HTML5 <audio> stream/download without Bearer headers
  if (req.method === 'GET' && (req.path.endsWith('/stream') || req.path.endsWith('/download'))) {
    return next();
  }
  return requireAuth(req, res, (err) => {
    if (err) return next(err);
    if (req.method === 'POST' && req.path === '/upload') {
      return requirePermission('canUploadMedia')(req, res, next);
    }
    return next();
  });
}, trackRoutes);
app.use('/api/playlists', requireDb, requireAuth, playlistRoutes);
app.use('/api/history', requireDb, requireAuth, historyRoutes);
app.use('/api/ai', requireDb, requireAuth, requirePermission('canUseAi'), aiRoutes);
app.use('/api/stats', requireDb, requireAuth, statsRoutes);
app.use('/api/videos', requireDb, (req, res, next) => {
  // Allow native HTML5 <video> streaming without Bearer headers
  if (req.method === 'GET' && req.path.endsWith('/stream')) {
    return next();
  }
  return requireAuth(req, res, (err) => {
    if (err) return next(err);
    return requirePermission('canUseVideo')(req, res, next);
  });
}, videoRoutes);
// OAuth 2.1 Discovery Metadata (RFC 9728 & RFC 8414) for Gemini / MCP clients
app.get('/.well-known/oauth-protected-resource', (req, res) => {
  res.json(buildProtectedResourceMetadata(req, '/mcp'));
});
app.get('/.well-known/oauth-protected-resource/mcp', (req, res) => {
  res.json(buildProtectedResourceMetadata(req, '/mcp'));
});
app.get('/.well-known/oauth-protected-resource/api/mcp', (req, res) => {
  res.json(buildProtectedResourceMetadata(req, '/api/mcp'));
});
app.get('/.well-known/oauth-authorization-server', (req, res) => {
  res.json(buildAuthorizationServerMetadata(req));
});
app.get('/.well-known/openid-configuration', (req, res) => {
  res.json(buildAuthorizationServerMetadata(req));
});
app.use('/oauth', requireDb, oauthRoutes);

// STRICT RBAC: Only admins (or users explicitly granted canUseMcp) can access MCP endpoints
app.use('/api/mcp', requireDb, requireMcpAuth('/api/mcp'), requirePermission('canUseMcp'), mcpRoutes);
app.use('/mcp', requireDb, requireMcpAuth('/mcp'), requirePermission('canUseMcp'), mcpRoutes);
// Listen Together & Watch Party (synchronized rooms via SSE — available to all signed-in users)
app.use('/api/party', requireDb, requireAuth, partyRoutes);
app.use('/api/jamendo', jamendoRoutes);
app.use('/api/discover', discoverRoutes);
app.use('/api/youtube', youtubeRoutes);

// Serve built React app in production with smart caching
const clientDist = path.join(__dirname, '..', 'client', 'dist');
app.use(
  '/assets',
  express.static(path.join(clientDist, 'assets'), {
    maxAge: '365d',
    immutable: true,
  })
);
app.use(
  express.static(clientDist, {
    index: false,
    maxAge: '1h',
  })
);
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(clientDist, 'index.html'), (err) => {
    if (err) res.status(404).json({ error: 'Frontend build not found. Run npm run build.' });
  });
});

// Centralized error handler
app.use((err, req, res, _next) => {
  console.error('[Server Error]', err);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

async function start() {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Aura MERN Server running on http://0.0.0.0:${PORT}`);
  });

  try {
    await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
    console.log(`Connected to MongoDB at ${mongoose.connection.host}/${mongoose.connection.name}`);
    await seedDefaultAdmin();
  } catch (err) {
    console.error(`MongoDB connection error: ${err.message}`);
    console.error('Make sure MongoDB is running or check MONGODB_URI in server/.env.');
  }
}

start();
