const fs = require('fs');
const path = require('path');
const Track = require('../models/Track');
const Playlist = require('../models/Playlist');
const AppState = require('../models/AppState');
const Video = require('../models/Video');
const eventBus = require('./eventBus');
const codeTools = require('./codeTools');
const { extractAndSaveMetadata } = require('../utils/id3');

const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');
const COVERS_DIR = path.join(UPLOADS_DIR, 'covers');

function removeTrackFiles(track) {
  if (track.filePath) {
    const resolved = path.resolve(UPLOADS_DIR, path.basename(track.filePath));
    if (resolved.startsWith(path.resolve(UPLOADS_DIR)) && fs.existsSync(resolved)) {
      fs.unlink(resolved, () => {});
    }
  }
  if (track.thumbnail && track.thumbnail.startsWith('/uploads/covers/')) {
    const coverPath = path.resolve(COVERS_DIR, path.basename(track.thumbnail));
    if (coverPath.startsWith(path.resolve(COVERS_DIR)) && fs.existsSync(coverPath)) {
      fs.unlink(coverPath, () => {});
    }
  }
}

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const PROTOCOL_VERSION = '2025-03-26';
const SERVER_INFO = {
  name: 'aura-music-mcp',
  version: '1.0.0',
  description: 'Model Context Protocol server for Aura Music Player (MERN stack)',
};

async function ensureAppState() {
  let state = await AppState.findOne({ key: 'default' });
  if (!state) state = await AppState.create({ key: 'default' });
  return state;
}

async function resolveTrack({ trackId, query }) {
  if (trackId) {
    const exact = await Track.findOne({ id: trackId });
    if (exact) return exact;
  }
  if (query) {
    const rx = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    return Track.findOne({ $or: [{ name: rx }, { artist: rx }, { album: rx }] });
  }
  return null;
}

const TOOLS = [
  {
    name: 'list_tracks',
    description: 'List tracks in the Aura music library stored in MongoDB.',
    inputSchema: {
      type: 'object',
      properties: {
        source: { type: 'string', enum: ['local', 'jamendo', 'youtube', 'drive'] },
        limit: { type: 'number', minimum: 1, maximum: 200, default: 50 },
      },
    },
    handler: async (args = {}) => {
      const filter = args.source ? { source: args.source } : {};
      const limit = Math.min(200, Math.max(1, Number(args.limit) || 50));
      const docs = await Track.find(filter).sort({ createdAt: -1 }).limit(limit);
      return { count: docs.length, tracks: docs.map((d) => d.toClientJSON()) };
    },
  },
  {
    name: 'search_tracks',
    description: 'Search tracks by title, artist, album, or genre.',
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string', description: 'Search keyword' },
      },
    },
    handler: async ({ query }) => {
      const rx = new RegExp(String(query || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const docs = await Track.find({
        $or: [{ name: rx }, { artist: rx }, { album: rx }, { genre: rx }],
      }).limit(50);
      return { count: docs.length, tracks: docs.map((d) => d.toClientJSON()) };
    },
  },
  {
    name: 'edit_track',
    description: 'Update metadata (title, artist, album, genre) for a track in MongoDB.',
    inputSchema: {
      type: 'object',
      required: ['trackId'],
      properties: {
        trackId: { type: 'string' },
        name: { type: 'string' },
        artist: { type: 'string' },
        album: { type: 'string' },
        genre: { type: 'string' },
      },
    },
    handler: async ({ trackId, name, artist, album, genre }) => {
      const updates = {};
      if (typeof name === 'string' && name.trim()) updates.name = name.trim();
      if (typeof artist === 'string') updates.artist = artist.trim();
      if (typeof album === 'string') updates.album = album.trim();
      if (typeof genre === 'string') updates.genre = genre.trim();
      const doc = await Track.findOneAndUpdate({ id: trackId }, { $set: updates }, { new: true });
      if (!doc) throw new Error(`Track "${trackId}" not found.`);
      eventBus.emitCommand({ action: 'sync_state' });
      return { track: doc.toClientJSON() };
    },
  },
  {
    name: 'add_track',
    description: 'Add a new music track (Jamendo, YouTube, Drive, or direct audio URL) to MongoDB and sync live to the player.',
    inputSchema: {
      type: 'object',
      required: ['name'],
      properties: {
        id: { type: 'string', description: 'Optional unique track ID (auto-generated if omitted)' },
        name: { type: 'string', description: 'Song title' },
        artist: { type: 'string', description: 'Artist name' },
        album: { type: 'string' },
        genre: { type: 'string' },
        source: { type: 'string', enum: ['local', 'jamendo', 'youtube', 'drive'], default: 'jamendo' },
        streamUrl: { type: 'string', description: 'Direct stream URL (for Jamendo/audio URL)' },
        thumbnail: { type: 'string', description: 'Cover image URL' },
        playlistName: { type: 'string', description: 'Optional playlist to also add this track to' },
      },
    },
    handler: async ({ id, name, artist, album = '', genre = '', source = 'jamendo', streamUrl = null, thumbnail = null, playlistName }) => {
      const cleanName = String(name || '').trim();
      if (!cleanName) throw new Error('Track name is required.');
      const trackId = id || `${source}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const existing = await Track.findOne({ id: trackId });
      if (existing) {
        return { existed: true, track: existing.toClientJSON() };
      }
      const created = await Track.create({
        id: trackId,
        name: cleanName,
        artist: artist ? String(artist).trim() : 'Unknown Artist',
        album: String(album || '').trim(),
        genre: String(genre || '').trim(),
        source,
        streamUrl: streamUrl || null,
        thumbnail: thumbnail || null,
      });
      if (playlistName) {
        await Playlist.findOneAndUpdate(
          { name: playlistName },
          { $addToSet: { tracks: created.id } }
        );
      }
      eventBus.emitCommand({ action: 'sync_state' });
      return { added: true, track: created.toClientJSON() };
    },
  },
  {
    name: 'add_from_jamendo',
    description: 'Search Jamendo and directly import top matching track(s) into the Aura library (optionally play or add to playlist).',
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string', description: 'Song title, artist, or mood to search on Jamendo' },
        limit: { type: 'number', minimum: 1, maximum: 10, default: 1 },
        playlistName: { type: 'string', description: 'Optional playlist name to add imported songs to' },
        autoPlay: { type: 'boolean', default: false },
      },
    },
    handler: async ({ query, limit = 1, playlistName, autoPlay = false }) => {
      const clientId = process.env.JAMENDO_CLIENT_ID;
      if (!clientId) throw new Error('JAMENDO_CLIENT_ID is not configured.');
      const count = Math.min(10, Math.max(1, Number(limit) || 1));
      const params = new URLSearchParams({
        client_id: clientId,
        format: 'json',
        search: String(query || '').trim(),
        limit: String(count),
        imagesize: '200',
      });
      const res = await fetch(`https://api.jamendo.com/v3.0/tracks/?${params}`);
      if (!res.ok) throw new Error(`Jamendo API error: ${res.status}`);
      const data = await res.json();
      const results = data.results || [];
      if (results.length === 0) throw new Error(`No Jamendo tracks found for "${query}".`);

      const imported = [];
      for (const item of results) {
        const trackId = `jamendo-${item.id}`;
        let doc = await Track.findOne({ id: trackId });
        if (!doc) {
          doc = await Track.create({
            id: trackId,
            name: item.name,
            artist: item.artist_name,
            album: item.album_name || '',
            source: 'jamendo',
            streamUrl: item.audio,
            thumbnail: item.image,
            duration: Number(item.duration) || 0,
          });
        }
        if (playlistName) {
          await Playlist.findOneAndUpdate(
            { name: playlistName },
            { $addToSet: { tracks: doc.id } }
          );
        }
        imported.push(doc.toClientJSON());
      }
      eventBus.emitCommand({ action: 'sync_state' });
      if (autoPlay && imported[0]) {
        setTimeout(() => {
          eventBus.emitCommand({
            action: 'play_track',
            payload: { trackId: imported[0].id, name: imported[0].name },
          });
        }, 250);
      }
      return { count: imported.length, tracks: imported };
    },
  },
  {
    name: 'import_local_audio',
    description: 'Import a local audio file from inside the workspace into server/uploads/, extract ID3 cover art & tags, and add to MongoDB.',
    inputSchema: {
      type: 'object',
      required: ['filePath'],
      properties: {
        filePath: { type: 'string', description: 'Path relative to project root (e.g. "samples/song.mp3")' },
      },
    },
    handler: async ({ filePath }) => {
      const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
      const abs = path.resolve(PROJECT_ROOT, String(filePath || '').replace(/^[/\\]+/, ''));
      if (!abs.startsWith(PROJECT_ROOT + path.sep)) {
        throw new Error('Access denied: path must be inside the project workspace.');
      }
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
        throw new Error(`Audio file not found: ${filePath}`);
      }
      const ext = path.extname(abs).toLowerCase();
      if (!['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac', '.webm'].includes(ext)) {
        throw new Error(`Unsupported audio extension: ${ext}`);
      }
      if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      const origName = path.basename(abs);
      const safeName = `${Date.now()}-${origName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const dest = path.join(UPLOADS_DIR, safeName);
      fs.copyFileSync(abs, dest);
      const stat = fs.statSync(dest);
      const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const meta = extractAndSaveMetadata(dest, COVERS_DIR, id);
      const doc = await Track.create({
        id,
        name: meta.title || origName.replace(/\.[^/.]+$/, ''),
        artist: meta.artist || 'Local File',
        album: meta.album || '',
        genre: meta.genre || '',
        thumbnail: meta.thumbnail || null,
        source: 'local',
        filePath: safeName,
        fileName: origName,
        mimeType: ext === '.wav' ? 'audio/wav' : ext === '.ogg' ? 'audio/ogg' : 'audio/mpeg',
        size: stat.size,
      });
      eventBus.emitCommand({ action: 'sync_state' });
      return { imported: true, track: doc.toClientJSON() };
    },
  },
  {
    name: 'delete_track',
    description: 'Delete a track by trackId or title/artist query (also removes uploaded audio file, cover art, and playlist references).',
    inputSchema: {
      type: 'object',
      properties: {
        trackId: { type: 'string' },
        query: { type: 'string', description: 'Optional title/artist match if trackId unknown' },
      },
    },
    handler: async ({ trackId, query }) => {
      const target = await resolveTrack({ trackId, query });
      if (!target) throw new Error('Matching track not found.');
      await Track.deleteOne({ id: target.id });
      removeTrackFiles(target);
      await Playlist.updateMany({}, { $pull: { tracks: target.id } });
      eventBus.emitCommand({ action: 'sync_state' });
      return { deleted: true, id: target.id, name: target.name };
    },
  },
  {
    name: 'delete_tracks_bulk',
    description: 'Delete multiple tracks by an array of trackIds or by source.',
    inputSchema: {
      type: 'object',
      properties: {
        trackIds: { type: 'array', items: { type: 'string' } },
        source: { type: 'string', enum: ['local', 'jamendo', 'youtube', 'drive'] },
      },
    },
    handler: async ({ trackIds, source }) => {
      const filter = Array.isArray(trackIds) && trackIds.length > 0
        ? { id: { $in: trackIds } }
        : source
          ? { source }
          : null;
      if (!filter) throw new Error('Provide trackIds array or source filter.');
      const targets = await Track.find(filter);
      const ids = targets.map((t) => t.id);
      for (const t of targets) removeTrackFiles(t);
      await Track.deleteMany({ id: { $in: ids } });
      await Playlist.updateMany({}, { $pull: { tracks: { $in: ids } } });
      eventBus.emitCommand({ action: 'sync_state' });
      return { deletedCount: ids.length, deletedIds: ids };
    },
  },
  {
    name: 'clear_library',
    description: 'Remove all tracks from the library (safety guard: requires confirm: true).',
    inputSchema: {
      type: 'object',
      required: ['confirm'],
      properties: { confirm: { type: 'boolean' } },
    },
    handler: async ({ confirm }) => {
      if (confirm !== true) throw new Error('Safety block: pass { "confirm": true } to clear the library.');
      const all = await Track.find();
      for (const t of all) removeTrackFiles(t);
      await Track.deleteMany({});
      await Playlist.updateMany({}, { $set: { tracks: [] } });
      eventBus.emitCommand({ action: 'sync_state' });
      return { cleared: true, deletedCount: all.length };
    },
  },
  {
    name: 'list_playlists',
    description: 'List all playlists including Liked Songs and their track counts.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const docs = await Playlist.find().sort({ isSystem: -1, createdAt: 1 }).lean();
      return {
        count: docs.length,
        playlists: docs.map((p) => ({
          name: p.name,
          description: p.description || '',
          trackCount: (p.tracks || []).length,
          tracks: p.tracks || [],
          isSystem: Boolean(p.isSystem),
        })),
      };
    },
  },
  {
    name: 'create_playlist',
    description: 'Create a new playlist in MongoDB.',
    inputSchema: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string' },
        description: { type: 'string' },
        tracks: { type: 'array', items: { type: 'string' } },
      },
    },
    handler: async ({ name, description = '', tracks = [] }) => {
      const trimmed = String(name || '').trim();
      if (!trimmed) throw new Error('Playlist name is required.');
      const exists = await Playlist.findOne({ name: trimmed });
      if (exists) throw new Error(`Playlist "${trimmed}" already exists.`);
      const created = await Playlist.create({
        name: trimmed,
        description: String(description || ''),
        tracks: Array.isArray(tracks) ? tracks : [],
        isSystem: false,
      });
      eventBus.emitCommand({ action: 'sync_state' });
      return { playlist: created };
    },
  },
  {
    name: 'add_track_to_playlist',
    description: 'Add a track to an existing playlist by trackId or search query.',
    inputSchema: {
      type: 'object',
      required: ['playlistName'],
      properties: {
        playlistName: { type: 'string' },
        trackId: { type: 'string' },
        query: { type: 'string' },
      },
    },
    handler: async ({ playlistName, trackId, query }) => {
      const pl = await Playlist.findOne({ name: playlistName });
      if (!pl) throw new Error(`Playlist "${playlistName}" not found.`);
      const track = await resolveTrack({ trackId, query });
      if (!track) throw new Error('Matching track not found.');
      if (!pl.tracks.includes(track.id)) {
        pl.tracks.push(track.id);
        await pl.save();
        eventBus.emitCommand({ action: 'sync_state' });
      }
      return { playlist: pl.name, trackId: track.id, trackName: track.name, trackCount: pl.tracks.length };
    },
  },
  {
    name: 'remove_track_from_playlist',
    description: 'Remove a track from a playlist.',
    inputSchema: {
      type: 'object',
      required: ['playlistName', 'trackId'],
      properties: {
        playlistName: { type: 'string' },
        trackId: { type: 'string' },
      },
    },
    handler: async ({ playlistName, trackId }) => {
      const pl = await Playlist.findOneAndUpdate(
        { name: playlistName },
        { $pull: { tracks: trackId } },
        { new: true }
      );
      if (!pl) throw new Error(`Playlist "${playlistName}" not found.`);
      eventBus.emitCommand({ action: 'sync_state' });
      return { playlist: pl.name, trackCount: pl.tracks.length };
    },
  },
  {
    name: 'toggle_like_track',
    description: 'Like or unlike a track in Liked Songs.',
    inputSchema: {
      type: 'object',
      properties: {
        trackId: { type: 'string' },
        query: { type: 'string' },
      },
    },
    handler: async ({ trackId, query }) => {
      const track = await resolveTrack({ trackId, query });
      if (!track) throw new Error('Matching track not found.');
      let liked = await Playlist.findOne({ name: 'Liked Songs' });
      if (!liked) liked = await Playlist.create({ name: 'Liked Songs', tracks: [], isSystem: true });
      const idx = liked.tracks.indexOf(track.id);
      let isLiked;
      if (idx > -1) {
        liked.tracks.splice(idx, 1);
        isLiked = false;
      } else {
        liked.tracks.push(track.id);
        isLiked = true;
      }
      await liked.save();
      eventBus.emitCommand({ action: 'sync_state' });
      return { trackId: track.id, trackName: track.name, isLiked, likedCount: liked.tracks.length };
    },
  },
  {
    name: 'delete_playlist',
    description: 'Delete a non-system playlist by name.',
    inputSchema: {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string' } },
    },
    handler: async ({ name }) => {
      const pl = await Playlist.findOne({ name });
      if (!pl) throw new Error(`Playlist "${name}" not found.`);
      if (pl.isSystem) throw new Error('Cannot delete system playlist.');
      await pl.deleteOne();
      eventBus.emitCommand({ action: 'sync_state' });
      return { deleted: true, name };
    },
  },
  {
    name: 'get_listening_stats',
    description: 'Return real listening analytics from MongoDB (top tracks, play counts, sources, artists).',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const [tracks, playlists] = await Promise.all([
        Track.find().lean(),
        Playlist.find().lean(),
      ]);
      const sourceBreakdown = { local: 0, jamendo: 0, youtube: 0, drive: 0 };
      let totalPlays = 0;
      for (const t of tracks) {
        totalPlays += t.playCount || 0;
        if (sourceBreakdown[t.source] !== undefined) sourceBreakdown[t.source] += 1;
      }
      const liked = playlists.find((p) => p.name === 'Liked Songs');
      const topTracks = [...tracks]
        .sort((a, b) => (b.playCount || 0) - (a.playCount || 0))
        .slice(0, 10)
        .map((t) => ({ id: t.id, name: t.name, artist: t.artist, playCount: t.playCount || 0 }));
      return {
        totalTracks: tracks.length,
        totalPlays,
        likedCount: liked ? liked.tracks.length : 0,
        playlistCount: playlists.length,
        sourceBreakdown,
        topTracks,
      };
    },
  },
  {
    name: 'list_videos',
    description: 'List uploaded local videos in the Cinema Video Studio.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const docs = await Video.find().sort({ createdAt: -1 });
      return { count: docs.length, videos: docs.map((v) => v.toClientJSON()) };
    },
  },
  {
    name: 'get_settings',
    description: 'Get current Aura app settings (theme, language, earbuds mode, UI mode, audio prefs).',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => {
      const state = await ensureAppState();
      return {
        userName: state.userName,
        lastVolume: state.lastVolume,
        settings: state.settings,
      };
    },
  },
  {
    name: 'update_settings',
    description: 'Update Aura settings and push changes live to connected browsers.',
    inputSchema: {
      type: 'object',
      properties: {
        activeTheme: {
          type: 'string',
          enum: [
            'aura-default',
            'theme-neon-nights',
            'theme-forest-calm',
            'theme-solar-warm',
            'theme-midnight-rose',
            'theme-ocean-deep',
          ],
        },
        language: { type: 'string', enum: ['en', 'hi', 'te', 'ta', 'es', 'fr', 'ja', 'ko'] },
        earbudsAudioMode: { type: 'string', enum: ['standard', 'spatial', 'bass', 'vocal', 'night'] },
        uiMode: { type: 'string', enum: ['auto', 'desktop', 'mobile'] },
        musicVisualizer: { type: 'boolean' },
        aiDjEnabled: { type: 'boolean' },
        crossfadeEnabled: { type: 'boolean' },
        playbackRate: { type: 'number', minimum: 0.5, maximum: 2 },
        titleGlow: { type: 'boolean' },
        dynamicIsland: { type: 'boolean' },
      },
    },
    handler: async (args = {}) => {
      const state = await ensureAppState();
      const allowed = [
        'activeTheme',
        'language',
        'earbudsAudioMode',
        'uiMode',
        'musicVisualizer',
        'aiDjEnabled',
        'crossfadeEnabled',
        'playbackRate',
        'titleGlow',
        'dynamicIsland',
      ];
      const applied = {};
      for (const key of allowed) {
        if (Object.prototype.hasOwnProperty.call(args, key)) {
          state.settings[key] = args[key];
          applied[key] = args[key];
        }
      }
      state.markModified('settings');
      await state.save();
      const delivery = eventBus.emitCommand({ action: 'apply_settings', payload: applied });
      return { applied, deliveredTo: delivery.deliveredTo };
    },
  },
  {
    name: 'play_track',
    description: 'Play a track live in the Aura browser player by trackId or title/artist query.',
    inputSchema: {
      type: 'object',
      properties: {
        trackId: { type: 'string' },
        query: { type: 'string', description: 'Track title or artist search text' },
      },
    },
    handler: async ({ trackId, query }) => {
      const track = await resolveTrack({ trackId, query });
      if (!track) throw new Error('No matching track found in library.');
      const delivery = eventBus.emitCommand({
        action: 'play_track',
        payload: { trackId: track.id, name: track.name },
      });
      return { playing: track.name, artist: track.artist, trackId: track.id, deliveredTo: delivery.deliveredTo };
    },
  },
  {
    name: 'pause_playback',
    description: 'Pause live playback in the connected Aura player.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => eventBus.emitCommand({ action: 'pause' }),
  },
  {
    name: 'resume_playback',
    description: 'Resume live playback in the connected Aura player.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => eventBus.emitCommand({ action: 'resume' }),
  },
  {
    name: 'next_track',
    description: 'Skip to the next track in the queue.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => eventBus.emitCommand({ action: 'next' }),
  },
  {
    name: 'prev_track',
    description: 'Go back to the previous track in the queue.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => eventBus.emitCommand({ action: 'prev' }),
  },
  {
    name: 'set_volume',
    description: 'Set player volume live (0.0 to 1.0).',
    inputSchema: {
      type: 'object',
      required: ['volume'],
      properties: { volume: { type: 'number', minimum: 0, maximum: 1 } },
    },
    handler: async ({ volume }) => {
      const clamped = Math.max(0, Math.min(1, Number(volume)));
      return eventBus.emitCommand({ action: 'set_volume', payload: { volume: clamped } });
    },
  },
  {
    name: 'add_to_queue',
    description: 'Append a track to the live playback queue.',
    inputSchema: {
      type: 'object',
      properties: {
        trackId: { type: 'string' },
        query: { type: 'string' },
      },
    },
    handler: async ({ trackId, query }) => {
      const track = await resolveTrack({ trackId, query });
      if (!track) throw new Error('Matching track not found.');
      const delivery = eventBus.emitCommand({
        action: 'add_to_queue',
        payload: { trackId: track.id, name: track.name },
      });
      return { queued: track.name, trackId: track.id, deliveredTo: delivery.deliveredTo };
    },
  },
  {
    name: 'set_sleep_timer',
    description: 'Set a sleep timer in minutes, "end-of-track", or null to turn off.',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { description: 'Number of minutes (e.g. 15, 30), "end-of-track", or null' },
      },
    },
    handler: async ({ mode = null }) =>
      eventBus.emitCommand({ action: 'set_sleep_timer', payload: { mode } }),
  },
  {
    name: 'navigate_view',
    description: 'Switch the active screen in the Aura desktop UI.',
    inputSchema: {
      type: 'object',
      required: ['view'],
      properties: {
        view: {
          type: 'string',
          enum: [
            'home',
            'player',
            'Video',
            'jamendo',
            'stats',
            'ai-assistant',
            'controls',
            'theme',
            'account',
            'mcp',
          ],
        },
      },
    },
    handler: async ({ view }) => eventBus.emitCommand({ action: 'navigate', payload: { view } }),
  },
  {
    name: 'discover_jamendo',
    description: 'Search Jamendo Creative Commons tracks directly via the backend client ID.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        tag: { type: 'string' },
      },
    },
    handler: async ({ query, tag }) => {
      const clientId = process.env.JAMENDO_CLIENT_ID;
      if (!clientId) throw new Error('JAMENDO_CLIENT_ID not configured.');
      const params = new URLSearchParams({
        client_id: clientId,
        format: 'json',
        limit: '12',
        imagesize: '200',
      });
      if (query) params.set('search', query);
      else if (tag && tag !== 'trending') params.set('tags', tag);
      else params.set('order', 'popularity_week');
      const res = await fetch(`https://api.jamendo.com/v3.0/tracks/?${params}`);
      if (!res.ok) throw new Error(`Jamendo returned ${res.status}`);
      const data = await res.json();
      return {
        count: (data.results || []).length,
        results: (data.results || []).map((t) => ({
          id: `jamendo-${t.id}`,
          name: t.name,
          artist: t.artist_name,
          audio: t.audio,
          image: t.image,
        })),
      };
    },
  },
  // --- Code Inspection & Modification Tools (Workspace-Scoped + Undo Backups) ---
  {
    name: 'list_project_files',
    description: 'List source files inside the Aura project workspace (ignores node_modules, .git, dist, uploads, .env).',
    inputSchema: {
      type: 'object',
      properties: {
        subdir: { type: 'string', description: 'Optional subdirectory (e.g. "client/src" or "server")' },
        extension: { type: 'string', description: 'Optional extension filter (e.g. ".jsx" or ".js")' },
        limit: { type: 'number', minimum: 1, maximum: 400, default: 150 },
      },
    },
    handler: async (args) => codeTools.listProjectFiles(args),
  },
  {
    name: 'read_project_file',
    description: 'Read a project source file (blocks secret .env files).',
    inputSchema: {
      type: 'object',
      required: ['filePath'],
      properties: {
        filePath: { type: 'string', description: 'Relative path from workspace root' },
        startLine: { type: 'number', default: 1 },
        endLine: { type: 'number' },
      },
    },
    handler: async (args) => codeTools.readProjectFile(args),
  },
  {
    name: 'search_project_code',
    description: 'Search text across all project source files and return matching file paths and line numbers.',
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string' },
        subdir: { type: 'string' },
        limit: { type: 'number', default: 40 },
      },
    },
    handler: async (args) => codeTools.searchProjectCode(args),
  },
  {
    name: 'write_project_file',
    description: 'Create or overwrite a source file inside the workspace (saves automatic undo backup; blocks .env, .git, node_modules, uploads).',
    inputSchema: {
      type: 'object',
      required: ['filePath', 'content'],
      properties: {
        filePath: { type: 'string' },
        content: { type: 'string' },
        overwrite: { type: 'boolean', default: true },
      },
    },
    handler: async (args) => codeTools.writeProjectFile(args),
  },
  {
    name: 'edit_project_file',
    description: 'Replace exact target text inside a source file (saves automatic undo backup).',
    inputSchema: {
      type: 'object',
      required: ['filePath', 'target', 'replacement'],
      properties: {
        filePath: { type: 'string' },
        target: { type: 'string' },
        replacement: { type: 'string' },
        replaceAll: { type: 'boolean', default: false },
      },
    },
    handler: async (args) => codeTools.editProjectFile(args),
  },
  {
    name: 'delete_project_file',
    description: 'Delete a non-critical file inside the workspace (saves automatic undo backup; blocks package.json/server.js/index.html/.env).',
    inputSchema: {
      type: 'object',
      required: ['filePath'],
      properties: { filePath: { type: 'string' } },
    },
    handler: async (args) => codeTools.deleteProjectFile(args),
  },
  {
    name: 'undo_last_code_edit',
    description: 'Undo the most recent MCP code write, edit, or delete using the in-memory safety backup stack.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => codeTools.undoLastCodeEdit(),
  },
  {
    name: 'get_code_change_history',
    description: 'List recent code modifications made via MCP during this session.',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => codeTools.getCodeChangeHistory(),
  },
  {
    name: 'run_project_check',
    description: 'Run an allowlisted verification task: "build", "git-status", or "syntax-server".',
    inputSchema: {
      type: 'object',
      properties: {
        task: { type: 'string', enum: ['build', 'git-status', 'syntax-server'], default: 'build' },
      },
    },
    handler: async (args) => codeTools.runProjectCheck(args),
  },
];

const RESOURCES = [
  {
    uri: 'aura://library',
    name: 'Aura Music Library',
    description: 'All tracks stored in MongoDB',
    mimeType: 'application/json',
    read: async () => {
      const docs = await Track.find().sort({ createdAt: -1 });
      return docs.map((d) => d.toClientJSON());
    },
  },
  {
    uri: 'aura://playlists',
    name: 'Aura Playlists',
    description: 'All user and system playlists',
    mimeType: 'application/json',
    read: async () => Playlist.find().sort({ isSystem: -1, createdAt: 1 }).lean(),
  },
  {
    uri: 'aura://stats',
    name: 'Listening Statistics',
    description: 'Play counts, top tracks, and source breakdown',
    mimeType: 'application/json',
    read: async () => {
      const tool = TOOLS.find((t) => t.name === 'get_listening_stats');
      return tool.handler({});
    },
  },
  {
    uri: 'aura://settings',
    name: 'Aura Settings',
    description: 'Active theme, language, earbuds, and player preferences',
    mimeType: 'application/json',
    read: async () => ensureAppState(),
  },
  {
    uri: 'aura://videos',
    name: 'Local Video Library',
    description: 'Uploaded videos in the Cinema Video Studio',
    mimeType: 'application/json',
    read: async () => {
      const docs = await Video.find().sort({ createdAt: -1 });
      return docs.map((v) => v.toClientJSON());
    },
  },
];

const PROMPTS = [
  {
    name: 'curate_mood_playlist',
    description: 'Generate a mood-matched playlist plan using the Aura library.',
    arguments: [{ name: 'mood', description: 'Target mood or activity', required: true }],
    build: ({ mood = 'chill' }) =>
      `Inspect aura://library and create a cohesive playlist for the mood "${mood}" using create_playlist and add_track_to_playlist.`,
  },
  {
    name: 'analyze_listening_habits',
    description: 'Summarize listening stats, top artists, and suggest fresh genres.',
    arguments: [],
    build: () =>
      `Read aura://stats and aura://library, summarize the user's top artists and sources, and suggest 3 fresh discovery queries for discover_jamendo.`,
  },
  {
    name: 'dj_intro_script',
    description: 'Write a short radio DJ transition between two Aura tracks.',
    arguments: [
      { name: 'currentTrack', required: true },
      { name: 'nextTrack', required: true },
    ],
    build: ({ currentTrack = '', nextTrack = '' }) =>
      `Write a smooth 20-word Aura DJ radio intro transitioning from "${currentTrack}" to "${nextTrack}".`,
  },
];

function jsonRpcResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function jsonRpcError(id, code, message, data) {
  return { jsonrpc: '2.0', id, error: { code, message, ...(data !== undefined ? { data } : {}) } };
}

async function handleJsonRpc(message, { source = 'http' } = {}) {
  if (!message || message.jsonrpc !== '2.0' || !message.method) {
    return jsonRpcError(message?.id ?? null, -32600, 'Invalid JSON-RPC 2.0 request');
  }

  const { id, method, params = {} } = message;

  // Notifications have no id and require no response
  if (method.startsWith('notifications/') && (id === undefined || id === null)) {
    return null;
  }

  try {
    switch (method) {
      case 'initialize': {
        const requested = params?.protocolVersion;
        const negotiated = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
          ? requested
          : PROTOCOL_VERSION;
        return jsonRpcResult(id, {
          protocolVersion: negotiated,
          capabilities: {
            tools: { listChanged: false },
            resources: { listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: SERVER_INFO,
        });
      }

      case 'ping':
        return jsonRpcResult(id, {});

      case 'tools/list':
        return jsonRpcResult(id, {
          tools: TOOLS.map(({ name, description, inputSchema }) => ({
            name,
            description,
            inputSchema,
          })),
        });

      case 'tools/call': {
        const started = Date.now();
        const tool = TOOLS.find((t) => t.name === params.name);
        if (!tool) {
          return jsonRpcError(id, -32602, `Unknown tool: ${params.name}`);
        }
        try {
          const output = await tool.handler(params.arguments || {});
          eventBus.recordAudit({
            source,
            tool: tool.name,
            args: params.arguments || {},
            status: 'ok',
            durationMs: Date.now() - started,
          });
          return jsonRpcResult(id, {
            content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
            structuredContent: output,
            isError: false,
          });
        } catch (toolErr) {
          eventBus.recordAudit({
            source,
            tool: tool.name,
            args: params.arguments || {},
            status: 'error',
            error: toolErr.message,
            durationMs: Date.now() - started,
          });
          return jsonRpcResult(id, {
            content: [{ type: 'text', text: `Error: ${toolErr.message}` }],
            isError: true,
          });
        }
      }

      case 'resources/list':
        return jsonRpcResult(id, {
          resources: RESOURCES.map(({ uri, name, description, mimeType }) => ({
            uri,
            name,
            description,
            mimeType,
          })),
        });

      case 'resources/read': {
        const resource = RESOURCES.find((r) => r.uri === params.uri);
        if (!resource) {
          return jsonRpcError(id, -32002, `Resource not found: ${params.uri}`);
        }
        const data = await resource.read();
        return jsonRpcResult(id, {
          contents: [
            {
              uri: resource.uri,
              mimeType: resource.mimeType,
              text: JSON.stringify(data, null, 2),
            },
          ],
        });
      }

      case 'prompts/list':
        return jsonRpcResult(id, {
          prompts: PROMPTS.map(({ name, description, arguments: args }) => ({
            name,
            description,
            arguments: args,
          })),
        });

      case 'prompts/get': {
        const prompt = PROMPTS.find((p) => p.name === params.name);
        if (!prompt) {
          return jsonRpcError(id, -32602, `Prompt not found: ${params.name}`);
        }
        const text = prompt.build(params.arguments || {});
        return jsonRpcResult(id, {
          description: prompt.description,
          messages: [{ role: 'user', content: { type: 'text', text } }],
        });
      }

      default:
        return jsonRpcError(id, -32601, `Method not found: ${method}`);
    }
  } catch (err) {
    return jsonRpcError(id, -32603, err.message || 'Internal MCP server error');
  }
}

const CATEGORY_MAP = {
  list_tracks: 'Music',
  search_tracks: 'Music',
  add_track: 'Music',
  add_from_jamendo: 'Music',
  import_local_audio: 'Music',
  edit_track: 'Music',
  delete_track: 'Music',
  delete_tracks_bulk: 'Music',
  clear_library: 'Music',
  discover_jamendo: 'Music',
  list_videos: 'Music',
  list_playlists: 'Playlists',
  create_playlist: 'Playlists',
  add_track_to_playlist: 'Playlists',
  remove_track_from_playlist: 'Playlists',
  toggle_like_track: 'Playlists',
  delete_playlist: 'Playlists',
  play_track: 'Playback',
  pause_playback: 'Playback',
  resume_playback: 'Playback',
  next_track: 'Playback',
  prev_track: 'Playback',
  set_volume: 'Playback',
  add_to_queue: 'Playback',
  set_sleep_timer: 'Playback',
  get_listening_stats: 'Settings',
  get_settings: 'Settings',
  update_settings: 'Settings',
  navigate_view: 'Settings',
  list_project_files: 'Code',
  read_project_file: 'Code',
  search_project_code: 'Code',
  write_project_file: 'Code',
  edit_project_file: 'Code',
  delete_project_file: 'Code',
  undo_last_code_edit: 'Code',
  get_code_change_history: 'Code',
  run_project_check: 'Code',
};

function getMetadata() {
  return {
    protocolVersion: PROTOCOL_VERSION,
    serverInfo: SERVER_INFO,
    toolCount: TOOLS.length,
    resourceCount: RESOURCES.length,
    promptCount: PROMPTS.length,
    sseClients: eventBus.getClientCount(),
    tools: TOOLS.map(({ name, description, inputSchema }) => ({
      name,
      category: CATEGORY_MAP[name] || 'Other',
      description,
      inputSchema,
    })),
    resources: RESOURCES.map(({ uri, name, description, mimeType }) => ({
      uri,
      name,
      description,
      mimeType,
    })),
    prompts: PROMPTS.map(({ name, description, arguments: args }) => ({
      name,
      description,
      arguments: args,
    })),
  };
}

module.exports = { handleJsonRpc, getMetadata, PROTOCOL_VERSION, SERVER_INFO };
