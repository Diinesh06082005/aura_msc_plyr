const express = require('express');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const User = require('../models/User');
const { ALL_VIEWS } = require('../models/User');
const Track = require('../models/Track');
const Playlist = require('../models/Playlist');
const Video = require('../models/Video');
const ChatMessage = require('../models/ChatMessage');
const eventBus = require('../mcp/eventBus');

const router = express.Router();

function calcDirSize(dirPath) {
  let bytes = 0;
  let files = 0;
  if (!fs.existsSync(dirPath)) return { bytes, files };
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      const sub = calcDirSize(full);
      bytes += sub.bytes;
      files += sub.files;
    } else if (entry.name !== '.gitkeep') {
      bytes += fs.statSync(full).size;
      files += 1;
    }
  }
  return { bytes, files };
}

router.get('/overview', async (req, res, next) => {
  try {
    const [totalUsers, activeUsers, adminCount, totalTracks, totalPlaylists, totalVideos, totalChats] =
      await Promise.all([
        User.countDocuments(),
        User.countDocuments({ isActive: true }),
        User.countDocuments({ role: 'admin' }),
        Track.countDocuments(),
        Playlist.countDocuments(),
        Video.countDocuments(),
        ChatMessage.countDocuments(),
      ]);

    const uploadsDir = path.join(__dirname, '..', 'uploads');
    const storage = calcDirSize(uploadsDir);

    res.json({
      users: { total: totalUsers, active: activeUsers, suspended: totalUsers - activeUsers, admins: adminCount },
      resources: {
        tracks: totalTracks,
        playlists: totalPlaylists,
        videos: totalVideos,
        chatMessages: totalChats,
        storageBytes: storage.bytes,
        storageMB: Number((storage.bytes / (1024 * 1024)).toFixed(2)),
        uploadFiles: storage.files,
      },
      database: {
        name: mongoose.connection.name,
        host: mongoose.connection.host,
        state: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      },
      mcp: {
        liveSseClients: eventBus.getClientCount(),
        recentAudits: eventBus.getAuditLog().length,
      },
      allViews: ALL_VIEWS,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/users', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const filter = q
      ? {
          $or: [
            { username: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
            { displayName: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
            { email: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
          ],
        }
      : {};
    const users = await User.find(filter).sort({ role: 1, createdAt: 1 });
    res.json({ users: users.map((u) => u.toSafeJSON()), allViews: ALL_VIEWS });
  } catch (err) {
    next(err);
  }
});

router.post('/users', async (req, res, next) => {
  try {
    const username = String(req.body.username || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const role = req.body.role === 'admin' ? 'admin' : 'user';
    if (!username || username.length < 3 || !/^[a-z0-9._-]+$/.test(username)) {
      return res.status(400).json({ error: 'Valid username (3+ chars) required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    const exists = await User.findOne({ username });
    if (exists) return res.status(409).json({ error: `Username "${username}" already exists.` });

    const user = new User({
      username,
      displayName: String(req.body.displayName || username).trim(),
      email: String(req.body.email || '').trim().toLowerCase(),
      role,
      isActive: true,
      permissions: {
        canUseMcp: role === 'admin' ? true : Boolean(req.body.permissions?.canUseMcp),
        canUseAi: req.body.permissions?.canUseAi ?? true,
        canUseVideo: req.body.permissions?.canUseVideo ?? true,
        canUseDiscover: req.body.permissions?.canUseDiscover ?? true,
        canUploadMedia: req.body.permissions?.canUploadMedia ?? true,
        canManageUsers: role === 'admin',
      },
      allowedViews: Array.isArray(req.body.allowedViews) ? req.body.allowedViews : [...ALL_VIEWS],
      quotas: {
        maxTracks: Number(req.body.quotas?.maxTracks) || (role === 'admin' ? 9999 : 100),
        maxVideos: Number(req.body.quotas?.maxVideos) || (role === 'admin' ? 999 : 20),
      },
    });
    user.setPassword(password);
    await user.save();
    res.status(201).json({ user: user.toSafeJSON() });
  } catch (err) {
    next(err);
  }
});

router.patch('/users/:id', async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    if (typeof req.body.displayName === 'string') user.displayName = req.body.displayName.trim();
    if (typeof req.body.email === 'string') user.email = req.body.email.trim().toLowerCase();

    if (req.body.role === 'admin' || req.body.role === 'user') {
      if (user._id.toString() === req.user._id.toString() && req.body.role !== 'admin') {
        return res.status(400).json({ error: 'You cannot demote your own admin account.' });
      }
      user.role = req.body.role;
      user.permissions.canManageUsers = req.body.role === 'admin';
      if (req.body.role === 'admin') user.permissions.canUseMcp = true;
    }

    if (typeof req.body.isActive === 'boolean') {
      if (user._id.toString() === req.user._id.toString() && !req.body.isActive) {
        return res.status(400).json({ error: 'You cannot suspend your own account.' });
      }
      user.isActive = req.body.isActive;
    }

    if (req.body.permissions && typeof req.body.permissions === 'object') {
      const pKeys = ['canUseMcp', 'canUseAi', 'canUseVideo', 'canUseDiscover', 'canUploadMedia'];
      for (const k of pKeys) {
        if (typeof req.body.permissions[k] === 'boolean') {
          user.permissions[k] = req.body.permissions[k];
        }
      }
      user.markModified('permissions');
    }

    if (Array.isArray(req.body.allowedViews)) {
      user.allowedViews = req.body.allowedViews.filter((v) => ALL_VIEWS.includes(v));
      if (!user.allowedViews.includes('home')) user.allowedViews.unshift('home');
    }

    if (req.body.quotas && typeof req.body.quotas === 'object') {
      if (typeof req.body.quotas.maxTracks === 'number') {
        user.quotas.maxTracks = Math.max(1, Math.min(100000, Math.round(req.body.quotas.maxTracks)));
      }
      if (typeof req.body.quotas.maxVideos === 'number') {
        user.quotas.maxVideos = Math.max(0, Math.min(10000, Math.round(req.body.quotas.maxVideos)));
      }
      user.markModified('quotas');
    }

    if (typeof req.body.newPassword === 'string' && req.body.newPassword.length >= 6) {
      user.setPassword(req.body.newPassword);
    }

    await user.save();
    res.json({ user: user.toSafeJSON() });
  } catch (err) {
    next(err);
  }
});

router.delete('/users/:id', async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }
    if (req.params.id === req.user._id.toString()) {
      return res.status(400).json({ error: 'You cannot delete your own account.' });
    }
    const target = await User.findById(req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    if (target.role === 'admin') {
      const adminCount = await User.countDocuments({ role: 'admin' });
      if (adminCount <= 1) {
        return res.status(400).json({ error: 'Cannot delete the last admin account.' });
      }
    }
    await target.deleteOne();
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

router.get('/resources', async (req, res, next) => {
  try {
    const uploadsDir = path.join(__dirname, '..', 'uploads');
    const coversDir = path.join(uploadsDir, 'covers');
    const videosDir = path.join(uploadsDir, 'videos');
    const [audioStorage, coverStorage, videoStorage, trackCount, videoCount, playlistCount] =
      await Promise.all([
        Promise.resolve(calcDirSize(uploadsDir)),
        Promise.resolve(calcDirSize(coversDir)),
        Promise.resolve(calcDirSize(videosDir)),
        Track.countDocuments(),
        Video.countDocuments(),
        Playlist.countDocuments(),
      ]);

    res.json({
      collections: { tracks: trackCount, videos: videoCount, playlists: playlistCount },
      storage: {
        totalMB: Number((audioStorage.bytes / (1024 * 1024)).toFixed(2)),
        coversMB: Number((coverStorage.bytes / (1024 * 1024)).toFixed(2)),
        videosMB: Number((videoStorage.bytes / (1024 * 1024)).toFixed(2)),
        totalFiles: audioStorage.files,
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
