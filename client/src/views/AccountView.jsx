import React, { useEffect, useState } from 'react';
import { auraApi } from '../api/auraApi';
import { useAura } from '../context/AuraContext';

export default function AccountView() {
  const {
    userName,
    userEmail,
    userProfilePic,
    saveProfile,
    dbConnected,
    googleApiReady,
    googleDriveSignedIn,
    googleUser,
    connectGoogleDrive,
    disconnectGoogleDrive,
    syncGoogleDrive,
    authUser,
    logout,
    settings,
    updateSettings,
  } = useAura();

  const [nameInput, setNameInput] = useState(userName);
  const [storageStats, setStorageStats] = useState(null);

  useEffect(() => {
    if (!dbConnected) return;
    auraApi.getStorageStats().then(setStorageStats).catch(() => {});
  }, [dbConnected]);

  useEffect(() => {
    setNameInput(userName);
  }, [userName]);

  const handlePicUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      saveProfile({ userProfilePic: ev.target.result });
    };
    reader.readAsDataURL(file);
  };

  const displayName = googleDriveSignedIn ? googleUser.name || 'Google User' : nameInput;
  const displayPic = googleDriveSignedIn
    ? googleUser.picture || 'https://placehold.co/100x100/2a2a3a/e0e0e0?text=G'
    : userProfilePic || 'https://placehold.co/100x100/2a2a3a/e0e0e0?text=A';

  return (
    <>
      <header className="dashboard-header">
        <h2>My Account</h2>
        <div className="mcp-status-row">
          {authUser && (
            <span className={`role-badge ${authUser.role}`}>
              {authUser.role.toUpperCase()} · @{authUser.username}
            </span>
          )}
          <span className={`db-status-badge ${dbConnected ? 'connected' : 'disconnected'}`}>
            <i className={`fas ${dbConnected ? 'fa-database' : 'fa-triangle-exclamation'}`} />
            {dbConnected ? 'Atlas Connected' : 'DB Disconnected'}
          </span>
          <button className="action-button secondary" onClick={logout}>
            <i className="fas fa-right-from-bracket" /> Sign Out
          </button>
        </div>
      </header>

      <div className="account-view-container">
        <div className="account-profile-card">
          <div className="profile-pic-container">
            <img id="profile-pic-img" src={displayPic} alt="Profile Picture" />
            {!googleDriveSignedIn && (
              <>
                <input
                  type="file"
                  id="profile-pic-upload"
                  hidden
                  accept="image/*"
                  onChange={handlePicUpload}
                />
                <label
                  htmlFor="profile-pic-upload"
                  className="edit-pic-btn"
                  title="Change profile picture"
                >
                  <i className="fas fa-camera" />
                </label>
              </>
            )}
          </div>

          <div className="profile-details">
            <input
              type="text"
              id="account-name"
              placeholder="Your Name"
              value={displayName}
              readOnly={googleDriveSignedIn}
              onChange={(e) => setNameInput(e.target.value)}
            />
            {googleDriveSignedIn && (
              <input
                type="email"
                id="account-email"
                placeholder="Your Email (Optional)"
                value={googleUser.email || userEmail || 'No email provided'}
                readOnly
              />
            )}
            {!googleDriveSignedIn && (
              <button
                id="save-profile-btn"
                className="action-button"
                onClick={() => saveProfile({ userName: nameInput.trim() || 'Aura User' })}
              >
                Save Profile
              </button>
            )}
          </div>
        </div>

        <div className="account-backend-card">
          <h3>Cloud Storage Sync</h3>
          <p id="gdrive-disconnected-message">
            {googleDriveSignedIn
              ? 'Syncing music from your Google Drive alongside MongoDB persistence.'
              : 'Connect your Google Drive to sync your music library and playlists across devices.'}
          </p>
          <div className="backend-controls">
            <span
              id="drive-status"
              className={googleDriveSignedIn ? 'status-connected' : 'status-disconnected'}
            >
              {googleDriveSignedIn ? 'Connected' : 'Disconnected'}
            </span>
            <button
              id="gdrive-connect-btn"
              className="action-button"
              disabled={!googleApiReady}
              onClick={googleDriveSignedIn ? disconnectGoogleDrive : connectGoogleDrive}
            >
              {!googleApiReady ? 'Not Configured' : googleDriveSignedIn ? 'Disconnect' : 'Connect'}
            </button>
            <button
              id="gdrive-sync-btn"
              className="action-button secondary"
              disabled={!googleDriveSignedIn}
              onClick={syncGoogleDrive}
            >
              <i className="fas fa-sync-alt" /> Sync
            </button>
          </div>
        </div>

        <div className="account-backend-card atlas-meter-card">
          <h3>Default Upload Storage &amp; Compression</h3>
          <p>
            Choose where newly uploaded music is saved. <strong>MongoDB Atlas (Opus)</strong>{' '}
            compresses songs by ~75–85% with SHA-256 deduplication so you fit ~300+ songs in 512 MB.
            Use <strong>Google Drive</strong> for huge libraries (15 GB free).
          </p>
          <div className="storage-prefs-grid">
            <div className="storage-pref-box">
              <label>Upload Destination</label>
              <select
                className="aura-select"
                value={settings.defaultStorageTarget || 'device'}
                onChange={(e) => updateSettings({ defaultStorageTarget: e.target.value })}
              >
                <option value="device">Device Only (Play locally, no upload)</option>
                <option value="gridfs">MongoDB Atlas GridFS (Opus Compressed)</option>
                <option value="drive">Google Drive (15 GB Free Cloud)</option>
                <option value="local">Local Server Disk (uploads/)</option>
              </select>
            </div>
            <div className="storage-pref-box">
              <label>Atlas Opus Quality</label>
              <select
                className="aura-select"
                value={settings.opusBitrate || '64k'}
                onChange={(e) => updateSettings({ opusBitrate: e.target.value })}
              >
                <option value="48k">48 kbps Eco (~1.2 MB/song · ~84% saved)</option>
                <option value="64k">64 kbps Balanced (~1.7 MB/song · ~79% saved)</option>
                <option value="96k">96 kbps HD (~2.5 MB/song · ~68% saved)</option>
                <option value="original">Original (No Compression)</option>
              </select>
            </div>
          </div>

          {storageStats && (
            <div style={{ marginTop: '0.75rem' }}>
              <div className="atlas-meter-head">
                <span>Atlas GridFS Usage</span>
                <strong>
                  {storageStats.gridFs?.usedMB ?? 0} MB / 512 MB ({storageStats.gridFs?.usedPercent ?? 0}%)
                </strong>
              </div>
              <div className="atlas-meter-track">
                <div
                  className={`atlas-meter-fill${
                    (storageStats.gridFs?.usedPercent ?? 0) >= 85 ? ' warn' : ''
                  }`}
                  style={{ width: `${Math.min(100, storageStats.gridFs?.usedPercent ?? 0)}%` }}
                />
              </div>
              <div className="savings-highlight">
                <span className="savings-chip">
                  Saved {storageStats.compression?.savedMB ?? 0} MB ({storageStats.compression?.savedPercent ?? 0}%)
                </span>
                <span className="savings-chip">
                  {storageStats.breakdown?.gridFsTracks ?? 0} in Atlas · {storageStats.breakdown?.driveTracks ?? 0} on Drive · {storageStats.breakdown?.localTracks ?? 0} on Disk
                </span>
                {storageStats.compression?.dedupCount > 0 && (
                  <span className="savings-chip">
                    {storageStats.compression.dedupCount} deduped
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
