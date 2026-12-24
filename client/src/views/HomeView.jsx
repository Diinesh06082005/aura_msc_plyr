import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAura } from '../context/AuraContext';
import { useParty } from '../context/PartyContext';

export default function HomeView() {
  const {
    userName,
    library,
    playlists,
    currentTracklistSource,
    setCurrentTracklistSource,
    setCurrentView,
    queue,
    currentIndex,
    isPlaying,
    playFromList,
    addToQueue,
    playNextInQueue,
    toggleLike,
    deleteTrack,
    removeTrackFromPlaylist,
    uploadLocalFiles,
    uploadTrackToCloud,
    setCreatePlaylistModal,
    setEditPlaylistModal,
    setEditTrackModal,
    setAddToPlaylistModal,
    deletePlaylist,
    openAiRecommendations,
    downloadTrack,
    homeSearchFocusRef,
    settings,
    updateSettings,
    t,
  } = useAura();
  const { room: activePartyRoom, canControl: canControlParty, shareTrackToParty } = useParty();

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [sortBy, setSortBy] = useState('added');
  const searchInputRef = useRef(null);
  const fileInputRef = useRef(null);
  const cloudFileInputRef = useRef(null);

  useEffect(() => {
    homeSearchFocusRef.current = () => {
      setSearchOpen(true);
      setTimeout(() => searchInputRef.current?.focus(), 60);
    };
    return () => {
      homeSearchFocusRef.current = null;
    };
  }, [homeSearchFocusRef]);

  const isPlaylistView = currentTracklistSource.type === 'playlist';
  const activePlaylist = isPlaylistView ? playlists[currentTracklistSource.name] : null;

  const baseTracks = useMemo(() => {
    if (isPlaylistView) {
      const ids = new Set(activePlaylist?.tracks || []);
      return library.filter((t) => ids.has(t.id));
    }
    return library;
  }, [isPlaylistView, activePlaylist, library]);

  const filteredTracks = useMemo(() => {
    let list = [...baseTracks];
    if (sourceFilter !== 'all') {
      list = list.filter((t) => t.source === sourceFilter);
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          (t.artist && t.artist.toLowerCase().includes(q)) ||
          (t.album && t.album.toLowerCase().includes(q))
      );
    }
    if (sortBy === 'title') list.sort((a, b) => a.name.localeCompare(b.name));
    else if (sortBy === 'artist') list.sort((a, b) => (a.artist || '').localeCompare(b.artist || ''));
    else if (sortBy === 'plays') list.sort((a, b) => (b.playCount || 0) - (a.playCount || 0));
    return list;
  }, [baseTracks, sourceFilter, searchQuery, sortBy]);

  const likedIds = new Set(playlists['Liked Songs']?.tracks || []);
  const currentPlayingTrack = currentIndex > -1 ? queue[currentIndex] : null;

  const quickPicks = [
    {
      id: 'liked',
      icon: 'fas fa-heart',
      gradient: 'linear-gradient(135deg, #ff4757, #c2367c)',
      title: t('likedSongs'),
      sub: `${likedIds.size} track${likedIds.size === 1 ? '' : 's'}`,
      onClick: () => setCurrentTracklistSource({ type: 'playlist', name: 'Liked Songs' }),
    },
    {
      id: 'discover',
      icon: 'fas fa-compass',
      gradient: 'linear-gradient(135deg, #1db954, #15803d)',
      title: t('discover'),
      sub: 'Browse genres & trending',
      onClick: () => setCurrentView('jamendo'),
    },
    {
      id: 'create',
      icon: 'fas fa-plus',
      gradient: 'linear-gradient(135deg, #00c6ff, #0072ff)',
      title: t('createPlaylist'),
      sub: 'Organize your library',
      onClick: () => setCreatePlaylistModal({ open: true, isAiMode: false }),
    },
    {
      id: 'ai-playlist',
      icon: 'fas fa-wand-magic-sparkles',
      gradient: 'linear-gradient(135deg, #8b5cf6, #ec4899)',
      title: t('aiPlaylist'),
      sub: 'Generate from a vibe',
      onClick: () => setCreatePlaylistModal({ open: true, isAiMode: true }),
    },
    {
      id: 'ai-picks',
      icon: 'fas fa-star',
      gradient: 'linear-gradient(135deg, #f59e0b, #ef4444)',
      title: t('aiPicks'),
      sub: 'Smart recommendations',
      onClick: () => openAiRecommendations(),
    },
    {
      id: 'stats',
      icon: 'fas fa-chart-simple',
      gradient: 'linear-gradient(135deg, #06b6d4, #3b82f6)',
      title: t('listeningStats'),
      sub: 'Your Aura Wrapped',
      onClick: () => setCurrentView('stats'),
    },
    {
      id: 'rooms',
      icon: 'fas fa-users',
      gradient: 'linear-gradient(135deg, #ec4899, #8b5cf6)',
      title: activePartyRoom ? `Room: ${activePartyRoom.code}` : 'Listen Together',
      sub: activePartyRoom
        ? `${activePartyRoom.memberCount} synced live`
        : 'Sync music with friends',
      onClick: () => setCurrentView('party'),
    },
  ];

  return (
    <>
      {!isPlaylistView && (
        <>
          <div className="spotify-greeting">
            <h2>
              {t(new Date().getHours() < 12 ? 'goodMorning' : new Date().getHours() < 18 ? 'goodAfternoon' : 'goodEvening')}, {userName || 'Aura User'}
            </h2>
            <p className="greeting-sub">
              {library.length} song{library.length === 1 ? '' : 's'} in your library ·{' '}
              {Object.keys(playlists).length} playlist{Object.keys(playlists).length === 1 ? '' : 's'}
            </p>
          </div>
          <div className="quick-picks-grid">
            {quickPicks.map((card) => (
              <button key={card.id} className="quick-pick-card" onClick={card.onClick}>
                <div className="qp-icon" style={{ background: card.gradient }}>
                  <i className={card.icon} />
                </div>
                <div className="qp-text">
                  <strong>{card.title}</strong>
                  <span>{card.sub}</span>
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      {isPlaylistView && activePlaylist && (
        <div
          className="playlist-hero-banner"
          style={{
            background:
              activePlaylist.coverGradient ||
              (activePlaylist.name === 'Liked Songs'
                ? 'linear-gradient(135deg, #ff4757, #6f42c1)'
                : 'linear-gradient(135deg, var(--primary-color), var(--secondary-color))'),
          }}
        >
          <div className="ph-art">
            <i className={`fas ${activePlaylist.name === 'Liked Songs' ? 'fa-heart' : 'fa-music'}`} />
          </div>
          <div className="ph-info">
            <span className="ph-kicker">PLAYLIST</span>
            <h1>{activePlaylist.name}</h1>
            <p>{activePlaylist.description || `${baseTracks.length} songs`}</p>
            <div className="ph-actions">
              <button
                className="ph-play-btn"
                disabled={filteredTracks.length === 0}
                onClick={() => playFromList(filteredTracks, 0)}
              >
                <i className="fas fa-play" /> Play All
              </button>
              <button
                className="ph-sec-btn"
                disabled={filteredTracks.length === 0}
                onClick={() => playFromList(filteredTracks, 0, { forceShuffle: true })}
              >
                <i className="fas fa-random" /> Shuffle
              </button>
              <button
                className="ph-sec-btn"
                onClick={() => setEditPlaylistModal({ open: true, playlist: activePlaylist })}
              >
                <i className="fas fa-pen" /> Edit
              </button>
              {!activePlaylist.isSystem && activePlaylist.name !== 'Liked Songs' && (
                <button
                  className="ph-sec-btn danger"
                  onClick={() => deletePlaylist(activePlaylist.name)}
                >
                  <i className="fas fa-trash" /> Delete
                </button>
              )}
              <button
                className="ph-sec-btn"
                onClick={() => setCurrentTracklistSource({ type: 'library', name: 'Library' })}
              >
                <i className="fas fa-arrow-left" /> Library
              </button>
            </div>
          </div>
        </div>
      )}

      <header className="dashboard-header">
        <div className="library-toolbar-left">
          <h2 id="view-title">{isPlaylistView ? 'Tracks' : 'Your Library'}</h2>
          <div className="filter-chips">
            {['all', 'mongodb', 'local', 'jamendo', 'youtube', 'drive'].map((src) => (
              <button
                key={src}
                className={`filter-chip${sourceFilter === src ? ' active' : ''}`}
                onClick={() => setSourceFilter(src)}
              >
                {src === 'all' ? 'All' : src === 'mongodb' ? 'Atlas' : src.charAt(0).toUpperCase() + src.slice(1)}
              </button>
            ))}
          </div>
        </div>

        <div className="header-actions">
          <select
            className="aura-select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Sort tracks"
          >
            <option value="added">Recently Added</option>
            <option value="title">Title (A–Z)</option>
            <option value="artist">Artist (A–Z)</option>
            <option value="plays">Most Played</option>
          </select>

          <div className={`search-container${searchOpen ? ' active' : ''}`}>
            <input
              ref={searchInputRef}
              type="text"
              id="search-input"
              placeholder="Search library... (Ctrl+K)"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <button
              id="search-btn"
              title="Search (Ctrl+K)"
              onClick={() => {
                setSearchOpen((prev) => {
                  const next = !prev;
                  if (next) setTimeout(() => searchInputRef.current?.focus(), 50);
                  return next;
                });
              }}
            >
              <i className="fas fa-search" />
            </button>
          </div>
          <div className="storage-upload-bar">
            <select
              className="storage-chip-select"
              title="Cloud upload target (used only when clicking Upload Music)"
              value={settings.defaultStorageTarget === 'drive' || settings.defaultStorageTarget === 'local' ? settings.defaultStorageTarget : 'gridfs'}
              onChange={(e) => updateSettings({ defaultStorageTarget: e.target.value })}
            >
              <option value="gridfs">☁ Atlas (Opus)</option>
              <option value="drive">▲ Google Drive</option>
              <option value="local">💻 Server Disk</option>
            </select>
            {(settings.defaultStorageTarget || 'gridfs') !== 'drive' && (settings.defaultStorageTarget || 'gridfs') !== 'local' && (
              <select
                className="storage-chip-select"
                title="Opus compression quality"
                value={settings.opusBitrate || '64k'}
                onChange={(e) => updateSettings({ opusBitrate: e.target.value })}
              >
                <option value="48k">48k Eco (~84% smaller)</option>
                <option value="64k">64k Balanced (~79%)</option>
                <option value="96k">96k HD (~68%)</option>
                <option value="original">Original</option>
              </select>
            )}
            <button
              id="add-music-btn"
              className="action-button secondary"
              title="Import local songs directly without uploading to MongoDB"
              onClick={() => fileInputRef.current?.click()}
            >
              <i className="fas fa-folder-open" /> Import Local
            </button>
            <button
              id="upload-music-btn"
              className="action-button"
              title="Upload music files to MongoDB / Cloud"
              onClick={() => cloudFileInputRef.current?.click()}
            >
              <i className="fas fa-cloud-arrow-up" /> Upload Music
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          id="file-input"
          multiple
          accept="audio/*"
          hidden
          onChange={(e) => {
            uploadLocalFiles(e.target.files, { explicitUpload: false });
            e.target.value = '';
          }}
        />
        <input
          ref={cloudFileInputRef}
          type="file"
          id="cloud-file-input"
          multiple
          accept="audio/*"
          hidden
          onChange={(e) => {
            const target =
              settings.defaultStorageTarget === 'drive' || settings.defaultStorageTarget === 'local'
                ? settings.defaultStorageTarget
                : 'gridfs';
            uploadLocalFiles(e.target.files, { explicitUpload: true, target });
            e.target.value = '';
          }}
        />
      </header>

      <ul id="track-list">
        {filteredTracks.length === 0 ? (
          <div className="empty-state">
            <i className="fas fa-compact-disc" />
            <p>
              {library.length === 0
                ? 'Your library is empty. Drag & drop audio files here, or explore Discover!'
                : `No songs match this filter in "${currentTracklistSource.name}".`}
            </p>
          </div>
        ) : (
          filteredTracks.map((track, index) => {
            const isLiked = likedIds.has(track.id);
            const isCurrent = currentPlayingTrack?.id === track.id;
            const sourceIcon =
              track.source === 'drive'
                ? 'fa-google-drive'
                : track.source === 'youtube'
                  ? 'fa-youtube'
                  : track.source === 'jamendo'
                    ? 'fa-broadcast-tower'
                    : 'fa-computer';
            const sourceBrand =
              track.source === 'drive' || track.source === 'youtube' ? 'fab' : 'fas';

            return (
              <li
                key={track.id}
                className={`track-item enhanced${isCurrent ? ' playing' : ''}`}
                data-track-id={track.id}
              >
                <div className="track-number-container">
                  {isCurrent && isPlaying ? (
                    <i className="fas fa-volume-high eq-mini-active" />
                  ) : (
                    <span className="track-number">{index + 1}</span>
                  )}
                  <i
                    className={`${sourceBrand} ${sourceIcon} track-source-icon`}
                    title={`Source: ${track.source}`}
                  />
                </div>

                <div
                  className="track-info-main track-with-thumb"
                  onClick={() => playFromList(filteredTracks, index)}
                >
                  {track.thumbnail ? (
                    <img src={track.thumbnail} alt="" className="track-row-thumb" />
                  ) : (
                    <div className="track-row-thumb placeholder">
                      <i className="fas fa-music" />
                    </div>
                  )}
                  <div className="track-text-col">
                    <div className="track-title">
                      {track.name.replace(/\.[^/.]+$/, '')}
                      {track.storageType === 'gridfs' && (
                        <span className="storage-pill gridfs">
                          {track.codec === 'opus' ? `OPUS ${track.bitrate}` : 'ATLAS'}
                        </span>
                      )}
                      {track.storageType === 'drive' && (
                        <span className="storage-pill drive">DRIVE</span>
                      )}
                      {track.localFile && (
                        <span className="storage-pill local">LOCAL</span>
                      )}
                    </div>
                    <div className="track-artist">
                      {track.artist || 'Unknown Artist'}
                      {track.album ? ` · ${track.album}` : ''}
                    </div>
                  </div>
                </div>

                <div className="track-plays-col" title="Play count">
                  {(track.playCount || 0) > 0 && (
                    <span className="plays-badge">
                      <i className="fas fa-play" /> {track.playCount}
                    </span>
                  )}
                </div>

                <button
                  className={`like-btn${isLiked ? ' active' : ''}`}
                  title="Like"
                  onClick={() => toggleLike(track.id)}
                >
                  <i className="fas fa-heart" />
                </button>

                <div className="track-actions">
                  {track.localFile && (
                    <button
                      title="Upload to MongoDB Atlas"
                      onClick={() => uploadTrackToCloud(track, { target: 'gridfs' })}
                    >
                      <i className="fas fa-cloud-arrow-up" />
                    </button>
                  )}
                  <button
                    title="Play Next"
                    onClick={() => playNextInQueue(track)}
                  >
                    <i className="fas fa-forward" />
                  </button>
                  <button
                    title="Add to Queue"
                    onClick={() => addToQueue(track)}
                  >
                    <i className="fas fa-list-ul" />
                  </button>
                  {activePartyRoom && canControlParty && !track.localFile && (
                    <button
                      title={`Sync to room ${activePartyRoom.code}`}
                      onClick={() => shareTrackToParty(track, { queueOnly: true })}
                    >
                      <i className="fas fa-users" />
                    </button>
                  )}
                  <button
                    title="Edit Info"
                    onClick={() => setEditTrackModal({ open: true, track })}
                  >
                    <i className="fas fa-pen" />
                  </button>
                  <button
                    className="download-from-cloud-btn"
                    title="Download"
                    onClick={() => downloadTrack(track)}
                  >
                    <i className="fas fa-cloud-download-alt" />
                  </button>
                  <button
                    className="add-to-playlist-btn"
                    title="Add to playlist"
                    onClick={() => setAddToPlaylistModal({ open: true, track })}
                  >
                    <i className="fas fa-plus" />
                  </button>
                  {isPlaylistView ? (
                    <button
                      className="delete-from-library-btn"
                      title={`Remove from ${activePlaylist?.name}`}
                      onClick={() => removeTrackFromPlaylist(activePlaylist.name, track.id)}
                    >
                      <i className="fas fa-minus-circle" />
                    </button>
                  ) : (
                    <button
                      className="delete-from-library-btn"
                      title="Delete from library"
                      onClick={() => deleteTrack(track)}
                    >
                      <i className="fas fa-trash" />
                    </button>
                  )}
                </div>
              </li>
            );
          })
        )}
      </ul>
    </>
  );
}
