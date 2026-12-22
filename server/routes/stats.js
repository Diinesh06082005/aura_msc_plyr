const express = require('express');
const Track = require('../models/Track');
const Playlist = require('../models/Playlist');
const AppState = require('../models/AppState');

const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const [tracks, playlists, appState] = await Promise.all([
      Track.find().lean(),
      Playlist.find().lean(),
      AppState.findOne({ key: 'default' }).lean(),
    ]);

    const liked = playlists.find((p) => p.name === 'Liked Songs');
    const sourceBreakdown = {
      mongodb: 0,
      local: 0,
      audius: 0,
      jamendo: 0,
      archive: 0,
      radio: 0,
      itunes: 0,
      deezer: 0,
      youtube: 0,
      drive: 0,
    };
    let totalPlays = 0;

    for (const t of tracks) {
      totalPlays += t.playCount || 0;
      if (Object.prototype.hasOwnProperty.call(sourceBreakdown, t.source)) {
        sourceBreakdown[t.source] += 1;
      }
    }

    const topTracks = [...tracks]
      .sort((a, b) => (b.playCount || 0) - (a.playCount || 0))
      .slice(0, 10)
      .map((t) => ({
        id: t.id,
        name: t.name,
        artist: t.artist,
        source: t.source,
        thumbnail: t.thumbnail,
        playCount: t.playCount || 0,
        lastPlayedAt: t.lastPlayedAt || null,
      }));

    const recentlyPlayed = [...tracks]
      .filter((t) => t.lastPlayedAt)
      .sort((a, b) => new Date(b.lastPlayedAt) - new Date(a.lastPlayedAt))
      .slice(0, 10)
      .map((t) => ({
        id: t.id,
        name: t.name,
        artist: t.artist,
        source: t.source,
        thumbnail: t.thumbnail,
        playCount: t.playCount || 0,
        lastPlayedAt: t.lastPlayedAt,
      }));

    const artistCounts = {};
    for (const t of tracks) {
      const a = (t.artist || 'Unknown Artist').trim();
      artistCounts[a] = (artistCounts[a] || 0) + (t.playCount || 1);
    }
    const topArtists = Object.entries(artistCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([artist, score]) => ({ artist, score }));

    res.json({
      totalTracks: tracks.length,
      totalPlays,
      likedCount: liked ? liked.tracks.length : 0,
      playlistCount: playlists.length,
      ytHistoryCount: appState?.ytHistory?.length || 0,
      sourceBreakdown,
      topTracks,
      recentlyPlayed,
      topArtists,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
