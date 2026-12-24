const crypto = require('crypto');
const express = require('express');

const router = express.Router();

const rooms = new Map(); // code -> room object
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const EMPTY_ROOM_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_MESSAGES = 80;
const MAX_QUEUE = 100;
const VALID_MEDIA_TYPES = ['audio', 'video-local', 'video-youtube'];
const VALID_LOOP_MODES = ['none', 'one', 'all'];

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

function hashPasscode(passcode) {
  const clean = String(passcode || '').trim();
  if (!clean) return '';
  return crypto.createHash('sha256').update(`aura-party:${clean}`).digest('hex');
}

function verifyPasscode(room, rawPasscode) {
  if (!room.passcodeHash) return true;
  const candidate = hashPasscode(rawPasscode);
  if (!candidate || candidate.length !== room.passcodeHash.length) return false;
  return crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(room.passcodeHash));
}

function isRoomHostOrAdmin(room, user) {
  if (!user) return false;
  return user._id.toString() === room.hostId || user.role === 'admin';
}

function isRoomMember(room, userId) {
  for (const m of room.members.values()) {
    if (m.userId === userId) return true;
  }
  return false;
}

function issueJoinTicket(room, userId) {
  if (!room.joinTickets) room.joinTickets = new Map();
  const ticket = crypto.randomBytes(16).toString('hex');
  room.joinTickets.set(ticket, { userId, expiresAt: Date.now() + 30 * 60 * 1000 });
  // Prune expired tickets
  const now = Date.now();
  for (const [k, v] of room.joinTickets.entries()) {
    if (v.expiresAt < now) room.joinTickets.delete(k);
  }
  return ticket;
}

function hasValidTicket(room, ticket, userId) {
  if (!ticket || !room.joinTickets) return false;
  const entry = room.joinTickets.get(String(ticket));
  if (!entry) return false;
  if (entry.expiresAt < Date.now()) {
    room.joinTickets.delete(String(ticket));
    return false;
  }
  return entry.userId === userId;
}

function canEnterRoom(room, user, { passcode, ticket } = {}) {
  if (!room.passcodeHash) return true;
  const userId = user?._id?.toString();
  if (isRoomHostOrAdmin(room, user)) return true;
  if (userId && isRoomMember(room, userId)) return true;
  if (userId && hasValidTicket(room, ticket, userId)) return true;
  if (passcode && verifyPasscode(room, passcode)) return true;
  return false;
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
        syncState: m.syncState || 'synced',
        driftMs: typeof m.driftMs === 'number' ? m.driftMs : null,
        rttMs: typeof m.rttMs === 'number' ? m.rttMs : null,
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
    isPrivate: Boolean(room.isPrivate),
    hasPasscode: Boolean(room.passcodeHash),
    mediaType: room.mediaType,
    media: room.media,
    queue: room.queue || [],
    queueIndex: typeof room.queueIndex === 'number' ? room.queueIndex : -1,
    loopMode: room.loopMode || 'none',
    isPlaying: room.isPlaying,
    position: Number(room.position) || 0,
    livePosition: computeLivePosition(room, now),
    playbackRate: Number(room.playbackRate) || 1,
    syncSeq: room.syncSeq || 0,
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
  if (isRoomHostOrAdmin(room, user)) return true;
  return Boolean(room.allowGuestControl);
}

function sanitizeMedia(mediaType, raw) {
  if (!raw || typeof raw !== 'object') return null;
  const streamUrl = raw.streamUrl ? String(raw.streamUrl).slice(0, 1000) : null;
  // Block ephemeral browser blob: URLs that other users cannot stream
  if (streamUrl && streamUrl.startsWith('blob:')) {
    return null;
  }
  return {
    id: String(raw.id || '').slice(0, 120),
    title: String(raw.title || raw.name || 'Untitled').slice(0, 180),
    artist: String(raw.artist || '').slice(0, 140),
    thumbnail: raw.thumbnail && !String(raw.thumbnail).startsWith('blob:')
      ? String(raw.thumbnail).slice(0, 500)
      : null,
    streamUrl,
    source: String(raw.source || mediaType || '').slice(0, 40),
    videoId: raw.videoId ? String(raw.videoId).slice(0, 32) : null,
    duration: Number(raw.duration) > 0 ? Number(raw.duration) : 0,
  };
}

function makeQueueEntry(mediaType, media, addedBy) {
  return {
    queueId: `q-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    mediaType,
    media,
    addedBy: String(addedBy || 'Listener').slice(0, 60),
    addedAt: Date.now(),
  };
}

function applyQueueIndex(room, index, now) {
  const entry = room.queue[index];
  if (!entry) return false;
  room.queueIndex = index;
  room.mediaType = entry.mediaType;
  room.media = entry.media;
  room.position = 0;
  room.isPlaying = true;
  room.playbackRate = 1;
  room.updatedAt = now;
  return true;
}

function bumpSeq(room) {
  room.syncSeq = (room.syncSeq || 0) + 1;
  return room.syncSeq;
}

// Fast NTP-style clock sync ping endpoint
router.get('/ping', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ serverTime: Date.now() });
});

// List active public rooms (plus any private room owned by / joined by requester)
router.get('/rooms', (req, res) => {
  const userId = req.user._id.toString();
  const list = Array.from(rooms.values())
    .filter((r) => !r.isPrivate || r.hostId === userId || req.user.role === 'admin' || isRoomMember(r, userId))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((r) => serializeRoom(r, false));
  res.json({ rooms: list, serverTime: Date.now() });
});

// Create a new listening/watch party room
router.post('/rooms', (req, res) => {
  const name =
    String(req.body?.name || '').trim().slice(0, 60) ||
    `${req.user.displayName || req.user.username}'s Room`;
  const allowGuestControl = req.body?.allowGuestControl !== false;
  const isPrivate = Boolean(req.body?.isPrivate);
  const passcodeHash = hashPasscode(req.body?.passcode);
  const code = generateCode();
  const now = Date.now();
  const hostId = req.user._id.toString();
  const hostName = req.user.displayName || req.user.username;

  const initialType = VALID_MEDIA_TYPES.includes(req.body?.mediaType)
    ? req.body.mediaType
    : 'none';
  const initialMedia =
    initialType === 'none' ? null : sanitizeMedia(initialType, req.body?.media);

  const initialQueue = initialMedia ? [makeQueueEntry(initialType, initialMedia, hostName)] : [];

  const room = {
    code,
    name,
    hostId,
    hostName,
    allowGuestControl,
    isPrivate,
    passcodeHash,
    joinTickets: new Map(),
    mediaType: initialMedia ? initialType : 'none',
    media: initialMedia,
    queue: initialQueue,
    queueIndex: initialMedia ? 0 : -1,
    loopMode: 'none',
    isPlaying: Boolean(initialMedia && req.body?.isPlaying),
    position: Math.max(0, Number(req.body?.position) || 0),
    playbackRate: 1,
    syncSeq: 1,
    updatedAt: now,
    members: new Map(),
    messages: [
      {
        id: `sys-${now}`,
        kind: 'system',
        displayName: 'Aura Room',
        text: `${hostName} created room ${code}${isPrivate ? ' (private)' : ''}`,
        ts: now,
      },
    ],
    createdAt: now,
    cleanupTimer: null,
  };

  rooms.set(code, room);
  scheduleCleanup(room);
  const joinTicket = issueJoinTicket(room, hostId);
  res.status(201).json({ room: serializeRoom(room, true), joinTicket });
});

// Validate room access (including optional passcode) & return a joinTicket for SSE
router.post('/rooms/:code/join', (req, res) => {
  const code = normalizeCode(req.params.code);
  const room = rooms.get(code);
  if (!room) {
    return res.status(404).json({ error: `Room "${code}" not found or has ended.` });
  }
  const passcode = req.body?.passcode || '';
  if (!canEnterRoom(room, req.user, { passcode })) {
    return res.status(403).json({
      error: passcode ? 'Incorrect room passcode.' : 'This room requires a passcode.',
      requiresPasscode: true,
    });
  }
  const joinTicket = issueJoinTicket(room, req.user._id.toString());
  return res.json({ room: serializeRoom(room, true), joinTicket });
});

// Get room snapshot
router.get('/rooms/:code', (req, res) => {
  const code = normalizeCode(req.params.code);
  const room = rooms.get(code);
  if (!room) {
    return res.status(404).json({ error: `Room "${code}" not found or has ended.` });
  }
  const passcode = req.headers['x-room-passcode'] || req.query.passcode || '';
  const ticket = req.headers['x-room-ticket'] || req.query.ticket || '';
  if (!canEnterRoom(room, req.user, { passcode, ticket })) {
    return res.status(403).json({
      error: 'This room requires a passcode.',
      requiresPasscode: true,
    });
  }
  const joinTicket = issueJoinTicket(room, req.user._id.toString());
  return res.json({ room: serializeRoom(room, true), joinTicket });
});

// Live SSE subscription for a room
router.get('/rooms/:code/events', (req, res) => {
  const code = normalizeCode(req.params.code);
  const room = rooms.get(code);
  if (!room) {
    return res.status(404).json({ error: `Room "${code}" not found or has ended.` });
  }
  const ticket = req.query.ticket || '';
  const passcode = req.query.passcode || '';
  if (!canEnterRoom(room, req.user, { passcode, ticket })) {
    return res.status(403).json({ error: 'Room passcode required.', requiresPasscode: true });
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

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
    syncState: 'synced',
    driftMs: null,
    rttMs: null,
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
      displayName: 'Aura Room',
      text: `${displayName} joined the room`,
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
        displayName: 'Aura Room',
        text: `${displayName} left`,
        ts: Date.now(),
      });
    }
    scheduleCleanup(room);
  });
});

// Lightweight listener sync telemetry (buffering / synced / RTT / drift)
router.post('/rooms/:code/status', (req, res) => {
  const code = normalizeCode(req.params.code);
  const room = rooms.get(code);
  if (!room) {
    return res.status(404).json({ error: `Room "${code}" not found.` });
  }
  const clientId = String(req.body?.clientId || '');
  const member = room.members.get(clientId);
  if (!member || member.userId !== req.user._id.toString()) {
    return res.json({ ok: false });
  }
  const syncState = ['synced', 'syncing', 'buffering', 'blocked'].includes(req.body?.syncState)
    ? req.body.syncState
    : 'synced';
  const driftMs = Number.isFinite(Number(req.body?.driftMs))
    ? Math.round(Number(req.body.driftMs))
    : null;
  const rttMs = Number.isFinite(Number(req.body?.rttMs))
    ? Math.max(0, Math.round(Number(req.body.rttMs)))
    : null;

  const changed =
    member.syncState !== syncState ||
    (rttMs !== null && Math.abs((member.rttMs ?? -999) - rttMs) > 25) ||
    (driftMs !== null && Math.abs((member.driftMs ?? -9999) - driftMs) > 120);

  member.syncState = syncState;
  member.driftMs = driftMs;
  member.rttMs = rttMs;

  if (changed) {
    const members = serializeMembers(room);
    broadcast(room, 'members', { members, memberCount: members.length });
  }
  return res.json({ ok: true });
});

// Synchronized playback / queue / media / room controls
router.post('/rooms/:code/control', (req, res) => {
  const code = normalizeCode(req.params.code);
  const room = rooms.get(code);
  if (!room) {
    return res.status(404).json({ error: `Room "${code}" not found.` });
  }

  const { action } = req.body || {};
  if (
    room.passcodeHash &&
    !canEnterRoom(room, req.user, {
      passcode: req.headers['x-room-passcode'] || req.body?.passcode || '',
      ticket: req.headers['x-room-ticket'] || req.body?.ticket || '',
    })
  ) {
    return res.status(403).json({ error: 'Room passcode required.', requiresPasscode: true });
  }
  const isHost = isRoomHostOrAdmin(room, req.user);
  const actorName = req.user.displayName || req.user.username;
  const now = Date.now();
  const senderClientId = req.body?.clientId || null;

  if (action === 'settings') {
    if (!isHost) {
      return res.status(403).json({ error: 'Only the host can change room settings.' });
    }
    if (typeof req.body.allowGuestControl === 'boolean') {
      room.allowGuestControl = req.body.allowGuestControl;
    }
    if (typeof req.body.isPrivate === 'boolean') {
      room.isPrivate = req.body.isPrivate;
    }
    if (typeof req.body.passcode === 'string') {
      room.passcodeHash = hashPasscode(req.body.passcode);
    }
    if (typeof req.body.name === 'string' && req.body.name.trim()) {
      room.name = req.body.name.trim().slice(0, 60);
    }
    room.updatedAt = now;
    bumpSeq(room);
    const snapshot = serializeRoom(room, false);
    broadcast(room, 'sync', { ...snapshot, action, actorName, senderClientId });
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
    bumpSeq(room);
    const members = serializeMembers(room);
    const snapshot = serializeRoom(room, false);
    broadcast(room, 'members', { members, memberCount: members.length });
    broadcast(room, 'sync', { ...snapshot, action, actorName, senderClientId });
    pushMessage(room, {
      id: `host-${now}`,
      kind: 'system',
      displayName: 'Aura Room',
      text: `${target.displayName} is now the host`,
      ts: now,
    });
    return res.json({ room: snapshot });
  }

  if (!userCanControl(room, req.user)) {
    return res.status(403).json({ error: 'Host has locked playback controls to host-only.' });
  }

  switch (action) {
    case 'set_media': {
      const mediaType = VALID_MEDIA_TYPES.includes(req.body.mediaType)
        ? req.body.mediaType
        : 'audio';
      const media = sanitizeMedia(mediaType, req.body.media);
      if (!media) {
        return res.status(400).json({
          error: 'This track cannot be shared (upload local-only files to Atlas or Server Disk first).',
        });
      }
      const existingIdx = room.queue.findIndex((q) => q.media.id && q.media.id === media.id);
      if (existingIdx > -1) {
        room.queueIndex = existingIdx;
        room.queue[existingIdx].media = media;
        room.queue[existingIdx].mediaType = mediaType;
      } else {
        const entry = makeQueueEntry(mediaType, media, actorName);
        if (room.queue.length >= MAX_QUEUE) room.queue.shift();
        room.queue.push(entry);
        room.queueIndex = room.queue.length - 1;
      }
      room.mediaType = mediaType;
      room.media = media;
      room.position = Math.max(0, Number(req.body.position) || 0);
      room.isPlaying = req.body.isPlaying !== false;
      room.playbackRate = 1;
      room.updatedAt = now;
      pushMessage(room, {
        id: `media-${now}-${Math.random().toString(36).slice(2, 5)}`,
        kind: 'system',
        displayName: 'Aura Room',
        text: `${actorName} started ${mediaType === 'audio' ? 'playing' : 'streaming'} "${media.title}"`,
        ts: now,
      });
      break;
    }

    case 'queue_add': {
      const mediaType = VALID_MEDIA_TYPES.includes(req.body.mediaType)
        ? req.body.mediaType
        : 'audio';
      const media = sanitizeMedia(mediaType, req.body.media);
      if (!media) {
        return res.status(400).json({
          error: 'This track cannot be queued (upload local-only files first).',
        });
      }
      if (room.queue.length >= MAX_QUEUE) {
        return res.status(400).json({ error: `Queue is full (max ${MAX_QUEUE} items).` });
      }
      const entry = makeQueueEntry(mediaType, media, actorName);
      if (req.body.playNext && room.queueIndex > -1) {
        room.queue.splice(room.queueIndex + 1, 0, entry);
      } else {
        room.queue.push(entry);
      }
      // If nothing is loaded in room yet, start playing it immediately!
      if (room.mediaType === 'none' || !room.media) {
        applyQueueIndex(room, room.queue.length - 1, now);
      } else {
        room.updatedAt = now;
      }
      pushMessage(room, {
        id: `qadd-${now}-${Math.random().toString(36).slice(2, 5)}`,
        kind: 'system',
        displayName: 'Aura Room',
        text: `${actorName} queued "${media.title}"`,
        ts: now,
      });
      break;
    }

    case 'queue_remove': {
      const queueId = String(req.body.queueId || '');
      const idx = room.queue.findIndex((q) => q.queueId === queueId);
      if (idx === -1) {
        return res.status(404).json({ error: 'Queue item not found.' });
      }
      room.queue.splice(idx, 1);
      if (room.queue.length === 0) {
        room.queueIndex = -1;
        room.mediaType = 'none';
        room.media = null;
        room.isPlaying = false;
        room.position = 0;
      } else if (idx < room.queueIndex) {
        room.queueIndex -= 1;
      } else if (idx === room.queueIndex) {
        const nextIdx = Math.min(room.queueIndex, room.queue.length - 1);
        applyQueueIndex(room, nextIdx, now);
      }
      room.updatedAt = now;
      break;
    }

    case 'queue_play': {
      const queueId = req.body.queueId ? String(req.body.queueId) : null;
      const idx = queueId
        ? room.queue.findIndex((q) => q.queueId === queueId)
        : Number(req.body.index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= room.queue.length) {
        return res.status(404).json({ error: 'Queue item not found.' });
      }
      applyQueueIndex(room, idx, now);
      break;
    }

    case 'queue_move': {
      const from = Number(req.body.fromIndex);
      const to = Number(req.body.toIndex);
      if (
        !Number.isInteger(from) ||
        !Number.isInteger(to) ||
        from < 0 ||
        to < 0 ||
        from >= room.queue.length ||
        to >= room.queue.length ||
        from === to
      ) {
        return res.status(400).json({ error: 'Invalid queue indices.' });
      }
      const activeQueueId = room.queue[room.queueIndex]?.queueId;
      const [moved] = room.queue.splice(from, 1);
      room.queue.splice(to, 0, moved);
      if (activeQueueId) {
        room.queueIndex = room.queue.findIndex((q) => q.queueId === activeQueueId);
      }
      room.updatedAt = now;
      break;
    }

    case 'queue_clear': {
      if (room.queueIndex > -1 && room.queue[room.queueIndex]) {
        room.queue = [room.queue[room.queueIndex]];
        room.queueIndex = 0;
      } else {
        room.queue = [];
        room.queueIndex = -1;
      }
      room.updatedAt = now;
      break;
    }

    case 'next': {
      // Prevent duplicate auto-advance when multiple clients emit ended at once
      if (req.body.expectedMediaId && room.media?.id !== req.body.expectedMediaId) {
        return res.json({ room: serializeRoom(room, false), skipped: true });
      }
      if (req.body.fromEnded && room.loopMode === 'one' && room.media) {
        room.position = 0;
        room.isPlaying = true;
        room.updatedAt = now;
        break;
      }
      if (room.queue.length === 0) {
        room.isPlaying = false;
        room.position = 0;
        room.updatedAt = now;
        break;
      }
      const nextIdx = room.queueIndex + 1;
      if (nextIdx < room.queue.length) {
        applyQueueIndex(room, nextIdx, now);
      } else if (room.loopMode === 'all') {
        applyQueueIndex(room, 0, now);
      } else {
        room.isPlaying = false;
        room.position = Number(room.media?.duration) || computeLivePosition(room, now);
        room.updatedAt = now;
      }
      break;
    }

    case 'prev': {
      const livePos = computeLivePosition(room, now);
      if (livePos > 4 || room.queueIndex <= 0) {
        room.position = 0;
        room.updatedAt = now;
        break;
      }
      applyQueueIndex(room, room.queueIndex - 1, now);
      break;
    }

    case 'loop': {
      const mode = VALID_LOOP_MODES.includes(req.body.loopMode) ? req.body.loopMode : 'none';
      room.loopMode = mode;
      room.updatedAt = now;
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

  bumpSeq(room);
  const snapshot = serializeRoom(room, false);
  broadcast(room, 'sync', {
    ...snapshot,
    action,
    actorName,
    senderClientId,
    fromNative: Boolean(req.body?.fromNative),
  });
  return res.json({ room: snapshot });
});

// Live chat & quick emoji reactions
router.post('/rooms/:code/chat', (req, res) => {
  const code = normalizeCode(req.params.code);
  const room = rooms.get(code);
  if (!room) {
    return res.status(404).json({ error: `Room "${code}" not found.` });
  }
  if (
    room.passcodeHash &&
    !canEnterRoom(room, req.user, {
      passcode: req.headers['x-room-passcode'] || req.body?.passcode || '',
      ticket: req.headers['x-room-ticket'] || req.body?.ticket || '',
    })
  ) {
    return res.status(403).json({ error: 'Room passcode required.', requiresPasscode: true });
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
  if (!isRoomHostOrAdmin(room, req.user)) {
    return res.status(403).json({ error: 'Only the host can close this room.' });
  }
  broadcast(room, 'closed', { code, by: req.user.displayName || req.user.username });
  if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
  rooms.delete(code);
  return res.json({ closed: true, code });
});

module.exports = router;
