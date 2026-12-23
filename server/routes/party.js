const crypto = require('crypto');
const express = require('express');

const router = express.Router();

const rooms = new Map(); // code -> room object
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const EMPTY_ROOM_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_MESSAGES = 60;

function generateCode() {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    let code = '';
    for (let i = 0; i < 6; i += 1) {
      code += CODE_CHARS[crypto.randomInt(0, CODE_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return `A${Date.now().toString(36).slice(-5).toUpperCase()}`;
}

function normalizeCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 10);
}

function computeLivePosition(room, now = Date.now()) {
  const base = Number(room.position) || 0;
  if (!room.isPlaying || room.mediaType === 'none') return Math.max(0, base);
  const elapsedSec = Math.max(0, (now - room.updatedAt) / 1000);
  const rate = Number(room.playbackRate) || 1;
  const live = base + elapsedSec * rate;
  const dur = Number(room.media?.duration) || 0;
  if (dur > 0 && live > dur) return dur;
  return live;
}

function serializeMembers(room) {
  const seen = new Map();
  for (const m of room.members.values()) {
    const key = m.userId;
    if (!seen.has(key)) {
      seen.set(key, {
        userId: m.userId,
        username: m.username,
        displayName: m.displayName,
        avatar: m.avatar || '',
        isHost: m.userId === room.hostId,
        joinedAt: m.joinedAt,
      });
    }
  }
  return Array.from(seen.values());
}

function serializeRoom(room, includeMessages = false) {
  const now = Date.now();
  const members = serializeMembers(room);
  const data = {
    code: room.code,
    name: room.name,
    hostId: room.hostId,
    hostName: room.hostName,
    allowGuestControl: room.allowGuestControl,
    mediaType: room.mediaType,
    media: room.media,
    isPlaying: room.isPlaying,
    position: Number(room.position) || 0,
    livePosition: computeLivePosition(room, now),
    playbackRate: Number(room.playbackRate) || 1,
    updatedAt: room.updatedAt,
    serverTime: now,
    memberCount: members.length,
    members,
    createdAt: room.createdAt,
  };
  if (includeMessages) {
    data.messages = room.messages;
  }
  return data;
}

function sendEvent(res, eventName, payload) {
  try {
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    return true;
  } catch {
    return false;
  }
}

function broadcast(room, eventName, payload) {
  for (const [clientId, member] of room.members.entries()) {
    const ok = sendEvent(member.res, eventName, payload);
    if (!ok) {
      room.members.delete(clientId);
    }
  }
}

function pushMessage(room, msg) {
  room.messages.push(msg);
  if (room.messages.length > MAX_MESSAGES) {
    room.messages.splice(0, room.messages.length - MAX_MESSAGES);
  }
  broadcast(room, 'chat', msg);
}

function scheduleCleanup(room) {
  if (room.cleanupTimer) {
    clearTimeout(room.cleanupTimer);
    room.cleanupTimer = null;
  }
  if (room.members.size === 0) {
    room.cleanupTimer = setTimeout(() => {
      const current = rooms.get(room.code);
      if (current && current.members.size === 0) {
        rooms.delete(room.code);
      }
    }, EMPTY_ROOM_TTL_MS);
  }
}

function userCanControl(room, user) {
  if (!user) return false;
  if (user._id.toString() === room.hostId) return true;
  if (user.role === 'admin') return true;
  return Boolean(room.allowGuestControl);
}

function sanitizeMedia(mediaType, raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    id: String(raw.id || '').slice(0, 120),
    title: String(raw.title || raw.name || 'Untitled').slice(0, 180),
    artist: String(raw.artist || '').slice(0, 140),
    thumbnail: raw.thumbnail ? String(raw.thumbnail).slice(0, 500) : null,
    streamUrl: raw.streamUrl ? String(raw.streamUrl).slice(0, 1000) : null,
    source: String(raw.source || mediaType || '').slice(0, 40),
    videoId: raw.videoId ? String(raw.videoId).slice(0, 32) : null,
    duration: Number(raw.duration) > 0 ? Number(raw.duration) : 0,
  };
}

// List active public rooms
router.get('/rooms', (req, res) => {
  const list = Array.from(rooms.values())
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((r) => serializeRoom(r, false));
  res.json({ rooms: list, serverTime: Date.now() });
});

// Create a new listening/watch party room
router.post('/rooms', (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 60) || `${req.user.displayName || req.user.username}'s Party`;
  const allowGuestControl = req.body?.allowGuestControl !== false;
  const code = generateCode();
  const now = Date.now();
  const hostId = req.user._id.toString();
  const hostName = req.user.displayName || req.user.username;

  const initialType = ['audio', 'video-local', 'video-youtube'].includes(req.body?.mediaType)
    ? req.body.mediaType
    : 'none';
  const initialMedia = initialType === 'none' ? null : sanitizeMedia(initialType, req.body?.media);

  const room = {
    code,
    name,
    hostId,
    hostName,
    allowGuestControl,
    mediaType: initialMedia ? initialType : 'none',
    media: initialMedia,
    isPlaying: Boolean(initialMedia && req.body?.isPlaying),
    position: Math.max(0, Number(req.body?.position) || 0),
    playbackRate: 1,
    updatedAt: now,
    members: new Map(),
    messages: [
      {
        id: `sys-${now}`,
        kind: 'system',
        displayName: 'Aura Party',
        text: `${hostName} created room ${code}`,
        ts: now,
      },
    ],
    createdAt: now,
    cleanupTimer: null,
  };

  rooms.set(code, room);
  scheduleCleanup(room);
  res.status(201).json({ room: serializeRoom(room, true) });
});

// Get room snapshot
router.get('/rooms/:code', (req, res) => {
  const code = normalizeCode(req.params.code);
  const room = rooms.get(code);
  if (!room) {
    return res.status(404).json({ error: `Room "${code}" not found or has ended.` });
  }
  return res.json({ room: serializeRoom(room, true) });
});

// Live SSE subscription for a room
router.get('/rooms/:code/events', (req, res) => {
  const code = normalizeCode(req.params.code);
  const room = rooms.get(code);
  if (!room) {
    return res.status(404).json({ error: `Room "${code}" not found or has ended.` });
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  const userId = req.user._id.toString();
  const displayName = req.user.displayName || req.user.username;
  const clientId = String(req.query.clientId || crypto.randomUUID()).slice(0, 64);

  if (room.cleanupTimer) {
    clearTimeout(room.cleanupTimer);
    room.cleanupTimer = null;
  }

  const alreadyHere = Array.from(room.members.values()).some((m) => m.userId === userId);
  room.members.set(clientId, {
    clientId,
    userId,
    username: req.user.username,
    displayName,
    avatar: req.user.avatar || '',
    joinedAt: Date.now(),
    res,
  });

  // Send immediate full snapshot to connecting client
  sendEvent(res, 'snapshot', serializeRoom(room, true));

  // Notify room of updated member list
  const members = serializeMembers(room);
  broadcast(room, 'members', { members, memberCount: members.length });

  if (!alreadyHere) {
    pushMessage(room, {
      id: `join-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: 'system',
      displayName: 'Aura Party',
      text: `${displayName} joined the party`,
      ts: Date.now(),
    });
  }

  const heartbeat = setInterval(() => {
    try {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    } catch {
      clearInterval(heartbeat);
      room.members.delete(clientId);
      scheduleCleanup(room);
    }
  }, 15000);

  req.on('close', () => {
    clearInterval(heartbeat);
    room.members.delete(clientId);
    const remaining = serializeMembers(room);
    broadcast(room, 'members', { members: remaining, memberCount: remaining.length });
    const stillHere = remaining.some((m) => m.userId === userId);
    if (!stillHere && room.members.size > 0) {
      pushMessage(room, {
        id: `leave-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: 'system',
        displayName: 'Aura Party',
        text: `${displayName} left`,
        ts: Date.now(),
      });
    }
    scheduleCleanup(room);
  });
});

// Synchronized playback / media / room controls
router.post('/rooms/:code/control', (req, res) => {
  const code = normalizeCode(req.params.code);
  const room = rooms.get(code);
  if (!room) {
    return res.status(404).json({ error: `Room "${code}" not found.` });
  }

  const { action } = req.body || {};
  const isHost = req.user._id.toString() === room.hostId || req.user.role === 'admin';
  const actorName = req.user.displayName || req.user.username;
  const now = Date.now();

  if (action === 'settings') {
    if (!isHost) {
      return res.status(403).json({ error: 'Only the host can change room permissions.' });
    }
    if (typeof req.body.allowGuestControl === 'boolean') {
      room.allowGuestControl = req.body.allowGuestControl;
    }
    if (typeof req.body.name === 'string' && req.body.name.trim()) {
      room.name = req.body.name.trim().slice(0, 60);
    }
    room.updatedAt = now;
    const snapshot = serializeRoom(room, false);
    broadcast(room, 'sync', { ...snapshot, action, actorName });
    return res.json({ room: snapshot });
  }

  if (action === 'transfer_host') {
    if (!isHost) {
      return res.status(403).json({ error: 'Only the host can transfer hosting.' });
    }
    const targetId = String(req.body.targetUserId || '');
    const target = serializeMembers(room).find((m) => m.userId === targetId);
    if (!target) {
      return res.status(404).json({ error: 'Selected member is no longer in the room.' });
    }
    room.hostId = target.userId;
    room.hostName = target.displayName;
    room.updatedAt = now;
    const members = serializeMembers(room);
    broadcast(room, 'members', { members, memberCount: members.length });
    broadcast(room, 'sync', { ...serializeRoom(room, false), action, actorName });
    pushMessage(room, {
      id: `host-${now}`,
      kind: 'system',
      displayName: 'Aura Party',
      text: `${target.displayName} is now the host`,
      ts: now,
    });
    return res.json({ room: serializeRoom(room, false) });
  }

  if (!userCanControl(room, req.user)) {
    return res.status(403).json({ error: 'Host has locked playback controls to host-only.' });
  }

  switch (action) {
    case 'set_media': {
      const mediaType = ['audio', 'video-local', 'video-youtube'].includes(req.body.mediaType)
        ? req.body.mediaType
        : 'audio';
      const media = sanitizeMedia(mediaType, req.body.media);
      if (!media) {
        return res.status(400).json({ error: 'Missing media payload.' });
      }
      room.mediaType = mediaType;
      room.media = media;
      room.position = Math.max(0, Number(req.body.position) || 0);
      room.isPlaying = req.body.isPlaying !== false;
      room.playbackRate = 1;
      room.updatedAt = now;
      pushMessage(room, {
        id: `media-${now}`,
        kind: 'system',
        displayName: 'Aura Party',
        text: `${actorName} started ${mediaType === 'audio' ? 'playing' : 'streaming'} "${media.title}"`,
        ts: now,
      });
      break;
    }

    case 'play': {
      room.position =
        req.body.position !== undefined
          ? Math.max(0, Number(req.body.position) || 0)
          : computeLivePosition(room, now);
      room.isPlaying = true;
      room.updatedAt = now;
      break;
    }

    case 'pause': {
      room.position =
        req.body.position !== undefined
          ? Math.max(0, Number(req.body.position) || 0)
          : computeLivePosition(room, now);
      room.isPlaying = false;
      room.updatedAt = now;
      break;
    }

    case 'seek': {
      room.position = Math.max(0, Number(req.body.position) || 0);
      room.updatedAt = now;
      break;
    }

    case 'rate': {
      const rate = Math.min(2, Math.max(0.5, Number(req.body.playbackRate) || 1));
      room.position = computeLivePosition(room, now);
      room.playbackRate = rate;
      room.updatedAt = now;
      break;
    }

    default:
      return res.status(400).json({ error: `Unknown control action "${action}".` });
  }

  const snapshot = serializeRoom(room, false);
  broadcast(room, 'sync', { ...snapshot, action, actorName, senderClientId: req.body.clientId || null });
  return res.json({ room: snapshot });
});

// Live chat & quick emoji reactions
router.post('/rooms/:code/chat', (req, res) => {
  const code = normalizeCode(req.params.code);
  const room = rooms.get(code);
  if (!room) {
    return res.status(404).json({ error: `Room "${code}" not found.` });
  }

  const kind = req.body?.kind === 'reaction' ? 'reaction' : 'chat';
  const text = String(req.body?.text || '').trim().slice(0, kind === 'reaction' ? 8 : 300);
  if (!text) {
    return res.status(400).json({ error: 'Message cannot be empty.' });
  }

  const msg = {
    id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    kind,
    userId: req.user._id.toString(),
    displayName: req.user.displayName || req.user.username,
    avatar: req.user.avatar || '',
    text,
    ts: Date.now(),
  };

  pushMessage(room, msg);
  return res.status(201).json({ message: msg });
});

// Close room (host or admin only)
router.delete('/rooms/:code', (req, res) => {
  const code = normalizeCode(req.params.code);
  const room = rooms.get(code);
  if (!room) {
    return res.status(404).json({ error: `Room "${code}" not found.` });
  }
  const isHost = req.user._id.toString() === room.hostId || req.user.role === 'admin';
  if (!isHost) {
    return res.status(403).json({ error: 'Only the host can close this room.' });
  }
  broadcast(room, 'closed', { code, by: req.user.displayName || req.user.username });
  if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
  rooms.delete(code);
  return res.json({ closed: true, code });
});

module.exports = router;
