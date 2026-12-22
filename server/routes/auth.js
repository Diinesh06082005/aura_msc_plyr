const express = require('express');
const User = require('../models/User');
const { ALL_VIEWS } = require('../models/User');
const { signToken } = require('../utils/token');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.post('/register', async (req, res, next) => {
  try {
    const username = String(req.body.username || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const displayName = String(req.body.displayName || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();

    if (!username || username.length < 3 || !/^[a-z0-9._-]+$/.test(username)) {
      return res.status(400).json({
        error: 'Username must be at least 3 characters (letters, numbers, ., _, -).',
      });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const exists = await User.findOne({ username });
    if (exists) {
      return res.status(409).json({ error: `Username "${username}" is already taken.` });
    }

    const user = new User({
      username,
      displayName: displayName || username,
      email,
      role: 'user',
      isActive: true,
      permissions: {
        canUseMcp: false, // STRICT: only admins (or admin-granted users) can use MCP
        canUseAi: true,
        canUseVideo: true,
        canUseDiscover: true,
        canUploadMedia: true,
        canManageUsers: false,
      },
      allowedViews: [...ALL_VIEWS],
      quotas: { maxTracks: 100, maxVideos: 20 },
      lastLoginAt: new Date(),
    });
    user.setPassword(password);
    await user.save();

    const token = signToken({ sub: user._id.toString(), role: user.role, username: user.username });
    res.status(201).json({ token, user: user.toSafeJSON() });
  } catch (err) {
    next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const username = String(req.body.username || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const user = await User.findOne({ username });
    if (!user || !user.verifyPassword(password)) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }
    if (!user.isActive) {
      return res.status(403).json({
        error: 'This account has been suspended by an administrator.',
      });
    }

    user.lastLoginAt = new Date();
    await user.save();

    const token = signToken({ sub: user._id.toString(), role: user.role, username: user.username });
    res.json({ token, user: user.toSafeJSON() });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req, res) => {
  res.json({ user: req.user.toSafeJSON() });
});

router.put('/profile', requireAuth, async (req, res, next) => {
  try {
    if (typeof req.body.displayName === 'string' && req.body.displayName.trim()) {
      req.user.displayName = req.body.displayName.trim();
    }
    if (typeof req.body.email === 'string') {
      req.user.email = req.body.email.trim().toLowerCase();
    }
    if (typeof req.body.avatar === 'string') {
      req.user.avatar = req.body.avatar;
    }
    await req.user.save();
    res.json({ user: req.user.toSafeJSON() });
  } catch (err) {
    next(err);
  }
});

router.post('/change-password', requireAuth, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!req.user.verifyPassword(currentPassword || '')) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }
    if (!newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }
    req.user.setPassword(newPassword);
    await req.user.save();
    res.json({ updated: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
