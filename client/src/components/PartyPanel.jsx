import React, { useEffect, useRef, useState } from 'react';
import { apiUrl, auraApi } from '../api/auraApi';
import { formatTime, useAura } from '../context/AuraContext';
import { extractYtId, useParty } from '../context/PartyContext';

const REACTIONS = ['🔥', '❤️', '🎵', '👏', '😂', '✨'];
const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

export default function PartyPanel({ compact = false }) {
  const { authUser, library, dbConnected, showToast } = useAura();
  const {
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
    partyVideoRef,
    applySyncToMedia,
  } = useParty();

  // Lobby form state
  const [roomNameInput, setRoomNameInput] = useState('');
  const [allowGuestControl, setAllowGuestControl] = useState(true);
  const [isPrivate, setIsPrivate] = useState(true);
  const [createPasscode, setCreatePasscode] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joinPasscodeInput, setJoinPasscodeInput] = useState('');

  // Room UI state
  const [chatText, setChatText] = useState('');
  const [sideTab, setSideTab] = useState('chat'); // 'chat' | 'queue'
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPasscode, setSettingsPasscode] = useState('');
  const [pickerTab, setPickerTab] = useState('songs'); // 'songs' | 'discover' | 'videos' | 'youtube'
  const [songQuery, setSongQuery] = useState('');
  const [discoverSource, setDiscoverSource] = useState('audius');
  const [discoverQuery, setDiscoverQuery] = useState('');
  const [discoverResults, setDiscoverResults] = useState([]);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [localVideos, setLocalVideos] = useState([]);
  const [ytInput, setYtInput] = useState('');
  const [ytSearchResults, setYtSearchResults] = useState([]);
  const [ytSearching, setYtSearching] = useState(false);

  const chatEndRef = useRef(null);
  const videoElRef = useRef(null);
  const ytContainerRef = useRef(null);

  // Refresh lobby rooms periodically while in lobby
  useEffect(() => {
    if (!room) {
      loadRooms();
      const id = setInterval(loadRooms, 12000);
      return () => clearInterval(id);
    }
    return undefined;
  }, [room, loadRooms]);

  // Load local videos when entering room
  useEffect(() => {
    if (!room || !dbConnected) return;
    auraApi
      .getVideos()
      .then((d) => setLocalVideos(d.videos || []))
      .catch(() => {});
  }, [room?.code, dbConnected]);

  // Register video / YT DOM nodes with persistent PartyContext
  useEffect(() => {
    registerVideoEl(room?.mediaType === 'video-local' ? videoElRef.current : null);
    return () => registerVideoEl(null);
  }, [room?.code, room?.mediaType, room?.media?.id, registerVideoEl]);

  useEffect(() => {
    registerYtContainer(room?.mediaType === 'video-youtube' ? ytContainerRef.current : null);
    return () => registerYtContainer(null);
  }, [room?.code, room?.mediaType, room?.media?.videoId, registerYtContainer]);

  // Scroll chat to bottom
  useEffect(() => {
    if (sideTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, sideTab]);

  // Load Discover tab when opened for the first time
  useEffect(() => {
    if (!room || pickerTab !== 'discover' || discoverResults.length > 0) return;
    runDiscoverSearch('', discoverSource);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.code, pickerTab]);

  const runDiscoverSearch = async (q = discoverQuery, src = discoverSource) => {
    setDiscoverLoading(true);
    try {
      const data = await auraApi.discoverMusic({
        source: src,
        q: q.trim(),
        tag: q.trim() ? '' : 'trending',
      });
      setDiscoverResults(data.results || []);
    } catch (err) {
      setDiscoverResults([]);
      showToast(err.message || 'Discover search failed.', 'error');
    } finally {
      setDiscoverLoading(false);
    }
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

  const handleSubmitChat = async (e) => {
    e?.preventDefault();
    const text = chatText.trim();
    if (!text) return;
    setChatText('');
    await handleSendChat(text);
  };

  const copyText = (text, label) => {
    navigator.clipboard?.writeText(text).then(
      () => showToast(`Copied ${label}!`, 'success'),
      () => showToast(`${label}: ${text}`, 'info')
    );
  };

  const handleCreate = async (shareCurrent = false) => {
    await createRoom({
      name: roomNameInput.trim() || `${authUser?.displayName || authUser?.username || 'Aura'}'s Room`,
      allowGuestControl,
      isPrivate,
      passcode: createPasscode,
      shareCurrentSong: shareCurrent,
    });
    setRoomNameInput('');
    setCreatePasscode('');
  };

  const filteredSongs = library.filter((t) => {
    const q = songQuery.trim().toLowerCase();
    if (!q) return true;
    return t.name.toLowerCase().includes(q) || (t.artist && t.artist.toLowerCase().includes(q));
  });

  const canShareCurrent = Boolean(
    currentAuraTrack && !currentAuraTrack.localFile && !String(currentAuraTrack.streamUrl || '').startsWith('blob:')
  );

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
              Create a synced room or join with a code so everyone hears the exact same beat,
              shares a live queue, and chats in real time.
            </p>
          </div>
        </div>

        {/* Passcode prompt when joining a locked room */}
        {passcodePrompt && (
          <div className="party-passcode-banner">
            <div className="party-pb-info">
              <i className="fas fa-lock" />
              <div>
                <strong>Room {passcodePrompt.code} requires a passcode</strong>
                {passcodePrompt.error && <small className="party-err">{passcodePrompt.error}</small>}
              </div>
            </div>
            <form
              className="party-pb-form"
              onSubmit={(e) => {
                e.preventDefault();
                joinRoomByCode(passcodePrompt.code, joinPasscodeInput);
              }}
            >
              <input
                type="password"
                className="party-input small"
                placeholder="Enter passcode"
                value={joinPasscodeInput}
                autoFocus
                onChange={(e) => setJoinPasscodeInput(e.target.value)}
              />
              <button type="submit" className="party-btn primary small" disabled={busyAction || !joinPasscodeInput.trim()}>
                Unlock
              </button>
              <button
                type="button"
                className="party-btn ghost small"
                onClick={() => {
                  setPasscodePrompt(null);
                  setJoinPasscodeInput('');
                }}
              >
                Cancel
              </button>
            </form>
          </div>
        )}

        <div className="party-lobby-grid">
          {/* Create Room */}
          <div className="party-card">
            <h3>
              <i className="fas fa-plus-circle" /> Create a Room
            </h3>
            <input
              type="text"
              className="party-input"
              placeholder="Room name (e.g. Late Night Vibes)"
              value={roomNameInput}
              maxLength={60}
              onChange={(e) => setRoomNameInput(e.target.value)}
            />
            <div className="party-option-grid">
              <label className="party-check">
                <input
                  type="checkbox"
                  checked={allowGuestControl}
                  onChange={(e) => setAllowGuestControl(e.target.checked)}
                />
                <span>Everyone can control playback &amp; queue</span>
              </label>
              <label className="party-check">
                <input
                  type="checkbox"
                  checked={isPrivate}
                  onChange={(e) => setIsPrivate(e.target.checked)}
                />
                <span>Private room (join by code / invite only)</span>
              </label>
            </div>
            <input
              type="password"
              className="party-input small"
              placeholder="Optional passcode (leave blank for open room)"
              value={createPasscode}
              maxLength={24}
              onChange={(e) => setCreatePasscode(e.target.value)}
            />
            <div className="party-btn-row">
              <button
                type="button"
                className="party-btn primary"
                disabled={busyAction}
                onClick={() => handleCreate(false)}
              >
                <i className="fas fa-tower-broadcast" /> Create Room
              </button>
              {canShareCurrent && (
                <button
                  type="button"
                  className="party-btn secondary"
                  disabled={busyAction}
                  onClick={() => handleCreate(true)}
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
                if (e.key === 'Enter') joinRoomByCode(joinCodeInput, joinPasscodeInput);
              }}
            />
            <input
              type="password"
              className="party-input small"
              placeholder="Passcode (only if room is locked)"
              value={joinPasscodeInput}
              maxLength={24}
              onChange={(e) => setJoinPasscodeInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') joinRoomByCode(joinCodeInput, joinPasscodeInput);
              }}
            />
            <button
              type="button"
              className="party-btn primary"
              disabled={busyAction || !joinCodeInput.trim()}
              onClick={() => joinRoomByCode(joinCodeInput, joinPasscodeInput)}
            >
              <i className="fas fa-headphones" /> Join Room
            </button>
          </div>
        </div>

        {/* Your Rooms (private — other users must join with code or invite link) */}
        <div className="party-rooms-section">
          <div className="party-section-head">
            <h3>
              <i className="fas fa-lock" /> Your Rooms ({rooms.length})
            </h3>
            <button type="button" className="party-btn ghost small" onClick={loadRooms}>
              <i className={`fas fa-rotate${loadingRooms ? ' fa-spin' : ''}`} /> Refresh
            </button>
          </div>

          {rooms.length === 0 ? (
            <div className="party-empty">
              <i className="fas fa-lock" />
              <p>Rooms are private — other users can only join using your room code or invite link.</p>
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
                    <strong>
                      {r.name}{' '}
                      {r.hasPasscode && <i className="fas fa-lock party-inline-icon" title="Passcode protected" />}
                      {r.isPrivate && <i className="fas fa-eye-slash party-inline-icon" title="Private room" />}
                    </strong>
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
                      disabled={busyAction}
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
  const queue = room.queue || [];
  const queueIndex = typeof room.queueIndex === 'number' ? room.queueIndex : -1;
  const loopMode = room.loopMode || 'none';
  const playbackRate = Number(room.playbackRate) || 1;
  const syncLabel = !connected
    ? reconnecting
      ? 'RECONNECTING'
      : 'CONNECTING'
    : syncStatus === 'buffering'
      ? 'BUFFERING'
      : syncStatus === 'blocked'
        ? 'TAP TO PLAY'
        : syncStatus === 'syncing'
          ? 'SYNCING'
          : `IN SYNC${rttMs !== null ? ` · ${rttMs}ms` : ''}`;

  const memberStatusLabel = (state) => {
    if (state === 'buffering') return { text: 'Buffering', cls: 'warn' };
    if (state === 'syncing') return { text: 'Syncing', cls: 'info' };
    if (state === 'blocked') return { text: 'Muted/Tap', cls: 'warn' };
    return { text: 'Synced', cls: 'ok' };
  };

  return (
    <div className={`party-wrap in-room${compact ? ' compact' : ''}`}>
      {/* Room Header */}
      <div className="party-room-header">
        <div className="party-rh-left">
          <span className={`party-live-dot${connected ? ' on' : ''}`}>
            {connected ? 'LIVE' : 'OFFLINE'}
          </span>
          <div className="party-rh-title">
            <h2>
              {room.name}{' '}
              {room.isPrivate && <i className="fas fa-eye-slash party-inline-icon" title="Private" />}
              {room.hasPasscode && <i className="fas fa-lock party-inline-icon" title="Passcode protected" />}
            </h2>
            <span className="party-rh-sub">
              <button
                type="button"
                className="party-code-chip"
                onClick={() => copyText(room.code, 'room code')}
              >
                <i className="fas fa-copy" /> {room.code}
              </button>
              <span className={`party-sync-pill ${syncStatus}${!connected ? ' offline' : ''}`} title={`Clock drift: ${driftMs}ms`}>
                <i className={`fas ${syncStatus === 'buffering' ? 'fa-spinner fa-spin' : syncStatus === 'syncing' ? 'fa-arrows-rotate fa-spin' : 'fa-wave-square'}`} />{' '}
                {syncLabel}
              </span>
              <span>
                {room.memberCount} {room.memberCount === 1 ? 'listener' : 'listeners'}
              </span>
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
              className={`party-btn ghost small${settingsOpen ? ' active' : ''}`}
              title="Room settings"
              onClick={() => setSettingsOpen((p) => !p)}
            >
              <i className="fas fa-gear" />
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

      {/* Host Room Settings Drawer */}
      {isHost && settingsOpen && (
        <div className="party-settings-bar">
          <label className="party-check">
            <input
              type="checkbox"
              checked={Boolean(room.allowGuestControl)}
              onChange={() =>
                sendControl({ action: 'settings', allowGuestControl: !room.allowGuestControl })
              }
            />
            <span>Allow guests to control</span>
          </label>
          <label className="party-check">
            <input
              type="checkbox"
              checked={Boolean(room.isPrivate)}
              onChange={() => sendControl({ action: 'settings', isPrivate: !room.isPrivate })}
            />
            <span>Private (hide from lobby)</span>
          </label>
          <div className="party-settings-pass">
            <input
              type="password"
              className="party-input small"
              placeholder={room.hasPasscode ? 'New passcode (blank clears)' : 'Set passcode'}
              value={settingsPasscode}
              onChange={(e) => setSettingsPasscode(e.target.value)}
            />
            <button
              type="button"
              className="party-btn secondary small"
              onClick={() => {
                sendControl({ action: 'settings', passcode: settingsPasscode });
                setSettingsPasscode('');
                showToast(settingsPasscode ? 'Passcode updated!' : 'Passcode removed.', 'success');
              }}
            >
              Save
            </button>
          </div>
        </div>
      )}

      {/* Main Sync Stage + Sidebar */}
      <div className="party-room-grid">
        <div className="party-stage-col">
          {/* Synchronized Player Stage */}
          <div className="party-stage">
            <div className="party-floating-layer" aria-hidden="true">
              {floatingReactions.map((r) => (
                <span key={r.id} className="party-float-emoji" style={{ left: `${r.left}%` }}>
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
                <p>Everyone in room <b>{room.code}</b> will hear it in real-time sync.</p>
                {canShareCurrent && canControl && (
                  <button
                    type="button"
                    className="party-btn primary"
                    onClick={() => shareTrackToParty(currentAuraTrack)}
                  >
                    <i className="fas fa-play" /> Play My Current Song
                  </button>
                )}
              </div>
            )}

            {room.mediaType === 'audio' && room.media && (
              <div className="party-audio-stage">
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
                  <p>
                    {room.media.artist || 'Aura Music'}
                    {room.media.source ? ` · ${room.media.source}` : ''}
                  </p>
                </div>
              </div>
            )}

            {room.mediaType === 'video-local' && room.media && (
              <div className="party-video-stage">
                <video
                  ref={videoElRef}
                  src={apiUrl(room.media.streamUrl || `/api/videos/${encodeURIComponent(room.media.id)}/stream`)}
                  playsInline
                  controls={canControl}
                  onLoadedMetadata={(e) => {
                    if (Number.isFinite(e.currentTarget.duration)) setMediaDur(e.currentTarget.duration);
                    applySyncToMedia(room, true);
                  }}
                  onEnded={handleMediaEnded}
                  onPlay={() => {
                    if (!remoteGuardRef.current && canControl && !room.isPlaying) {
                      sendControl({
                        action: 'play',
                        position: partyVideoRef.current?.currentTime || 0,
                        fromNative: true,
                      });
                    }
                  }}
                  onPause={() => {
                    if (!remoteGuardRef.current && canControl && room.isPlaying) {
                      sendControl({
                        action: 'pause',
                        position: partyVideoRef.current?.currentTime || 0,
                        fromNative: true,
                      });
                    }
                  }}
                  onSeeked={() => {
                    if (!remoteGuardRef.current && canControl) {
                      sendControl({
                        action: 'seek',
                        position: partyVideoRef.current?.currentTime || 0,
                        fromNative: true,
                      });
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
                    title="Previous track"
                    onClick={handlePrev}
                  >
                    <i className="fas fa-backward-step" />
                  </button>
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
                    title={room.isPlaying ? 'Pause for everyone' : 'Play for everyone'}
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
                    disabled={!canControl}
                    title="Next track"
                    onClick={handleNext}
                  >
                    <i className="fas fa-forward-step" />
                  </button>
                  <button
                    type="button"
                    className={`party-icon-btn${loopMode !== 'none' ? ' active' : ''}`}
                    disabled={!canControl}
                    title={`Loop: ${loopMode}`}
                    onClick={handleCycleLoop}
                  >
                    <i className={`fas ${loopMode === 'one' ? 'fa-1' : 'fa-repeat'}`} />
                  </button>
                  <button
                    type="button"
                    className="party-icon-btn"
                    title="Force resync to server clock"
                    onClick={handleForceResync}
                  >
                    <i className="fas fa-arrows-rotate" />
                  </button>
                </div>

                <div className="party-ctrl-right">
                  <select
                    className="party-speed-select"
                    value={playbackRate}
                    disabled={!canControl}
                    title="Synced playback speed"
                    onChange={(e) => handleSetRate(e.target.value)}
                  >
                    {SPEED_OPTIONS.map((sp) => (
                      <option key={sp} value={sp}>
                        {sp}x
                      </option>
                    ))}
                  </select>
                  <div className="party-vol-wrap">
                    <i className={`fas ${localVolume === 0 ? 'fa-volume-mute' : 'fa-volume-high'}`} />
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.02"
                      value={localVolume}
                      title="Your personal volume (does not affect others)"
                      onChange={(e) => setLocalVolume(Number(e.target.value))}
                    />
                  </div>
                </div>
              </div>
              {!canControl && (
                <p className="party-locked-note">
                  <i className="fas fa-lock" /> Playback is locked to host {room.hostName}.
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

          {/* Media Picker (Songs, Discover, Local Videos, YouTube) */}
          {canControl && (
            <div className="party-picker">
              <div className="party-picker-tabs four">
                <button
                  type="button"
                  className={pickerTab === 'songs' ? 'active' : ''}
                  onClick={() => setPickerTab('songs')}
                >
                  <i className="fas fa-music" /> Library
                </button>
                <button
                  type="button"
                  className={pickerTab === 'discover' ? 'active' : ''}
                  onClick={() => setPickerTab('discover')}
                >
                  <i className="fas fa-compass" /> Discover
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
                    {filteredSongs.slice(0, 40).map((t) => {
                      const localOnly = Boolean(t.localFile || String(t.streamUrl || '').startsWith('blob:'));
                      return (
                        <div
                          key={t.id}
                          className={`party-pick-item${room.media?.id === t.id ? ' active' : ''}${localOnly ? ' local-only' : ''}`}
                        >
                          {t.thumbnail && !String(t.thumbnail).startsWith('blob:') ? (
                            <img src={t.thumbnail} alt="" />
                          ) : (
                            <span className="ppi-icon"><i className="fas fa-music" /></span>
                          )}
                          <div
                            className="ppi-meta"
                            onClick={() => shareTrackToParty(t)}
                          >
                            <strong>{t.name.replace(/\.[^/.]+$/, '')}</strong>
                            <span>
                              {t.artist || 'Unknown Artist'}
                              {localOnly ? ' · Local-only (upload to share)' : ''}
                            </span>
                          </div>
                          {!localOnly && (
                            <div className="ppi-actions">
                              <button
                                type="button"
                                className="ppi-btn"
                                title="Add to room queue"
                                onClick={() => shareTrackToParty(t, { queueOnly: true })}
                              >
                                <i className="fas fa-plus" />
                              </button>
                              <button
                                type="button"
                                className="ppi-btn play"
                                title="Play now for everyone"
                                onClick={() => shareTrackToParty(t)}
                              >
                                <i className="fas fa-play" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              {pickerTab === 'discover' && (
                <>
                  <div className="party-yt-search-row">
                    <select
                      className="party-speed-select"
                      value={discoverSource}
                      onChange={(e) => {
                        setDiscoverSource(e.target.value);
                        runDiscoverSearch(discoverQuery, e.target.value);
                      }}
                    >
                      <option value="audius">Audius</option>
                      <option value="jamendo">Jamendo</option>
                      <option value="archive">Archive</option>
                      <option value="deezer">Deezer</option>
                    </select>
                    <input
                      type="text"
                      className="party-input small"
                      placeholder="Search tracks to play together..."
                      value={discoverQuery}
                      onChange={(e) => setDiscoverQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') runDiscoverSearch();
                      }}
                    />
                    <button
                      type="button"
                      className="party-btn primary small"
                      disabled={discoverLoading}
                      onClick={() => runDiscoverSearch()}
                    >
                      {discoverLoading ? '...' : 'Go'}
                    </button>
                  </div>
                  <div className="party-picker-list">
                    {discoverResults.length === 0 && !discoverLoading ? (
                      <p className="party-muted">Search free music tracks to sync with your room.</p>
                    ) : (
                      discoverResults.slice(0, 25).map((item) => (
                        <div
                          key={item.id}
                          className={`party-pick-item${room.media?.id === item.id ? ' active' : ''}`}
                        >
                          {item.thumbnail ? (
                            <img src={item.thumbnail} alt="" />
                          ) : (
                            <span className="ppi-icon"><i className="fas fa-compact-disc" /></span>
                          )}
                          <div
                            className="ppi-meta"
                            onClick={() => shareAudioItemToParty(item)}
                          >
                            <strong>{item.name}</strong>
                            <span>{item.artist || discoverSource}</span>
                          </div>
                          <div className="ppi-actions">
                            <button
                              type="button"
                              className="ppi-btn"
                              title="Add to room queue"
                              onClick={() => shareAudioItemToParty(item, { queueOnly: true })}
                            >
                              <i className="fas fa-plus" />
                            </button>
                            <button
                              type="button"
                              className="ppi-btn play"
                              title="Play now"
                              onClick={() => shareAudioItemToParty(item)}
                            >
                              <i className="fas fa-play" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}

              {pickerTab === 'videos' && (
                <div className="party-picker-list">
                  {localVideos.length === 0 ? (
                    <p className="party-muted">No uploaded videos yet. Upload in Video Studio first.</p>
                  ) : (
                    localVideos.map((v) => (
                      <div
                        key={v.id}
                        className={`party-pick-item${room.media?.id === v.id ? ' active' : ''}`}
                      >
                        <span className="ppi-icon"><i className="fas fa-film" /></span>
                        <div className="ppi-meta" onClick={() => shareVideoToParty(v)}>
                          <strong>{v.title || v.fileName}</strong>
                          <span>{v.artist || 'Local Video'}</span>
                        </div>
                        <div className="ppi-actions">
                          <button
                            type="button"
                            className="ppi-btn"
                            title="Add to queue"
                            onClick={() => shareVideoToParty(v, { queueOnly: true })}
                          >
                            <i className="fas fa-plus" />
                          </button>
                          <button
                            type="button"
                            className="ppi-btn play"
                            title="Play now"
                            onClick={() => shareVideoToParty(v)}
                          >
                            <i className="fas fa-play" />
                          </button>
                        </div>
                      </div>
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
                    {ytSearchResults.map((item) => {
                      const vid = item.videoId || item.id;
                      return (
                        <div key={vid} className="party-pick-item">
                          {item.thumbnail ? (
                            <img src={item.thumbnail} alt="" />
                          ) : (
                            <span className="ppi-icon"><i className="fab fa-youtube" /></span>
                          )}
                          <div
                            className="ppi-meta"
                            onClick={() => shareYouTubeToParty(vid, item.title || 'YouTube Video', item.thumbnail)}
                          >
                            <strong>{item.title}</strong>
                            <span>{item.channelTitle || 'YouTube'}</span>
                          </div>
                          <div className="ppi-actions">
                            <button
                              type="button"
                              className="ppi-btn"
                              title="Add to queue"
                              onClick={() =>
                                shareYouTubeToParty(vid, item.title || 'YouTube Video', item.thumbnail, {
                                  queueOnly: true,
                                })
                              }
                            >
                              <i className="fas fa-plus" />
                            </button>
                            <button
                              type="button"
                              className="ppi-btn play"
                              title="Play now"
                              onClick={() => shareYouTubeToParty(vid, item.title || 'YouTube Video', item.thumbnail)}
                            >
                              <i className="fas fa-play" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Members + Chat/Queue Column */}
        <div className="party-side-col">
          <div className="party-members-card">
            <h3>
              <i className="fas fa-user-group" /> Listening ({room.memberCount})
            </h3>
            <div className="party-members-list">
              {(room.members || []).map((m) => {
                const st = memberStatusLabel(m.syncState);
                return (
                  <div key={m.userId} className="party-member-row">
                    <div className="party-mem-avatar">
                      {m.avatar ? (
                        <img src={m.avatar} alt="" />
                      ) : (
                        (m.displayName || m.username || 'U').charAt(0).toUpperCase()
                      )}
                    </div>
                    <div className="party-mem-info">
                      <span className="party-mem-name">{m.displayName}</span>
                      <small className={`party-mem-state ${st.cls}`}>
                        {st.text}
                        {typeof m.rttMs === 'number' ? ` · ${m.rttMs}ms` : ''}
                      </small>
                    </div>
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
                );
              })}
            </div>
          </div>

          <div className="party-chat-card">
            <div className="party-side-tabs">
              <button
                type="button"
                className={sideTab === 'chat' ? 'active' : ''}
                onClick={() => setSideTab('chat')}
              >
                <i className="fas fa-comments" /> Chat
              </button>
              <button
                type="button"
                className={sideTab === 'queue' ? 'active' : ''}
                onClick={() => setSideTab('queue')}
              >
                <i className="fas fa-list-ul" /> Queue ({queue.length})
              </button>
            </div>

            {sideTab === 'chat' ? (
              <>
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
                <form className="party-chat-form" onSubmit={handleSubmitChat}>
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
              </>
            ) : (
              <div className="party-queue-wrap">
                {queue.length > 1 && canControl && (
                  <div className="party-queue-head">
                    <span>Shared playlist</span>
                    <button
                      type="button"
                      className="party-link-btn"
                      onClick={() => sendControl({ action: 'queue_clear' })}
                    >
                      Clear upcoming
                    </button>
                  </div>
                )}
                {queue.length === 0 ? (
                  <p className="party-muted">Queue is empty. Tap + on any song to queue it next!</p>
                ) : (
                  <div className="party-queue-list">
                    {queue.map((q, idx) => {
                      const active = idx === queueIndex;
                      return (
                        <div key={q.queueId} className={`party-queue-item${active ? ' active' : ''}`}>
                          <button
                            type="button"
                            className="pqi-play"
                            disabled={!canControl}
                            title={active ? 'Currently playing' : 'Play this track'}
                            onClick={() => sendControl({ action: 'queue_play', queueId: q.queueId })}
                          >
                            <i className={`fas ${active ? (room.isPlaying ? 'fa-volume-high' : 'fa-pause') : 'fa-play'}`} />
                          </button>
                          <div className="pqi-meta">
                            <strong>{q.media?.title || 'Untitled'}</strong>
                            <span>
                              {q.media?.artist || q.mediaType} · by {q.addedBy}
                            </span>
                          </div>
                          {canControl && (
                            <div className="pqi-actions">
                              {idx > 0 && (
                                <button
                                  type="button"
                                  title="Move up"
                                  onClick={() =>
                                    sendControl({ action: 'queue_move', fromIndex: idx, toIndex: idx - 1 })
                                  }
                                >
                                  <i className="fas fa-chevron-up" />
                                </button>
                              )}
                              {idx < queue.length - 1 && (
                                <button
                                  type="button"
                                  title="Move down"
                                  onClick={() =>
                                    sendControl({ action: 'queue_move', fromIndex: idx, toIndex: idx + 1 })
                                  }
                                >
                                  <i className="fas fa-chevron-down" />
                                </button>
                              )}
                              <button
                                type="button"
                                title="Remove from queue"
                                onClick={() => sendControl({ action: 'queue_remove', queueId: q.queueId })}
                              >
                                <i className="fas fa-xmark" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
