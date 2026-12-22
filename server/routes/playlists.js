const express = require('express');
const Playlist = require('../models/Playlist');

const router = express.Router();

function toClient(doc) {
  return {
    name: doc.name,
    description: doc.description || '',
    coverGradient: doc.coverGradient || '',
    tracks: doc.tracks,
    isSystem: doc.isSystem,
  };
}

router.get('/', async (req, res, next) => {
  try {
    const docs = await Playlist.find().sort({ isSystem: -1, createdAt: 1 });
    const playlists = {};
    for (const doc of docs) {
      playlists[doc.name] = toClient(doc);
    }
    res.json({ playlists });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const name = (req.body.name || '').trim();
    const tracks = Array.isArray(req.body.tracks) ? req.body.tracks : [];
    const description = (req.body.description || '').trim();
    const coverGradient = (req.body.coverGradient || '').trim();
    if (!name) return res.status(400).json({ error: 'Playlist name is required.' });

    const existing = await Playlist.findOne({ name });
    if (existing) {
      return res.status(409).json({ error: `Playlist "${name}" already exists.` });
    }
    const created = await Playlist.create({
      name,
      description,
      coverGradient,
      tracks,
      isSystem: false,
    });
    res.status(201).json({ playlist: toClient(created) });
  } catch (err) {
    next(err);
  }
});

router.patch('/:name', async (req, res, next) => {
  try {
    const playlist = await Playlist.findOne({ name: req.params.name });
    if (!playlist) return res.status(404).json({ error: 'Playlist not found.' });

    const oldName = playlist.name;
    const nextName = typeof req.body.name === 'string' ? req.body.name.trim() : oldName;

    if (!playlist.isSystem && nextName && nextName !== oldName) {
      const collision = await Playlist.findOne({ name: nextName });
      if (collision) {
        return res.status(409).json({ error: `Playlist "${nextName}" already exists.` });
      }
      playlist.name = nextName;
    }
    if (typeof req.body.description === 'string') {
      playlist.description = req.body.description.trim();
    }
    if (typeof req.body.coverGradient === 'string') {
      playlist.coverGradient = req.body.coverGradient.trim();
    }

    await playlist.save();
    res.json({ oldName, playlist: toClient(playlist) });
  } catch (err) {
    next(err);
  }
});

router.put('/:name/reorder', async (req, res, next) => {
  try {
    const { tracks } = req.body;
    if (!Array.isArray(tracks)) {
      return res.status(400).json({ error: 'tracks array is required.' });
    }
    const playlist = await Playlist.findOneAndUpdate(
      { name: req.params.name },
      { $set: { tracks } },
      { new: true }
    );
    if (!playlist) return res.status(404).json({ error: 'Playlist not found.' });
    res.json({ playlist: toClient(playlist) });
  } catch (err) {
    next(err);
  }
});

router.post('/liked/toggle', async (req, res, next) => {
  try {
    const { trackId } = req.body;
    if (!trackId) return res.status(400).json({ error: 'trackId is required.' });

    let liked = await Playlist.findOne({ name: 'Liked Songs' });
    if (!liked) {
      liked = await Playlist.create({ name: 'Liked Songs', tracks: [], isSystem: true });
    }
    const idx = liked.tracks.indexOf(trackId);
    let isLiked;
    if (idx > -1) {
      liked.tracks.splice(idx, 1);
      isLiked = false;
    } else {
      liked.tracks.push(trackId);
      isLiked = true;
    }
    await liked.save();
    res.json({ isLiked, tracks: liked.tracks });
  } catch (err) {
    next(err);
  }
});

router.post('/:name/tracks', async (req, res, next) => {
  try {
    const { trackId } = req.body;
    if (!trackId) return res.status(400).json({ error: 'trackId is required.' });

    const playlist = await Playlist.findOne({ name: req.params.name });
    if (!playlist) return res.status(404).json({ error: 'Playlist not found.' });

    const existed = playlist.tracks.includes(trackId);
    if (!existed) {
      playlist.tracks.push(trackId);
      await playlist.save();
    }
    res.json({ existed, playlist: toClient(playlist) });
  } catch (err) {
    next(err);
  }
});

router.delete('/:name/tracks/:trackId', async (req, res, next) => {
  try {
    const playlist = await Playlist.findOneAndUpdate(
      { name: req.params.name },
      { $pull: { tracks: req.params.trackId } },
      { new: true }
    );
    if (!playlist) return res.status(404).json({ error: 'Playlist not found.' });
    res.json({ playlist: toClient(playlist) });
  } catch (err) {
    next(err);
  }
});

router.delete('/:name', async (req, res, next) => {
  try {
    const playlist = await Playlist.findOne({ name: req.params.name });
    if (!playlist) return res.status(404).json({ error: 'Playlist not found.' });
    if (playlist.isSystem) return res.status(400).json({ error: 'Cannot delete system playlist.' });
    await playlist.deleteOne();
    res.json({ deleted: true, name: req.params.name });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
