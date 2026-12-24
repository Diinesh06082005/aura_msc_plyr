const express = require('express');
const AppState = require('../models/AppState');
const Track = require('../models/Track');
const Playlist = require('../models/Playlist');
const ChatMessage = require('../models/ChatMessage');

const router = express.Router();

async function ensureBootstrapData() {
  let appState = await AppState.findOne({ key: 'default' });
  if (!appState) {
    appState = await AppState.create({ key: 'default' });
  }
  const liked = await Playlist.findOne({ name: 'Liked Songs' });
  if (!liked) {
    await Playlist.create({ name: 'Liked Songs', tracks: [], isSystem: true });
  }
  return appState;
}

router.get('/', async (req, res, next) => {
  try {
    const appState = await ensureBootstrapData();
    const [tracks, playlistsDocs, chatMessages] = await Promise.all([
      Track.find().sort({ createdAt: 1 }),
      Playlist.find().sort({ isSystem: -1, createdAt: 1 }),
      ChatMessage.find().sort({ createdAt: 1 }).limit(100),
    ]);

    const playlists = {};
    for (const doc of playlistsDocs) {
      playlists[doc.name] = {
        name: doc.name,
        description: doc.description || '',
        coverGradient: doc.coverGradient || '',
        tracks: doc.tracks,
        isSystem: doc.isSystem,
      };
    }

    res.json({
      userName: appState.userName,
      userEmail: appState.userEmail,
      userProfilePic: appState.userProfilePic,
      lastVolume: appState.lastVolume,
      isYtAudioOnly: appState.isYtAudioOnly,
      settings: appState.settings,
      recents: appState.recents,
      ytHistory: appState.ytHistory,
      library: tracks.map((t) => t.toClientJSON()),
      playlists,
      chatHistory: chatMessages.map((m) => ({
        id: m._id.toString(),
        role: m.role,
        content: m.content,
        createdAt: m.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.put('/settings', async (req, res, next) => {
  try {
    const appState = await ensureBootstrapData();
    const allowedKeys = [
      'titleGlow',
      'dynamicIsland',
      'showMessages',
      'visualEffects',
      'skeletonMode',
      'musicVisualizer',
      'aiDjEnabled',
      'aiFeaturesEnabled',
      'activeTheme',
      'activeEqPreset',
      'customEqValues',
      'playerSkin',
      'controlStyle',
      'fontStyle',
      'customPrimaryColor',
      'customSecondaryColor',
      'useCustomTheme',
      'animationSpeed',
      'colorIntensity',
      'customBackground',
      'backgroundBlur',
      'crossfadeEnabled',
      'playbackRate',
      'autoPlay',
      'earbudsAutoPause',
      'earbudsAutoResume',
      'earbudsSafeVolume',
      'earbudsAudioMode',
      'spatialAudioEnabled',
      'spatialPattern',
      'spatialSpeed',
      'spatialDepth',
      'spatialAutoOnEarbuds',
      'dolbySurroundEnabled',
      'dolbyReverbMix',
      'monoAudioEnabled',
      'uiMode',
      'language',
      'defaultStorageTarget',
      'opusBitrate',
    ];

    for (const key of allowedKeys) {
      if (Object.prototype.hasOwnProperty.call(req.body, key)) {
        appState.settings[key] = req.body[key];
      }
    }
    appState.markModified('settings');
    await appState.save();
    res.json({ settings: appState.settings });
  } catch (err) {
    next(err);
  }
});

router.put('/profile', async (req, res, next) => {
  try {
    const appState = await ensureBootstrapData();
    if (typeof req.body.userName === 'string') appState.userName = req.body.userName.trim() || 'Aura User';
    if (typeof req.body.userEmail === 'string') appState.userEmail = req.body.userEmail.trim();
    if (typeof req.body.userProfilePic === 'string') appState.userProfilePic = req.body.userProfilePic;
    await appState.save();
    res.json({
      userName: appState.userName,
      userEmail: appState.userEmail,
      userProfilePic: appState.userProfilePic,
    });
  } catch (err) {
    next(err);
  }
});

router.put('/preferences', async (req, res, next) => {
  try {
    const appState = await ensureBootstrapData();
    if (typeof req.body.lastVolume === 'number') {
      appState.lastVolume = Math.max(0, Math.min(1, req.body.lastVolume));
    }
    if (typeof req.body.isYtAudioOnly === 'boolean') {
      appState.isYtAudioOnly = req.body.isYtAudioOnly;
    }
    await appState.save();
    res.json({
      lastVolume: appState.lastVolume,
      isYtAudioOnly: appState.isYtAudioOnly,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
