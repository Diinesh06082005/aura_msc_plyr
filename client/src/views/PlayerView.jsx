import React, { useEffect, useRef, useState } from 'react';
import SpatialAudioControls from '../components/SpatialAudioControls';
import { EQ_PRESETS, formatTime, useAura } from '../context/AuraContext';

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];
const SLEEP_OPTIONS = [
  { label: 'Off', value: null },
  { label: '5 min', value: 5 },
  { label: '15 min', value: 15 },
  { label: '30 min', value: 30 },
  { label: '45 min', value: 45 },
  { label: '60 min', value: 60 },
  { label: 'End of track', value: 'end-of-track' },
];

export default function PlayerView() {
  const {
    queue,
    currentIndex,
    isPlaying,
    isShuffle,
    repeatMode,
    volume,
    currentTime,
    duration,
    currentTrackMetadata,
    settings,
    updateSettings,
    playlists,
    analyserRef,
    togglePlayPause,
    playNext,
    playPrev,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    toggleRepeat,
    toggleLike,
    jumpToQueueIndex,
    moveQueueItem,
    removeFromQueue,
    setEqPreset,
    setEqBand,
    openAiLyrics,
    openAiInsights,
    sleepTimerMode,
    setSleepTimerMode,
    sleepSecondsLeft,
    setShortcutsModalOpen,
    showToast,
  } = useAura();

  const [eqOpen, setEqOpen] = useState(false);
  const [sleepOpen, setSleepOpen] = useState(false);
  const [spatialOpen, setSpatialOpen] = useState(false);
  const canvasRef = useRef(null);
  const currentQueueItemRef = useRef(null);
  const eqContainerRef = useRef(null);
  const sleepRef = useRef(null);
  const spatialRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (eqContainerRef.current && !eqContainerRef.current.contains(e.target)) setEqOpen(false);
      if (sleepRef.current && !sleepRef.current.contains(e.target)) setSleepOpen(false);
      if (spatialRef.current && !spatialRef.current.contains(e.target)) setSpatialOpen(false);
    };
    document.addEventListener('click', handleOutside);
    return () => document.removeEventListener('click', handleOutside);
  }, []);

  // Radial Frequency Visualizer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (
      !isPlaying ||
      !settings.musicVisualizer ||
      settings.skeletonMode ||
      !settings.visualEffects ||
      !analyserRef.current
    ) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return undefined;
    }

    let frameId;
    const analyser = analyserRef.current;
    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const draw = () => {
      frameId = requestAnimationFrame(draw);
      analyser.getByteFrequencyData(dataArray);
      const WIDTH = canvas.width;
      const HEIGHT = canvas.height;
      ctx.clearRect(0, 0, WIDTH, HEIGHT);

      const centerX = WIDTH / 2;
      const centerY = HEIGHT / 2;
      const radius = Math.min(WIDTH, HEIGHT) / 3;

      for (let i = 0; i < bufferLength; i++) {
        const barHeight = dataArray[i] / 2.5;
        const angle = (i / bufferLength) * 2 * Math.PI;
        const x1 = centerX + radius * Math.cos(angle);
        const y1 = centerY + radius * Math.sin(angle);
        const x2 = centerX + (radius + barHeight) * Math.cos(angle);
        const y2 = centerY + (radius + barHeight) * Math.sin(angle);

        const gradient = ctx.createLinearGradient(x1, y1, x2, y2);
        const hue = (i / bufferLength) * 360;
        gradient.addColorStop(0, `hsla(${hue}, 100%, 70%, 0)`);
        gradient.addColorStop(0.5, `hsl(${hue}, 100%, 60%)`);
        gradient.addColorStop(1, `hsla(${hue}, 100%, 50%, 0)`);

        ctx.strokeStyle = gradient;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    };

    draw();
    return () => cancelAnimationFrame(frameId);
  }, [isPlaying, settings.musicVisualizer, settings.skeletonMode, settings.visualEffects, analyserRef]);

  useEffect(() => {
    currentQueueItemRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [currentIndex]);

  const activeEqValues =
    settings.activeEqPreset === 'custom'
      ? settings.customEqValues
      : EQ_PRESETS[settings.activeEqPreset]?.values || { low: 0, mid: 0, high: 0 };

  const currentTrack = currentIndex > -1 ? queue[currentIndex] : null;
  const isLiked = currentTrack
    ? (playlists['Liked Songs']?.tracks || []).includes(currentTrack.id)
    : false;

  const handleAiAction = (type) => {
    if (!currentTrack) {
      showToast('Play a song to use AI features.', 'info');
      return;
    }
    const title = currentTrackMetadata.title || currentTrack.name;
    const artist = currentTrackMetadata.artist || 'Unknown Artist';
    if (type === 'lyrics') openAiLyrics(title, artist);
    else openAiInsights(title, artist);
  };

  const handleShare = () => {
    if (!currentTrack) return;
    const txt = `Listening to "${currentTrackMetadata.title || currentTrack.name}" by ${
      currentTrackMetadata.artist || 'Unknown Artist'
    } on Aura Player`;
    navigator.clipboard?.writeText(txt).then(
      () => showToast('Copied track info to clipboard!', 'success'),
      () => showToast(txt, 'info')
    );
  };

  const cycleSpeed = () => {
    const cur = settings.playbackRate || 1;
    const idx = SPEED_OPTIONS.indexOf(cur);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    updateSettings({ playbackRate: next });
    showToast(`Playback speed: ${next}x`, 'info');
  };

  const volumeIcon =
    volume === 0 ? 'fa-volume-xmark' : volume < 0.5 ? 'fa-volume-low' : 'fa-volume-high';

  return (
    <div className="player-view-wrapper">
      <div className="player-main">
        <div className="visualizer-disc-wrap">
          <canvas ref={canvasRef} id="visualizer-canvas" width="220" height="220" />
          <div
            className={`player-disc-art${
              isPlaying && (currentTrackMetadata.picture || currentTrack?.thumbnail)
                ? ' spinning'
                : ''
            }${currentTrackMetadata.picture || currentTrack?.thumbnail ? '' : ' no-art'}`}
          >
            {currentTrackMetadata.picture || currentTrack?.thumbnail ? (
              <img
                src={currentTrackMetadata.picture || currentTrack?.thumbnail}
                alt="album art"
              />
            ) : (
              <div className="player-disc-fallback">
                <i className="fas fa-music" />
              </div>
            )}
          </div>
        </div>

        <div className="player-track-info">
          <div className="title">{currentTrackMetadata.title || 'No song selected'}</div>
          <div className="artist">{currentTrackMetadata.artist || 'Select a song to play'}</div>
        </div>

        <div className="player-controls-backdrop">
          <div className="player-ai-actions">
            <button
              className={`like-inline-btn${isLiked ? ' active' : ''}`}
              title="Like (L)"
              onClick={() => currentTrack && toggleLike(currentTrack.id)}
            >
              <i className="fas fa-heart" />
            </button>
            <button id="ai-lyrics-btn" title="Get Lyrics Themes" onClick={() => handleAiAction('lyrics')}>
              <i className="fas fa-microphone-alt" /> Lyrics
            </button>
            <button id="ai-insights-btn" title="Get Song Insights" onClick={() => handleAiAction('insights')}>
              <i className="fas fa-lightbulb" /> Insights
            </button>
            <button title="Playback Speed" onClick={cycleSpeed}>
              {settings.playbackRate || 1}x
            </button>
            <button title="Share / Copy" onClick={handleShare}>
              <i className="fas fa-share-nodes" />
            </button>
          </div>

          <div className="player-controls-group">
            <div className="progress-container">
              <span id="current-time">{formatTime(currentTime)}</span>
              <input
                type="range"
                id="progress-bar"
                min="0"
                max={duration || 0}
                step="0.5"
                value={currentTime || 0}
                onChange={(e) => seek(e.target.value)}
              />
              <span id="total-duration">{formatTime(duration)}</span>
            </div>

            <div className="main-controls">
              <div className="player-controls">
                <button
                  className={`btn btn-icon btn-ghost${isShuffle ? ' active' : ''}`}
                  id="shuffle-btn"
                  aria-pressed={isShuffle}
                  title="Shuffle (S)"
                  onClick={toggleShuffle}
                >
                  <span className="icon-wrap"><i className="fas fa-random" /></span>
                </button>
                <button
                  className="btn btn-icon btn-ghost"
                  id="prev-btn"
                  title="Previous (Shift+Left)"
                  onClick={playPrev}
                >
                  <span className="icon-wrap"><i className="fas fa-backward-step" /></span>
                </button>
                <button
                  className="btn play btn-live"
                  id="play-pause-btn"
                  aria-pressed={isPlaying}
                  title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
                  onClick={togglePlayPause}
                >
                  <span className="play-inner">
                    <span className="icon-play"><i className="fas fa-play" /></span>
                    <span className="icon-pause"><i className="fas fa-pause" /></span>
                  </span>
                </button>
                <button
                  className="btn btn-icon btn-ghost"
                  id="next-btn"
                  title="Next (Shift+Right)"
                  onClick={() => playNext(false)}
                >
                  <span className="icon-wrap"><i className="fas fa-forward-step" /></span>
                </button>
                <button
                  className={`btn btn-icon btn-ghost${repeatMode !== 'none' ? ' active' : ''}`}
                  id="repeat-btn"
                  aria-pressed={repeatMode !== 'none'}
                  title={`Repeat: ${repeatMode} (R)`}
                  onClick={toggleRepeat}
                >
                  <span className="icon-wrap">
                    <i className={`fas ${repeatMode === 'one' ? 'fa-1' : 'fa-repeat'}`} />
                  </span>
                </button>
              </div>
            </div>

            <div className="secondary-controls">
              <div className="volume-container">
                <div className="volume-group">
                  <button
                    className="btn btn-icon btn-ghost"
                    id="volume-btn"
                    title="Mute/Unmute (M)"
                    onClick={toggleMute}
                  >
                    <span className="icon-wrap"><i className={`fas ${volumeIcon}`} /></span>
                  </button>
                  <input
                    type="range"
                    className="volume-slider"
                    id="volume-slider"
                    min="0"
                    max="1"
                    step="0.01"
                    value={volume}
                    onChange={(e) => setVolume(e.target.value)}
                  />
                </div>
              </div>

              <div className="player-right-tools">
                <div className="eq-container" ref={spatialRef}>
                  <button
                    className={
                      settings.spatialAudioEnabled ||
                      settings.dolbySurroundEnabled ||
                      settings.monoAudioEnabled ||
                      spatialOpen
                        ? 'active'
                        : ''
                    }
                    title="Spatial 8D / Dolby / Mono Audio"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSpatialOpen((p) => !p);
                      setEqOpen(false);
                      setSleepOpen(false);
                    }}
                  >
                    <i className="fas fa-cube" />
                  </button>
                  {spatialOpen && (
                    <div className="spatial-popover" onClick={(e) => e.stopPropagation()}>
                      <SpatialAudioControls compact onClose={() => setSpatialOpen(false)} />
                    </div>
                  )}
                </div>

                <div className="eq-container" ref={sleepRef}>
                  <button
                    className={sleepTimerMode ? 'active' : ''}
                    title="Sleep Timer"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSleepOpen((p) => !p);
                    }}
                  >
                    <i className="fas fa-moon" />
                    {sleepTimerMode ? (
                      <span className="sleep-mini-txt">
                        {sleepTimerMode === 'end-of-track' ? 'End' : formatTime(sleepSecondsLeft)}
                      </span>
                    ) : null}
                  </button>
                  {sleepOpen && (
                    <div className="sleep-panel">
                      <div className="sleep-panel-title">Sleep Timer</div>
                      {SLEEP_OPTIONS.map((opt) => (
                        <button
                          key={opt.label}
                          className={`sleep-opt-btn${sleepTimerMode === opt.value ? ' active' : ''}`}
                          onClick={() => {
                            setSleepTimerMode(opt.value);
                            setSleepOpen(false);
                            showToast(
                              opt.value === null
                                ? 'Sleep timer turned off.'
                                : `Sleep timer set: ${opt.label}`,
                              'info'
                            );
                          }}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <button title="Keyboard Shortcuts (?)" onClick={() => setShortcutsModalOpen(true)}>
                  <i className="fas fa-keyboard" />
                </button>

                <div className="eq-container" ref={eqContainerRef}>
                  <button
                    id="eq-btn"
                    className={eqOpen ? 'active' : ''}
                    title="Equalizer"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEqOpen((prev) => !prev);
                    }}
                  >
                    <i className="fas fa-sliders" />
                  </button>

                  <div className={`eq-panel${eqOpen ? ' active' : ''}`} id="eq-panel">
                    <div className="eq-sliders-container">
                      <div className="eq-slider-wrapper">
                        <label>Bass</label>
                        <input
                          type="range"
                          className="eq-slider"
                          min="-10"
                          max="10"
                          step="1"
                          value={activeEqValues.low ?? 0}
                          onChange={(e) => setEqBand('low', parseFloat(e.target.value))}
                        />
                      </div>
                      <div className="eq-slider-wrapper">
                        <label>Mids</label>
                        <input
                          type="range"
                          className="eq-slider"
                          min="-10"
                          max="10"
                          step="1"
                          value={activeEqValues.mid ?? 0}
                          onChange={(e) => setEqBand('mid', parseFloat(e.target.value))}
                        />
                      </div>
                      <div className="eq-slider-wrapper">
                        <label>Treble</label>
                        <input
                          type="range"
                          className="eq-slider"
                          min="-10"
                          max="10"
                          step="1"
                          value={activeEqValues.high ?? 0}
                          onChange={(e) => setEqBand('high', parseFloat(e.target.value))}
                        />
                      </div>
                    </div>
                    <div className="eq-presets-container">
                      {Object.entries(EQ_PRESETS).map(([key, preset]) => (
                        <button
                          key={key}
                          className={`eq-preset-btn${settings.activeEqPreset === key ? ' active' : ''}`}
                          onClick={() => setEqPreset(key)}
                        >
                          <i className={`fas ${preset.icon}`} /> {preset.name}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="player-queue-container">
        <h3>Up Next ({Math.max(0, queue.length - currentIndex - 1)})</h3>
        <ul id="player-queue-list">
          {queue.map((track, index) => {
            const cls = `queue-track-item enhanced${index < currentIndex ? ' previous' : ''}${
              index === currentIndex ? ' current' : ''
            }`;
            return (
              <li
                key={`${track.id}-${index}`}
                ref={index === currentIndex ? currentQueueItemRef : null}
                className={cls}
                title={`Play ${track.name.replace(/\.[^/.]+$/, '')}`}
              >
                <span
                  className="qt-name"
                  onClick={() => {
                    if (index !== currentIndex) jumpToQueueIndex(index);
                  }}
                >
                  {track.name.replace(/\.[^/.]+$/, '')}
                </span>
                {index !== currentIndex && (
                  <span className="qt-btns">
                    <button onClick={() => moveQueueItem(index, index - 1)} title="Move Up">
                      <i className="fas fa-chevron-up" />
                    </button>
                    <button onClick={() => moveQueueItem(index, index + 1)} title="Move Down">
                      <i className="fas fa-chevron-down" />
                    </button>
                    <button onClick={() => removeFromQueue(index)} title="Remove">
                      <i className="fas fa-times" />
                    </button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
