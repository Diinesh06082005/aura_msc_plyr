const express = require('express');
const AppState = require('../models/AppState');

const router = express.Router();

router.post('/recent', async (req, res, next) => {
  try {
    const trackName = (req.body.trackName || '').trim();
    if (!trackName) return res.status(400).json({ error: 'trackName is required.' });

    let appState = await AppState.findOne({ key: 'default' });
    if (!appState) appState = await AppState.create({ key: 'default' });

    appState.recents = [trackName, ...appState.recents.filter((t) => t !== trackName)].slice(0, 20);
    await appState.save();
    res.json({ recents: appState.recents });
  } catch (err) {
    next(err);
  }
});

router.post('/youtube', async (req, res, next) => {
  try {
    const { id, title, author, thumbnail } = req.body;
    if (!id) return res.status(400).json({ error: 'Video id is required.' });

    let appState = await AppState.findOne({ key: 'default' });
    if (!appState) appState = await AppState.create({ key: 'default' });

    const entry = {
      id,
      title: title || 'YouTube Video',
      author: author || 'Unknown Author',
      thumbnail: thumbnail || `https://i.ytimg.com/vi/${id}/default.jpg`,
    };
    appState.ytHistory = [entry, ...appState.ytHistory.filter((item) => item.id !== id)].slice(0, 50);
    await appState.save();
    res.json({ ytHistory: appState.ytHistory });
  } catch (err) {
    next(err);
  }
});

router.delete('/youtube', async (req, res, next) => {
  try {
    let appState = await AppState.findOne({ key: 'default' });
    if (!appState) appState = await AppState.create({ key: 'default' });
    appState.ytHistory = [];
    await appState.save();
    res.json({ ytHistory: [] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
