import React from 'react';
import { useAura } from '../context/AuraContext';
import { useParty } from '../context/PartyContext';

export default function PartyMiniBar() {
  const { currentView, setCurrentView } = useAura();
  const {
    room,
    connected,
    canControl,
    handlePlayPause,
    handleForceResync,
    disconnectRoom,
  } = useParty();

  if (!room || currentView === 'party') return null;

  return (
    <div className="party-mini-bar" role="status" aria-label="Active listening room">
      <button
        type="button"
        className="party-mini-info"
        onClick={() => setCurrentView('party')}
        title="Return to room"
      >
        <span className={`party-mini-dot${connected ? ' on' : ''}`} />
        <div className="party-mini-text">
          <strong>
            {room.name} ({room.code})
          </strong>
          <span>
            {room.memberCount} listening ·{' '}
            {room.media ? `${room.isPlaying ? '▶ ' : '⏸ '}${room.media.title}` : 'Idle'}
          </span>
        </div>
      </button>
      <div className="party-mini-actions">
        {canControl && room.mediaType !== 'none' && (
          <button
            type="button"
            title={room.isPlaying ? 'Pause room' : 'Play room'}
            onClick={handlePlayPause}
          >
            <i className={`fas ${room.isPlaying ? 'fa-pause' : 'fa-play'}`} />
          </button>
        )}
        <button type="button" title="Resync audio" onClick={handleForceResync}>
          <i className="fas fa-arrows-rotate" />
        </button>
        <button type="button" title="Leave room" onClick={() => disconnectRoom(true)}>
          <i className="fas fa-xmark" />
        </button>
      </div>
    </div>
  );
}
