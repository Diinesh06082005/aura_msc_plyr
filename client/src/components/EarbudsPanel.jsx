import React from 'react';
import { cleanAudioDeviceName, EARBUDS_MODES, useAura } from '../context/AuraContext';
import SpatialAudioControls from './SpatialAudioControls';

export default function EarbudsPanel({ inline = false, onClose }) {
  const {
    audioDevices,
    selectedSinkId,
    selectAudioOutput,
    sinkSupported,
    refreshAudioDevices,
    earbudsDetected,
    earbudsForceMode,
    isEarbudsActive,
    earbudsDeviceName,
    audioLabelsHidden,
    unlockAudioDeviceLabels,
    scanBluetoothDevice,
    bluetoothSupported,
    toggleEarbudsForceMode,
    setEarbudsAudioMode,
    settings,
    updateSettings,
  } = useAura();

  return (
    <div className={inline ? 'earbuds-panel inline' : 'earbuds-panel'}>
      <div className="eb-header">
        <div className="eb-title-group">
          <span className={`eb-dot${isEarbudsActive ? ' active' : ''}`} />
          <div>
            <strong>
              {earbudsDetected
                ? earbudsDeviceName || 'Earbuds Connected'
                : earbudsForceMode
                  ? 'Earbuds Mode (Manual)'
                  : 'No Earbuds Detected'}
            </strong>
            <small>
              {isEarbudsActive
                ? 'Hardware tap controls & DSP active'
                : 'Connect Bluetooth earbuds or toggle manually'}
            </small>
          </div>
        </div>
        {onClose && (
          <button className="qd-icon-btn" onClick={onClose} title="Close">
            <i className="fas fa-times" />
          </button>
        )}
      </div>

      <div className="eb-quick-row">
        <button
          className={`eb-toggle-btn${earbudsForceMode ? ' active' : ''}`}
          onClick={toggleEarbudsForceMode}
        >
          <i className="fas fa-headphones" />{' '}
          {earbudsForceMode ? 'Earbuds Mode: ON' : 'Force Earbuds Mode'}
        </button>
        {bluetoothSupported && (
          <button
            className="eb-refresh-btn"
            title="Pair / read exact Bluetooth earbud name"
            onClick={scanBluetoothDevice}
          >
            <i className="fab fa-bluetooth-b" />
          </button>
        )}
        <button
          className="eb-refresh-btn"
          title="Rescan audio output devices"
          onClick={() => refreshAudioDevices({ announce: true, forceAnnounce: true })}
        >
          <i className="fas fa-rotate" />
        </button>
      </div>

      {audioLabelsHidden && (
        <button className="eb-detect-name-btn" onClick={unlockAudioDeviceLabels}>
          <i className="fas fa-magnifying-glass" />
          <div>
            <strong>Detect Exact Earbud Name</strong>
            <small>One-time permission unlocks your Bluetooth model name</small>
          </div>
        </button>
      )}

      {sinkSupported && audioDevices.length > 0 && (
        <div className="eb-section">
          <label className="eb-label">Audio Output Device</label>
          <select
            className="aura-select eb-select"
            value={selectedSinkId}
            onChange={(e) => selectAudioOutput(e.target.value)}
          >
            {audioDevices.map((d, i) => (
              <option key={d.deviceId || i} value={d.deviceId}>
                {d.label ? cleanAudioDeviceName(d.label) : `Audio Output ${i + 1}`}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="eb-section">
        <label className="eb-label">Earbuds Audio Profile</label>
        <div className="eb-modes-grid">
          {Object.entries(EARBUDS_MODES).map(([key, mode]) => (
            <button
              key={key}
              className={`eb-mode-btn${settings.earbudsAudioMode === key ? ' active' : ''}`}
              onClick={() => setEarbudsAudioMode(key)}
              title={mode.desc}
            >
              <i className={`fas ${mode.icon}`} />
              <span>{mode.name}</span>
            </button>
          ))}
        </div>
      </div>

      <SpatialAudioControls />

      <div className="eb-switches">
        <label className="eb-switch-row">
          <span>Auto-pause on disconnect</span>
          <input
            type="checkbox"
            checked={Boolean(settings.earbudsAutoPause)}
            onChange={(e) => updateSettings({ earbudsAutoPause: e.target.checked })}
          />
        </label>
        <label className="eb-switch-row">
          <span>Auto-resume on reconnect</span>
          <input
            type="checkbox"
            checked={Boolean(settings.earbudsAutoResume)}
            onChange={(e) => updateSettings({ earbudsAutoResume: e.target.checked })}
          />
        </label>
        <label className="eb-switch-row">
          <span>Hearing Safe Cap (70% max)</span>
          <input
            type="checkbox"
            checked={Boolean(settings.earbudsSafeVolume)}
            onChange={(e) => updateSettings({ earbudsSafeVolume: e.target.checked })}
          />
        </label>
      </div>

      <div className="eb-tip">
        <i className="fas fa-circle-info" /> Single/double/triple taps on Bluetooth earbuds
        automatically trigger Play/Pause, Next, and Previous via Media Session API.
      </div>
    </div>
  );
}
