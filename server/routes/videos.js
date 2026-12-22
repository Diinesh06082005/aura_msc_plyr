const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const Video = require('../models/Video');

const router = express.Router();

const videosDir = path.join(__dirname, '..', 'uploads', 'videos');
if (!fs.existsSync(videosDir)) {
  fs.mkdirSync(videosDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, videosDir),
  filename: (req, file, cb) => {
    const safeBase = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${safeBase}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 500 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith('video/')) return cb(null, true);
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.mp4', '.webm', '.mkv', '.mov', '.avi', '.m4v', '.ogv'].includes(ext)) {
      return cb(null, true);
    }
    cb(new Error('Only video files are allowed.'));
  },
});

router.get('/', async (req, res, next) => {
  try {
    const docs = await Video.find().sort({ createdAt: -1 });
    res.json({ videos: docs.map((v) => v.toClientJSON()) });
  } catch (err) {
    next(err);
  }
});

router.post('/upload', upload.array('files', 10), async (req, res, next) => {
  try {
    if (req.user && req.user.role !== 'admin') {
      const maxVideos = req.user.quotas?.maxVideos ?? 20;
      const currentCount = await Video.countDocuments();
      if (currentCount + (req.files || []).length > maxVideos) {
        for (const f of req.files || []) fs.unlink(f.path, () => {});
        return res.status(403).json({
          error: `Video quota reached (${currentCount}/${maxVideos}). Ask an admin to increase your limit.`,
        });
      }
    }
    const uploaded = [];
    const language = (req.body.language || 'en').trim();
    for (const file of req.files || []) {
      const id = `vid-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const doc = await Video.create({
        id,
        title: file.originalname.replace(/\.[^/.]+$/, ''),
        artist: 'Local Video',
        language,
        filePath: file.filename,
        fileName: file.originalname,
        mimeType: file.mimetype || 'video/mp4',
        size: file.size,
      });
      uploaded.push(doc.toClientJSON());
    }
    res.status(201).json({ videos: uploaded });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/stream', async (req, res, next) => {
  try {
    const video = await Video.findOne({ id: req.params.id });
    if (!video || !video.filePath) {
      return res.status(404).json({ error: 'Video not found.' });
    }
    const resolved = path.resolve(videosDir, path.basename(video.filePath));
    if (!resolved.startsWith(path.resolve(videosDir)) || !fs.existsSync(resolved)) {
      return res.status(404).json({ error: 'Video file missing on server.' });
    }

    const stat = fs.statSync(resolved);
    const total = stat.size;
    const contentType = video.mimeType || 'video/mp4';
    const range = req.headers.range;

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : total - 1;
      if (Number.isNaN(start) || start >= total || end >= total) {
        return res.status(416).set('Content-Range', `bytes */${total}`).end();
      }
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': contentType,
      });
      fs.createReadStream(resolved, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': total,
        'Accept-Ranges': 'bytes',
        'Content-Type': contentType,
      });
      fs.createReadStream(resolved).pipe(res);
    }
  } catch (err) {
    next(err);
  }
});

router.post('/:id/view', async (req, res, next) => {
  try {
    const video = await Video.findOneAndUpdate(
      { id: req.params.id },
      { $inc: { views: 1 }, $set: { lastWatchedAt: new Date() } },
      { new: true }
    );
    if (!video) return res.status(404).json({ error: 'Video not found.' });
    res.json({ video: video.toClientJSON() });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const video = await Video.findOneAndDelete({ id: req.params.id });
    if (!video) return res.status(404).json({ error: 'Video not found.' });
    const resolved = path.resolve(videosDir, path.basename(video.filePath));
    if (resolved.startsWith(path.resolve(videosDir)) && fs.existsSync(resolved)) {
      fs.unlink(resolved, () => {});
    }
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
