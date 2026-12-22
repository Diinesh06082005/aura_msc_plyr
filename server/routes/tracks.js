const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const mongoose = require('mongoose');
const Track = require('../models/Track');
const Playlist = require('../models/Playlist');
const { extractAndSaveMetadata } = require('../utils/id3');
const {
  storeAudioInGridFs,
  deleteGridFsIfUnreferenced,
  streamFromGridFs,
  getGridFsUsage,
} = require('../utils/storageEngine');

const router = express.Router();

const uploadDir = path.join(__dirname, '..', 'uploads');
const coversDir = path.join(uploadDir, 'covers');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
if (!fs.existsSync(coversDir)) fs.mkdirSync(coversDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const safeBase = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${safeBase}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 150 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith('audio/')) return cb(null, true);
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac', '.webm'].includes(ext)) {
      return cb(null, true);
    }
    cb(new Error('Only audio files are allowed.'));
  },
});

router.get('/', async (req, res, next) => {
  try {
    const tracks = await Track.find().sort({ createdAt: 1 });
    res.json({ tracks: tracks.map((t) => t.toClientJSON()) });
  } catch (err) {
    next(err);
  }
});

// Live MongoDB GridFS + Compression Savings Stats
router.get('/storage-stats', async (req, res, next) => {
  try {
    const [gridFs, tracks] = await Promise.all([
      getGridFsUsage(),
      Track.find({}, { storageType: 1, originalSize: 1, compressedSize: 1, size: 1, deduplicated: 1 }).lean(),
    ]);

    let originalTotalBytes = 0;
    let storedTotalBytes = 0;
    let gridFsTracks = 0;
    let localTracks = 0;
    let driveTracks = 0;
    let dedupCount = 0;

    for (const t of tracks) {
      if (t.storageType === 'gridfs') {
        gridFsTracks += 1;
        originalTotalBytes += t.originalSize || t.size || 0;
        storedTotalBytes += t.compressedSize || t.size || 0;
        if (t.deduplicated) dedupCount += 1;
      } else if (t.storageType === 'drive') {
        driveTracks += 1;
      } else if (t.storageType === 'local') {
        localTracks += 1;
      }
    }

    const savedBytes = Math.max(0, originalTotalBytes - gridFs.bytes);
    const savedPercent =
      originalTotalBytes > 0 ? Number(((savedBytes / originalTotalBytes) * 100).toFixed(1)) : 0;

    res.json({
      gridFs,
      breakdown: {
        gridFsTracks,
        localTracks,
        driveTracks,
        externalTracks: tracks.length - gridFsTracks - localTracks - driveTracks,
      },
      compression: {
        originalMB: Number((originalTotalBytes / (1024 * 1024)).toFixed(2)),
        storedMB: Number((storedTotalBytes / (1024 * 1024)).toFixed(2)),
        actualGridFsMB: gridFs.usedMB,
        savedMB: Number((savedBytes / (1024 * 1024)).toFixed(2)),
        savedPercent,
        dedupCount,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Upload audio to MongoDB Atlas GridFS (with Opus compression + SHA-256 dedup) OR Local Disk
router.post('/upload', upload.array('files', 30), async (req, res, next) => {
  try {
    const target = (req.query.target || req.body.target || 'gridfs').toLowerCase();
    const bitrate = (req.query.bitrate || req.body.bitrate || '64k').toLowerCase();
    const uploaded = [];
    const summaries = [];

    // Enforce per-user maxTracks quota (admins exempt only if quota >= 9999)
    if (req.user && req.user.role !== 'admin') {
      const maxTracks = req.user.quotas?.maxTracks ?? 100;
      const currentCount = await Track.countDocuments({ uploadedBy: req.user.username });
      const incoming = (req.files || []).length;
      if (currentCount + incoming > maxTracks) {
        for (const f of req.files || []) fs.unlink(f.path, () => {});
        return res.status(403).json({
          error: `Track upload limit reached (${currentCount}/${maxTracks}). Ask an admin to increase your quota.`,
        });
      }
    }

    for (const file of req.files || []) {
      const id = `${target === 'gridfs' ? 'atlas' : 'local'}-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 8)}`;

      // Extract small cover thumbnail & ID3 tags FIRST before stripping art during Opus encode
      const meta = extractAndSaveMetadata(file.path, coversDir, id);

      if (target === 'gridfs') {
        try {
          const encoded = await storeAudioInGridFs(file.path, {
            originalName: file.originalname,
            mimeType: file.mimetype || 'audio/mpeg',
            bitrate,
          });
          // Delete temp raw upload from disk so only Atlas GridFS holds the compact audio
          fs.unlink(file.path, () => {});

          const doc = await Track.create({
            id,
            name: meta.title || file.originalname.replace(/\.[^/.]+$/, ''),
            artist: meta.artist || 'Atlas Cloud',
            album: meta.album || '',
            genre: meta.genre || '',
            thumbnail: meta.thumbnail || null,
            source: 'mongodb',
            storageType: 'gridfs',
            gridFsId: encoded.gridFsId,
            sha256: encoded.sha256,
            originalSize: encoded.originalSize,
            compressedSize: encoded.compressedSize,
            bitrate: encoded.bitrate,
            codec: encoded.codec,
            deduplicated: encoded.deduplicated,
            fileName: file.originalname,
            mimeType: encoded.mimeType,
            size: encoded.compressedSize,
            uploadedBy: req.user?.username || 'system',
          });
          uploaded.push(doc.toClientJSON());
          const pct =
            encoded.originalSize > 0
              ? Math.round((1 - encoded.compressedSize / encoded.originalSize) * 100)
              : 0;
          summaries.push({
            name: doc.name,
            originalMB: Number((encoded.originalSize / (1024 * 1024)).toFixed(2)),
            storedMB: Number((encoded.compressedSize / (1024 * 1024)).toFixed(2)),
            savedPercent: pct,
            deduplicated: encoded.deduplicated,
          });
        } catch (encErr) {
          fs.unlink(file.path, () => {});
          throw encErr;
        }
      } else {
        // Local disk storage
        const doc = await Track.create({
          id,
          name: meta.title || file.originalname.replace(/\.[^/.]+$/, ''),
          artist: meta.artist || 'Local File',
          album: meta.album || '',
          genre: meta.genre || '',
          thumbnail: meta.thumbnail || null,
          source: 'local',
          storageType: 'local',
          originalSize: file.size,
          compressedSize: file.size,
          codec: 'original',
          bitrate: 'original',
          filePath: file.filename,
          fileName: file.originalname,
          mimeType: file.mimetype || 'audio/mpeg',
          size: file.size,
          uploadedBy: req.user?.username || 'system',
        });
        uploaded.push(doc.toClientJSON());
      }
    }

    res.status(201).json({ tracks: uploaded, target, bitrate, summaries });
  } catch (err) {
    next(err);
  }
});

// Admin helper: compress & import existing disk files from server/uploads/ into Atlas GridFS Opus
router.post('/migrate-disk-to-gridfs', async (req, res, next) => {
  try {
    if (req.user && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required.' });
    }
    const bitrate = (req.body.bitrate || '64k').toLowerCase();
    const limit = Math.min(30, Math.max(1, Number(req.body.limit) || 5));
    const audioExts = ['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac', '.webm'];
    const existingMigrated = new Set(
      (await Track.find({ storageType: 'gridfs' }, { fileName: 1, _id: 0 }).lean()).map((t) => t.fileName)
    );
    const files = fs
      .readdirSync(uploadDir)
      .filter((f) => audioExts.includes(path.extname(f).toLowerCase()) && !existingMigrated.has(f))
      .slice(0, limit);

    const migrated = [];
    for (const filename of files) {
      const fullPath = path.join(uploadDir, filename);
      const id = `atlas-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const meta = extractAndSaveMetadata(fullPath, coversDir, id);
      const encoded = await storeAudioInGridFs(fullPath, {
        originalName: filename.replace(/^\d+-/, ''),
        mimeType: 'audio/mpeg',
        bitrate,
      });

      const doc = await Track.create({
        id,
        name: meta.title || filename.replace(/^\d+-/, '').replace(/\.[^/.]+$/, '').replace(/_/g, ' '),
        artist: meta.artist || 'Atlas Cloud',
        album: meta.album || '',
        genre: meta.genre || '',
        thumbnail: meta.thumbnail || null,
        source: 'mongodb',
        storageType: 'gridfs',
        gridFsId: encoded.gridFsId,
        sha256: encoded.sha256,
        originalSize: encoded.originalSize,
        compressedSize: encoded.compressedSize,
        bitrate: encoded.bitrate,
        codec: encoded.codec,
        deduplicated: encoded.deduplicated,
        fileName: filename,
        mimeType: encoded.mimeType,
        size: encoded.compressedSize,
        uploadedBy: req.user?.username || 'admin',
      });
      migrated.push({
        id: doc.id,
        name: doc.name,
        originalMB: Number((encoded.originalSize / (1024 * 1024)).toFixed(2)),
        compressedMB: Number((encoded.compressedSize / (1024 * 1024)).toFixed(2)),
        deduplicated: encoded.deduplicated,
      });
    }

    res.json({ migratedCount: migrated.length, migrated, bitrate });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const { id, name, artist, source, thumbnail, streamUrl, album, genre } = req.body;
    if (!id || !name) {
      return res.status(400).json({ error: 'Track id and name are required.' });
    }
    const existing = await Track.findOne({ id });
    if (existing) {
      return res.json({ track: existing.toClientJSON(), existed: true });
    }
    const src = source || 'local';
    const doc = await Track.create({
      id,
      name,
      artist: artist || 'Unknown Artist',
      album: album || '',
      genre: genre || '',
      source: src,
      storageType: src === 'drive' ? 'drive' : src === 'local' ? 'local' : 'external',
      thumbnail: thumbnail || null,
      streamUrl: streamUrl || null,
      uploadedBy: req.user?.username || null,
    });
    res.status(201).json({ track: doc.toClientJSON(), existed: false });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/stream', async (req, res, next) => {
  try {
    const track = await Track.findOne({ id: req.params.id });
    if (!track) return res.status(404).json({ error: 'Track not found.' });

    if (track.storageType === 'gridfs' && track.gridFsId) {
      return streamFromGridFs(req, res, track);
    }

    if (!track.filePath) {
      return res.status(404).json({ error: 'Audio file not found.' });
    }
    const resolved = path.resolve(uploadDir, path.basename(track.filePath));
    if (!resolved.startsWith(path.resolve(uploadDir)) || !fs.existsSync(resolved)) {
      return res.status(404).json({ error: 'Audio file missing on server.' });
    }

    const stat = fs.statSync(resolved);
    const total = stat.size;
    const contentType = track.mimeType || 'audio/mpeg';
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

router.get('/:id/download', async (req, res, next) => {
  try {
    const track = await Track.findOne({ id: req.params.id });
    if (!track) return res.status(404).json({ error: 'Track not found.' });

    if (track.storageType === 'gridfs' && track.gridFsId) {
      const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, {
        bucketName: 'aura_audio',
      });
      const ext = track.codec === 'opus' ? '.ogg' : path.extname(track.fileName || '') || '.mp3';
      const downloadName = `${track.name.replace(/[\\/:*?"<>|]/g, '')}${ext}`;
      res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
      res.setHeader('Content-Type', track.mimeType || 'audio/ogg');
      return bucket.openDownloadStream(new mongoose.Types.ObjectId(track.gridFsId)).pipe(res);
    }

    if (!track.filePath) return res.status(404).json({ error: 'Local audio file not found.' });
    const resolved = path.resolve(uploadDir, path.basename(track.filePath));
    if (!resolved.startsWith(path.resolve(uploadDir)) || !fs.existsSync(resolved)) {
      return res.status(404).json({ error: 'Audio file missing on server.' });
    }
    res.download(resolved, track.name);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/play', async (req, res, next) => {
  try {
    const update = {
      $inc: { playCount: 1 },
      $set: { lastPlayedAt: new Date() },
    };
    if (typeof req.body.duration === 'number' && req.body.duration > 0) {
      update.$set.duration = Math.round(req.body.duration);
    }
    const track = await Track.findOneAndUpdate({ id: req.params.id }, update, { new: true });
    if (!track) return res.status(404).json({ error: 'Track not found.' });
    res.json({ track: track.toClientJSON() });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const allowed = {};
    if (typeof req.body.name === 'string' && req.body.name.trim()) allowed.name = req.body.name.trim();
    if (typeof req.body.artist === 'string') allowed.artist = req.body.artist.trim() || 'Unknown Artist';
    if (typeof req.body.album === 'string') allowed.album = req.body.album.trim();
    if (typeof req.body.genre === 'string') allowed.genre = req.body.genre.trim();
    if (typeof req.body.thumbnail === 'string') allowed.thumbnail = req.body.thumbnail.trim() || null;

    const track = await Track.findOneAndUpdate({ id: req.params.id }, { $set: allowed }, { new: true });
    if (!track) return res.status(404).json({ error: 'Track not found.' });
    res.json({ track: track.toClientJSON() });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const track = await Track.findOneAndDelete({ id: req.params.id });
    if (!track) return res.status(404).json({ error: 'Track not found.' });

    if (track.storageType === 'gridfs' && track.gridFsId) {
      await deleteGridFsIfUnreferenced(track.gridFsId, track.id);
    }
    if (track.filePath) {
      const resolved = path.resolve(uploadDir, path.basename(track.filePath));
      if (resolved.startsWith(path.resolve(uploadDir)) && fs.existsSync(resolved)) {
        fs.unlink(resolved, () => {});
      }
    }
    if (track.thumbnail && track.thumbnail.startsWith('/uploads/covers/')) {
      const coverPath = path.resolve(coversDir, path.basename(track.thumbnail));
      if (coverPath.startsWith(path.resolve(coversDir)) && fs.existsSync(coverPath)) {
        fs.unlink(coverPath, () => {});
      }
    }
    await Playlist.updateMany({}, { $pull: { tracks: req.params.id } });
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
