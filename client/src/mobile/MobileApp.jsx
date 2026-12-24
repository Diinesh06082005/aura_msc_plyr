import React, { useEffect, useRef, useState } from 'react';
import { auraApi } from '../api/auraApi';
import EarbudsPanel from '../components/EarbudsPanel';
import PartyPanel from '../components/PartyPanel';
import { formatTime, THEMES, useAura } from '../context/AuraContext';
import { useParty } from '../context/PartyContext';
import { LANGUAGES } from '../i18n/translations';

const GENRE_TAGS = [
  { id: 'trending', label: 'Trending' },
  { id: 'pop', label: 'Pop' },
  { id: 'lofi', label: 'Lo-Fi' },
  { id: 'rock', label: 'Rock' },
  { id: 'electronic', label: 'Electronic' },
  { id: 'hiphop', label: 'Hip-Hop' },
  { id: 'jazz', label: 'Jazz' },
  { id: 'ambient', label: 'Ambient' },
];

const DISCOVER_SOURCES = [
  { id: 'audius', label: 'Audius' },
  { id: 'archive', label: 'Archive' },
  { id: 'radio', label: 'Radio' },
  { id: 'itunes', label: 'iTunes' },
  { id: 'deezer', label: 'Deezer' },
  { id: 'jamendo', label: 'Jamendo' },
];

const SLEEP_MINUTES = [null, 5, 15, 30, 60, 'end-of-track'];

export default function MobileApp() {
  const {
    userName,
    userEmail,
    userProfilePic,
    saveProfile,
    library,
    playlists,
    recents,
    dbConnected,
    queue,
    currentIndex,
    isPlaying,
    isShuffle,
    repeatMode,
    currentTime,
    duration,
    hasAudioSrc,
    currentTrackMetadata,
    settings,
    updateSettings,
    playFromList,
    playTrackByName,
    togglePlayPause,
    playNext,
    playPrev,
    seek,
    toggleShuffle,
    toggleRepeat,
    toggleLike,
    addToQueue,
    playNextInQueue,
    removeFromQueue,
    moveQueueItem,
    jumpToQueueIndex,
    addRemoteTrack,
    deleteTrack,
    downloadTrack,
    uploadLocalFiles,
    uploadTrackToCloud,
    openAiLyrics,
    openAiInsights,
    setCreatePlaylistModal,
    setAddToPlaylistModal,
    setEditTrackModal,
    isEarbudsActive,
    earbudsDeviceName,
    toggleSpatialAudio,
    sleepTimerMode,
    setSleepTimerMode,
    sleepSecondsLeft,
    viewportIsMobile,
    setUiMode,
    language,
    setLanguage,
    logout,
    authUser,
    partyInviteCode,
    t,
    showToast,
  } = useAura();
  const { room: activePartyRoom, connected: partyConnected, canControl: canControlParty, handlePlayPause: handlePartyPlayPause } = useParty();

  const [tab, setTab] = useState(partyInviteCode ? 'party' : 'home');
  useEffect(() => {
    if (partyInviteCode) setTab('party');
  }, [partyInviteCode]);
  const [playerExpanded, setPlayerExpanded] = useState(false);
  const [carMode, setCarMode] = useState(false);
  const [activeSheet, setActiveSheet] = useState(null); // 'earbuds' | 'queue' | 'sleep' | 'track'
  const [sheetTrack, setSheetTrack] = useState(null);
  const mobContentRef = useRef(null);

  useEffect(() => {
    if (mobContentRef.current) mobContentRef.current.scrollTop = 0;
  }, [tab]);

  // Library tab state
  const [libFilter, setLibFilter] = useState('all');
  const [libQuery, setLibQuery] = useState('');
  const [selectedPlaylistName, setSelectedPlaylistName] = useState(null);
  const fileRef = useRef(null);
  const cloudFileRef = useRef(null);

  // Discover tab state
  const [discSource, setDiscSource] = useState('audius');
  const [discQuery, setDiscQuery] = useState('');
  const [discTag, setDiscTag] = useState('trending');
  const [discResults, setDiscResults] = useState([]);
  const [discLoading, setDiscLoading] = useState(false);

  // Profile tab state
  const [nameDraft, setNameDraft] = useState(userName || '');
  const avatarFileRef = useRef(null);

  useEffect(() => {
    setNameDraft(userName || '');
  }, [userName]);

  const handleAvatarUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      saveProfile({ userProfilePic: ev.target.result });
      showToast('Profile picture updated!', 'success');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Touch gesture refs for swipe left/right/down on Now Playing
  const touchStartRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    if (tab !== 'discover') return;
    setDiscLoading(true);
    auraApi
      .discoverMusic({ source: discSource, tag: discTag || 'trending', q: discQuery.trim() })
      .then((d) => setDiscResults(d.results || []))
      .catch((err) => {
        setDiscResults([]);
        showToast(err.message || `Could not load ${discSource}.`, 'error');
      })
      .finally(() => setDiscLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, discSource]);

  const currentTrack = currentIndex > -1 ? queue[currentIndex] : null;
  const artwork = currentTrackMetadata.picture || currentTrack?.thumbnail || null;
  const likedSet = new Set(playlists['Liked Songs']?.tracks || []);
  const isCurrentLiked = currentTrack ? likedSet.has(currentTrack.id) : false;
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const loadTag = async (tag) => {
    setDiscTag(tag);
    setDiscQuery('');
    setDiscLoading(true);
    try {
      const d = await auraApi.discoverMusic({ source: discSource, tag });
      setDiscResults(d.results || []);
    } catch (err) {
      setDiscResults([]);
      showToast(err.message || 'Could not load tracks.', 'error');
    } finally {
      setDiscLoading(false);
    }
  };

  const searchDiscover = async () => {
    const q = discQuery.trim();
    if (!q) return loadTag('trending');
    setDiscTag('');
    setDiscLoading(true);
    try {
      const d = await auraApi.discoverMusic({ source: discSource, q, tag: '' });
      setDiscResults(d.results || []);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setDiscLoading(false);
    }
  };

  const playDiscoverItem = async (item) => {
    const mapped = {
      id: item.id,
      name: item.name,
      artist: item.artist || 'Unknown Artist',
      album: item.album || '',
      genre: item.genre || '',
      source: item.source || discSource,
      streamUrl: item.streamUrl,
      thumbnail: item.thumbnail || null,
      duration: Number(item.duration) || 0,
    };
    const idx = library.findIndex((t) => t.id === mapped.id);
    if (idx > -1) {
      playFromList(library, idx);
      setPlayerExpanded(true);
      return;
    }
    const { track } = await addRemoteTrack(mapped);
    const updated = [...library, track];
    playFromList(updated, updated.length - 1);
    setPlayerExpanded(true);
  };

  const handleArtTouchStart = (e) => {
    const t = e.touches?.[0];
    if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleArtTouchEnd = (e) => {
    const t = e.changedTouches?.[0];
    if (!t) return;
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) playNext(false);
      else playPrev();
    } else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) {
      setPlayerExpanded(false);
    }
  };

  const getFilteredLibrary = () => {
    let base = library;
    if (selectedPlaylistName && playlists[selectedPlaylistName]) {
      const ids = new Set(playlists[selectedPlaylistName].tracks);
      base = library.filter((t) => ids.has(t.id));
    } else if (libFilter === 'liked') {
      base = library.filter((t) => likedSet.has(t.id));
    } else if (libFilter === 'local' || libFilter === 'jamendo' || libFilter === 'youtube') {
      base = library.filter((t) => t.source === libFilter);
    }
    const q = libQuery.trim().toLowerCase();
    if (q) {
      base = base.filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          (t.artist && t.artist.toLowerCase().includes(q))
      );
    }
    return base;
  };

  const openTrackMenu = (e, track) => {
    e.stopPropagation();
    setSheetTrack(track);
    setActiveSheet('track');
  };

  const hasMiniPlayer = Boolean(hasAudioSrc && currentTrack && !playerExpanded);
  const filteredLib = getFilteredLibrary();
  const greeting = (() => {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  })();

  return (
    <div className={`mobile-host${viewportIsMobile ? ' native-full' : ' phone-preview'}`}>
      {!viewportIsMobile && (
        <div className="mobile-preview-badge">
          <span><i className="fas fa-mobile-screen-button" /> Mobile Preview Mode</span>
          <button onClick={() => setUiMode('desktop')}>
            <i className="fas fa-desktop" /> Back to Desktop
          </button>
        </div>
      )}

      <div className="mobile-frame">
        {/* Top Mobile Header */}
        <header className="mob-header">
          <div className="mob-brand">
            <span className="mob-logo">AURA</span>
            {isEarbudsActive && (
              <button className="mob-eb-chip" onClick={() => setActiveSheet('earbuds')}>
                <i className="fas fa-headphones" />
                <span>{earbudsDeviceName || 'Earbuds'}</span>
              </button>
            )}
          </div>
          <div className="mob-header-actions">
            <button
              type="button"
              className={`mob-icon-btn${settings.skeletonMode ? ' skel-active' : ''}`}
              title={settings.skeletonMode ? 'Skeleton Mode ON' : 'Enable Skeleton / Lite Mode'}
              onClick={() => {
                const next = !settings.skeletonMode;
                updateSettings({ skeletonMode: next });
                showToast(
                  next ? 'Skeleton Mode ON — low graphics, fast mode.' : 'Full graphics restored.',
                  'info'
                );
              }}
            >
              <i className="fas fa-bolt" />
            </button>
            <button
              className="mob-icon-btn"
              title="Earbuds Hub"
              onClick={() => setActiveSheet('earbuds')}
            >
              <i className={`fas fa-headphones${isEarbudsActive ? ' eb-glow-icon' : ''}`} />
            </button>
            <button
              className="mob-icon-btn"
              title="Switch to Desktop"
              onClick={() => setUiMode('desktop')}
            >
              <i className="fas fa-desktop" />
            </button>
          </div>
        </header>

        {activePartyRoom && tab !== 'party' && (
          <div className="mob-party-banner" onClick={() => setTab('party')}>
            <strong>
              <span className={`party-mini-dot${partyConnected ? ' on' : ''}`} />
              {activePartyRoom.name} · {activePartyRoom.memberCount} synced
            </strong>
            {canControlParty && activePartyRoom.mediaType !== 'none' && (
              <button
                type="button"
                aria-label={activePartyRoom.isPlaying ? 'Pause room' : 'Play room'}
                onClick={(e) => {
                  e.stopPropagation();
                  handlePartyPlayPause();
                }}
              >
                <i className={`fas ${activePartyRoom.isPlaying ? 'fa-pause' : 'fa-play'}`} />
              </button>
            )}
          </div>
        )}

        {/* Scrollable Tab Content */}
        <main
          className={`mob-content${hasMiniPlayer ? ' has-mini-player' : ''}`}
          ref={mobContentRef}
        >
          {tab === 'home' && (
            <div className="mob-home">
              <h1 className="mob-greeting">{greeting}</h1>
              <p className="mob-sub">{userName} · {library.length} songs ready</p>

              <div className="mob-quick-grid">
                <button
                  className="mob-quick-card"
                  onClick={() => {
                    setSelectedPlaylistName('Liked Songs');
                    setTab('library');
                  }}
                >
                  <span className="mq-icon" style={{ background: 'linear-gradient(135deg,#ff4757,#c2367c)' }}>
                    <i className="fas fa-heart" />
                  </span>
                  <strong>Liked Songs</strong>
                </button>
                <button className="mob-quick-card" onClick={() => setTab('discover')}>
                  <span className="mq-icon" style={{ background: 'linear-gradient(135deg,#1db954,#15803d)' }}>
                    <i className="fas fa-compass" />
                  </span>
                  <strong>Discover</strong>
                </button>
                <button
                  className="mob-quick-card"
                  onClick={() => setActiveSheet('earbuds')}
                >
                  <span className="mq-icon" style={{ background: 'linear-gradient(135deg,#00c6ff,#0072ff)' }}>
                    <i className="fas fa-headphones" />
                  </span>
                  <strong>{isEarbudsActive ? 'Earbuds On' : 'Earbuds'}</strong>
                </button>
                <button
                  className="mob-quick-card"
                  onClick={() => {
                    if (currentTrack) {
                      setCarMode(true);
                      setPlayerExpanded(true);
                    } else {
                      setTab('profile');
                    }
                  }}
                >
                  <span className="mq-icon" style={{ background: 'linear-gradient(135deg,#8b5cf6,#ec4899)' }}>
                    <i className={`fas ${currentTrack ? 'fa-car' : 'fa-palette'}`} />
                  </span>
                  <strong>{currentTrack ? 'Car Mode' : 'Themes'}</strong>
                </button>
              </div>

              {recents.length > 0 && (
                <>
                  <h2 className="mob-section-title">Jump back in</h2>
                  <div className="mob-carousel">
                    {recents.slice(0, 10).map((name) => {
                      const match = library.find((t) => t.name === name);
                      return (
                        <button
                          key={name}
                          className="mob-carousel-card"
                          onClick={() => {
                            playTrackByName(name);
                            setPlayerExpanded(true);
                          }}
                        >
                          {match?.thumbnail ? (
                            <img src={match.thumbnail} alt="" />
                          ) : (
                            <div className="mob-art-fallback"><i className="fas fa-music" /></div>
                          )}
                          <span>{name.replace(/\.[^/.]+$/, '')}</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              <div className="mob-row-head">
                <h2 className="mob-section-title">Your Songs</h2>
                <button className="mob-link-btn" onClick={() => setTab('library')}>See all</button>
              </div>
              <div className="mob-track-list">
                {library.slice(0, 10).map((track, idx) => (
                  <div
                    key={track.id}
                    className={`mob-track-row${currentTrack?.id === track.id ? ' playing' : ''}`}
                    onClick={() => {
                      playFromList(library, idx);
                    }}
                  >
                    {track.thumbnail ? (
                      <img src={track.thumbnail} alt="" className="mob-track-thumb" />
                    ) : (
                      <div className="mob-track-thumb placeholder"><i className="fas fa-music" /></div>
                    )}
                    <div className="mob-track-meta">
                      <strong>{track.name.replace(/\.[^/.]+$/, '')}</strong>
                      <span>{track.artist || 'Unknown Artist'}</span>
                    </div>
                    <button className="mob-more-btn" onClick={(e) => openTrackMenu(e, track)}>
                      <i className="fas fa-ellipsis-vertical" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'discover' && (
            <div className="mob-discover">
              <div className="mob-pills-scroll" style={{ marginBottom: '0.55rem' }}>
                {DISCOVER_SOURCES.map((s) => (
                  <button
                    key={s.id}
                    className={`mob-pill source-pill${discSource === s.id ? ' active' : ''}`}
                    onClick={() => setDiscSource(s.id)}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              <div className="mob-search-bar">
                <i className="fas fa-search" />
                <input
                  type="text"
                  placeholder={`Search ${discSource}...`}
                  value={discQuery}
                  onChange={(e) => setDiscQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') searchDiscover(); }}
                />
                {discQuery && (
                  <button onClick={() => loadTag('trending')}><i className="fas fa-times" /></button>
                )}
              </div>

              <div className="mob-pills-scroll">
                {GENRE_TAGS.map((g) => (
                  <button
                    key={g.id}
                    className={`mob-pill${discTag === g.id ? ' active' : ''}`}
                    onClick={() => loadTag(g.id)}
                  >
                    {g.label}
                  </button>
                ))}
              </div>

              {discLoading ? (
                <div className="skel-grid" aria-label="Loading tracks">
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className="skel-box skel-card" />
                  ))}
                </div>
              ) : discResults.length === 0 ? (
                <p className="qd-empty" style={{ textAlign: 'center', padding: '2rem 0' }}>
                  No tracks found on {discSource}.
                </p>
              ) : (
                <div className="mob-disc-grid">
                  {discResults.map((item) => (
                    <button
                      key={item.id}
                      className="mob-disc-card"
                      onClick={() => playDiscoverItem(item)}
                    >
                      <div className="mob-disc-art">
                        {item.thumbnail ? (
                          <img src={item.thumbnail} alt={item.name} loading="lazy" />
                        ) : (
                          <div className="dc-art-fallback"><i className="fas fa-music" /></div>
                        )}
                        <span className={`dc-source-badge badge-${(item.badge || 'FULL').toLowerCase()}`}>
                          {item.badge || 'FULL'}
                        </span>
                      </div>
                      <strong>{item.name}</strong>
                      <span>{item.artist}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'library' && (
            <div className="mob-library">
              <div className="mob-row-head">
                <h1 className="mob-greeting" style={{ fontSize: '1.45rem' }}>
                  {selectedPlaylistName || 'Your Library'}
                </h1>
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  <button
                    className="mob-icon-btn"
                    title="Import Local Songs (No Upload)"
                    onClick={() => fileRef.current?.click()}
                  >
                    <i className="fas fa-folder-open" />
                  </button>
                  <button
                    className="mob-icon-btn"
                    title="Upload Music to MongoDB"
                    onClick={() => cloudFileRef.current?.click()}
                  >
                    <i className="fas fa-cloud-arrow-up" />
                  </button>
                  <button
                    className="mob-icon-btn"
                    title="New Playlist"
                    onClick={() => setCreatePlaylistModal({ open: true, isAiMode: false })}
                  >
                    <i className="fas fa-plus" />
                  </button>
                </div>
                <input
                  ref={fileRef}
                  type="file"
                  accept="audio/*"
                  multiple
                  hidden
                  onChange={(e) => {
                    uploadLocalFiles(e.target.files, { explicitUpload: false });
                    e.target.value = '';
                  }}
                />
                <input
                  ref={cloudFileRef}
                  type="file"
                  accept="audio/*"
                  multiple
                  hidden
                  onChange={(e) => {
                    uploadLocalFiles(e.target.files, { explicitUpload: true, target: 'gridfs' });
                    e.target.value = '';
                  }}
                />
              </div>

              <div className="mob-search-bar">
                <i className="fas fa-search" />
                <input
                  type="text"
                  placeholder="Filter your music..."
                  value={libQuery}
                  onChange={(e) => setLibQuery(e.target.value)}
                />
              </div>

              <div className="mob-pills-scroll">
                {selectedPlaylistName ? (
                  <button
                    className="mob-pill active"
                    onClick={() => setSelectedPlaylistName(null)}
                  >
                    <i className="fas fa-arrow-left" /> All Library
                  </button>
                ) : (
                  ['all', 'liked', 'local', 'jamendo', 'youtube'].map((f) => (
                    <button
                      key={f}
                      className={`mob-pill${libFilter === f ? ' active' : ''}`}
                      onClick={() => setLibFilter(f)}
                    >
                      {f.charAt(0).toUpperCase() + f.slice(1)}
                    </button>
                  ))
                )}
              </div>

              {!selectedPlaylistName && libFilter === 'all' && Object.keys(playlists).length > 0 && (
                <div className="mob-pl-chips">
                  {Object.keys(playlists).map((name) => (
                    <button
                      key={name}
                      className="mob-pl-card"
                      onClick={() => setSelectedPlaylistName(name)}
                    >
                      <i className={`fas ${name === 'Liked Songs' ? 'fa-heart' : 'fa-music'}`} />
                      <span>{name}</span>
                      <small>{playlists[name].tracks.length}</small>
                    </button>
                  ))}
                </div>
              )}

              <div className="mob-track-list">
                {filteredLib.length === 0 ? (
                  <p className="qd-empty" style={{ textAlign: 'center', padding: '2rem 0' }}>
                    No tracks here yet.
                  </p>
                ) : (
                  filteredLib.map((track, idx) => (
                    <div
                      key={track.id}
                      className={`mob-track-row${currentTrack?.id === track.id ? ' playing' : ''}`}
                      onClick={() => playFromList(filteredLib, idx)}
                    >
                      {track.thumbnail ? (
                        <img src={track.thumbnail} alt="" className="mob-track-thumb" />
                      ) : (
                        <div className="mob-track-thumb placeholder"><i className="fas fa-music" /></div>
                      )}
                      <div className="mob-track-meta">
                        <strong>{track.name.replace(/\.[^/.]+$/, '')}</strong>
                        <span>{track.artist || 'Unknown Artist'}</span>
                      </div>
                      <button
                        className={`mob-heart-btn${likedSet.has(track.id) ? ' active' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleLike(track.id);
                        }}
                      >
                        <i className="fas fa-heart" />
                      </button>
                      <button className="mob-more-btn" onClick={(e) => openTrackMenu(e, track)}>
                        <i className="fas fa-ellipsis-vertical" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'party' && (
            <div className="mob-party">
              <PartyPanel compact />
            </div>
          )}

          {tab === 'profile' && (
            <div className="mob-profile">
              <h1 className="mob-greeting" style={{ fontSize: '1.45rem', marginBottom: '0.85rem' }}>
                Profile &amp; Themes
              </h1>

              {/* Account Info Card */}
              <div className="mob-profile-card">
                <div className="mob-avatar-row">
                  <div className="mob-avatar-wrap">
                    {userProfilePic ? (
                      <img src={userProfilePic} alt="Profile" className="mob-avatar-img" />
                    ) : (
                      <div className="mob-avatar-fallback">
                        {(userName || authUser?.username || 'A').charAt(0).toUpperCase()}
                      </div>
                    )}
                    <button
                      type="button"
                      className="mob-avatar-edit"
                      title="Change profile picture"
                      onClick={() => avatarFileRef.current?.click()}
                    >
                      <i className="fas fa-camera" />
                    </button>
                    <input
                      ref={avatarFileRef}
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={handleAvatarUpload}
                    />
                  </div>
                  <div className="mob-profile-identity">
                    <strong>{userName || authUser?.displayName || authUser?.username || 'Aura User'}</strong>
                    <span>
                      @{authUser?.username || 'user'}
                      {(userEmail || authUser?.email) ? ` · ${userEmail || authUser?.email}` : ''}
                    </span>
                    <div className="mob-profile-badges">
                      {authUser?.role && (
                        <span className={`mob-role-pill ${authUser.role}`}>
                          {authUser.role.toUpperCase()}
                        </span>
                      )}
                      <span className={`mob-status-pill ${dbConnected ? 'ok' : 'off'}`}>
                        <i className={`fas ${dbConnected ? 'fa-database' : 'fa-triangle-exclamation'}`} />{' '}
                        {dbConnected ? 'Synced' : 'Offline'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mob-profile-edit">
                  <input
                    type="text"
                    placeholder="Display name"
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = nameDraft.trim() || 'Aura User';
                      saveProfile({ userName: clean });
                      showToast('Profile saved!', 'success');
                    }}
                  >
                    Save
                  </button>
                </div>

                <div className="mob-profile-stats">
                  <div>
                    <strong>{library.length}</strong>
                    <span>Songs</span>
                  </div>
                  <div>
                    <strong>{likedSet.size}</strong>
                    <span>Liked</span>
                  </div>
                  <div>
                    <strong>{Object.keys(playlists).length}</strong>
                    <span>Playlists</span>
                  </div>
                </div>
              </div>

              {/* Themes Section */}
              <h2 className="mob-section-title" style={{ marginTop: '1.2rem' }}>
                <i className="fas fa-palette" style={{ marginRight: 6 }} />
                Themes
              </h2>
              <div className="mob-theme-grid">
                {Object.entries(THEMES).map(([id, { name, colors }]) => {
                  const active = settings.activeTheme === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`mob-theme-tile${active ? ' active' : ''}`}
                      style={{
                        background: `linear-gradient(135deg, ${colors[0]}, ${colors[1]})`,
                      }}
                      onClick={() => updateSettings({ activeTheme: id, useCustomTheme: false })}
                    >
                      <span>{name.replace('Aura ', '').replace('Theme ', '')}</span>
                      {active && <i className="fas fa-check-circle" />}
                    </button>
                  );
                })}
              </div>

              {/* Language */}
              <h2 className="mob-section-title" style={{ marginTop: '1.2rem' }}>
                <i className="fas fa-globe" style={{ marginRight: 6 }} />
                {t('language')}
              </h2>
              <select
                className="aura-select"
                style={{ width: '100%', marginBottom: '0.5rem' }}
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
              >
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.flag} {l.native} ({l.name})
                  </option>
                ))}
              </select>

              {/* Earbuds & Spatial Audio */}
              <h2 className="mob-section-title" style={{ marginTop: '1.2rem' }}>
                <i className="fas fa-headphones" style={{ marginRight: 6 }} />
                Earbuds &amp; Spatial Audio
              </h2>
              <EarbudsPanel inline />

              {/* Skeleton / Lite Performance Mode */}
              <div className={`mob-skel-card${settings.skeletonMode ? ' active' : ''}`}>
                <div className="mob-skel-info">
                  <strong>
                    <i className="fas fa-bolt" /> Skeleton / Lite Mode
                  </strong>
                  <small>
                    Removes blur, shadows, animations &amp; visualizer so Aura loads and runs much
                    faster.
                  </small>
                </div>
                <button
                  type="button"
                  className={`mob-skel-switch${settings.skeletonMode ? ' on' : ''}`}
                  onClick={() => {
                    const next = !settings.skeletonMode;
                    updateSettings({ skeletonMode: next });
                    showToast(
                      next
                        ? 'Skeleton Mode ON — maximum speed.'
                        : 'Full graphics restored.',
                      'info'
                    );
                  }}
                >
                  {settings.skeletonMode ? 'ON' : 'OFF'}
                </button>
              </div>

              {/* Interface & Actions */}
              <h2 className="mob-section-title" style={{ marginTop: '1.2rem' }}>Interface</h2>
              <div className="mob-mode-buttons">
                <button type="button" onClick={() => setUiMode('desktop')}>
                  <i className="fas fa-desktop" /> Desktop Mode
                </button>
                <button type="button" onClick={() => setUiMode('auto')}>
                  <i className="fas fa-wand-magic-sparkles" /> Auto Detect
                </button>
              </div>
              <button
                type="button"
                className="mob-wide-btn"
                onClick={() => {
                  if (!currentTrack) return showToast('Play a track first.', 'info');
                  setCarMode(true);
                  setPlayerExpanded(true);
                }}
              >
                <i className="fas fa-car" /> Open Car / Driving Mode
              </button>
              <button
                type="button"
                className="mob-wide-btn"
                style={{ marginTop: '0.6rem', color: 'var(--danger-color)' }}
                onClick={logout}
              >
                <i className="fas fa-right-from-bracket" /> Sign Out {authUser ? `(@${authUser.username})` : ''}
              </button>
            </div>
          )}
        </main>

        {/* Floating Mini Player Pill */}
        {hasMiniPlayer && (
          <div className="mob-mini-player" onClick={() => setPlayerExpanded(true)}>
            <div className="mob-mini-progress" style={{ width: `${progressPct}%` }} />
            {artwork ? (
              <img src={artwork} alt="" className="mob-mini-art" />
            ) : (
              <div className="mob-mini-art placeholder"><i className="fas fa-music" /></div>
            )}
            <div className="mob-mini-meta">
              <strong>{currentTrackMetadata.title || currentTrack.name}</strong>
              <span>
                {isEarbudsActive && <i className="fas fa-headphones" style={{ marginRight: 4 }} />}
                {currentTrackMetadata.artist || currentTrack.artist}
              </span>
            </div>
            <button
              className={`mob-heart-btn${isCurrentLiked ? ' active' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                toggleLike(currentTrack.id);
              }}
            >
              <i className="fas fa-heart" />
            </button>
            <button
              className="mob-mini-play"
              onClick={(e) => {
                e.stopPropagation();
                togglePlayPause();
              }}
            >
              <i className={`fas ${isPlaying ? 'fa-pause' : 'fa-play'}`} />
            </button>
          </div>
        )}

        {/* Mobile Bottom Tab Navigation */}
        <nav className="mob-tab-bar" aria-label="Primary navigation">
          {[
            ['home', 'fa-home', t('home')],
            ['discover', 'fa-compass', t('discover')],
            ['library', 'fa-layer-group', t('library')],
            ['party', 'fa-users', activePartyRoom ? `Room (${activePartyRoom.memberCount})` : 'Rooms'],
            ['profile', 'fa-user-circle', 'Profile'],
          ].map(([key, icon, label]) => (
            <button
              key={key}
              type="button"
              className={`mob-tab-btn${tab === key ? ' active' : ''}`}
              aria-current={tab === key ? 'page' : undefined}
              onClick={() => setTab(key)}
            >
              <i className={`fas ${icon}`} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        {/* Full-Screen Mobile Now Playing Sheet */}
        {playerExpanded && currentTrack && (
          <div className={`mob-player-sheet${carMode ? ' car-mode' : ''}`}>
            <div className="mob-ps-top">
              <button className="mob-icon-btn" onClick={() => setPlayerExpanded(false)}>
                <i className="fas fa-chevron-down" />
              </button>
              <div className="mob-ps-kicker">
                <span>{carMode ? 'CAR MODE' : 'NOW PLAYING'}</span>
                {isEarbudsActive && (
                  <small onClick={() => setActiveSheet('earbuds')}>
                    <i className="fas fa-headphones" /> {earbudsDeviceName ? 'Connected' : 'Earbuds'}
                  </small>
                )}
              </div>
              <button
                className={`mob-icon-btn${carMode ? ' active' : ''}`}
                title="Toggle Car / Driving Mode"
                onClick={() => setCarMode((p) => !p)}
              >
                <i className="fas fa-car" />
              </button>
            </div>

            {!carMode && (
              <div
                className={`mob-ps-art-wrap${isPlaying ? ' playing' : ''}`}
                onTouchStart={handleArtTouchStart}
                onTouchEnd={handleArtTouchEnd}
              >
                {artwork ? (
                  <img src={artwork} alt="cover" />
                ) : (
                  <div className="mob-ps-art-fallback"><i className="fas fa-music" /></div>
                )}
                <small className="mob-swipe-hint">Swipe art for prev/next · down to close</small>
              </div>
            )}

            <div className="mob-ps-meta">
              <div className="mob-ps-meta-text">
                <h2>{currentTrackMetadata.title || currentTrack.name.replace(/\.[^/.]+$/, '')}</h2>
                <p>{currentTrackMetadata.artist || currentTrack.artist}</p>
              </div>
              <button
                className={`mob-heart-btn large${isCurrentLiked ? ' active' : ''}`}
                onClick={() => toggleLike(currentTrack.id)}
              >
                <i className="fas fa-heart" />
              </button>
            </div>

            <div className="mob-ps-progress">
              <input
                type="range"
                min="0"
                max={duration > 0 ? duration : 100}
                step="0.5"
                value={duration > 0 ? Math.min(currentTime || 0, duration) : 0}
                disabled={!(duration > 0)}
                onChange={(e) => seek(e.target.value)}
                onInput={(e) => seek(e.target.value)}
                style={{ '--seek-pct': `${progressPct}%` }}
                className="bp-seek"
              />
              <div className="mob-ps-times">
                <span>{formatTime(currentTime)}</span>
                <span>{formatTime(duration)}</span>
              </div>
            </div>

            <div className="mob-ps-controls">
              <button
                className={`mob-ctrl-btn${isShuffle ? ' active' : ''}`}
                onClick={toggleShuffle}
              >
                <i className="fas fa-random" />
              </button>
              <button className="mob-ctrl-btn big-skip" onClick={playPrev}>
                <i className="fas fa-backward-step" />
              </button>
              <button className="mob-ctrl-play" onClick={togglePlayPause}>
                <i className={`fas ${isPlaying ? 'fa-pause' : 'fa-play'}`} />
              </button>
              <button className="mob-ctrl-btn big-skip" onClick={() => playNext(false)}>
                <i className="fas fa-forward-step" />
              </button>
              <button
                className={`mob-ctrl-btn${repeatMode !== 'none' ? ' active' : ''}`}
                onClick={toggleRepeat}
              >
                <i className={`fas ${repeatMode === 'one' ? 'fa-1' : 'fa-repeat'}`} />
              </button>
            </div>

            <div className="mob-ps-bottom-bar">
              <button
                onClick={() =>
                  openAiLyrics(
                    currentTrackMetadata.title || currentTrack.name,
                    currentTrackMetadata.artist || currentTrack.artist
                  )
                }
              >
                <i className="fas fa-microphone-alt" />
                <span>Lyrics</span>
              </button>
              <button
                className={settings.spatialAudioEnabled ? 'active' : ''}
                onClick={toggleSpatialAudio}
              >
                <i className="fas fa-cube" />
                <span>{settings.spatialAudioEnabled ? '8D ON' : '8D'}</span>
              </button>
              <button onClick={() => setActiveSheet('earbuds')}>
                <i className="fas fa-headphones" />
                <span>Earbuds</span>
              </button>
              <button onClick={() => setActiveSheet('sleep')}>
                <i className="fas fa-moon" />
                <span>
                  {sleepTimerMode
                    ? sleepTimerMode === 'end-of-track'
                      ? 'End'
                      : formatTime(sleepSecondsLeft)
                    : 'Sleep'}
                </span>
              </button>
              <button onClick={() => setActiveSheet('queue')}>
                <i className="fas fa-list-ul" />
                <span>Queue</span>
              </button>
            </div>
          </div>
        )}

        {/* Mobile Bottom Sheets */}
        {activeSheet && (
          <div className="mob-sheet-backdrop" onClick={() => setActiveSheet(null)}>
            <div className="mob-sheet" onClick={(e) => e.stopPropagation()}>
              <div className="mob-sheet-handle" />
              {activeSheet === 'earbuds' && (
                <EarbudsPanel inline onClose={() => setActiveSheet(null)} />
              )}
              {activeSheet === 'sleep' && (
                <div className="mob-sheet-list">
                  <h3>Sleep Timer</h3>
                  {SLEEP_MINUTES.map((val) => (
                    <button
                      key={String(val)}
                      className={sleepTimerMode === val ? 'active' : ''}
                      onClick={() => {
                        setSleepTimerMode(val);
                        setActiveSheet(null);
                        showToast(
                          val === null ? 'Sleep timer off.' : `Sleep timer: ${val}`,
                          'info'
                        );
                      }}
                    >
                      <i className="fas fa-moon" />{' '}
                      {val === null ? 'Off' : val === 'end-of-track' ? 'End of track' : `${val} min`}
                    </button>
                  ))}
                </div>
              )}
              {activeSheet === 'queue' && (
                <div className="mob-sheet-list">
                  <h3>Queue ({Math.max(0, queue.length - currentIndex - 1)} up next)</h3>
                  <div className="mob-queue-scroll">
                    {queue.map((t, i) => (
                      <div key={`${t.id}-${i}`} className={`qd-item${i === currentIndex ? ' active' : ''}`}>
                        <div className="qd-meta" onClick={() => jumpToQueueIndex(i)}>
                          <div className="qd-title">{t.name.replace(/\.[^/.]+$/, '')}</div>
                          <div className="qd-artist">{t.artist}</div>
                        </div>
                        {i !== currentIndex && (
                          <div className="qd-item-actions">
                            <button className="qd-icon-btn" onClick={() => moveQueueItem(i, i - 1)}>
                              <i className="fas fa-chevron-up" />
                            </button>
                            <button className="qd-icon-btn danger" onClick={() => removeFromQueue(i)}>
                              <i className="fas fa-times" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {activeSheet === 'track' && sheetTrack && (
                <div className="mob-sheet-list">
                  <h3>{sheetTrack.name.replace(/\.[^/.]+$/, '')}</h3>
                  {sheetTrack.localFile && (
                    <button onClick={() => { uploadTrackToCloud(sheetTrack, { target: 'gridfs' }); setActiveSheet(null); }}>
                      <i className="fas fa-cloud-arrow-up" /> Upload to MongoDB
                    </button>
                  )}
                  <button onClick={() => { playNextInQueue(sheetTrack); setActiveSheet(null); }}>
                    <i className="fas fa-forward" /> Play Next
                  </button>
                  <button onClick={() => { addToQueue(sheetTrack); setActiveSheet(null); }}>
                    <i className="fas fa-list-ul" /> Add to Queue
                  </button>
                  <button onClick={() => { setAddToPlaylistModal({ open: true, track: sheetTrack }); setActiveSheet(null); }}>
                    <i className="fas fa-plus" /> Add to Playlist
                  </button>
                  <button onClick={() => { openAiLyrics(sheetTrack.name, sheetTrack.artist); setActiveSheet(null); }}>
                    <i className="fas fa-microphone-alt" /> Lyrics Themes
                  </button>
                  <button onClick={() => { openAiInsights(sheetTrack.name, sheetTrack.artist); setActiveSheet(null); }}>
                    <i className="fas fa-lightbulb" /> Song Insights
                  </button>
                  <button onClick={() => { setEditTrackModal({ open: true, track: sheetTrack }); setActiveSheet(null); }}>
                    <i className="fas fa-pen" /> Edit Track Info
                  </button>
                  <button onClick={() => { downloadTrack(sheetTrack); setActiveSheet(null); }}>
                    <i className="fas fa-download" /> Download
                  </button>
                  <button className="danger" onClick={() => { deleteTrack(sheetTrack); setActiveSheet(null); }}>
                    <i className="fas fa-trash" /> Delete from Library
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
