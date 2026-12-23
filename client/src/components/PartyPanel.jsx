import React, { useCallback, useEffect, useRef, useState } from 'react';
import { apiUrl, auraApi, getAuthToken } from '../api/auraApi';
import { formatTime, useAura } from '../context/AuraContext';

const REACTIONS = ['🔥', '❤️', '🎵', '👏', '😂', '✨'];

function extractYtId(input) {
  const str = String(input || '').trim();
  if (!str) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(str)) return str;
  try {
    const u = new URL(str);
    if (u.hostname === 'youtu.be') return u.pathname.slice(1).slice(0, 11);
    if (u.hostname.includes('youtube.com')) {
      const v = u.searchParams.get('v');
      if (v) return v.slice(0, 11);
      const m = /\/(?:embed|shorts|v)\/([a-zA-Z0-9_-]{11})/.exec(u.pathname);
      if (m) return m[1];
    }
  } catch {
    // fallback regex
  }
  const m = /(?:v=|youtu\.be\/|embed\/|shorts\/)([a-zA-Z0-9_-]{11})/.exec(str);
  return m ? m[1] : null;
}

function makeClientId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `cli-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export default function PartyPanel({ compact = false }) {
  const {
    authUser,
    library,
    queue,
    currentIndex,
    currentTrackMetadata,
    currentTime: auraCurrentTime,
    audioRef,
    dbConnected,
    partyInviteCode,
    setPartyInviteCode,
    showToast,
  } = useAura();

  // Lobby state
  const [rooms, setRooms] = useState([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [roomNameInput, setRoomNameInput] = useState('');
  const [allowGuestControl, setAllowGuestControl] = useState(true);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  // Active room state
  const [room, setRoom] = useState(null);
  const [connected, setConnected] = useState(false);
  const [messages, setMessages] = useState([]);
  const [chatText, setChatText] = useState('');
  const [floatingReactions, setFloatingReactions] = useState([]);
  const [pickerTab, setPickerTab] = useState('songs'); // 'songs' | 'videos' | 'youtube'
  const [songQuery, setSongQuery] = useState('');
  const [localVideos, setLocalVideos] = useState([]);
  const [ytInput, setYtInput] = useState('');
  const [ytSearchResults, setYtSearchResults] = useState([]);
  const [ytSearching, setYtSearching] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  // Synced playback state
  const [mediaTime, setMediaTime] = useState(0);
  const [mediaDur, setMediaDur] = useState(0);
  const [localVolume, setLocalVolume] = useState(0.9);
  const [seeking, setSeeking] = useState(false);

  const clientIdRef = useRef(makeClientId());
  const eventSourceRef = useRef(null);
  const clockOffsetRef = useRef(0); // serverTime - clientNow
  const roomRef = useRef(null);
  const remoteGuardRef = useRef(false);
  const partyAudioRef = useRef(null);
  const partyVideoRef = useRef(null);
  const ytContainerRef = useRef(null);
  const ytPlayerObjRef = useRef(null);
  const ytReadyRef = useRef(false);
  const ytVideoIdRef = useRef(null);
  const chatEndRef = useRef(null);

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  const currentAuraTrack = currentIndex > -1 ? queue[currentIndex] : null;
  const myUserId = authUser?.id || authUser?._id || '';
  const isHost = Boolean(room && (room.hostId === myUserId || authUser?.role === 'admin'));
  const canControl = Boolean(room && (isHost || room.allowGuestControl));

  const getSyncedTarget = useCallback((r) => {
    if (!r || r.mediaType === 'none') return 0;
    const serverNow = Date.now() + clockOffsetRef.current;
    const base = Number(r.position) || 0;
    if (!r.isPlaying) return Math.max(0, base);
    const elapsed = Math.max(0, (serverNow - (r.updatedAt || serverNow)) / 1000);
    const target = base + elapsed * (Number(r.playbackRate) || 1);
    const dur = Number(r.media?.duration) || 0;
    return dur > 0 ? Math.min(dur, target) : target;
  }, []);

  const pauseGlobalAura = useCallback(() => {
    try {
      if (audioRef?.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
    } catch {
      // ignore
    }
  }, [audioRef]);

  const spawnReaction = useCallback((emoji, sender) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const left = 12 + Math.random() * 76;
    setFloatingReactions((prev) => [...prev.slice(-14), { id, emoji, sender, left }]);
    setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((r) => r.id !== id));
    }, 2600);
  }, []);

  const applySyncToMedia = useCallback(
    (r, forceSeek = false) => {
      if (!r || r.mediaType === 'none' || !r.media) return;
      const target = getSyncedTarget(r);
      remoteGuardRef.current = true;
      setTimeout(() => {
        remoteGuardRef.current = false;
      }, 650);

      if (r.mediaType === 'audio' && partyAudioRef.current) {
        const el = partyAudioRef.current;
        el.volume = localVolume;
        const rate = Number(r.playbackRate) || 1;
        if (Math.abs(el.playbackRate - rate) > 0.05) el.playbackRate = rate;
        if (forceSeek || Math.abs((el.currentTime || 0) - target) > 2.2) {
          try {
            if (isFinite(target)) el.currentTime = target;
          } catch {
            // metadata not ready yet
          }
        }
        if (r.isPlaying) {
          pauseGlobalAura();
          el.play()
            .then(() => setAutoplayBlocked(false))
            .catch(() => setAutoplayBlocked(true));
        } else {
          el.pause();
          setAutoplayBlocked(false);
        }
        setMediaTime(target);
      } else if (r.mediaType === 'video-local' && partyVideoRef.current) {
        const el = partyVideoRef.current;
        el.volume = localVolume;
        const rate = Number(r.playbackRate) || 1;
        if (Math.abs(el.playbackRate - rate) > 0.05) el.playbackRate = rate;
        if (forceSeek || Math.abs((el.currentTime || 0) - target) > 2.2) {
          try {
            if (isFinite(target)) el.currentTime = target;
          } catch {
            // ignore
          }
        }
        if (r.isPlaying) {
          pauseGlobalAura();
          el.play()
            .then(() => setAutoplayBlocked(false))
            .catch(() => setAutoplayBlocked(true));
        } else {
          el.pause();
          setAutoplayBlocked(false);
        }
        setMediaTime(target);
      } else if (r.mediaType === 'video-youtube' && ytPlayerObjRef.current && ytReadyRef.current) {
        const p = ytPlayerObjRef.current;
        try {
          p.setVolume(Math.round(localVolume * 100));
          const cur = Number(p.getCurrentTime?.() || 0);
          if (forceSeek || Math.abs(cur - target) > 2.6) {
            p.seekTo?.(target, true);
          }
          if (r.isPlaying) {
            pauseGlobalAura();
            p.playVideo?.();
          } else {
            p.pauseVideo?.();
          }
          setAutoplayBlocked(false);
        } catch {
          // ignore YT state errors
        }
      }
    },
    [getSyncedTarget, localVolume, pauseGlobalAura]
  );

  // Refresh lobby rooms
  const loadRooms = useCallback(async () => {
    if (!dbConnected) return;
    setLoadingRooms(true);
    try {
      const data = await auraApi.getPartyRooms();
      setRooms(data.rooms || []);
    } catch {
      setRooms([]);
    } finally {
      setLoadingRooms(false);
    }
  }, [dbConnected]);

  useEffect(() => {
    if (!room) {
      loadRooms();
      const id = setInterval(loadRooms, 12000);
      return () => clearInterval(id);
    }
    return undefined;
  }, [room, loadRooms]);

  // Load local videos when entering room or opening videos tab
  useEffect(() => {
    if (!room || !dbConnected) return;
    auraApi
      .getVideos()
      .then((d) => setLocalVideos(d.videos || []))
      .catch(() => {});
  }, [room?.code, dbConnected]);

  // Disconnect helper
  const disconnectRoom = useCallback(
    (clearUrl = true) => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      if (ytPlayerObjRef.current) {
        try {
          ytPlayerObjRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerObjRef.current = null;
        ytReadyRef.current = false;
        ytVideoIdRef.current = null;
      }
      setRoom(null);
      setConnected(false);
      setMessages([]);
      setAutoplayBlocked(false);
      setMediaTime(0);
      setMediaDur(0);
      if (clearUrl && typeof window !== 'undefined') {
        const u = new URL(window.location.href);
        if (u.searchParams.has('party')) {
          u.searchParams.delete('party');
          window.history.replaceState({}, '', u.pathname + u.search + u.hash);
        }
      }
    },
    []
  );

  useEffect(() => () => disconnectRoom(false), [disconnectRoom]);

  // Connect to room SSE
  const joinRoomByCode = useCallback(
    async (rawCode) => {
      const code = String(rawCode || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '');
      if (!code) {
        showToast('Enter a room code to join.', 'error');
        return;
      }
      setBusyAction(true);
      try {
        const { room: initial } = await auraApi.getPartyRoom(code);
        if (initial.serverTime) {
          clockOffsetRef.current = initial.serverTime - Date.now();
        }
        disconnectRoom(false);
        setRoom(initial);
        setMessages(initial.messages || []);
        setJoinCodeInput('');

        if (typeof window !== 'undefined') {
          const u = new URL(window.location.href);
          u.searchParams.set('party', initial.code);
          window.history.replaceState({}, '', u.pathname + u.search + u.hash);
        }

        const token = getAuthToken();
        const url = apiUrl(
          `/api/party/rooms/${encodeURIComponent(initial.code)}/events?token=${encodeURIComponent(
            token
          )}&clientId=${encodeURIComponent(clientIdRef.current)}`
        );
        const source = new EventSource(url);
        eventSourceRef.current = source;

        source.addEventListener('snapshot', (evt) => {
          try {
            const snap = JSON.parse(evt.data);
            if (snap.serverTime) clockOffsetRef.current = snap.serverTime - Date.now();
            setRoom(snap);
            if (Array.isArray(snap.messages)) setMessages(snap.messages);
            setConnected(true);
            setTimeout(() => applySyncToMedia(snap, true), 180);
          } catch {
            // ignore malformed
          }
        });

        source.addEventListener('members', (evt) => {
          try {
            const data = JSON.parse(evt.data);
            setRoom((prev) =>
              prev ? { ...prev, members: data.members || [], memberCount: data.memberCount || 0 } : prev
            );
          } catch {
            // ignore
          }
        });

        source.addEventListener('sync', (evt) => {
          try {
            const snap = JSON.parse(evt.data);
            if (snap.serverTime) clockOffsetRef.current = snap.serverTime - Date.now();
            setRoom((prev) => ({ ...(prev || {}), ...snap }));
            const isOwnSeek =
              snap.senderClientId === clientIdRef.current &&
              (snap.action === 'play' || snap.action === 'pause' || snap.action === 'seek');
            if (!isOwnSeek) {
              setTimeout(() => applySyncToMedia(snap, snap.action === 'seek' || snap.action === 'set_media'), 80);
            }
          } catch {
            // ignore
          }
        });

        source.addEventListener('chat', (evt) => {
          try {
            const msg = JSON.parse(evt.data);
            if (msg.kind === 'reaction') {
              spawnReaction(msg.text, msg.displayName);
            } else {
              setMessages((prev) => [...prev.slice(-60), msg]);
            }
          } catch {
            // ignore
          }
        });

        source.addEventListener('closed', (evt) => {
          try {
            const data = JSON.parse(evt.data);
            showToast(`Room closed by ${data.by || 'host'}.`, 'info');
          } catch {
            showToast('Room was closed.', 'info');
          }
          disconnectRoom(true);
        });

        source.onerror = () => {
          setConnected(false);
        };
      } catch (err) {
        showToast(err.message || 'Could not join room.', 'error');
      } finally {
        setBusyAction(false);
      }
    },
    [applySyncToMedia, disconnectRoom, showToast, spawnReaction]
  );

  // Auto-join from invite URL (?party=CODE)
  useEffect(() => {
    if (partyInviteCode && dbConnected && !room) {
      const code = partyInviteCode;
      setPartyInviteCode('');
      joinRoomByCode(code);
    }
  }, [partyInviteCode, dbConnected, room, setPartyInviteCode, joinRoomByCode]);

  // Create new room
  const handleCreateRoom = async (shareCurrentSong = false) => {
    setBusyAction(true);
    try {
      const payload = {
        name: roomNameInput.trim() || `${authUser?.displayName || authUser?.username || 'Aura'}'s Party`,
        allowGuestControl,
      };
      if (shareCurrentSong && currentAuraTrack) {
        payload.mediaType = 'audio';
        payload.media = {
          id: currentAuraTrack.id,
          title: currentTrackMetadata.title || currentAuraTrack.name.replace(/\.[^/.]+$/, ''),
          artist: currentTrackMetadata.artist || currentAuraTrack.artist || 'Unknown Artist',
          thumbnail: currentTrackMetadata.picture || currentAuraTrack.thumbnail || null,
          streamUrl: currentAuraTrack.streamUrl || apiUrl(`/api/tracks/${encodeURIComponent(currentAuraTrack.id)}/stream`),
          source: currentAuraTrack.source || 'local',
          duration: Number(currentAuraTrack.duration) || 0,
        };
        payload.position = auraCurrentTime || 0;
        payload.isPlaying = true;
      }
      const { room: created } = await auraApi.createPartyRoom(payload);
      setRoomNameInput('');
      await joinRoomByCode(created.code);
      showToast(`Party room ${created.code} is live!`, 'success');
    } catch (err) {
      showToast(err.message || 'Could not create room.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  // Mount / update YouTube Player when mediaType === 'video-youtube'
  useEffect(() => {
    if (!room || room.mediaType !== 'video-youtube' || !room.media?.videoId) {
      if (ytPlayerObjRef.current) {
        try {
          ytPlayerObjRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerObjRef.current = null;
        ytReadyRef.current = false;
        ytVideoIdRef.current = null;
      }
      return undefined;
    }

    const vid = room.media.videoId;
    if (ytPlayerObjRef.current && ytReadyRef.current && ytVideoIdRef.current === vid) {
      return undefined;
    }

    const initPlayer = () => {
      if (!ytContainerRef.current || !window.YT?.Player) return false;
      if (ytPlayerObjRef.current) {
        try {
          ytPlayerObjRef.current.destroy();
        } catch {
          // ignore
        }
      }
      ytReadyRef.current = false;
      ytVideoIdRef.current = vid;
      const startSec = Math.floor(getSyncedTarget(roomRef.current));
      ytPlayerObjRef.current = new window.YT.Player(ytContainerRef.current, {
        videoId: vid,
        playerVars: {
          autoplay: roomRef.current?.isPlaying ? 1 : 0,
          start: startSec,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
        },
        events: {
          onReady: () => {
            ytReadyRef.current = true;
            applySyncToMedia(roomRef.current, true);
          },
          onStateChange: (e) => {
            if (remoteGuardRef.current || !roomRef.current) return;
            const r = roomRef.current;
            const allow = r.hostId === myUserId || authUser?.role === 'admin' || r.allowGuestControl;
            if (!allow) return;
            const cur = Number(ytPlayerObjRef.current?.getCurrentTime?.() || 0);
            if (e.data === window.YT.PlayerState.PLAYING && !r.isPlaying) {
              sendControl({ action: 'play', position: cur });
            } else if (e.data === window.YT.PlayerState.PAUSED && r.isPlaying) {
              sendControl({ action: 'pause', position: cur });
            }
          },
        },
      });
      return true;
    };

    if (!initPlayer()) {
      const retry = setInterval(() => {
        if (initPlayer()) clearInterval(retry);
      }, 400);
      return () => clearInterval(retry);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.code, room?.mediaType, room?.media?.videoId]);

  // Apply local volume changes
  useEffect(() => {
    if (partyAudioRef.current) partyAudioRef.current.volume = localVolume;
    if (partyVideoRef.current) partyVideoRef.current.volume = localVolume;
    if (ytPlayerObjRef.current && ytReadyRef.current) {
      try {
        ytPlayerObjRef.current.setVolume(Math.round(localVolume * 100));
      } catch {
        // ignore
      }
    }
  }, [localVolume]);

  // Periodic drift correction & UI timer
  useEffect(() => {
    if (!room || room.mediaType === 'none') return undefined;
    const id = setInterval(() => {
      const r = roomRef.current;
      if (!r || seeking) return;
      if (r.mediaType === 'audio' && partyAudioRef.current) {
        const el = partyAudioRef.current;
        setMediaTime(el.currentTime || 0);
        if (isFinite(el.duration) && el.duration > 0) setMediaDur(el.duration);
        if (r.isPlaying && !el.paused) {
          const target = getSyncedTarget(r);
          if (Math.abs((el.currentTime || 0) - target) > 2.5) {
            remoteGuardRef.current = true;
            try {
              el.currentTime = target;
            } catch {
              // ignore
            }
            setTimeout(() => {
              remoteGuardRef.current = false;
            }, 400);
          }
        }
      } else if (r.mediaType === 'video-local' && partyVideoRef.current) {
        const el = partyVideoRef.current;
        setMediaTime(el.currentTime || 0);
        if (isFinite(el.duration) && el.duration > 0) setMediaDur(el.duration);
      } else if (r.mediaType === 'video-youtube' && ytPlayerObjRef.current && ytReadyRef.current) {
        try {
          setMediaTime(Number(ytPlayerObjRef.current.getCurrentTime?.() || 0));
          const d = Number(ytPlayerObjRef.current.getDuration?.() || 0);
          if (d > 0) setMediaDur(d);
        } catch {
          // ignore
        }
      }
    }, 500);
    return () => clearInterval(id);
  }, [room?.code, room?.mediaType, seeking, getSyncedTarget]);

  // Scroll chat to bottom
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const sendControl = async (payload) => {
    if (!roomRef.current) return;
    try {
      await auraApi.controlPartyRoom(roomRef.current.code, {
        ...payload,
        clientId: clientIdRef.current,
      });
    } catch (err) {
      showToast(err.message || 'Control failed.', 'error');
    }
  };

  const shareTrackToParty = async (track) => {
    if (!track || !canControl) return;
    const streamUrl = track.streamUrl
      ? apiUrl(track.streamUrl)
      : apiUrl(`/api/tracks/${encodeURIComponent(track.id)}/stream`);
    await sendControl({
      action: 'set_media',
      mediaType: 'audio',
      isPlaying: true,
      position: 0,
      media: {
        id: track.id,
        title: track.name.replace(/\.[^/.]+$/, ''),
        artist: track.artist || 'Unknown Artist',
        thumbnail: track.thumbnail ? apiUrl(track.thumbnail) : null,
        streamUrl,
        source: track.source || 'local',
        duration: Number(track.duration) || 0,
      },
    });
  };

  const shareVideoToParty = async (vid) => {
    if (!vid || !canControl) return;
    await sendControl({
      action: 'set_media',
      mediaType: 'video-local',
      isPlaying: true,
      position: 0,
      media: {
        id: vid.id,
        title: vid.title || vid.fileName || 'Local Video',
        artist: vid.artist || 'Uploaded Video',
        thumbnail: null,
        streamUrl: apiUrl(vid.streamUrl || `/api/videos/${encodeURIComponent(vid.id)}/stream`),
        source: 'local-video',
        duration: Number(vid.duration) || 0,
      },
    });
  };

  const shareYouTubeToParty = async (videoId, title = 'YouTube Video', thumbnail = null) => {
    if (!videoId || !canControl) return;
    await sendControl({
      action: 'set_media',
      mediaType: 'video-youtube',
      isPlaying: true,
      position: 0,
      media: {
        id: `yt-${videoId}`,
        title,
        artist: 'YouTube',
        thumbnail: thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        videoId,
        source: 'youtube',
        duration: 0,
      },
    });
  };

  const handleLoadYtInput = async () => {
    const raw = ytInput.trim();
    if (!raw) return;
    const directId = extractYtId(raw);
    if (directId) {
      await shareYouTubeToParty(directId, 'YouTube Video');
      setYtInput('');
      return;
    }
    setYtSearching(true);
    try {
      const data = await auraApi.searchYouTube(raw, false);
      setYtSearchResults(data.results || []);
      if (!data.results?.length) showToast('No YouTube videos found.', 'info');
    } catch (err) {
      showToast(err.message || 'YouTube search failed.', 'error');
    } finally {
      setYtSearching(false);
    }
  };

  const handlePlayPause = async () => {
    if (!room || !canControl || room.mediaType === 'none') return;
    const pos =
      room.mediaType === 'audio'
        ? partyAudioRef.current?.currentTime || 0
        : room.mediaType === 'video-local'
          ? partyVideoRef.current?.currentTime || 0
          : ytPlayerObjRef.current?.getCurrentTime?.() || mediaTime;
    await sendControl({ action: room.isPlaying ? 'pause' : 'play', position: pos });
  };

  const handleSeek = async (targetPos) => {
    if (!room || !canControl || room.mediaType === 'none') return;
    const clamped = Math.max(0, Number(targetPos) || 0);
    setMediaTime(clamped);
    await sendControl({ action: 'seek', position: clamped });
  };

  const handleSendChat = async (e) => {
    e?.preventDefault();
    const text = chatText.trim();
    if (!text || !room) return;
    setChatText('');
    try {
      await auraApi.sendPartyChat(room.code, { text, kind: 'chat' });
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleReaction = async (emoji) => {
    if (!room) return;
    try {
      await auraApi.sendPartyChat(room.code, { text: emoji, kind: 'reaction' });
    } catch {
      // ignore
    }
  };

  const copyText = (text, label) => {
    navigator.clipboard?.writeText(text).then(
      () => showToast(`Copied ${label}!`, 'success'),
      () => showToast(`Code: ${text}`, 'info')
    );
  };

  const handleCloseRoom = async () => {
    if (!room || !isHost) return;
    try {
      await auraApi.closePartyRoom(room.code);
      disconnectRoom(true);
      showToast('Party room closed.', 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const filteredSongs = library.filter((t) => {
    const q = songQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      t.name.toLowerCase().includes(q) ||
      (t.artist && t.artist.toLowerCase().includes(q))
    );
  });

  // ==================== LOBBY VIEW ====================
  if (!room) {
    return (
      <div className={`party-wrap${compact ? ' compact' : ''}`}>
        <div className="party-hero">
          <div className="party-hero-icon">
            <i className="fas fa-users" />
          </div>
          <div>
            <h2>Listen &amp; Watch Together</h2>
            <p>
              Create a live room or join with a code so friends hear the exact same song or stream
              the exact same video in real time.
            </p>
          </div>
        </div>

        <div className="party-lobby-grid">
          {/* Create Room */}
          <div className="party-card">
            <h3>
              <i className="fas fa-plus-circle" /> Start a Party
            </h3>
            <input
              type="text"
              className="party-input"
              placeholder="Room name (e.g. Late Night Vibes)"
              value={roomNameInput}
              onChange={(e) => setRoomNameInput(e.target.value)}
            />
            <label className="party-check">
              <input
                type="checkbox"
                checked={allowGuestControl}
                onChange={(e) => setAllowGuestControl(e.target.checked)}
              />
              <span>Let everyone play, pause, seek &amp; pick media</span>
            </label>
            <div className="party-btn-row">
              <button
                type="button"
                className="party-btn primary"
                disabled={busyAction}
                onClick={() => handleCreateRoom(false)}
              >
                <i className="fas fa-tower-broadcast" /> Create Room
              </button>
              {currentAuraTrack && (
                <button
                  type="button"
                  className="party-btn secondary"
                  disabled={busyAction}
                  onClick={() => handleCreateRoom(true)}
                >
                  <i className="fas fa-music" /> With Current Song
                </button>
              )}
            </div>
          </div>

          {/* Join Room */}
          <div className="party-card">
            <h3>
              <i className="fas fa-right-to-bracket" /> Join with Code
            </h3>
            <input
              type="text"
              className="party-input code-input"
              placeholder="ENTER CODE (e.g. AURA42)"
              value={joinCodeInput}
              maxLength={10}
              onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
              onKeyDown={(e) => {
                if (e.key === 'Enter') joinRoomByCode(joinCodeInput);
              }}
            />
            <button
              type="button"
              className="party-btn primary"
              disabled={busyAction || !joinCodeInput.trim()}
              onClick={() => joinRoomByCode(joinCodeInput)}
            >
              <i className="fas fa-headphones" /> Join Party
            </button>
          </div>
        </div>

        {/* Active Rooms */}
        <div className="party-rooms-section">
          <div className="party-section-head">
            <h3>
              <i className="fas fa-signal" /> Active Rooms ({rooms.length})
            </h3>
            <button type="button" className="party-btn ghost small" onClick={loadRooms}>
              <i className={`fas fa-rotate${loadingRooms ? ' fa-spin' : ''}`} /> Refresh
            </button>
          </div>

          {rooms.length === 0 ? (
            <div className="party-empty">
              <i className="fas fa-compact-disc" />
              <p>No active rooms right now. Start one and share the invite link!</p>
            </div>
          ) : (
            <div className="party-room-list">
              {rooms.map((r) => (
                <div key={r.code} className="party-room-item">
                  <div className="party-room-thumb">
                    {r.media?.thumbnail ? (
                      <img src={r.media.thumbnail} alt="" />
                    ) : (
                      <i
                        className={`fas ${
                          r.mediaType === 'audio'
                            ? 'fa-music'
                            : r.mediaType?.startsWith('video')
                              ? 'fa-film'
                              : 'fa-users'
                        }`}
                      />
                    )}
                  </div>
                  <div className="party-room-meta">
                    <strong>{r.name}</strong>
                    <span>
                      Host: {r.hostName} · Code: <b>{r.code}</b>
                    </span>
                    <small>
                      {r.media ? `${r.isPlaying ? '▶ ' : '⏸ '}${r.media.title}` : 'Waiting for media'}
                    </small>
                  </div>
                  <div className="party-room-actions">
                    <span className="party-member-badge">
                      <i className="fas fa-user-group" /> {r.memberCount}
                    </span>
                    <button
                      type="button"
                      className="party-btn primary small"
                      onClick={() => joinRoomByCode(r.code)}
                    >
                      Join
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== INSIDE ROOM VIEW ====================
  const inviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?party=${encodeURIComponent(room.code)}`
      : `?party=${room.code}`;
  const progressPct = mediaDur > 0 ? Math.min(100, (mediaTime / mediaDur) * 100) : 0;

  return (
    <div className={`party-wrap in-room${compact ? ' compact' : ''}`}>
      {/* Room Header */}
      <div className="party-room-header">
        <div className="party-rh-left">
          <span className={`party-live-dot${connected ? ' on' : ''}`}>
            {connected ? 'LIVE' : 'SYNCING'}
          </span>
          <div className="party-rh-title">
            <h2>{room.name}</h2>
            <span>
              <button
                type="button"
                className="party-code-chip"
                onClick={() => copyText(room.code, 'room code')}
              >
                <i className="fas fa-copy" /> {room.code}
              </button>{' '}
              · {room.memberCount} {room.memberCount === 1 ? 'listener' : 'listeners'}
            </span>
          </div>
        </div>
        <div className="party-rh-actions">
          <button
            type="button"
            className="party-btn primary small"
            onClick={() => copyText(inviteUrl, 'invite link')}
          >
            <i className="fas fa-share-nodes" /> Invite
          </button>
          {isHost && (
            <button
              type="button"
              className="party-btn ghost small"
              title="Toggle guest controls"
              onClick={() =>
                sendControl({ action: 'settings', allowGuestControl: !room.allowGuestControl })
              }
            >
              <i className={`fas ${room.allowGuestControl ? 'fa-lock-open' : 'fa-lock'}`} />{' '}
              {room.allowGuestControl ? 'Open' : 'Host Only'}
            </button>
          )}
          <button
            type="button"
            className="party-btn ghost small"
            onClick={() => disconnectRoom(true)}
          >
            Leave
          </button>
          {isHost && (
            <button
              type="button"
              className="party-btn danger small"
              onClick={handleCloseRoom}
            >
              End
            </button>
          )}
        </div>
      </div>

      {/* Main Sync Stage + Sidebar Chat */}
      <div className="party-room-grid">
        <div className="party-stage-col">
          {/* Synchronized Player Stage */}
          <div className="party-stage">
            {/* Floating Emoji Reactions */}
            <div className="party-floating-layer" aria-hidden="true">
              {floatingReactions.map((r) => (
                <span
                  key={r.id}
                  className="party-float-emoji"
                  style={{ left: `${r.left}%` }}
                >
                  {r.emoji}
                </span>
              ))}
            </div>

            {autoplayBlocked && (
              <button
                type="button"
                className="party-autoplay-overlay"
                onClick={() => applySyncToMedia(room, true)}
              >
                <i className="fas fa-play-circle" />
                <span>Tap to Sync &amp; Enable Audio</span>
              </button>
            )}

            {room.mediaType === 'none' && (
              <div className="party-stage-empty">
                <i className="fas fa-music" />
                <h3>Pick a song or video to start!</h3>
                <p>Everyone in room <b>{room.code}</b> will stream it in sync.</p>
                {currentAuraTrack && canControl && (
                  <button
                    type="button"
                    className="party-btn primary"
                    onClick={() => shareTrackToParty(currentAuraTrack)}
                  >
                    <i className="fas fa-play" /> Share Current Song
                  </button>
                )}
              </div>
            )}

            {room.mediaType === 'audio' && room.media && (
              <div className="party-audio-stage">
                <audio
                  ref={partyAudioRef}
                  src={apiUrl(room.media.streamUrl || `/api/tracks/${encodeURIComponent(room.media.id)}/stream`)}
                  crossOrigin="anonymous"
                  onLoadedMetadata={(e) => {
                    if (isFinite(e.currentTarget.duration)) setMediaDur(e.currentTarget.duration);
                    applySyncToMedia(roomRef.current, true);
                  }}
                />
                <div className={`party-disc-art${room.isPlaying ? ' spinning' : ''}`}>
                  {room.media.thumbnail ? (
                    <img src={room.media.thumbnail} alt="" />
                  ) : (
                    <div className="party-disc-fallback">
                      <i className="fas fa-music" />
                    </div>
                  )}
                </div>
                <div className="party-audio-meta">
                  <h3>{room.media.title}</h3>
                  <p>{room.media.artist || 'Aura Music'}</p>
                </div>
              </div>
            )}

            {room.mediaType === 'video-local' && room.media && (
              <div className="party-video-stage">
                <video
                  ref={partyVideoRef}
                  src={apiUrl(room.media.streamUrl || `/api/videos/${encodeURIComponent(room.media.id)}/stream`)}
                  playsInline
                  controls={canControl}
                  onLoadedMetadata={(e) => {
                    if (isFinite(e.currentTarget.duration)) setMediaDur(e.currentTarget.duration);
                    applySyncToMedia(roomRef.current, true);
                  }}
                  onPlay={() => {
                    if (!remoteGuardRef.current && canControl && !roomRef.current?.isPlaying) {
                      sendControl({ action: 'play', position: partyVideoRef.current?.currentTime || 0 });
                    }
                  }}
                  onPause={() => {
                    if (!remoteGuardRef.current && canControl && roomRef.current?.isPlaying) {
                      sendControl({ action: 'pause', position: partyVideoRef.current?.currentTime || 0 });
                    }
                  }}
                  onSeeked={() => {
                    if (!remoteGuardRef.current && canControl) {
                      sendControl({ action: 'seek', position: partyVideoRef.current?.currentTime || 0 });
                    }
                  }}
                />
              </div>
            )}

            {room.mediaType === 'video-youtube' && room.media && (
              <div className="party-video-stage">
                <div ref={ytContainerRef} className="party-yt-frame" />
              </div>
            )}
          </div>

          {/* Sync Transport Controls */}
          {room.mediaType !== 'none' && (
            <div className="party-transport">
              <div className="party-progress-row">
                <span>{formatTime(mediaTime)}</span>
                <input
                  type="range"
                  min="0"
                  max={mediaDur || 100}
                  step="0.5"
                  value={Math.min(mediaTime, mediaDur || 100)}
                  disabled={!canControl}
                  style={{ '--seek-pct': `${progressPct}%` }}
                  className="bp-seek"
                  onMouseDown={() => setSeeking(true)}
                  onTouchStart={() => setSeeking(true)}
                  onChange={(e) => setMediaTime(Number(e.target.value))}
                  onMouseUp={(e) => {
                    setSeeking(false);
                    handleSeek(e.target.value);
                  }}
                  onTouchEnd={(e) => {
                    setSeeking(false);
                    handleSeek(e.target.value);
                  }}
                />
                <span>{formatTime(mediaDur)}</span>
              </div>

              <div className="party-ctrl-row">
                <div className="party-ctrl-btns">
                  <button
                    type="button"
                    className="party-icon-btn"
                    disabled={!canControl}
                    title="Back 10s"
                    onClick={() => handleSeek(mediaTime - 10)}
                  >
                    <i className="fas fa-rotate-left" />
                  </button>
                  <button
                    type="button"
                    className="party-play-btn"
                    disabled={!canControl}
                    onClick={handlePlayPause}
                  >
                    <i className={`fas ${room.isPlaying ? 'fa-pause' : 'fa-play'}`} />
                  </button>
                  <button
                    type="button"
                    className="party-icon-btn"
                    disabled={!canControl}
                    title="Forward 10s"
                    onClick={() => handleSeek(mediaTime + 10)}
                  >
                    <i className="fas fa-rotate-right" />
                  </button>
                  <button
                    type="button"
                    className="party-icon-btn"
                    title="Force resync to room"
                    onClick={() => applySyncToMedia(room, true)}
                  >
                    <i className="fas fa-arrows-rotate" />
                  </button>
                </div>

                <div className="party-vol-wrap">
                  <i className={`fas ${localVolume === 0 ? 'fa-volume-mute' : 'fa-volume-high'}`} />
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.02"
                    value={localVolume}
                    onChange={(e) => setLocalVolume(Number(e.target.value))}
                  />
                </div>
              </div>
              {!canControl && (
                <p className="party-locked-note">
                  <i className="fas fa-lock" /> Playback is controlled by host {room.hostName}.
                </p>
              )}
            </div>
          )}

          {/* Reactions Bar */}
          <div className="party-reactions-bar">
            <span>React:</span>
            {REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="party-react-btn"
                onClick={() => handleReaction(emoji)}
              >
                {emoji}
              </button>
            ))}
          </div>

          {/* Media Picker (Songs, Local Videos, YouTube) */}
          {canControl && (
            <div className="party-picker">
              <div className="party-picker-tabs">
                <button
                  type="button"
                  className={pickerTab === 'songs' ? 'active' : ''}
                  onClick={() => setPickerTab('songs')}
                >
                  <i className="fas fa-music" /> Songs
                </button>
                <button
                  type="button"
                  className={pickerTab === 'videos' ? 'active' : ''}
                  onClick={() => setPickerTab('videos')}
                >
                  <i className="fas fa-film" /> Videos
                </button>
                <button
                  type="button"
                  className={pickerTab === 'youtube' ? 'active' : ''}
                  onClick={() => setPickerTab('youtube')}
                >
                  <i className="fab fa-youtube" /> YouTube
                </button>
              </div>

              {pickerTab === 'songs' && (
                <>
                  <input
                    type="text"
                    className="party-input small"
                    placeholder="Filter Aura library songs..."
                    value={songQuery}
                    onChange={(e) => setSongQuery(e.target.value)}
                  />
                  <div className="party-picker-list">
                    {filteredSongs.slice(0, 30).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        className={`party-pick-item${room.media?.id === t.id ? ' active' : ''}`}
                        onClick={() => shareTrackToParty(t)}
                      >
                        {t.thumbnail ? (
                          <img src={t.thumbnail} alt="" />
                        ) : (
                          <span className="ppi-icon"><i className="fas fa-music" /></span>
                        )}
                        <div className="ppi-meta">
                          <strong>{t.name.replace(/\.[^/.]+$/, '')}</strong>
                          <span>{t.artist || 'Unknown Artist'}</span>
                        </div>
                        <i className="fas fa-play ppi-play" />
                      </button>
                    ))}
                  </div>
                </>
              )}

              {pickerTab === 'videos' && (
                <div className="party-picker-list">
                  {localVideos.length === 0 ? (
                    <p className="party-muted">No uploaded videos yet. Upload in Video Studio first.</p>
                  ) : (
                    localVideos.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        className={`party-pick-item${room.media?.id === v.id ? ' active' : ''}`}
                        onClick={() => shareVideoToParty(v)}
                      >
                        <span className="ppi-icon"><i className="fas fa-film" /></span>
                        <div className="ppi-meta">
                          <strong>{v.title || v.fileName}</strong>
                          <span>{v.artist || 'Local Video'}</span>
                        </div>
                        <i className="fas fa-play ppi-play" />
                      </button>
                    ))
                  )}
                </div>
              )}

              {pickerTab === 'youtube' && (
                <>
                  <div className="party-yt-search-row">
                    <input
                      type="text"
                      className="party-input small"
                      placeholder="Paste YouTube URL or search..."
                      value={ytInput}
                      onChange={(e) => setYtInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleLoadYtInput();
                      }}
                    />
                    <button
                      type="button"
                      className="party-btn primary small"
                      disabled={ytSearching}
                      onClick={handleLoadYtInput}
                    >
                      {ytSearching ? '...' : 'Go'}
                    </button>
                  </div>
                  <div className="party-picker-list">
                    {ytSearchResults.map((item) => (
                      <button
                        key={item.videoId || item.id}
                        type="button"
                        className="party-pick-item"
                        onClick={() =>
                          shareYouTubeToParty(
                            item.videoId || item.id,
                            item.title || 'YouTube Video',
                            item.thumbnail
                          )
                        }
                      >
                        {item.thumbnail ? (
                          <img src={item.thumbnail} alt="" />
                        ) : (
                          <span className="ppi-icon"><i className="fab fa-youtube" /></span>
                        )}
                        <div className="ppi-meta">
                          <strong>{item.title}</strong>
                          <span>{item.channelTitle || 'YouTube'}</span>
                        </div>
                        <i className="fas fa-play ppi-play" />
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Members + Live Chat Column */}
        <div className="party-side-col">
          <div className="party-members-card">
            <h3>
              <i className="fas fa-user-group" /> Listening ({room.memberCount})
            </h3>
            <div className="party-members-list">
              {(room.members || []).map((m) => (
                <div key={m.userId} className="party-member-row">
                  <div className="party-mem-avatar">
                    {m.avatar ? (
                      <img src={m.avatar} alt="" />
                    ) : (
                      (m.displayName || m.username || 'U').charAt(0).toUpperCase()
                    )}
                  </div>
                  <span className="party-mem-name">{m.displayName}</span>
                  {m.isHost ? (
                    <span className="party-host-badge">
                      <i className="fas fa-crown" /> Host
                    </span>
                  ) : (
                    isHost && (
                      <button
                        type="button"
                        className="party-make-host"
                        title="Make host"
                        onClick={() =>
                          sendControl({ action: 'transfer_host', targetUserId: m.userId })
                        }
                      >
                        <i className="fas fa-crown" />
                      </button>
                    )
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="party-chat-card">
            <h3>
              <i className="fas fa-comments" /> Live Chat
            </h3>
            <div className="party-chat-feed">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`party-msg ${m.kind === 'system' ? 'system' : m.userId === myUserId ? 'mine' : 'other'}`}
                >
                  {m.kind !== 'system' && <small>{m.displayName}</small>}
                  <span>{m.text}</span>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>
            <form className="party-chat-form" onSubmit={handleSendChat}>
              <input
                type="text"
                placeholder="Say something..."
                value={chatText}
                maxLength={300}
                onChange={(e) => setChatText(e.target.value)}
              />
              <button type="submit" disabled={!chatText.trim()}>
                <i className="fas fa-paper-plane" />
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
