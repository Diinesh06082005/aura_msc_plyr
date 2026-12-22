import React, { useEffect, useState } from 'react';
import { PLAYLIST_GRADIENTS, useAura } from '../context/AuraContext';

function renderFormattedAiText(text) {
  if (!text) return null;
  const lines = text.split('\n');
  return lines.map((line, i) => {
    if (line.startsWith('### ')) return <h3 key={i}>{line.slice(4)}</h3>;
    if (line.startsWith('## ')) return <h3 key={i}>{line.slice(3)}</h3>;
    if (line.trim() === '') return <br key={i} />;
    return (
      <p key={i} style={{ marginBottom: '0.4rem' }}>
        {line.replace(/\*\*(.*?)\*\*/g, '$1')}
      </p>
    );
  });
}

const SHORTCUTS = [
  ['Space', 'Play / Pause'],
  ['← / →', 'Seek backward / forward 5s'],
  ['Shift + ← / →', 'Previous / Next track'],
  ['M', 'Mute / Unmute'],
  ['L', 'Like / Unlike current song'],
  ['S', 'Toggle Shuffle'],
  ['R', 'Cycle Repeat mode'],
  ['Q', 'Toggle Queue drawer'],
  ['Ctrl + K or /', 'Jump to Library search'],
  ['?', 'Open / close this help modal'],
];

export default function Modals() {
  const {
    confirmModal,
    setConfirmModal,
    createPlaylistModal,
    setCreatePlaylistModal,
    editPlaylistModal,
    setEditPlaylistModal,
    editTrackModal,
    setEditTrackModal,
    addToPlaylistModal,
    setAddToPlaylistModal,
    aiContentModal,
    setAiContentModal,
    shortcutsModalOpen,
    setShortcutsModalOpen,
    playlists,
    createPlaylist,
    createAiPlaylist,
    editPlaylist,
    updateTrackMetadata,
    addTrackToPlaylist,
  } = useAura();

  const [playlistInput, setPlaylistInput] = useState('');
  const [playlistDesc, setPlaylistDesc] = useState('');
  const [playlistGrad, setPlaylistGrad] = useState(PLAYLIST_GRADIENTS[0]);

  const [editPlName, setEditPlName] = useState('');
  const [editPlDesc, setEditPlDesc] = useState('');
  const [editPlGrad, setEditPlGrad] = useState(PLAYLIST_GRADIENTS[0]);

  const [trackTitle, setTrackTitle] = useState('');
  const [trackArtist, setTrackArtist] = useState('');
  const [trackAlbum, setTrackAlbum] = useState('');
  const [trackGenre, setTrackGenre] = useState('');

  useEffect(() => {
    if (!createPlaylistModal.open) {
      setPlaylistInput('');
      setPlaylistDesc('');
      setPlaylistGrad(PLAYLIST_GRADIENTS[0]);
    }
  }, [createPlaylistModal.open]);

  useEffect(() => {
    if (editPlaylistModal.open && editPlaylistModal.playlist) {
      setEditPlName(editPlaylistModal.playlist.name || '');
      setEditPlDesc(editPlaylistModal.playlist.description || '');
      setEditPlGrad(editPlaylistModal.playlist.coverGradient || PLAYLIST_GRADIENTS[0]);
    }
  }, [editPlaylistModal]);

  useEffect(() => {
    if (editTrackModal.open && editTrackModal.track) {
      setTrackTitle(editTrackModal.track.name || '');
      setTrackArtist(editTrackModal.track.artist || '');
      setTrackAlbum(editTrackModal.track.album || '');
      setTrackGenre(editTrackModal.track.genre || '');
    }
  }, [editTrackModal]);

  const handleConfirmPlaylist = async () => {
    if (createPlaylistModal.isAiMode) {
      await createAiPlaylist(playlistInput);
    } else {
      const ok = await createPlaylist(playlistInput, playlistDesc, playlistGrad);
      if (ok) setCreatePlaylistModal({ open: false, isAiMode: false });
    }
  };

  const handleSaveEditPlaylist = async () => {
    if (!editPlaylistModal.playlist) return;
    const ok = await editPlaylist(editPlaylistModal.playlist.name, {
      name: editPlName,
      description: editPlDesc,
      coverGradient: editPlGrad,
    });
    if (ok) setEditPlaylistModal({ open: false, playlist: null });
  };

  const handleSaveEditTrack = async () => {
    if (!editTrackModal.track) return;
    const ok = await updateTrackMetadata(editTrackModal.track.id, {
      name: trackTitle,
      artist: trackArtist,
      album: trackAlbum,
      genre: trackGenre,
    });
    if (ok) setEditTrackModal({ open: false, track: null });
  };

  const playlistNames = Object.keys(playlists);

  return (
    <>
      {/* Confirmation Modal */}
      <div className={`modal-overlay${confirmModal.open ? ' show' : ''}`} id="confirmation-modal">
        <div className="modal-content">
          <h3 id="confirmation-title">{confirmModal.title || 'Are you sure?'}</h3>
          <p id="confirmation-message">
            {confirmModal.message || 'This action cannot be undone.'}
          </p>
          <div className="modal-actions">
            <button
              className="modal-btn cancel-btn"
              onClick={() => setConfirmModal((prev) => ({ ...prev, open: false }))}
            >
              Cancel
            </button>
            <button
              className="modal-btn confirm-btn danger"
              onClick={() => {
                if (confirmModal.onConfirm) confirmModal.onConfirm();
                setConfirmModal((prev) => ({ ...prev, open: false }));
              }}
            >
              Confirm
            </button>
          </div>
        </div>
      </div>

      {/* Create Playlist / AI Playlist Modal */}
      <div
        className={`modal-overlay${createPlaylistModal.open ? ' show' : ''}`}
        id="create-playlist-modal"
      >
        <div className="modal-content">
          <h3 id="create-playlist-modal-title">
            {createPlaylistModal.isAiMode ? 'Create Playlist with AI' : 'Create New Playlist'}
          </h3>
          <p id="create-playlist-modal-desc">
            {createPlaylistModal.isAiMode
              ? "Describe the playlist you want (e.g., 'chill lofi beats for studying' or '80s rock anthems')."
              : 'Give your playlist a name, description, and cover gradient.'}
          </p>
          <input
            type="text"
            id="new-playlist-name-modal"
            autoFocus={createPlaylistModal.open}
            placeholder={
              createPlaylistModal.isAiMode ? 'Enter AI prompt...' : 'Enter playlist name...'
            }
            value={playlistInput}
            onChange={(e) => setPlaylistInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleConfirmPlaylist();
            }}
          />
          {!createPlaylistModal.isAiMode && (
            <>
              <input
                type="text"
                placeholder="Description (optional)..."
                value={playlistDesc}
                onChange={(e) => setPlaylistDesc(e.target.value)}
              />
              <div className="gradient-picker">
                {PLAYLIST_GRADIENTS.map((grad) => (
                  <button
                    key={grad}
                    type="button"
                    className={`gradient-swatch${playlistGrad === grad ? ' active' : ''}`}
                    style={{ background: grad }}
                    onClick={() => setPlaylistGrad(grad)}
                  />
                ))}
              </div>
            </>
          )}
          <div className="modal-actions">
            <button
              className="modal-btn cancel-btn"
              onClick={() => setCreatePlaylistModal({ open: false, isAiMode: false })}
            >
              Cancel
            </button>
            <button className="modal-btn confirm-btn" onClick={handleConfirmPlaylist}>
              {createPlaylistModal.isAiMode ? (
                <>
                  <i className="fas fa-wand-magic-sparkles" /> Create
                </>
              ) : (
                'Create'
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Edit Playlist Modal */}
      <div className={`modal-overlay${editPlaylistModal.open ? ' show' : ''}`}>
        <div className="modal-content">
          <h3>Edit Playlist</h3>
          <p>Update the details and cover style for this playlist.</p>
          <input
            type="text"
            placeholder="Playlist name"
            disabled={editPlaylistModal.playlist?.isSystem}
            value={editPlName}
            onChange={(e) => setEditPlName(e.target.value)}
          />
          <input
            type="text"
            placeholder="Description"
            value={editPlDesc}
            onChange={(e) => setEditPlDesc(e.target.value)}
          />
          <div className="gradient-picker">
            {PLAYLIST_GRADIENTS.map((grad) => (
              <button
                key={grad}
                type="button"
                className={`gradient-swatch${editPlGrad === grad ? ' active' : ''}`}
                style={{ background: grad }}
                onClick={() => setEditPlGrad(grad)}
              />
            ))}
          </div>
          <div className="modal-actions">
            <button
              className="modal-btn cancel-btn"
              onClick={() => setEditPlaylistModal({ open: false, playlist: null })}
            >
              Cancel
            </button>
            <button className="modal-btn confirm-btn" onClick={handleSaveEditPlaylist}>
              Save
            </button>
          </div>
        </div>
      </div>

      {/* Edit Track Metadata Modal */}
      <div className={`modal-overlay${editTrackModal.open ? ' show' : ''}`}>
        <div className="modal-content">
          <h3>Edit Track Info</h3>
          <p>Update title, artist, album, or genre in MongoDB.</p>
          <input
            type="text"
            placeholder="Title"
            value={trackTitle}
            onChange={(e) => setTrackTitle(e.target.value)}
          />
          <input
            type="text"
            placeholder="Artist"
            value={trackArtist}
            onChange={(e) => setTrackArtist(e.target.value)}
          />
          <input
            type="text"
            placeholder="Album (optional)"
            value={trackAlbum}
            onChange={(e) => setTrackAlbum(e.target.value)}
          />
          <input
            type="text"
            placeholder="Genre (optional)"
            value={trackGenre}
            onChange={(e) => setTrackGenre(e.target.value)}
          />
          <div className="modal-actions">
            <button
              className="modal-btn cancel-btn"
              onClick={() => setEditTrackModal({ open: false, track: null })}
            >
              Cancel
            </button>
            <button className="modal-btn confirm-btn" onClick={handleSaveEditTrack}>
              Save Changes
            </button>
          </div>
        </div>
      </div>

      {/* Add to Playlist Modal */}
      <div
        className={`modal-overlay${addToPlaylistModal.open ? ' show' : ''}`}
        id="add-to-playlist-modal"
      >
        <div className="modal-content">
          <h3>
            Add &quot;
            <span id="modal-track-name">
              {addToPlaylistModal.track?.name?.replace(/\.[^/.]+$/, '') || ''}
            </span>
            &quot; to...
          </h3>
          <ul id="modal-playlist-list">
            {playlistNames.length > 0 ? (
              playlistNames.map((name) => (
                <li
                  key={name}
                  onClick={() => {
                    if (addToPlaylistModal.track) {
                      addTrackToPlaylist(name, addToPlaylistModal.track.id);
                    }
                    setAddToPlaylistModal({ open: false, track: null });
                  }}
                >
                  {name}
                </li>
              ))
            ) : (
              <p style={{ color: 'var(--text-secondary)' }}>No playlists created yet.</p>
            )}
          </ul>
          <div className="modal-actions">
            <button
              className="modal-btn cancel-btn"
              onClick={() => setAddToPlaylistModal({ open: false, track: null })}
            >
              Cancel
            </button>
          </div>
        </div>
      </div>

      {/* AI Content Modal */}
      <div className={`modal-overlay${aiContentModal.open ? ' show' : ''}`} id="ai-content-modal">
        <div className="modal-content">
          <h3 id="ai-modal-title">{aiContentModal.title}</h3>
          <div id="ai-modal-content">
            {aiContentModal.loading ? (
              <div className="loading-spinner" style={{ margin: '2rem auto' }} />
            ) : (
              renderFormattedAiText(aiContentModal.content)
            )}
          </div>
          <div className="modal-actions">
            <button
              className="modal-btn cancel-btn"
              onClick={() => setAiContentModal((prev) => ({ ...prev, open: false }))}
            >
              Close
            </button>
          </div>
        </div>
      </div>

      {/* Keyboard Shortcuts Modal */}
      <div
        className={`modal-overlay${shortcutsModalOpen ? ' show' : ''}`}
        onClick={() => setShortcutsModalOpen(false)}
      >
        <div className="modal-content" onClick={(e) => e.stopPropagation()}>
          <h3>
            <i className="fas fa-keyboard" style={{ marginRight: '0.5rem' }} />
            Keyboard Shortcuts
          </h3>
          <div className="shortcuts-list">
            {SHORTCUTS.map(([key, label]) => (
              <div key={key} className="shortcut-row">
                <span>{label}</span>
                <kbd>{key}</kbd>
              </div>
            ))}
          </div>
          <div className="modal-actions" style={{ marginTop: '1.25rem' }}>
            <button
              className="modal-btn confirm-btn"
              onClick={() => setShortcutsModalOpen(false)}
            >
              Got it
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
