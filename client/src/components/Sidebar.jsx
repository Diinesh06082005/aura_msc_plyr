import React from 'react';
import { useAura } from '../context/AuraContext';
import { useParty } from '../context/PartyContext';

const MAIN_NAV_ITEMS = [
  { view: 'home', icon: 'fas fa-home', key: 'home' },
  { view: 'Video', icon: 'fab fa-youtube', key: 'video' },
  { view: 'party', icon: 'fas fa-users', key: 'party', label: 'Rooms' },
  { view: 'jamendo', icon: 'fas fa-broadcast-tower', key: 'discover' },
  { view: 'stats', icon: 'fas fa-chart-simple', key: 'stats' },
  { view: 'ai-assistant', icon: 'fas fa-robot', key: 'aiAssistant' },
  { view: 'mcp', icon: 'fas fa-plug', key: 'mcp' },
  { view: 'admin', icon: 'fas fa-shield-halved', key: 'admin' },
  { view: 'controls', icon: 'fas fa-sliders-h', key: 'controls' },
];

export default function Sidebar() {
  const {
    currentView,
    setCurrentView,
    currentTracklistSource,
    setCurrentTracklistSource,
    playlists,
    recents,
    deletePlaylist,
    playTrackByName,
    setCreatePlaylistModal,
    settings,
    canAccessView,
    logout,
    authUser,
    t,
  } = useAura();
  const { room: activePartyRoom } = useParty();

  const handleNavClick = (e, view) => {
    e.preventDefault();
    if (view === 'home') {
      setCurrentTracklistSource({ type: 'library', name: 'Library' });
    }
    setCurrentView(view);
  };

  const playlistNames = Object.keys(playlists);

  return (
    <aside className="sidebar">
      <h1 id="app-title" className={settings.titleGlow ? 'title-glow' : ''}>
        AURA
      </h1>

      <div className="nav-card">
        <nav className="main-nav">
          {MAIN_NAV_ITEMS.filter((item) => canAccessView(item.view)).map((item) => (
            <a
              key={item.view}
              href="#"
              className={`nav-item${currentView === item.view ? ' active' : ''}`}
              onClick={(e) => handleNavClick(e, item.view)}
            >
              <i className={item.icon} />
              <span>{item.label || t(item.key)}</span>
              {item.view === 'party' && activePartyRoom && (
                <span className="party-nav-badge" title={`In room ${activePartyRoom.code}`}>
                  {activePartyRoom.memberCount}
                </span>
              )}
            </a>
          ))}
        </nav>

        <div className="playlists">
          <div className="sidebar-section-header">
            <h2>{t('playlists')}</h2>
            <button
              className="sidebar-add-btn"
              title="Create Playlist"
              onClick={() => setCreatePlaylistModal({ open: true, isAiMode: false })}
            >
              <i className="fas fa-plus" />
            </button>
          </div>
          <div id="playlists-list">
            {playlistNames.length === 0 ? (
              <p style={{ padding: '0.5rem', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                No playlists yet.
              </p>
            ) : (
              playlistNames.map((name) => {
                const p = playlists[name];
                const isSelected =
                  currentView === 'home' &&
                  currentTracklistSource.type === 'playlist' &&
                  currentTracklistSource.name === name;
                return (
                  <div
                    key={name}
                    className={`playlist-item-row${isSelected ? ' selected' : ''}`}
                  >
                    <div
                      className="playlist-item"
                      onClick={() => {
                        setCurrentTracklistSource({ type: 'playlist', name });
                        setCurrentView('home');
                      }}
                    >
                      <i
                        className={`fas ${name === 'Liked Songs' ? 'fa-heart' : 'fa-music'}`}
                        style={{
                          marginRight: '0.65rem',
                          color:
                            name === 'Liked Songs' ? 'var(--like-color)' : 'var(--text-secondary)',
                        }}
                      />
                      <span className="playlist-item-name">{name}</span>
                      <span className="playlist-item-count">{p?.tracks?.length || 0}</span>
                    </div>
                    {!p?.isSystem && name !== 'Liked Songs' && (
                      <button
                        className="playlist-delete-btn"
                        title={`Delete "${name}"`}
                        onClick={(e) => {
                          e.stopPropagation();
                          deletePlaylist(name);
                        }}
                      >
                        <i className="fas fa-times" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="recents">
          <h2>{t('recents')}</h2>
          <div id="recents-list">
            {recents.length === 0 ? (
              <p style={{ padding: '0.5rem', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                Play a song to see it here.
              </p>
            ) : (
              recents.map((trackName) => (
                <div
                  key={trackName}
                  className="recents-list-item"
                  title={`Play ${trackName}`}
                  onClick={() => playTrackByName(trackName)}
                >
                  <i className="fas fa-clock-rotate-left" style={{ marginRight: '0.5rem', opacity: 0.6 }} />
                  {trackName.replace(/\.[^/.]+$/, '')}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="bottom-nav-card">
        <a
          href="#"
          className={`nav-item${currentView === 'theme' ? ' active' : ''}`}
          title="Change Theme"
          onClick={(e) => handleNavClick(e, 'theme')}
        >
          <i className="fas fa-palette" />
        </a>
        <a
          href="#"
          className={`nav-item${currentView === 'account' ? ' active' : ''}`}
          title={authUser ? `${authUser.displayName} (${authUser.role})` : 'My Account'}
          onClick={(e) => handleNavClick(e, 'account')}
        >
          <i className="fas fa-user-circle" />
        </a>
        <button
          type="button"
          className="sidebar-auth-btn"
          title="Sign Out"
          onClick={logout}
        >
          <i className="fas fa-right-from-bracket" />
        </button>
      </div>
    </aside>
  );
}
