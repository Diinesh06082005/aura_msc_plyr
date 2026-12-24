import React from 'react';
import { useAura } from '../context/AuraContext';
import EarbudsPanel from '../components/EarbudsPanel';
import { LANGUAGES } from '../i18n/translations';

export default function ControlsView() {
  const { settings, updateSettings, setShortcutsModalOpen, setUiMode, language, setLanguage, t, showToast } = useAura();

  const toggle = (key) => (e) => {
    updateSettings({ [key]: e.target.checked });
  };

  return (
    <>
      <header className="dashboard-header">
        <h2>Controls &amp; Settings</h2>
        <button className="action-button secondary" onClick={() => setShortcutsModalOpen(true)}>
          <i className="fas fa-keyboard" /> Keyboard Shortcuts
        </button>
      </header>
      <div className="controls-container">
        <h3 className="settings-section-title">Interface Layout</h3>
        <div className="setting-row">
          <span>{t('language')}</span>
          <select
            className="aura-select"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.flag} {l.native} ({l.name})
              </option>
            ))}
          </select>
          <small>Applies to UI labels, YouTube interface, captions preference, and subtitle uploads.</small>
        </div>
        <div className="setting-row">
          <span>App Interface Mode</span>
          <div className="ui-mode-segmented">
            {['auto', 'desktop', 'mobile'].map((mode) => (
              <button
                key={mode}
                className={`ui-mode-btn${settings.uiMode === mode ? ' active' : ''}`}
                onClick={() => {
                  setUiMode(mode);
                  showToast(`Interface mode: ${mode.toUpperCase()}`, 'info');
                }}
              >
                <i
                  className={`fas ${
                    mode === 'mobile'
                      ? 'fa-mobile-screen-button'
                      : mode === 'desktop'
                        ? 'fa-desktop'
                        : 'fa-wand-magic-sparkles'
                  }`}
                />{' '}
                {mode.charAt(0).toUpperCase() + mode.slice(1)}
              </button>
            ))}
          </div>
          <small>
            Switch between the full Desktop studio layout and the dedicated Mobile app experience
            (Auto switches at 768px width).
          </small>
        </div>

        <h3 className="settings-section-title">Earbuds &amp; Bluetooth Audio</h3>
        <EarbudsPanel inline />

        <h3 className="settings-section-title">Playback</h3>
        <div className="setting-row">
          <span>Smooth Track Fade-In (Crossfade Feel)</span>
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={Boolean(settings.crossfadeEnabled)}
              onChange={toggle('crossfadeEnabled')}
            />
            <span className="slider" />
          </label>
          <small>Smoothly ramps audio volume when starting a new song.</small>
        </div>
        <div className="setting-row">
          <span>Default Playback Speed</span>
          <select
            className="aura-select"
            value={settings.playbackRate || 1}
            onChange={(e) => updateSettings({ playbackRate: parseFloat(e.target.value) })}
          >
            <option value="0.75">0.75x</option>
            <option value="1">1.0x (Normal)</option>
            <option value="1.25">1.25x</option>
            <option value="1.5">1.5x</option>
            <option value="2">2.0x</option>
          </select>
        </div>

        <h3 className="settings-section-title">General</h3>
        <div className="setting-row">
          <span>Dynamic Island Notifications</span>
          <label className="toggle-switch">
            <input
              type="checkbox"
              id="toggle-dynamic-island"
              checked={Boolean(settings.dynamicIsland)}
              onChange={toggle('dynamicIsland')}
            />
            <span className="slider" />
          </label>
        </div>
        <div className="setting-row">
          <span>Enable All Messages</span>
          <label className="toggle-switch">
            <input
              type="checkbox"
              id="toggle-messages"
              checked={Boolean(settings.showMessages)}
              onChange={toggle('showMessages')}
            />
            <span className="slider" />
          </label>
        </div>

        <h3 className="settings-section-title">AI Features</h3>
        <div className="setting-row">
          <span>Enable AI DJ Transitions</span>
          <label className="toggle-switch">
            <input
              type="checkbox"
              id="toggle-ai-dj"
              checked={Boolean(settings.aiDjEnabled)}
              onChange={toggle('aiDjEnabled')}
            />
            <span className="slider" />
          </label>
          <small>
            Let the AI announce the next track like a radio DJ. Requires an internet connection.
          </small>
        </div>

        <h3 className="settings-section-title">Performance &amp; Appearance</h3>
        <div className="setting-row">
          <span>
            <i className="fas fa-bolt" style={{ marginRight: 6, color: 'var(--primary-color)' }} />
            Skeleton / Lite Mode (Fast)
          </span>
          <label className="toggle-switch">
            <input
              type="checkbox"
              id="toggle-skeleton-mode"
              checked={Boolean(settings.skeletonMode)}
              onChange={toggle('skeletonMode')}
            />
            <span className="slider" />
          </label>
          <small>
            Strips blurs, glows, shadows, canvas visualizer, and animations for maximum speed and
            instant loading on low-end devices. Saved immediately on this device.
          </small>
        </div>
        <div className="setting-row">
          <span>App Title Glow Effect</span>
          <label className="toggle-switch">
            <input
              type="checkbox"
              id="toggle-title-glow"
              checked={Boolean(settings.titleGlow)}
              onChange={toggle('titleGlow')}
            />
            <span className="slider" />
          </label>
        </div>
        <div className="setting-row">
          <span>Music Visualizer</span>
          <label className="toggle-switch">
            <input
              type="checkbox"
              id="toggle-music-visualizer"
              checked={Boolean(settings.musicVisualizer)}
              onChange={toggle('musicVisualizer')}
            />
            <span className="slider" />
          </label>
          <small>
            The animated frequency bars in the player. Disabling can improve performance while
            playing music.
          </small>
        </div>
        <div className="setting-row">
          <span>Advanced Visual Effects</span>
          <label className="toggle-switch">
            <input
              type="checkbox"
              id="toggle-visual-effects"
              checked={Boolean(settings.visualEffects)}
              onChange={toggle('visualEffects')}
            />
            <span className="slider" />
          </label>
          <small>
            Disables background blur and other intensive effects for maximum speed.
          </small>
        </div>
      </div>
    </>
  );
}
