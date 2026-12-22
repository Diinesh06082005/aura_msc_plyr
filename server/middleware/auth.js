const User = require('../models/User');
const { verifyToken } = require('../utils/token');

function extractToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  if (req.query && typeof req.query.token === 'string' && req.query.token) {
    return req.query.token;
  }
  return null;
}

const { getOrigin } = require('../routes/oauth');

function setMcpChallenge(res, req, resourcePath, hasToken) {
  const origin = getOrigin(req);
  const metadataUrl = `${origin}/.well-known/oauth-protected-resource${resourcePath}`;
  const errorPart = hasToken ? ', error="invalid_token"' : '';
  res.setHeader(
    'WWW-Authenticate',
    `Bearer realm="aura-music-mcp", resource_metadata="${metadataUrl}"${errorPart}`
  );
}

async function requireAuth(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }
    const decoded = verifyToken(token);
    if (!decoded?.sub || decoded.typ === 'refresh') {
      return res.status(401).json({ error: 'Session expired or invalid token.' });
    }
    const user = await User.findById(decoded.sub);
    if (!user) {
      return res.status(401).json({ error: 'Account no longer exists.' });
    }
    if (!user.isActive) {
      return res.status(403).json({ error: 'Account is suspended by an administrator.' });
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

function requireMcpAuth(resourcePath = '/mcp') {
  return async (req, res, next) => {
    try {
      const token = extractToken(req);
      if (!token) {
        setMcpChallenge(res, req, resourcePath, false);
        return res.status(401).json({
          error: 'unauthorized',
          error_description: 'Authentication required. Complete OAuth or pass Authorization: Bearer <token>.',
        });
      }
      const decoded = verifyToken(token);
      if (!decoded?.sub || decoded.typ === 'refresh') {
        setMcpChallenge(res, req, resourcePath, true);
        return res.status(401).json({
          error: 'invalid_token',
          error_description: 'Session expired or invalid access token.',
        });
      }
      const user = await User.findById(decoded.sub);
      if (!user) {
        setMcpChallenge(res, req, resourcePath, true);
        return res.status(401).json({ error: 'invalid_token', error_description: 'Account no longer exists.' });
      }
      if (!user.isActive) {
        return res.status(403).json({ error: 'Account is suspended by an administrator.' });
      }
      req.user = user;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator access required.' });
  }
  next();
}

function requirePermission(permKey) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (req.user.role === 'admin') return next();
    if (req.user.permissions && req.user.permissions[permKey] === true) return next();
    return res.status(403).json({
      error: `Access denied: missing permission "${permKey}". Contact an administrator.`,
    });
  };
}

module.exports = { requireAuth, requireMcpAuth, requireAdmin, requirePermission, extractToken };
