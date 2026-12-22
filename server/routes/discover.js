const express = require('express');
const dns = require('dns').promises;
const net = require('net');
const { Readable } = require('stream');

const router = express.Router();

const AUDIUS_BASE = 'https://api.audius.co/v1';
const AUDIUS_APP = 'AuraMusicPlayer';
const RADIO_HOSTS = [
  'https://de1.api.radio-browser.info',
  'https://at1.api.radio-browser.info',
  'https://nl1.api.radio-browser.info',
];

const USER_AGENT = 'AuraMusicPlayer/1.0 (+https://localhost)';

// --- SSRF safety helper for /api/discover/proxy ---
function isPrivateIp(ip) {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
    return true;
  }
  return false;
}

async function validateExternalUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw Object.assign(new Error('Invalid URL.'), { status: 400 });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw Object.assign(new Error('Only http/https URLs are allowed.'), { status: 400 });
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local')) {
    throw Object.assign(new Error('Local hosts are not allowed.'), { status: 403 });
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw Object.assign(new Error('Private IP addresses are not allowed.'), { status: 403 });
    }
    return parsed.href;
  }
  try {
    const lookup = await dns.lookup(host);
    if (isPrivateIp(lookup.address)) {
      throw Object.assign(new Error('Host resolves to a private IP address.'), { status: 403 });
    }
  } catch (err) {
    if (err.status) throw err;
    throw Object.assign(new Error('Could not resolve audio host.'), { status: 502 });
  }
  return parsed.href;
}

function makeProxyUrl(url) {
  return `/api/discover/proxy?url=${encodeURIComponent(url)}`;
}

function normalizeTag(tag) {
  const t = (tag || '').trim().toLowerCase();
  return t === 'trending' ? '' : t;
}

// Map friendly UI tags to Audius genres
const AUDIUS_GENRE_MAP = {
  pop: 'Pop',
  lofi: 'Lo-Fi',
  rock: 'Rock',
  electronic: 'Electronic',
  hiphop: 'Hip-Hop/Rap',
  jazz: 'Jazz',
  ambient: 'Ambient',
  indie: 'Alternative',
  classical: 'Classical',
};

// Map friendly UI tags to Internet Archive queries
const ARCHIVE_TAG_QUERY = {
  pop: 'pop music',
  lofi: 'lofi OR chill beats',
  rock: 'rock music',
  electronic: 'electronic OR synthwave',
  hiphop: 'hip hop OR instrumental beat',
  jazz: 'jazz',
  ambient: 'ambient soundscape',
  indie: 'indie music',
  classical: 'classical symphony piano',
};

async function fetchJson(url, opts = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeout || 15000);
  try {
    const res = await fetch(url, {
      ...opts,
      headers: {
        'User-Agent': USER_AGENT,
        ...(opts.headers || {}),
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

// Lightweight 90-second in-memory cache for snappy tab switching
const discoverCache = new Map();
const CACHE_TTL_MS = 90 * 1000;
function getCached(key) {
  const entry = discoverCache.get(key);
  if (entry && Date.now() - entry.ts < CACHE_TTL_MS) return entry.value;
  if (entry) discoverCache.delete(key);
  return null;
}
function setCached(key, value) {
  if (discoverCache.size > 80) {
    const firstKey = discoverCache.keys().next().value;
    if (firstKey) discoverCache.delete(firstKey);
  }
  discoverCache.set(key, { ts: Date.now(), value });
}

// ----------------------------------------------------------------
// 1. AUDIUS (Full-length tracks, NO API key needed)
// ----------------------------------------------------------------
function mapAudiusTrack(item) {
  const artwork =
    item.artwork?.['480x480'] ||
    item.artwork?.['150x150'] ||
    item.artwork?.['1000x1000'] ||
    null;
  const directStream = `${AUDIUS_BASE}/tracks/${encodeURIComponent(item.id)}/stream?app_name=${AUDIUS_APP}`;
  return {
    id: `audius-${item.id}`,
    rawId: item.id,
    name: item.title || 'Untitled',
    artist: item.user?.name || item.user?.handle || 'Audius Artist',
    album: item.genre || 'Audius',
    genre: item.genre || '',
    source: 'audius',
    streamUrl: makeProxyUrl(directStream),
    directUrl: directStream,
    thumbnail: artwork,
    duration: Number(item.duration) || 0,
    isPreview: false,
    isLive: false,
    badge: 'FULL',
  };
}

async function fetchAudius(q, tag) {
  const cleanTag = normalizeTag(tag);
  let url;
  if (q) {
    url = `${AUDIUS_BASE}/tracks/search?query=${encodeURIComponent(q)}&app_name=${AUDIUS_APP}`;
  } else {
    const params = new URLSearchParams({ app_name: AUDIUS_APP });
    if (cleanTag && AUDIUS_GENRE_MAP[cleanTag]) {
      params.set('genre', AUDIUS_GENRE_MAP[cleanTag]);
    }
    url = `${AUDIUS_BASE}/tracks/trending?${params.toString()}`;
  }
  const data = await fetchJson(url);
  return (data.data || []).slice(0, 30).map(mapAudiusTrack);
}

// ----------------------------------------------------------------
// 2. JAMENDO (Full-length CC tracks, uses JAMENDO_CLIENT_ID)
// ----------------------------------------------------------------
function mapJamendoTrack(item) {
  return {
    id: `jamendo-${item.id}`,
    rawId: String(item.id),
    name: item.name || 'Untitled',
    artist: item.artist_name || 'Jamendo Artist',
    album: item.album_name || '',
    genre: '',
    source: 'jamendo',
    streamUrl: item.audio ? makeProxyUrl(item.audio) : '',
    directUrl: item.audio || '',
    thumbnail: item.image || null,
    duration: Number(item.duration) || 0,
    isPreview: false,
    isLive: false,
    badge: 'FULL',
  };
}

async function fetchJamendo(q, tag) {
  const clientId = process.env.JAMENDO_CLIENT_ID;
  if (!clientId) {
    const err = new Error('JAMENDO_CLIENT_ID not configured in server/.env');
    err.status = 400;
    throw err;
  }
  const cleanTag = normalizeTag(tag);
  const params = new URLSearchParams({
    client_id: clientId,
    format: 'json',
    limit: '30',
    imagesize: '200',
  });
  if (q) {
    params.set('search', q);
  } else {
    params.set('order', cleanTag ? 'popularity_total' : 'popularity_week');
    if (cleanTag) params.set('tags', cleanTag);
  }
  const data = await fetchJson(`https://api.jamendo.com/v3.0/tracks/?${params.toString()}`);
  return (data.results || []).map(mapJamendoTrack);
}

// ----------------------------------------------------------------
// 3. INTERNET ARCHIVE (Full-length public audio, NO API key needed)
// ----------------------------------------------------------------
async function fetchArchive(q, tag) {
  const cleanTag = normalizeTag(tag);
  const subject = q || ARCHIVE_TAG_QUERY[cleanTag] || 'music album';
  const lucene = `mediatype:audio AND (collection:etree OR collection:audio_music OR collection:jamendo OR collection:netlabels OR collection:opensource_audio) AND (${subject})`;
  const params = new URLSearchParams({
    q: lucene,
    'fl[]': 'identifier',
    sort: 'downloads desc',
    rows: '24',
    page: '1',
    output: 'json',
  });
  const url = `https://archive.org/advancedsearch.php?${params.toString()}&fl[]=title&fl[]=creator&fl[]=downloads`;
  const data = await fetchJson(url, { timeout: 18000 });
  const docs = data?.response?.docs || [];
  return docs
    .filter((d) => d.identifier && d.title)
    .map((d) => {
      const creator = Array.isArray(d.creator) ? d.creator[0] : d.creator;
      return {
        id: `archive-${d.identifier}`,
        rawId: d.identifier,
        name: String(d.title).slice(0, 120),
        artist: creator || 'Internet Archive',
        album: 'Internet Archive',
        genre: cleanTag || 'archive',
        source: 'archive',
        // Resolved dynamically to the best MP3/OGG inside this item when played
        streamUrl: `/api/discover/archive-stream/${encodeURIComponent(d.identifier)}`,
        thumbnail: `https://archive.org/services/img/${encodeURIComponent(d.identifier)}`,
        duration: 0,
        isPreview: false,
        isLive: false,
        badge: 'FULL',
      };
    });
}

// ----------------------------------------------------------------
// 4. RADIO BROWSER (Live radio streams worldwide, NO API key needed)
// ----------------------------------------------------------------
function mapRadioStation(st) {
  const rawStream = st.url_resolved || st.url || '';
  return {
    id: `radio-${st.stationuuid}`,
    rawId: st.stationuuid,
    name: (st.name || 'Live Radio').trim(),
    artist: [st.country, st.bitrate ? `${st.bitrate}kbps` : ''].filter(Boolean).join(' · ') || 'Live Radio',
    album: st.tags ? st.tags.split(',').slice(0, 2).join(', ') : 'Live Stream',
    genre: (st.tags || '').split(',')[0] || 'radio',
    source: 'radio',
    streamUrl: rawStream ? makeProxyUrl(rawStream) : '',
    directUrl: rawStream,
    thumbnail: st.favicon && st.favicon.startsWith('http') ? st.favicon : null,
    duration: 0,
    isPreview: false,
    isLive: true,
    badge: 'LIVE',
  };
}

async function fetchRadio(q, tag) {
  const cleanTag = normalizeTag(tag);
  const params = new URLSearchParams({
    limit: '28',
    hidebroken: 'true',
    order: 'clickcount',
    reverse: 'true',
  });
  if (q) {
    params.set('name', q);
  } else if (cleanTag) {
    params.set('tag', cleanTag);
  } else {
    params.set('tag', 'pop');
  }

  // Query all Radio Browser mirrors in parallel and take the fastest working one
  const attempts = RADIO_HOSTS.map(async (host) => {
    const data = await fetchJson(`${host}/json/stations/search?${params.toString()}`, {
      timeout: 12000,
    });
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error(`Empty response from ${host}`);
    }
    return data;
  });
  const data = await Promise.any(attempts);
  return data
    .filter((s) => (s.url_resolved || s.url) && /^https?:\/\//i.test(s.url_resolved || s.url))
    .slice(0, 28)
    .map(mapRadioStation);
}

// ----------------------------------------------------------------
// 5. iTUNES SEARCH API (30s mainstream previews, NO API key needed)
// ----------------------------------------------------------------
function mapItunesTrack(item) {
  const art = item.artworkUrl100
    ? item.artworkUrl100.replace('100x100bb', '400x400bb')
    : null;
  return {
    id: `itunes-${item.trackId}`,
    rawId: String(item.trackId),
    name: item.trackName || 'Untitled',
    artist: item.artistName || 'Unknown Artist',
    album: item.collectionName || '',
    genre: item.primaryGenreName || '',
    source: 'itunes',
    streamUrl: item.previewUrl || '',
    thumbnail: art,
    duration: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 30,
    isPreview: true,
    isLive: false,
    badge: '30s',
  };
}

async function fetchItunes(q, tag) {
  const cleanTag = normalizeTag(tag);
  const term = q || (cleanTag ? `${cleanTag} music` : 'top hits 2025');
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&limit=28`;
  const data = await fetchJson(url);
  return (data.results || [])
    .filter((i) => i.previewUrl)
    .map(mapItunesTrack);
}

// ----------------------------------------------------------------
// 6. DEEZER API (30s mainstream previews, NO API key needed)
// ----------------------------------------------------------------
function mapDeezerTrack(item) {
  return {
    id: `deezer-${item.id}`,
    rawId: String(item.id),
    name: item.title || 'Untitled',
    artist: item.artist?.name || 'Unknown Artist',
    album: item.album?.title || '',
    genre: '',
    source: 'deezer',
    streamUrl: item.preview ? makeProxyUrl(item.preview) : '',
    directUrl: item.preview || '',
    thumbnail: item.album?.cover_medium || item.album?.cover || null,
    duration: Number(item.duration) || 30,
    isPreview: true,
    isLive: false,
    badge: '30s',
  };
}

async function fetchDeezer(q, tag) {
  const cleanTag = normalizeTag(tag);
  let url;
  if (q) {
    url = `https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=28`;
  } else if (cleanTag) {
    url = `https://api.deezer.com/search?q=${encodeURIComponent(cleanTag)}&limit=28`;
  } else {
    url = 'https://api.deezer.com/chart/0/tracks?limit=28';
  }
  const data = await fetchJson(url, { timeout: 12000 });
  const mapped = (data.data || []).filter((t) => t.preview).map(mapDeezerTrack);
  if (mapped.length > 0) return { results: mapped, notice: '' };

  // Deezer returns empty data[] in regions where its catalog is unavailable (e.g. India)
  const fallback = await fetchItunes(q, tag);
  return {
    results: fallback,
    notice: 'Deezer catalog is unavailable in your region — showing iTunes 30s previews instead.',
  };
}

// ----------------------------------------------------------------
// ROUTES
// ----------------------------------------------------------------

// List available sources and configuration state
router.get('/sources', (req, res) => {
  res.json({
    sources: [
      { id: 'audius', name: 'Audius', badge: 'FULL', configured: true, desc: 'Free full-length indie, electronic & hip-hop (no key)' },
      { id: 'jamendo', name: 'Jamendo', badge: 'FULL', configured: Boolean(process.env.JAMENDO_CLIENT_ID), desc: 'Free Creative Commons full tracks' },
      { id: 'archive', name: 'Internet Archive', badge: 'FULL', configured: true, desc: 'Open live concerts, netlabels & classic audio' },
      { id: 'radio', name: 'Live Radio', badge: 'LIVE', configured: true, desc: 'Worldwide live radio stations (Radio Browser)' },
      { id: 'itunes', name: 'iTunes', badge: '30s', configured: true, desc: 'Mainstream song 30s previews (no key)' },
      { id: 'deezer', name: 'Deezer', badge: '30s', configured: true, desc: 'Mainstream charts 30s previews (no key)' },
    ],
  });
});

// Unified browse / search endpoint: GET /api/discover?source=audius&q=...&tag=trending
router.get('/', async (req, res) => {
  const source = (req.query.source || 'audius').toLowerCase();
  const q = (req.query.q || '').trim();
  const tag = (req.query.tag || 'trending').trim();
  const cacheKey = `${source}|${q.toLowerCase()}|${tag.toLowerCase()}`;

  const cached = getCached(cacheKey);
  if (cached) {
    return res.json(cached);
  }

  try {
    let results = [];
    let notice = '';
    if (source === 'audius') results = await fetchAudius(q, tag);
    else if (source === 'jamendo') results = await fetchJamendo(q, tag);
    else if (source === 'archive') results = await fetchArchive(q, tag);
    else if (source === 'radio') results = await fetchRadio(q, tag);
    else if (source === 'itunes') results = await fetchItunes(q, tag);
    else if (source === 'deezer') {
      const dz = await fetchDeezer(q, tag);
      results = dz.results;
      notice = dz.notice;
    } else {
      return res.status(400).json({ error: `Unknown music source: ${source}` });
    }
    const payload = { source, results, notice, status: 'success' };
    if (results.length > 0) setCached(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    res.status(err.status || 502).json({
      source,
      results: [],
      status: 'error',
      error: err.message || `Failed to load from ${source}.`,
    });
  }
});

// Resolve & stream an Internet Archive audio item (picks best playable MP3/OGG)
router.get('/archive-stream/:identifier', async (req, res) => {
  try {
    const id = req.params.identifier;
    if (!id || !/^[a-zA-Z0-9._-]+$/.test(id)) {
      return res.status(400).json({ error: 'Invalid archive identifier.' });
    }
    const meta = await fetchJson(`https://archive.org/metadata/${encodeURIComponent(id)}`, {
      timeout: 12000,
    });
    const files = Array.isArray(meta.files) ? meta.files : [];
    const audioFile =
      files.find((f) => /\.mp3$/i.test(f.name) && f.source === 'original') ||
      files.find((f) => /\.mp3$/i.test(f.name)) ||
      files.find((f) => /\.ogg$/i.test(f.name)) ||
      files.find((f) => /\.(m4a|flac|wav)$/i.test(f.name));

    if (!audioFile) {
      return res.status(404).json({ error: 'No playable audio file found in this Archive item.' });
    }
    const fileUrl = `https://archive.org/download/${encodeURIComponent(id)}/${audioFile.name
      .split('/')
      .map(encodeURIComponent)
      .join('/')}`;
    return res.redirect(302, makeProxyUrl(fileUrl));
  } catch (err) {
    res.status(502).json({ error: `Archive stream error: ${err.message}` });
  }
});

// CORS-safe audio streaming proxy with Range support so Web Audio 8D/Dolby/EQ always works
router.get('/proxy', async (req, res) => {
  const rawUrl = req.query.url;
  if (!rawUrl || typeof rawUrl !== 'string') {
    return res.status(400).json({ error: 'Missing url query parameter.' });
  }

  let safeUrl;
  try {
    safeUrl = await validateExternalUrl(rawUrl);
  } catch (err) {
    return res.status(err.status || 400).json({ error: err.message });
  }

  try {
    const headers = { 'User-Agent': USER_AGENT };
    if (req.headers.range) headers.Range = req.headers.range;

    const upstream = await fetch(safeUrl, { headers, redirect: 'follow' });
    if (!upstream.ok && upstream.status !== 206) {
      return res.status(upstream.status).json({ error: `Stream error: HTTP ${upstream.status}` });
    }

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
    const passthroughHeaders = ['content-type', 'content-length', 'content-range', 'accept-ranges'];
    for (const h of passthroughHeaders) {
      const val = upstream.headers.get(h);
      if (val) res.setHeader(h, val);
    }
    if (!upstream.headers.get('content-type')) {
      res.setHeader('Content-Type', 'audio/mpeg');
    }

    res.status(upstream.status);
    if (!upstream.body) return res.end();

    const nodeStream = Readable.fromWeb(upstream.body);
    nodeStream.on('error', () => {
      if (!res.headersSent) res.status(502).end();
      else res.end();
    });
    req.on('close', () => {
      nodeStream.destroy();
    });
    nodeStream.pipe(res);
  } catch (err) {
    if (!res.headersSent) {
      res.status(502).json({ error: `Audio proxy error: ${err.message}` });
    }
  }
});

module.exports = router;
