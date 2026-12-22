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

async function requireAuth(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }
    const decoded = verifyToken(token);
    if (!decoded?.sub) {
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

module.exports = { requireAuth, requireAdmin, requirePermission, extractToken };
