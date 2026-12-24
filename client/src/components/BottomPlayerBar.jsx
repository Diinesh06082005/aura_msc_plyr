import React from 'react';
import { formatTime, useAura } from '../context/AuraContext';
import { useParty } from '../context/PartyContext';

export default function BottomPlayerBar() {
  const {
    queue,
    currentIndex,
    isPlaying,
    isShuffle,
    repeatMode,
    volume,
    currentTime,
    duration,
    hasAudioSrc,
    currentTrackMetadata,
    playlists,
    currentView,
    setCurrentView,
    togglePlayPause,
    playNext,
    playPrev,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    toggleRepeat,
    toggleLike,
    queueDrawerOpen,
    setQueueDrawerOpen,
    openAiLyrics,
    openAiInsights,
    sleepTimerMode,
    sleepSecondsLeft,
    settings,
    toggleSpatialAudio,
  } = useAura();
  const { room: activePartyRoom, shareCurrentTrackToRoom } = useParty();

  if (!hasAudioSrc || currentIndex < 0 || !queue[currentIndex]) {
    return null;
  }

  const track = queue[currentIndex];
  const artwork = currentTrackMetadata.picture || track.thumbnail || null;
  const isLiked = (playlists['Liked Songs']?.tracks || []).includes(track.id);
  const volumeIcon =
    volume === 0 ? 'fa-volume-xmark' : volume < 0.5 ? 'fa-volume-low' : 'fa-volume-high';
  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="bottom-player-bar" role="region" aria-label="Now Playing Controls">
      <div className="bp-left">
        <button
          className="bp-track-btn"
          onClick={() => setCurrentView(currentView === 'player' ? 'home' : 'player')}
          title={currentView === 'player' ? 'Back to Library' : 'Open Full Player'}
        >
          {artwork ? (
            <img src={artwork} alt="cover" className="bp-cover" />
          ) : (
            <div className="bp-cover placeholder">
              <i className="fas fa-music" />
            </div>
          )}
          <div className="bp-meta">
            <div className="bp-title">{currentTrackMetadata.title || track.name}</div>
            <div className="bp-artist">{currentTrackMetadata.artist || track.artist}</div>
          </div>
        </button>
        <button
          className={`bp-icon-btn like-btn${isLiked ? ' active' : ''}`}
          title={isLiked ? 'Remove from Liked Songs (L)' : 'Save to Liked Songs (L)'}
          onClick={() => toggleLike(track.id)}
        >
          <i className="fas fa-heart" />
        </button>
      </div>

      <div className="bp-center">
        <div className="bp-controls">
          <button
            className={`bp-icon-btn${isShuffle ? ' active' : ''}`}
            title="Shuffle (S)"
            onClick={toggleShuffle}
          >
            <i className="fas fa-random" />
          </button>
          <button className="bp-icon-btn" title="Previous (Shift+Left)" onClick={playPrev}>
            <i className="fas fa-backward-step" />
          </button>
          <button
            className="bp-play-btn"
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            onClick={togglePlayPause}
          >
            <i className={`fas ${isPlaying ? 'fa-pause' : 'fa-play'}`} />
          </button>
          <button className="bp-icon-btn" title="Next (Shift+Right)" onClick={() => playNext(false)}>
            <i className="fas fa-forward-step" />
          </button>
          <button
            className={`bp-icon-btn${repeatMode !== 'none' ? ' active' : ''}`}
            title={`Repeat: ${repeatMode} (R)`}
            onClick={toggleRepeat}
          >
            <i className={`fas ${repeatMode === 'one' ? 'fa-1' : 'fa-repeat'}`} />
          </button>
        </div>

        <div className="bp-progress-row">
          <span className="bp-time">{formatTime(currentTime)}</span>
          <input
            type="range"
            className="bp-seek"
            min="0"
            max={duration || 0}
            step="0.5"
            value={currentTime || 0}
            style={{ '--seek-pct': `${pct}%` }}
            onChange={(e) => seek(e.target.value)}
            aria-label="Seek"
          />
          <span className="bp-time">{formatTime(duration)}</span>
        </div>
      </div>

      <div className="bp-right">
        {sleepTimerMode && (
          <span className="bp-sleep-pill" title="Sleep timer active">
            <i className="fas fa-moon" />{' '}
            {sleepTimerMode === 'end-of-track' ? 'End' : formatTime(sleepSecondsLeft)}
          </span>
        )}
        <button
          className="bp-icon-btn"
          title="Lyrics Themes"
          onClick={() =>
            openAiLyrics(
              currentTrackMetadata.title || track.name,
              currentTrackMetadata.artist || track.artist
            )
          }
        >
          <i className="fas fa-microphone-alt" />
        </button>
        <button
          className="bp-icon-btn"
          title="Song Insights"
          onClick={() =>
            openAiInsights(
              currentTrackMetadata.title || track.name,
              currentTrackMetadata.artist || track.artist
            )
          }
        >
          <i className="fas fa-lightbulb" />
        </button>
        <button
          className={`bp-icon-btn${
            settings.spatialAudioEnabled || settings.dolbySurroundEnabled || settings.monoAudioEnabled
              ? ' active'
              : ''
          }`}
          title={
            settings.spatialAudioEnabled
              ? 'Spatial 8D Audio: ON (L ↔ R) — click to toggle'
              : 'Enable Spatial 8D Audio (L ↔ R)'
          }
          onClick={toggleSpatialAudio}
        >
          <i className="fas fa-cube" />
        </button>
        <button
          className={`bp-icon-btn${activePartyRoom ? ' active' : ''}`}
          title={
            activePartyRoom
              ? `Share current song to room ${activePartyRoom.code}`
              : 'Listen Together — start a synced room with this song'
          }
          onClick={shareCurrentTrackToRoom}
        >
          <i className="fas fa-users" />
        </button>
        <button
          className={`bp-icon-btn${queueDrawerOpen ? ' active' : ''}`}
          title="Queue (Q)"
          onClick={() => setQueueDrawerOpen((prev) => !prev)}
        >
          <i className="fas fa-list-ul" />
        </button>
        <div className="bp-volume-wrap">
          <button className="bp-icon-btn" title="Mute/Unmute (M)" onClick={toggleMute}>
            <i className={`fas ${volumeIcon}`} />
          </button>
          <input
            type="range"
            className="bp-volume"
            min="0"
            max="1"
            step="0.01"
            value={volume}
            onChange={(e) => setVolume(e.target.value)}
            aria-label="Volume"
          />
        </div>
        <button
          className="bp-icon-btn"
          title={currentView === 'player' ? 'Collapse Player' : 'Expand Player'}
          onClick={() => setCurrentView(currentView === 'player' ? 'home' : 'player')}
        >
          <i className={`fas ${currentView === 'player' ? 'fa-compress-alt' : 'fa-expand-alt'}`} />
        </button>
      </div>
    </div>
  );
}
