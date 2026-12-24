export const API_ORIGIN = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
const API_BASE = `${API_ORIGIN}/api`;
const TOKEN_KEY = 'auraAuthToken';

export function apiUrl(path) {
  if (!path || typeof path !== 'string') return path;
  if (!API_ORIGIN) return path;
  if (path.startsWith('/api/') || path.startsWith('/uploads/') || path === '/api') {
    return `${API_ORIGIN}${path}`;
  }
  return path;
}

function normalizeMediaUrls(value) {
  if (!API_ORIGIN || !value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(normalizeMediaUrls);
  const out = value;
  if (typeof out.streamUrl === 'string') out.streamUrl = apiUrl(out.streamUrl);
  if (typeof out.thumbnail === 'string') out.thumbnail = apiUrl(out.thumbnail);
  if (Array.isArray(out.tracks)) out.tracks = out.tracks.map(normalizeMediaUrls);
  if (Array.isArray(out.videos)) out.videos = out.videos.map(normalizeMediaUrls);
  if (out.track && typeof out.track === 'object') out.track = normalizeMediaUrls(out.track);
  if (out.video && typeof out.video === 'object') out.video = normalizeMediaUrls(out.video);
  return out;
}

export function getAuthToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setAuthToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

async function request(path, options = {}) {
  const isFormData = options.body instanceof FormData;
  const token = getAuthToken();
  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  let data = null;
  const text = await res.text();
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return normalizeMediaUrls(data);
}

export const auraApi = {
  getHealth: () => request('/health'),
  getConfig: () => request('/config'),

  // Auth
  login: (username, password) =>
    request('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  register: (payload) =>
    request('/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  getMe: () => request('/auth/me'),
  updateAuthProfile: (payload) =>
    request('/auth/profile', { method: 'PUT', body: JSON.stringify(payload) }),
  changePassword: (currentPassword, newPassword) =>
    request('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  // Admin Dashboard
  getAdminOverview: () => request('/admin/overview'),
  getAdminUsers: (q = '') =>
    request(`/admin/users${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  createAdminUser: (payload) =>
    request('/admin/users', { method: 'POST', body: JSON.stringify(payload) }),
  updateAdminUser: (id, payload) =>
    request(`/admin/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteAdminUser: (id) =>
    request(`/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getAdminResources: () => request('/admin/resources'),

  // App State & Media
  getState: () => request('/state'),
  getStats: () => request('/stats'),
  saveSettings: (settings) =>
    request('/state/settings', { method: 'PUT', body: JSON.stringify(settings) }),
  saveProfile: (profile) =>
    request('/state/profile', { method: 'PUT', body: JSON.stringify(profile) }),
  savePreferences: (prefs) =>
    request('/state/preferences', { method: 'PUT', body: JSON.stringify(prefs) }),

  uploadTracks: (files, { target = 'gridfs', bitrate = '64k' } = {}) => {
    const formData = new FormData();
    Array.from(files).forEach((f) => formData.append('files', f));
    const params = new URLSearchParams({ target, bitrate });
    return request(`/tracks/upload?${params.toString()}`, { method: 'POST', body: formData });
  },
  getStorageStats: () => request('/tracks/storage-stats'),
  migrateDiskToGridFs: (limit = 10, bitrate = '64k') =>
    request('/tracks/migrate-disk-to-gridfs', {
      method: 'POST',
      body: JSON.stringify({ limit, bitrate }),
    }),
  addTrack: (track) =>
    request('/tracks', { method: 'POST', body: JSON.stringify(track) }),
  updateTrack: (id, updates) =>
    request(`/tracks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),
  recordTrackPlay: (id, duration) =>
    request(`/tracks/${encodeURIComponent(id)}/play`, {
      method: 'POST',
      body: JSON.stringify({ duration }),
    }),
  deleteTrack: (id) =>
    request(`/tracks/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  createPlaylist: (name, tracks = [], description = '', coverGradient = '') =>
    request('/playlists', {
      method: 'POST',
      body: JSON.stringify({ name, tracks, description, coverGradient }),
    }),
  updatePlaylist: (name, updates) =>
    request(`/playlists/${encodeURIComponent(name)}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),
  reorderPlaylist: (name, tracks) =>
    request(`/playlists/${encodeURIComponent(name)}/reorder`, {
      method: 'PUT',
      body: JSON.stringify({ tracks }),
    }),
  deletePlaylist: (name) =>
    request(`/playlists/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  addTrackToPlaylist: (name, trackId) =>
    request(`/playlists/${encodeURIComponent(name)}/tracks`, {
      method: 'POST',
      body: JSON.stringify({ trackId }),
    }),
  removeTrackFromPlaylist: (name, trackId) =>
    request(
      `/playlists/${encodeURIComponent(name)}/tracks/${encodeURIComponent(trackId)}`,
      { method: 'DELETE' }
    ),
  toggleLikedTrack: (trackId) =>
    request('/playlists/liked/toggle', {
      method: 'POST',
      body: JSON.stringify({ trackId }),
    }),

  addRecent: (trackName) =>
    request('/history/recent', {
      method: 'POST',
      body: JSON.stringify({ trackName }),
    }),
  addYtHistory: (entry) =>
    request('/history/youtube', {
      method: 'POST',
      body: JSON.stringify(entry),
    }),
  clearYtHistory: () => request('/history/youtube', { method: 'DELETE' }),

  searchJamendo: (query) =>
    request(`/jamendo/search?q=${encodeURIComponent(query)}`),
  getFeaturedJamendo: (tag = 'trending') =>
    request(`/jamendo/featured?tag=${encodeURIComponent(tag)}`),
  getDiscoverSources: () => request('/discover/sources'),
  discoverMusic: ({ source = 'audius', q = '', tag = 'trending' } = {}) => {
    const params = new URLSearchParams({ source, tag });
    if (q) params.set('q', q);
    return request(`/discover?${params.toString()}`);
  },
  searchYouTube: (query, musicOnly = false) =>
    request(`/youtube/search?q=${encodeURIComponent(query)}&musicOnly=${musicOnly}`),

  getVideos: () => request('/videos'),
  uploadVideos: (files, language = 'en') => {
    const formData = new FormData();
    formData.append('language', language);
    Array.from(files).forEach((f) => formData.append('files', f));
    return request('/videos/upload', { method: 'POST', body: formData });
  },
  recordVideoView: (id) =>
    request(`/videos/${encodeURIComponent(id)}/view`, { method: 'POST' }),
  deleteVideo: (id) =>
    request(`/videos/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  sendAiChat: (message) =>
    request('/ai/chat', { method: 'POST', body: JSON.stringify({ message }) }),
  clearAiChat: () => request('/ai/chat', { method: 'DELETE' }),
  getAiLyrics: (title, artist) =>
    request('/ai/lyrics', { method: 'POST', body: JSON.stringify({ title, artist }) }),
  getAiInsights: (title, artist) =>
    request('/ai/insights', { method: 'POST', body: JSON.stringify({ title, artist }) }),
  getAiDjTransition: (currentSong, nextSong) =>
    request('/ai/dj-transition', {
      method: 'POST',
      body: JSON.stringify({ currentSong, nextSong }),
    }),
  getAiRecommendations: () =>
    request('/ai/recommend', { method: 'POST', body: JSON.stringify({}) }),
  createAiPlaylist: (prompt) =>
    request('/ai/playlist', { method: 'POST', body: JSON.stringify({ prompt }) }),

  getMcpInfo: () => request('/mcp/info'),
  getMcpAudit: () => request('/mcp/audit'),
  clearMcpAudit: () => request('/mcp/audit', { method: 'DELETE' }),
  callMcpRpc: (payload) =>
    request('/mcp', {
      method: 'POST',
      headers: { 'x-aura-mcp-source': 'ui' },
      body: JSON.stringify(payload),
    }),

  // Listen Together & Watch Party
  pingPartyClock: () => request('/party/ping'),
  getPartyRooms: () => request('/party/rooms'),
  createPartyRoom: (payload) =>
    request('/party/rooms', { method: 'POST', body: JSON.stringify(payload || {}) }),
  joinPartyRoom: (code, passcode = '') =>
    request(`/party/rooms/${encodeURIComponent(code)}/join`, {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    }),
  getPartyRoom: (code, passcode = '') =>
    request(`/party/rooms/${encodeURIComponent(code)}`, {
      headers: passcode ? { 'x-room-passcode': passcode } : {},
    }),
  controlPartyRoom: (code, payload) =>
    request(`/party/rooms/${encodeURIComponent(code)}/control`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  reportPartyStatus: (code, payload) =>
    request(`/party/rooms/${encodeURIComponent(code)}/status`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  sendPartyChat: (code, payload) =>
    request(`/party/rooms/${encodeURIComponent(code)}/chat`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  closePartyRoom: (code) =>
    request(`/party/rooms/${encodeURIComponent(code)}`, { method: 'DELETE' }),
};
