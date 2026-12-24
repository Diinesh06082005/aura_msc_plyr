import React, { useEffect, useRef, useState } from 'react';
import { useAura } from '../context/AuraContext';
import EarbudsPanel from './EarbudsPanel';
import { LANGUAGES } from '../i18n/translations';

const TITLE_MAP = {
  home: 'Home',
  Video: 'Video Streaming',
  party: 'Watch & Listen Party',
  jamendo: 'Discover Music',
  stats: 'Listening Stats',
  'ai-assistant': 'AI Assistant',
  controls: 'Controls & Settings',
  theme: 'Theme Customizer',
  account: 'My Account',
  player: 'Now Playing',
};

export default function TopBar() {
  const {
    currentView,
    setCurrentView,
    currentIndex,
    hasAudioSrc,
    isPlaying,
    togglePlayPause,
    currentTrackMetadata,
    currentTime,
    duration,
    settings,
    updateSettings,
    showClock,
    setShowClock,
    appStartTime,
    showToast,
    setShortcutsModalOpen,
    isEarbudsActive,
    earbudsDetected,
    earbudsDeviceName,
    earbudsPanelOpen,
    setEarbudsPanelOpen,
    setUiMode,
    language,
    setLanguage,
    t,
  } = useAura();

  const [displayTime, setDisplayTime] = useState('00:00');
  const [langOpen, setLangOpen] = useState(false);
  const earbudsWrapRef = useRef(null);
  const langWrapRef = useRef(null);

  useEffect(() => {
    const updateClock = () => {
      if (showClock) {
        const now = new Date();
        setDisplayTime(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      } else {
        const elapsed = Math.floor((Date.now() - appStartTime) / 1000);
        const m = Math.floor(elapsed / 60).toString().padStart(2, '0');
        const s = (elapsed % 60).toString().padStart(2, '0');
        setDisplayTime(`${m}:${s}`);
      }
    };
    updateClock();
    const id = setInterval(updateClock, 1000);
    return () => clearInterval(id);
  }, [showClock, appStartTime]);

  useEffect(() => {
    const onOutside = (e) => {
      if (earbudsWrapRef.current && !earbudsWrapRef.current.contains(e.target)) {
        setEarbudsPanelOpen(false);
      }
      if (langWrapRef.current && !langWrapRef.current.contains(e.target)) {
        setLangOpen(false);
      }
    };
    document.addEventListener('click', onOutside);
    return () => document.removeEventListener('click', onOutside);
  }, [setEarbudsPanelOpen]);

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const showNowPlaying = currentView !== 'player' && hasAudioSrc && currentIndex > -1;

  const handleToggleAi = () => {
    const next = !settings.aiFeaturesEnabled;
    updateSettings({ aiFeaturesEnabled: next });
    showToast(`AI Features ${next ? 'Enabled!' : 'Disabled.'}`, next ? 'success' : 'info');
  };

  return (
    <header className={`top-bar${showNowPlaying ? ' player-active-nav' : ''}`}>
      <div id="top-bar-now-playing">
        <div
          id="now-playing-info"
          onClick={() => {
            if (currentView !== 'player' && (currentIndex > -1 || hasAudioSrc)) {
              setCurrentView('player');
            }
          }}
        >
          <img
            id="now-playing-artwork"
            src={
              currentTrackMetadata.picture ||
              'https://placehold.co/40x40/2a2a3a/e0e0e0?text=A'
            }
            alt="artwork"
          />
          <div>
            <div id="now-playing-title">{currentTrackMetadata.title || 'No song'}</div>
            <div id="now-playing-artist">{currentTrackMetadata.artist || '...'}</div>
          </div>
        </div>
        <div id="now-playing-controls">
          <button id="now-playing-play-pause-btn" title="Play/Pause" onClick={togglePlayPause}>
            <i className={`fas ${isPlaying ? 'fa-pause' : 'fa-play'}`} />
          </button>
        </div>
      </div>

      <div id="top-bar-default">
        <h2 id="current-view-title">
          {{
            home: t('home'),
            Video: t('videoStudio'),
            jamendo: t('discover'),
            stats: t('listeningStats'),
            'ai-assistant': t('aiAssistant'),
            controls: t('settingsTitle'),
            theme: t('themeTitle'),
            account: t('accountTitle'),
            mcp: 'MCP Control Center',
            admin: 'Admin Console',
            player: t('nowPlaying'),
          }[currentView] || TITLE_MAP[currentView] || 'AURA'}
        </h2>
      </div>

      <div className="header-actions" style={{ '--progress-width': `${progressPct}%` }}>
        <button
          type="button"
          className={`status-icon skel-toggle-btn${settings.skeletonMode ? ' active' : ''}`}
          title={
            settings.skeletonMode
              ? 'Skeleton / Lite Mode ON (click for full graphics)'
              : 'Enable Skeleton / Lite Mode (faster, less graphics)'
          }
          onClick={() => {
            const next = !settings.skeletonMode;
            updateSettings({ skeletonMode: next });
            showToast(
              next ? 'Skeleton Mode ON — fast flat graphics enabled.' : 'Full graphics restored.',
              'info'
            );
          }}
        >
          <i className="fas fa-bolt" />
        </button>

        <div className="lang-topbar-wrap" ref={langWrapRef}>
          <button
            className="status-icon lang-pill"
            title={t('language')}
            onClick={(e) => {
              e.stopPropagation();
              setLangOpen((p) => !p);
            }}
          >
            <i className="fas fa-globe" />
            <span className="lang-code-badge">{language.toUpperCase()}</span>
          </button>
          {langOpen && (
            <div className="lang-dropdown">
              {LANGUAGES.map((l) => (
                <button
                  key={l.code}
                  className={`lang-opt-btn${language === l.code ? ' active' : ''}`}
                  onClick={() => {
                    setLanguage(l.code);
                    setLangOpen(false);
                  }}
                >
                  <span>{l.flag} {l.native}</span>
                  <small>{l.name}</small>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="earbuds-topbar-wrap" ref={earbudsWrapRef}>
          <button
            className={`status-icon earbuds-pill${isEarbudsActive ? ' connected' : ''}${
              earbudsDetected && earbudsDeviceName ? ' named' : ''
            }`}
            title={
              earbudsDetected && earbudsDeviceName
                ? `Connected: ${earbudsDeviceName}`
                : 'Earbuds & Spatial Audio'
            }
            onClick={(e) => {
              e.stopPropagation();
              setEarbudsPanelOpen((p) => !p);
            }}
          >
            <i className="fas fa-headphones" />
            {earbudsDetected && earbudsDeviceName && (
              <span className="eb-pill-name">{earbudsDeviceName}</span>
            )}
            {isEarbudsActive && <span className="eb-pill-dot" />}
          </button>
          {earbudsPanelOpen && (
            <EarbudsPanel onClose={() => setEarbudsPanelOpen(false)} />
          )}
        </div>

        <button
          className="status-icon"
          title="Switch to Mobile Interface"
          onClick={() => {
            setUiMode('mobile');
            showToast('Switched to Mobile Interface!', 'info');
          }}
        >
          <i className="fas fa-mobile-screen-button" />
        </button>

        <button
          className="status-icon"
          title="Keyboard Shortcuts (?)"
          onClick={() => setShortcutsModalOpen(true)}
        >
          <i className="fas fa-keyboard" />
        </button>

        <div
          className="status-icon"
          title="Toggle Session Time / Clock"
          style={{ cursor: 'pointer' }}
          onClick={() => {
            setShowClock((prev) => {
              const next = !prev;
              showToast(next ? 'Switched to Real Time' : 'Switched to Session Timer', 'info');
              return next;
            });
          }}
        >
          <i className="fas fa-clock" />
          <span id="app-time">{displayTime}</span>
        </div>

        <button
          id="ai-ready-toggle"
          className={settings.aiFeaturesEnabled ? 'ai-ready-glow' : ''}
          title="Toggle AI Features"
          onClick={handleToggleAi}
        >
          <i
            className={`fas ${
              settings.aiFeaturesEnabled ? 'fa-wand-magic-sparkles' : 'fa-robot'
            }`}
          />{' '}
          {settings.aiFeaturesEnabled ? 'AI Ready' : 'AI Off'}
        </button>
      </div>
    </header>
  );
}
