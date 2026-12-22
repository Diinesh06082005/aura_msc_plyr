import React, { useEffect, useRef } from 'react';
import { SPATIAL_PATTERNS, useAura } from '../context/AuraContext';

export default function SpatialAudioControls({ compact = false, onClose }) {
  const {
    settings,
    updateSettings,
    toggleSpatialAudio,
    setSpatialPattern,
    toggleDolbySurround,
    toggleMonoAudio,
    runSpatialTest,
    spatialTestActive,
    subscribeSpatialPosition,
  } = useAura();

  const dotRef = useRef(null);
  const labelRef = useRef(null);
  const leftBudRef = useRef(null);
  const rightBudRef = useRef(null);

  // 60fps DOM-only updater for smooth L <-> R indicator with zero React re-renders
  useEffect(() => {
    return subscribeSpatialPosition((x, z, active, testing) => {
      if (dotRef.current) {
        const pct = ((x + 1) / 2) * 100; // 0% = full Left, 50% = Center, 100% = full Right
        const depthScale = active ? 0.86 + (1 - Math.abs(z)) * 0.24 : 1;
        dotRef.current.style.left = `${pct}%`;
        dotRef.current.style.transform = `translate(-50%, -50%) scale(${depthScale.toFixed(2)})`;
        dotRef.current.style.opacity = active ? '1' : '0.45';
        dotRef.current.classList.toggle('testing', Boolean(testing));
        dotRef.current.classList.toggle('active', Boolean(active));
      }
      if (leftBudRef.current) {
        const lGlow = active ? Math.max(0, -x) : 0;
        leftBudRef.current.style.setProperty('--bud-glow', lGlow.toFixed(2));
        leftBudRef.current.classList.toggle('lit', lGlow > 0.25);
      }
      if (rightBudRef.current) {
        const rGlow = active ? Math.max(0, x) : 0;
        rightBudRef.current.style.setProperty('--bud-glow', rGlow.toFixed(2));
        rightBudRef.current.classList.toggle('lit', rGlow > 0.25);
      }
      if (labelRef.current) {
        if (!active) {
          labelRef.current.textContent = settings.monoAudioEnabled
            ? 'MONO (L+R CENTER)'
            : 'CENTERED STEREO';
        } else if (Math.abs(x) < 0.18) {
          labelRef.current.textContent = testing ? 'TEST · CENTER' : 'CENTER';
        } else if (x < 0) {
          const pct = Math.round(Math.abs(x) * 100);
          labelRef.current.textContent = `${testing ? 'TEST · ' : ''}LEFT ${pct}%`;
        } else {
          const pct = Math.round(x * 100);
          labelRef.current.textContent = `${testing ? 'TEST · ' : ''}RIGHT ${pct}%`;
        }
      }
    });
  }, [settings.monoAudioEnabled, subscribeSpatialPosition]);

  const speedHz = Number(settings.spatialSpeed ?? 0.14);
  const cycleSeconds = speedHz > 0 ? (1 / speedHz).toFixed(1) : '7.1';
  const depthPct = Math.round(Number(settings.spatialDepth ?? 0.95) * 100);
  const reverbPct = Math.round(Number(settings.dolbyReverbMix ?? 0.28) * 100);

  return (
    <div className={`spatial-box${compact ? ' compact' : ''}`}>
      <div className="spatial-head">
        <div>
          <label className="eb-label" style={{ marginBottom: 0 }}>
            <i className="fas fa-cube" style={{ marginRight: 5 }} />
            Spatial · Dolby · Mono
          </label>
        </div>
        <div className="spatial-head-actions">
          <button
            type="button"
            className={`sp-test-btn${spatialTestActive ? ' active' : ''}`}
            onClick={runSpatialTest}
            title="Play a stereo test chime moving Left bud → Right bud"
          >
            <i className={`fas ${spatialTestActive ? 'fa-stop' : 'fa-wave-square'}`} />{' '}
            {spatialTestActive ? 'Stop' : 'Test L→R'}
          </button>
          {onClose && (
            <button type="button" className="qd-icon-btn" onClick={onClose} title="Close">
              <i className="fas fa-times" />
            </button>
          )}
        </div>
      </div>

      {/* Live L <-> R Earbud Movement Visualizer */}
      <div
        className={`sp-radar${settings.spatialAudioEnabled || spatialTestActive ? ' active' : ''}`}
        aria-label="Live stereo position between Left and Right earbuds"
      >
        <div ref={leftBudRef} className="sp-bud left">
          <span>L</span>
        </div>
        <div className="sp-track">
          <div className="sp-center-tick" />
          <div ref={dotRef} className="sp-dot" />
        </div>
        <div ref={rightBudRef} className="sp-bud right">
          <span>R</span>
        </div>
        <span ref={labelRef} className="sp-pos-label">
          CENTERED STEREO
        </span>
      </div>

      {/* Primary Engine Toggles */}
      <div className="sp-toggle-grid">
        <button
          type="button"
          className={`sp-chip-btn${settings.spatialAudioEnabled ? ' active' : ''}`}
          onClick={toggleSpatialAudio}
          title="Smoothly moves audio between Left & Right earbuds"
        >
          <i className="fas fa-arrows-left-right" />
          <span>8D Spatial</span>
          <small>{settings.spatialAudioEnabled ? 'ON' : 'OFF'}</small>
        </button>

        <button
          type="button"
          className={`sp-chip-btn dolby${settings.dolbySurroundEnabled ? ' active' : ''}`}
          onClick={toggleDolbySurround}
          title="Dolby Atmos-inspired DSP: wide Haas soundstage, warm sub-bass, crisp air & room reverb"
        >
          <i className="fas fa-volume-high" />
          <span>Dolby DSP</span>
          <small>{settings.dolbySurroundEnabled ? 'ON' : 'OFF'}</small>
        </button>

        <button
          type="button"
          className={`sp-chip-btn mono${settings.monoAudioEnabled ? ' active' : ''}`}
          onClick={toggleMonoAudio}
          title="Combines Left & Right channels equally (great for single-earbud listening)"
        >
          <i className="fas fa-compress" />
          <span>Mono</span>
          <small>{settings.monoAudioEnabled ? 'ON' : 'OFF'}</small>
        </button>
      </div>

      {/* Pattern selector */}
      <div className="sp-pattern-row">
        {Object.values(SPATIAL_PATTERNS).map((pat) => (
          <button
            key={pat.id}
            type="button"
            className={`sp-pat-btn${
              settings.spatialAudioEnabled && settings.spatialPattern === pat.id ? ' active' : ''
            }`}
            onClick={() => setSpatialPattern(pat.id)}
            title={pat.desc}
          >
            <i className={`fas ${pat.icon}`} /> {pat.name}
          </button>
        ))}
      </div>

      {/* Fine-Tuning Sliders */}
      <div className="sp-sliders">
        <div className="sp-slider-row">
          <div className="sp-slider-meta">
            <span>Sweep Speed</span>
            <small>{cycleSeconds}s loop</small>
          </div>
          <input
            type="range"
            className="sp-range"
            min="0.06"
            max="0.45"
            step="0.01"
            value={speedHz}
            onChange={(e) => updateSettings({ spatialSpeed: parseFloat(e.target.value) })}
          />
        </div>

        <div className="sp-slider-row">
          <div className="sp-slider-meta">
            <span>Pan Depth (L ↔ R)</span>
            <small>{depthPct}%</small>
          </div>
          <input
            type="range"
            className="sp-range"
            min="0.2"
            max="1"
            step="0.05"
            value={settings.spatialDepth ?? 0.95}
            onChange={(e) => updateSettings({ spatialDepth: parseFloat(e.target.value) })}
          />
        </div>

        {settings.dolbySurroundEnabled && (
          <div className="sp-slider-row">
            <div className="sp-slider-meta">
              <span>Dolby Room Reverb</span>
              <small>{reverbPct}%</small>
            </div>
            <input
              type="range"
              className="sp-range"
              min="0"
              max="1"
              step="0.05"
              value={settings.dolbyReverbMix ?? 0.28}
              onChange={(e) => updateSettings({ dolbyReverbMix: parseFloat(e.target.value) })}
            />
          </div>
        )}
      </div>

      {!compact && (
        <label className="eb-switch-row" style={{ marginTop: 2 }}>
          <span>Auto-enable L↔R Spatial on earbuds connect</span>
          <input
            type="checkbox"
            checked={Boolean(settings.spatialAutoOnEarbuds)}
            onChange={(e) => updateSettings({ spatialAutoOnEarbuds: e.target.checked })}
          />
        </label>
      )}

      {!compact && (
        <div className="eb-tip" style={{ fontSize: '0.7rem' }}>
          <i className="fas fa-circle-info" /> Dolby DSP simulates wide Atmos-style surround
          using real-time Web Audio EQ, compression, Haas widening, and room reverb. Combine{' '}
          <strong>Mono + 8D</strong> to move the entire song smoothly from Left to Right bud.
        </div>
      )}
    </div>
  );
}
