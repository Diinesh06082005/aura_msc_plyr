import React from 'react';
import { useAura } from '../context/AuraContext';

export default function QueueDrawer() {
  const {
    queue,
    currentIndex,
    queueDrawerOpen,
    setQueueDrawerOpen,
    jumpToQueueIndex,
    removeFromQueue,
    moveQueueItem,
    clearQueue,
  } = useAura();

  if (!queueDrawerOpen) return null;

  const currentTrack = currentIndex > -1 ? queue[currentIndex] : null;
  const upcoming = queue
    .map((track, idx) => ({ track, idx }))
    .filter(({ idx }) => idx > currentIndex);

  return (
    <aside className="queue-drawer" aria-label="Playback Queue">
      <div className="queue-drawer-header">
        <h3>Queue</h3>
        <div className="queue-drawer-actions">
          {upcoming.length > 0 && (
            <button className="qd-text-btn" onClick={clearQueue}>
              Clear
            </button>
          )}
          <button
            className="qd-icon-btn"
            title="Close Queue"
            onClick={() => setQueueDrawerOpen(false)}
          >
            <i className="fas fa-times" />
          </button>
        </div>
      </div>

      <div className="queue-drawer-body">
        {currentTrack && (
          <div className="qd-section">
            <h4>Now Playing</h4>
            <div className="qd-item active">
              <img
                src={
                  currentTrack.thumbnail || 'https://placehold.co/40x40/2a2a3a/e0e0e0?text=A'
                }
                alt=""
              />
              <div className="qd-meta">
                <div className="qd-title">{currentTrack.name.replace(/\.[^/.]+$/, '')}</div>
                <div className="qd-artist">{currentTrack.artist || 'Unknown Artist'}</div>
              </div>
              <i className="fas fa-volume-high qd-playing-icon" />
            </div>
          </div>
        )}

        <div className="qd-section">
          <h4>Next Up ({upcoming.length})</h4>
          {upcoming.length === 0 ? (
            <p className="qd-empty">Queue is empty. Add songs from your library or Jamendo.</p>
          ) : (
            upcoming.map(({ track, idx }) => (
              <div key={`${track.id}-${idx}`} className="qd-item">
                <img
                  src={track.thumbnail || 'https://placehold.co/40x40/2a2a3a/e0e0e0?text=A'}
                  alt=""
                  onClick={() => jumpToQueueIndex(idx)}
                />
                <div className="qd-meta" onClick={() => jumpToQueueIndex(idx)}>
                  <div className="qd-title">{track.name.replace(/\.[^/.]+$/, '')}</div>
                  <div className="qd-artist">{track.artist || 'Unknown Artist'}</div>
                </div>
                <div className="qd-item-actions">
                  <button
                    className="qd-icon-btn"
                    title="Move Up"
                    disabled={idx === currentIndex + 1}
                    onClick={() => moveQueueItem(idx, idx - 1)}
                  >
                    <i className="fas fa-chevron-up" />
                  </button>
                  <button
                    className="qd-icon-btn"
                    title="Move Down"
                    disabled={idx === queue.length - 1}
                    onClick={() => moveQueueItem(idx, idx + 1)}
                  >
                    <i className="fas fa-chevron-down" />
                  </button>
                  <button
                    className="qd-icon-btn danger"
                    title="Remove from queue"
                    onClick={() => removeFromQueue(idx)}
                  >
                    <i className="fas fa-times" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </aside>
  );
}
