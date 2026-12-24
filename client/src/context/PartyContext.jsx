import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiUrl, auraApi, getAuthToken } from '../api/auraApi';
import { useAura } from './AuraContext';

const PartyContext = createContext(null);

function makeClientId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `cli-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function normalizeCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 10);
}

export function extractYtId(input) {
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

export function PartyProvider({ children }) {
  const {
    authUser,
    dbConnected,
    audioRef,
    currentTrackMetadata,
    currentTime: auraCurrentTime,
    queue: auraQueue,
    currentIndex: auraCurrentIndex,
    partyInviteCode,
    setPartyInviteCode,
    setCurrentView,
    showToast,
  } = useAura();

  // Lobby state
  const [rooms, setRooms] = useState([]);
  const [loadingRooms, setLoadingRooms] = useState(false);

  // Active room state
  const [room, setRoom] = useState(null);
  const [connected, setConnected] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [messages, setMessages] = useState([]);
  const [floatingReactions, setFloatingReactions] = useState([]);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [passcodePrompt, setPasscodePrompt] = useState(null); // { code, error }

  // Playback & sync telemetry
  const [mediaTime, setMediaTime] = useState(0);
  const [mediaDur, setMediaDur] = useState(0);
  const [localVolume, setLocalVolumeState] = useState(0.9);
  const [seeking, setSeeking] = useState(false);
  const [rttMs, setRttMs] = useState(null);
  const [driftMs, setDriftMs] = useState(0);
  const [syncStatus, setSyncStatus] = useState('synced'); // 'synced' | 'syncing' | 'buffering' | 'blocked'

  const clientIdRef = useRef(makeClientId());
  const eventSourceRef = useRef(null);
  const joinTicketRef = useRef('');
  const clockOffsetRef = useRef(0); // serverTime - clientNow
  const rttRef = useRef(null);
  const lastSyncSeqRef = useRef(0);
  const roomRef = useRef(null);
  const prevMediaTypeRef = useRef('none');
  const localVolumeRef = useRef(localVolume);
  const seekingRef = useRef(false);
  const remoteGuardRef = useRef(false);
  const remoteGuardTimerRef = useRef(null);
  const statusReportRef = useRef({ lastAt: 0, lastState: '' });

  // Media element refs (audio is always mounted in provider so playback survives tab navigation!)
  const partyAudioRef = useRef(null);
  const partyVideoRef = useRef(null);
  const ytContainerElRef = useRef(null);
  const ytPlayerObjRef = useRef(null);
  const ytReadyRef = useRef(false);
  const ytVideoIdRef = useRef(null);
  const ytMountTriggerRef = useRef(0);
  const [ytMountTick, setYtMountTick] = useState(0);

  useEffect(() => {
    roomRef.current = room;
    prevMediaTypeRef.current = room?.mediaType || 'none';
  }, [room]);

  useEffect(() => {
    localVolumeRef.current = localVolume;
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

  useEffect(() => {
    seekingRef.current = seeking;
  }, [seeking]);

  const myUserId = authUser?.id || authUser?._id || '';
  const isHost = Boolean(room && (room.hostId === myUserId || authUser?.role === 'admin'));
  const canControl = Boolean(room && (isHost || room.allowGuestControl));
  const currentAuraTrack = auraCurrentIndex > -1 ? auraQueue[auraCurrentIndex] : null;

  const setLocalVolume = useCallback((val) => {
    const clamped = Math.min(1, Math.max(0, Number(val) || 0));
    setLocalVolumeState(clamped);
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

  const setRemoteGuard = useCallback((ms = 650) => {
    remoteGuardRef.current = true;
    if (remoteGuardTimerRef.current) clearTimeout(remoteGuardTimerRef.current);
    remoteGuardTimerRef.current = setTimeout(() => {
      remoteGuardRef.current = false;
    }, ms);
  }, []);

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

  // NTP-style RTT clock calibration (3 samples, keep lowest RTT for max accuracy)
  const calibrateClock = useCallback(async () => {
    if (!dbConnected) return;
    let bestSample = null;
    for (let i = 0; i < 3; i += 1) {
      try {
        const t0 = Date.now();
        const data = await auraApi.pingPartyClock();
        const t1 = Date.now();
        const rtt = t1 - t0;
        const offset = Number(data.serverTime) - (t0 + t1) / 2;
        if (!bestSample || rtt < bestSample.rtt) {
          bestSample = { rtt, offset };
        }
      } catch {
        break;
      }
    }
    if (bestSample) {
      clockOffsetRef.current = bestSample.offset;
      rttRef.current = bestSample.rtt;
      setRttMs(Math.round(bestSample.rtt));
    }
  }, [dbConnected]);

  const reportStatus = useCallback(
    (state, dMs = 0) => {
      const r = roomRef.current;
      if (!r) return;
      const now = Date.now();
      const prev = statusReportRef.current;
      if (state === prev.lastState && now - prev.lastAt < 5000) return;
      if (now - prev.lastAt < 1800 && state === 'synced') return;
      statusReportRef.current = { lastAt: now, lastState: state };
      auraApi
        .reportPartyStatus(r.code, {
          clientId: clientIdRef.current,
          syncState: state,
          driftMs: Math.round(dMs),
          rttMs: rttRef.current,
        })
        .catch(() => {});
    },
    []
  );

  const spawnReaction = useCallback((emoji, sender) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const left = 12 + Math.random() * 76;
    setFloatingReactions((prev) => [...prev.slice(-14), { id, emoji, sender, left }]);
    setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((item) => item.id !== id));
    }, 2600);
  }, []);

  const applySyncToMedia = useCallback(
    (r, forceSeek = false) => {
      if (!r) return;
      if (r.mediaType === 'none' || !r.media) {
        if (partyAudioRef.current) {
          partyAudioRef.current.pause();
        }
        if (partyVideoRef.current) {
          partyVideoRef.current.pause();
        }
        setAutoplayBlocked(false);
        setSyncStatus('synced');
        return;
      }

      const target = getSyncedTarget(r);
      const baseRate = Number(r.playbackRate) || 1;
      const vol = localVolumeRef.current;
      setRemoteGuard(650);

      // Pause audio element if room switched to video
      if (r.mediaType !== 'audio' && partyAudioRef.current && !partyAudioRef.current.paused) {
        partyAudioRef.current.pause();
      }

      if (r.mediaType === 'audio' && partyAudioRef.current) {
        const el = partyAudioRef.current;
        el.volume = vol;
        const expectedSrc = apiUrl(
          r.media.streamUrl || `/api/tracks/${encodeURIComponent(r.media.id)}/stream`
        );
        const srcChanged = el.dataset.trackSrc !== expectedSrc;
        if (srcChanged) {
          el.dataset.trackSrc = expectedSrc;
          el.src = expectedSrc;
          el.load();
        }
        if (Math.abs(el.playbackRate - baseRate) > 0.02) el.playbackRate = baseRate;
        if (!srcChanged && (forceSeek || Math.abs((el.currentTime || 0) - target) > 0.85)) {
          try {
            if (Number.isFinite(target)) el.currentTime = target;
          } catch {
            // metadata not ready yet; onLoadedMetadata will re-apply
          }
        }
        if (r.isPlaying) {
          pauseGlobalAura();
          el.play()
            .then(() => {
              setAutoplayBlocked(false);
              setSyncStatus('synced');
            })
            .catch((err) => {
              if (err?.name === 'NotAllowedError') {
                setAutoplayBlocked(true);
                setSyncStatus('blocked');
                reportStatus('blocked', 0);
              }
            });
        } else {
          el.pause();
          setAutoplayBlocked(false);
          setSyncStatus('synced');
        }
        setMediaTime(target);
      } else if (r.mediaType === 'video-local' && partyVideoRef.current) {
        const el = partyVideoRef.current;
        el.volume = vol;
        if (Math.abs(el.playbackRate - baseRate) > 0.02) el.playbackRate = baseRate;
        if (forceSeek || Math.abs((el.currentTime || 0) - target) > 0.9) {
          try {
            if (Number.isFinite(target)) el.currentTime = target;
          } catch {
            // ignore
          }
        }
        if (r.isPlaying) {
          pauseGlobalAura();
          el.play()
            .then(() => {
              setAutoplayBlocked(false);
              setSyncStatus('synced');
            })
            .catch((err) => {
              if (err?.name === 'NotAllowedError') {
                setAutoplayBlocked(true);
                setSyncStatus('blocked');
                reportStatus('blocked', 0);
              }
            });
        } else {
          el.pause();
          setAutoplayBlocked(false);
          setSyncStatus('synced');
        }
        setMediaTime(target);
      } else if (r.mediaType === 'video-youtube' && ytPlayerObjRef.current && ytReadyRef.current) {
        const p = ytPlayerObjRef.current;
        try {
          p.setVolume(Math.round(vol * 100));
          if (typeof p.setPlaybackRate === 'function') p.setPlaybackRate(baseRate);
          const cur = Number(p.getCurrentTime?.() || 0);
          if (forceSeek || Math.abs(cur - target) > 1.4) {
            p.seekTo?.(target, true);
          }
          if (r.isPlaying) {
            pauseGlobalAura();
            p.playVideo?.();
          } else {
            p.pauseVideo?.();
          }
          setAutoplayBlocked(false);
          setSyncStatus('synced');
        } catch {
          // ignore YT state errors
        }
      }
    },
    [getSyncedTarget, pauseGlobalAura, reportStatus, setRemoteGuard]
  );

  // Send control helper (stable ref-based so SSE / YT callbacks never go stale)
  const sendControl = useCallback(
    async (payload) => {
      const r = roomRef.current;
      if (!r) return null;
      try {
        const res = await auraApi.controlPartyRoom(r.code, {
          ...payload,
          clientId: clientIdRef.current,
          ticket: joinTicketRef.current,
        });
        return res;
      } catch (err) {
        showToast(err.message || 'Room control failed.', 'error');
        return null;
      }
    },
    [showToast]
  );

  const destroyYtPlayer = useCallback(() => {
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
  }, []);

  // Disconnect helper
  const disconnectRoom = useCallback(
    (clearUrl = true) => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      destroyYtPlayer();
      if (partyAudioRef.current) {
        partyAudioRef.current.pause();
        partyAudioRef.current.removeAttribute('src');
        partyAudioRef.current.dataset.trackSrc = '';
        partyAudioRef.current.load();
      }
      if (partyVideoRef.current) {
        partyVideoRef.current.pause();
      }
      joinTicketRef.current = '';
      lastSyncSeqRef.current = 0;
      setRoom(null);
      setConnected(false);
      setReconnecting(false);
      setMessages([]);
      setAutoplayBlocked(false);
      setMediaTime(0);
      setMediaDur(0);
      setDriftMs(0);
      setSyncStatus('synced');
      if (clearUrl && typeof window !== 'undefined') {
        const u = new URL(window.location.href);
        if (u.searchParams.has('party')) {
          u.searchParams.delete('party');
          window.history.replaceState({}, '', u.pathname + u.search + u.hash);
        }
      }
    },
    [destroyYtPlayer]
  );

  // Stop room cleanly if user logs out
  useEffect(() => {
    if (!authUser && roomRef.current) {
      disconnectRoom(false);
    }
  }, [authUser, disconnectRoom]);

  // Cleanup on provider unmount
  useEffect(() => () => disconnectRoom(false), [disconnectRoom]);

  // Refresh public lobby rooms
  const loadRooms = useCallback(async () => {
    if (!dbConnected || !authUser) return;
    setLoadingRooms(true);
    try {
      const data = await auraApi.getPartyRooms();
      setRooms(data.rooms || []);
    } catch {
      setRooms([]);
    } finally {
      setLoadingRooms(false);
    }
  }, [dbConnected, authUser]);

  // Periodically recalibrate clock offset & resync on tab focus
  useEffect(() => {
    if (!room) return undefined;
    calibrateClock();
    const pingId = setInterval(calibrateClock, 45000);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && roomRef.current) {
        calibrateClock().then(() => {
          if (roomRef.current) applySyncToMedia(roomRef.current, true);
        });
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(pingId);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [room?.code, calibrateClock, applySyncToMedia]);

  // Connect to room SSE
  const joinRoomByCode = useCallback(
    async (rawCode, passcode = '', preloaded = null) => {
      const code = normalizeCode(rawCode);
      if (!code) {
        showToast('Enter a room code to join.', 'error');
        return false;
      }
      setBusyAction(true);
      try {
        let initial = preloaded?.room || null;
        let ticket = preloaded?.joinTicket || '';
        if (!initial) {
          const joined = await auraApi.joinPartyRoom(code, passcode);
          initial = joined.room;
          ticket = joined.joinTicket || '';
        }
        setPasscodePrompt(null);
        disconnectRoom(false);
        joinTicketRef.current = ticket;
        lastSyncSeqRef.current = initial.syncSeq || 0;
        if (initial.serverTime) {
          clockOffsetRef.current = initial.serverTime - Date.now();
        }
        setRoom(initial);
        setMessages(initial.messages || []);

        if (typeof window !== 'undefined') {
          const u = new URL(window.location.href);
          u.searchParams.set('party', initial.code);
          window.history.replaceState({}, '', u.pathname + u.search + u.hash);
        }

        // Start clock calibration in parallel with SSE connect
        calibrateClock();

        const token = getAuthToken();
        const params = new URLSearchParams({
          token,
          clientId: clientIdRef.current,
        });
        if (ticket) params.set('ticket', ticket);
        const url = apiUrl(`/api/party/rooms/${encodeURIComponent(initial.code)}/events?${params.toString()}`);
        const source = new EventSource(url);
        eventSourceRef.current = source;

        source.addEventListener('snapshot', (evt) => {
          try {
            const snap = JSON.parse(evt.data);
            if (snap.serverTime) clockOffsetRef.current = snap.serverTime - Date.now();
            lastSyncSeqRef.current = Math.max(lastSyncSeqRef.current, snap.syncSeq || 0);
            setRoom(snap);
            if (Array.isArray(snap.messages)) setMessages(snap.messages);
            setConnected(true);
            setReconnecting(false);
            setTimeout(() => applySyncToMedia(snap, true), 60);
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
            if (snap.syncSeq && snap.syncSeq < lastSyncSeqRef.current) return;
            if (snap.syncSeq) lastSyncSeqRef.current = snap.syncSeq;
            if (snap.serverTime) clockOffsetRef.current = snap.serverTime - Date.now();
            setRoom((prev) => ({ ...(prev || {}), ...snap }));

            const forceSeek = ['seek', 'set_media', 'queue_play', 'next', 'prev', 'queue_remove'].includes(
              snap.action
            );
            const skipOwnNative =
              snap.senderClientId === clientIdRef.current &&
              snap.mediaType !== 'audio' &&
              ['play', 'pause', 'seek'].includes(snap.action) &&
              Boolean(snap.fromNative);

            if (snap.action === 'queue_add') {
              if (snap.media && prevMediaTypeRef.current === 'none') {
                setTimeout(() => applySyncToMedia(snap, true), 20);
              }
            } else if (
              !skipOwnNative &&
              snap.action !== 'settings' &&
              snap.action !== 'transfer_host' &&
              snap.action !== 'loop' &&
              snap.action !== 'queue_move' &&
              snap.action !== 'queue_clear'
            ) {
              setTimeout(() => applySyncToMedia(snap, forceSeek), 20);
            }
            prevMediaTypeRef.current = snap.mediaType || 'none';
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
              setMessages((prev) => [...prev.slice(-80), msg]);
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
          setReconnecting(true);
          // Verify if room still exists so we don't retry a closed room forever
          auraApi
            .getPartyRoom(initial.code)
            .catch((err) => {
              if (err?.status === 404) {
                showToast('Room has ended.', 'info');
                disconnectRoom(true);
              }
            });
        };

        return true;
      } catch (err) {
        if (err?.data?.requiresPasscode) {
          setPasscodePrompt({ code, error: passcode ? err.message : '' });
        } else {
          showToast(err.message || 'Could not join room.', 'error');
        }
        return false;
      } finally {
        setBusyAction(false);
      }
    },
    [applySyncToMedia, calibrateClock, disconnectRoom, showToast, spawnReaction]
  );

  // Auto-join from invite URL (?party=CODE)
  useEffect(() => {
    if (partyInviteCode && dbConnected && authUser && !room) {
      const code = partyInviteCode;
      setPartyInviteCode('');
      joinRoomByCode(code);
    }
  }, [partyInviteCode, dbConnected, authUser, room, setPartyInviteCode, joinRoomByCode]);

  // Helper to convert an Aura library track to shareable room media
  const buildTrackMedia = useCallback(
    (track, useCurrentMeta = false) => {
      if (!track) return null;
      const rawUrl = track.streamUrl || '';
      if (track.localFile || rawUrl.startsWith('blob:')) {
        showToast(
          'This song is only on your device. Upload it to Atlas or Server Disk to share it in a room.',
          'error'
        );
        return null;
      }
      const streamUrl = rawUrl
        ? apiUrl(rawUrl)
        : apiUrl(`/api/tracks/${encodeURIComponent(track.id)}/stream`);
      const thumbRaw = useCurrentMeta
        ? currentTrackMetadata.picture || track.thumbnail || null
        : track.thumbnail || null;
      const thumbnail =
        thumbRaw && !String(thumbRaw).startsWith('blob:') ? apiUrl(thumbRaw) : null;
      return {
        id: track.id,
        title: (useCurrentMeta ? currentTrackMetadata.title : null) || track.name.replace(/\.[^/.]+$/, ''),
        artist: (useCurrentMeta ? currentTrackMetadata.artist : null) || track.artist || 'Unknown Artist',
        thumbnail,
        streamUrl,
        source: track.source || 'local',
        duration: Number(track.duration) || 0,
      };
    },
    [currentTrackMetadata, showToast]
  );

  // Create new room
  const createRoom = useCallback(
    async ({ name, allowGuestControl = true, isPrivate = false, passcode = '', shareCurrentSong = false } = {}) => {
      setBusyAction(true);
      try {
        const payload = {
          name: (name || '').trim() || `${authUser?.displayName || authUser?.username || 'Aura'}'s Room`,
          allowGuestControl,
          isPrivate,
          passcode: passcode.trim(),
        };
        if (shareCurrentSong && currentAuraTrack) {
          const media = buildTrackMedia(currentAuraTrack, true);
          if (media) {
            payload.mediaType = 'audio';
            payload.media = media;
            payload.position = auraCurrentTime || 0;
            payload.isPlaying = true;
          }
        }
        const created = await auraApi.createPartyRoom(payload);
        await joinRoomByCode(created.room.code, passcode.trim(), created);
        showToast(`Room ${created.room.code} is live! Share the code to sync.`, 'success');
        return created.room;
      } catch (err) {
        showToast(err.message || 'Could not create room.', 'error');
        return null;
      } finally {
        setBusyAction(false);
      }
    },
    [authUser, currentAuraTrack, buildTrackMedia, auraCurrentTime, joinRoomByCode, showToast]
  );

  // Quick helper: if not in a room, create one with current song and open Party view; if already in room, share it
  const shareCurrentTrackToRoom = useCallback(async () => {
    if (!currentAuraTrack) {
      setCurrentView('party');
      return;
    }
    if (!roomRef.current) {
      const created = await createRoom({ shareCurrentSong: true });
      if (created) setCurrentView('party');
      return;
    }
    const media = buildTrackMedia(currentAuraTrack, true);
    if (!media) return;
    await sendControl({
      action: 'set_media',
      mediaType: 'audio',
      isPlaying: true,
      position: auraCurrentTime || 0,
      media,
    });
    setCurrentView('party');
    showToast(`Now synced in room ${roomRef.current.code}!`, 'success');
  }, [currentAuraTrack, createRoom, buildTrackMedia, sendControl, auraCurrentTime, setCurrentView, showToast]);

  const registerVideoEl = useCallback(
    (el) => {
      partyVideoRef.current = el;
      if (el && roomRef.current?.mediaType === 'video-local') {
        setTimeout(() => applySyncToMedia(roomRef.current, true), 50);
      }
    },
    [applySyncToMedia]
  );

  const registerYtContainer = useCallback((el) => {
    ytContainerElRef.current = el;
    ytMountTriggerRef.current += 1;
    setYtMountTick(ytMountTriggerRef.current);
  }, []);

  // Mount / update YouTube Player when mediaType === 'video-youtube' & container is mounted
  useEffect(() => {
    if (!room || room.mediaType !== 'video-youtube' || !room.media?.videoId) {
      destroyYtPlayer();
      return undefined;
    }
    const container = ytContainerElRef.current;
    if (!container) return undefined;

    const vid = room.media.videoId;
    if (ytPlayerObjRef.current && ytReadyRef.current && ytVideoIdRef.current === vid) {
      return undefined;
    }

    const initPlayer = () => {
      if (!ytContainerElRef.current || !window.YT?.Player) return false;
      destroyYtPlayer();
      ytReadyRef.current = false;
      ytVideoIdRef.current = vid;
      const startSec = Math.floor(getSyncedTarget(roomRef.current));
      ytPlayerObjRef.current = new window.YT.Player(ytContainerElRef.current, {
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
            const r = roomRef.current;
            if (!r) return;
            if (e.data === window.YT.PlayerState.BUFFERING) {
              setSyncStatus('buffering');
              reportStatus('buffering', 0);
              return;
            }
            if (e.data === window.YT.PlayerState.ENDED) {
              const hostNow = r.hostId === myUserId || authUser?.role === 'admin';
              const delay = hostNow ? 0 : 700;
              setTimeout(() => {
                if (roomRef.current?.media?.id === r.media?.id) {
                  sendControl({
                    action: 'next',
                    fromEnded: true,
                    expectedMediaId: r.media?.id,
                  });
                }
              }, delay);
              return;
            }
            if (remoteGuardRef.current) return;
            const allow = r.hostId === myUserId || authUser?.role === 'admin' || r.allowGuestControl;
            if (!allow) return;
            const cur = Number(ytPlayerObjRef.current?.getCurrentTime?.() || 0);
            if (e.data === window.YT.PlayerState.PLAYING && !r.isPlaying) {
              sendControl({ action: 'play', position: cur, fromNative: true });
            } else if (e.data === window.YT.PlayerState.PAUSED && r.isPlaying) {
              sendControl({ action: 'pause', position: cur, fromNative: true });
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
  }, [
    room?.code,
    room?.mediaType,
    room?.media?.videoId,
    ytMountTick,
    myUserId,
    authUser?.role,
    destroyYtPlayer,
    getSyncedTarget,
    applySyncToMedia,
    reportStatus,
    sendControl,
  ]);

  // Smooth two-tier drift correction loop (every 350ms)
  useEffect(() => {
    if (!room || room.mediaType === 'none') return undefined;
    const id = setInterval(() => {
      const r = roomRef.current;
      if (!r || seekingRef.current) return;
      const baseRate = Number(r.playbackRate) || 1;
      const target = getSyncedTarget(r);

      if (r.mediaType === 'audio' && partyAudioRef.current) {
        const el = partyAudioRef.current;
        const cur = el.currentTime || 0;
        setMediaTime(cur);
        if (Number.isFinite(el.duration) && el.duration > 0) setMediaDur(el.duration);

        if (r.isPlaying && !el.paused && el.readyState >= 3) {
          const drift = cur - target;
          const absDrift = Math.abs(drift);
          setDriftMs(Math.round(drift * 1000));

          if (absDrift > 1.2) {
            setRemoteGuard(450);
            setSyncStatus('syncing');
            try {
              el.currentTime = target;
            } catch {
              // ignore
            }
            el.playbackRate = baseRate;
            reportStatus('syncing', drift * 1000);
          } else if (absDrift > 0.18) {
            // Smooth micro-nudge to lock tightly without audible jump!
            const nudge = drift > 0 ? 0.96 : 1.04;
            el.playbackRate = baseRate * nudge;
            setSyncStatus('syncing');
            reportStatus('syncing', drift * 1000);
          } else {
            if (Math.abs(el.playbackRate - baseRate) > 0.005) el.playbackRate = baseRate;
            setSyncStatus('synced');
            reportStatus('synced', drift * 1000);
          }
        }
      } else if (r.mediaType === 'video-local' && partyVideoRef.current) {
        const el = partyVideoRef.current;
        const cur = el.currentTime || 0;
        setMediaTime(cur);
        if (Number.isFinite(el.duration) && el.duration > 0) setMediaDur(el.duration);

        if (r.isPlaying && !el.paused && el.readyState >= 3) {
          const drift = cur - target;
          const absDrift = Math.abs(drift);
          setDriftMs(Math.round(drift * 1000));
          if (absDrift > 1.25) {
            setRemoteGuard(450);
            setSyncStatus('syncing');
            try {
              el.currentTime = target;
            } catch {
              // ignore
            }
            el.playbackRate = baseRate;
          } else if (absDrift > 0.22) {
            el.playbackRate = baseRate * (drift > 0 ? 0.96 : 1.04);
            setSyncStatus('syncing');
          } else {
            if (Math.abs(el.playbackRate - baseRate) > 0.005) el.playbackRate = baseRate;
            setSyncStatus('synced');
            reportStatus('synced', drift * 1000);
          }
        }
      } else if (r.mediaType === 'video-youtube' && ytPlayerObjRef.current && ytReadyRef.current) {
        try {
          const cur = Number(ytPlayerObjRef.current.getCurrentTime?.() || 0);
          setMediaTime(cur);
          const d = Number(ytPlayerObjRef.current.getDuration?.() || 0);
          if (d > 0) setMediaDur(d);
          if (r.isPlaying) {
            const drift = cur - target;
            setDriftMs(Math.round(drift * 1000));
            if (Math.abs(drift) > 1.6) {
              setRemoteGuard(550);
              setSyncStatus('syncing');
              ytPlayerObjRef.current.seekTo?.(target, true);
            } else {
              setSyncStatus('synced');
              reportStatus('synced', drift * 1000);
            }
          }
        } catch {
          // ignore
        }
      }
    }, 350);
    return () => clearInterval(id);
  }, [room?.code, room?.mediaType, getSyncedTarget, reportStatus, setRemoteGuard]);

  const handleMediaEnded = useCallback(() => {
    const r = roomRef.current;
    if (!r || !r.media) return;
    const hostNow = r.hostId === myUserId || authUser?.role === 'admin';
    const mediaId = r.media.id;
    setTimeout(
      () => {
        if (roomRef.current?.media?.id === mediaId) {
          sendControl({
            action: 'next',
            fromEnded: true,
            expectedMediaId: mediaId,
          });
        }
      },
      hostNow ? 0 : 800
    );
  }, [myUserId, authUser?.role, sendControl]);

  const shareAudioItemToParty = useCallback(
    async (item, { queueOnly = false, playNext = false } = {}) => {
      if (!item || !canControl || !item.streamUrl) return;
      const media = {
        id: item.id,
        title: String(item.title || item.name || 'Untitled').replace(/\.[^/.]+$/, ''),
        artist: item.artist || 'Discover Artist',
        thumbnail: item.thumbnail || null,
        streamUrl: apiUrl(item.streamUrl),
        source: item.source || 'discover',
        duration: Number(item.duration) || 0,
      };
      await sendControl({
        action: queueOnly ? 'queue_add' : 'set_media',
        mediaType: 'audio',
        isPlaying: true,
        position: 0,
        playNext,
        media,
      });
      if (queueOnly) showToast(`Added "${media.title}" to room queue`, 'success');
    },
    [canControl, sendControl, showToast]
  );

  const shareTrackToParty = useCallback(
    async (track, { queueOnly = false, playNext = false } = {}) => {
      if (!track || !canControl) return;
      const media = buildTrackMedia(track, false);
      if (!media) return;
      await sendControl({
        action: queueOnly ? 'queue_add' : 'set_media',
        mediaType: 'audio',
        isPlaying: true,
        position: 0,
        playNext,
        media,
      });
      if (queueOnly) showToast(`Added "${media.title}" to room queue`, 'success');
    },
    [buildTrackMedia, canControl, sendControl, showToast]
  );

  const shareVideoToParty = useCallback(
    async (vid, { queueOnly = false } = {}) => {
      if (!vid || !canControl) return;
      await sendControl({
        action: queueOnly ? 'queue_add' : 'set_media',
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
    },
    [canControl, sendControl]
  );

  const shareYouTubeToParty = useCallback(
    async (videoId, title = 'YouTube Video', thumbnail = null, { queueOnly = false } = {}) => {
      if (!videoId || !canControl) return;
      await sendControl({
        action: queueOnly ? 'queue_add' : 'set_media',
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
    },
    [canControl, sendControl]
  );

  const handlePlayPause = useCallback(async () => {
    const r = roomRef.current;
    if (!r || !canControl || r.mediaType === 'none') return;
    const pos =
      r.mediaType === 'audio'
        ? partyAudioRef.current?.currentTime || 0
        : r.mediaType === 'video-local'
          ? partyVideoRef.current?.currentTime || 0
          : ytPlayerObjRef.current?.getCurrentTime?.() || mediaTime;
    await sendControl({ action: r.isPlaying ? 'pause' : 'play', position: pos });
  }, [canControl, mediaTime, sendControl]);

  const handleSeek = useCallback(
    async (targetPos) => {
      const r = roomRef.current;
      if (!r || !canControl || r.mediaType === 'none') return;
      const clamped = Math.max(0, Number(targetPos) || 0);
      setMediaTime(clamped);
      await sendControl({ action: 'seek', position: clamped });
    },
    [canControl, sendControl]
  );

  const handleSetRate = useCallback(
    async (rate) => {
      if (!canControl || !roomRef.current) return;
      await sendControl({ action: 'rate', playbackRate: Number(rate) || 1 });
    },
    [canControl, sendControl]
  );

  const handleNext = useCallback(async () => {
    if (!canControl || !roomRef.current) return;
    await sendControl({ action: 'next' });
  }, [canControl, sendControl]);

  const handlePrev = useCallback(async () => {
    if (!canControl || !roomRef.current) return;
    await sendControl({ action: 'prev' });
  }, [canControl, sendControl]);

  const handleCycleLoop = useCallback(async () => {
    const r = roomRef.current;
    if (!canControl || !r) return;
    const order = ['none', 'all', 'one'];
    const nextMode = order[(order.indexOf(r.loopMode || 'none') + 1) % order.length];
    await sendControl({ action: 'loop', loopMode: nextMode });
  }, [canControl, sendControl]);

  const handleForceResync = useCallback(async () => {
    await calibrateClock();
    if (roomRef.current) {
      applySyncToMedia(roomRef.current, true);
      showToast('Resynced to room!', 'success');
    }
  }, [calibrateClock, applySyncToMedia, showToast]);

  const handleSendChat = useCallback(
    async (text) => {
      const clean = String(text || '').trim();
      if (!clean || !roomRef.current) return;
      try {
        await auraApi.sendPartyChat(roomRef.current.code, {
          text: clean,
          kind: 'chat',
          ticket: joinTicketRef.current,
        });
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    [showToast]
  );

  const handleReaction = useCallback(async (emoji) => {
    if (!roomRef.current) return;
    try {
      await auraApi.sendPartyChat(roomRef.current.code, {
        text: emoji,
        kind: 'reaction',
        ticket: joinTicketRef.current,
      });
    } catch {
      // ignore
    }
  }, []);

  const handleCloseRoom = useCallback(async () => {
    if (!roomRef.current || !isHost) return;
    try {
      await auraApi.closePartyRoom(roomRef.current.code);
      disconnectRoom(true);
      showToast('Room closed.', 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }, [isHost, disconnectRoom, showToast]);

  const value = {
    rooms,
    loadingRooms,
    loadRooms,
    room,
    connected,
    reconnecting,
    messages,
    floatingReactions,
    autoplayBlocked,
    busyAction,
    passcodePrompt,
    setPasscodePrompt,
    mediaTime,
    setMediaTime,
    mediaDur,
    setMediaDur,
    localVolume,
    setLocalVolume,
    seeking,
    setSeeking,
    rttMs,
    driftMs,
    syncStatus,
    myUserId,
    isHost,
    canControl,
    currentAuraTrack,
    joinRoomByCode,
    createRoom,
    shareCurrentTrackToRoom,
    disconnectRoom,
    sendControl,
    shareTrackToParty,
    shareAudioItemToParty,
    shareVideoToParty,
    shareYouTubeToParty,
    handlePlayPause,
    handleSeek,
    handleSetRate,
    handleNext,
    handlePrev,
    handleCycleLoop,
    handleForceResync,
    handleSendChat,
    handleReaction,
    handleCloseRoom,
    registerVideoEl,
    registerYtContainer,
    handleMediaEnded,
    remoteGuardRef,
    partyAudioRef,
    partyVideoRef,
    setSyncStatus,
    reportStatus,
    applySyncToMedia,
  };

  return (
    <PartyContext.Provider value={value}>
      {children}
      {/* Persistent hidden room audio element so synced listening survives tab navigation */}
      <audio
        ref={partyAudioRef}
        crossOrigin="anonymous"
        preload="auto"
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) setMediaDur(e.currentTarget.duration);
          if (roomRef.current?.mediaType === 'audio') applySyncToMedia(roomRef.current, true);
        }}
        onWaiting={() => {
          if (roomRef.current?.mediaType === 'audio' && roomRef.current.isPlaying) {
            setSyncStatus('buffering');
            reportStatus('buffering', driftMs);
          }
        }}
        onCanPlay={() => {
          if (roomRef.current?.mediaType === 'audio' && syncStatus === 'buffering') {
            setSyncStatus('synced');
            reportStatus('synced', 0);
          }
        }}
        onEnded={handleMediaEnded}
      />
    </PartyContext.Provider>
  );
}

export function useParty() {
  const ctx = useContext(PartyContext);
  if (!ctx) throw new Error('useParty must be used within PartyProvider');
  return ctx;
}
