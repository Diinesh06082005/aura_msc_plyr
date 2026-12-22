import React, { useEffect, useState } from 'react';
import { auraApi } from '../api/auraApi';
import { useAura } from '../context/AuraContext';

export default function StatsView() {
  const { dbConnected, library, playFromList, openAiRecommendations } = useAura();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!dbConnected) {
        setLoading(false);
        return;
      }
      try {
        const data = await auraApi.getStats();
        if (active) setStats(data);
      } catch (err) {
        console.warn('Stats fetch failed:', err.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [dbConnected, library.length]);

  if (loading) {
    return (
      <div className="empty-state">
        <div className="loading-spinner" />
        <p style={{ marginTop: '1rem' }}>Calculating your listening stats...</p>
      </div>
    );
  }

  if (!dbConnected || !stats) {
    return (
      <div className="empty-state">
        <i className="fas fa-database" />
        <p>Connect MongoDB to view your listening stats and Aura Wrapped.</p>
      </div>
    );
  }

  const maxSource = Math.max(1, ...Object.values(stats.sourceBreakdown || {}));

  const playTrackId = (id) => {
    const idx = library.findIndex((t) => t.id === id);
    if (idx > -1) playFromList(library, idx);
  };

  return (
    <div className="stats-view-container">
      <header className="dashboard-header">
        <h2>Your Listening Stats</h2>
        <button className="action-button" onClick={openAiRecommendations}>
          <i className="fas fa-wand-magic-sparkles" /> Get AI Recommendations
        </button>
      </header>

      <div className="stats-kpi-grid">
        <div className="stats-kpi-card">
          <i className="fas fa-music" />
          <div className="kpi-value">{stats.totalTracks}</div>
          <div className="kpi-label">Tracks in Library</div>
        </div>
        <div className="stats-kpi-card">
          <i className="fas fa-play" />
          <div className="kpi-value">{stats.totalPlays}</div>
          <div className="kpi-label">Total Plays</div>
        </div>
        <div className="stats-kpi-card">
          <i className="fas fa-heart" style={{ color: 'var(--like-color)' }} />
          <div className="kpi-value">{stats.likedCount}</div>
          <div className="kpi-label">Liked Songs</div>
        </div>
        <div className="stats-kpi-card">
          <i className="fas fa-layer-group" />
          <div className="kpi-value">{stats.playlistCount}</div>
          <div className="kpi-label">Playlists</div>
        </div>
      </div>

      <div className="stats-columns">
        <div className="stats-panel">
          <h3>Top Played Tracks</h3>
          {stats.topTracks.filter((t) => t.playCount > 0).length === 0 ? (
            <p className="stats-empty">Play a few songs to populate your top tracks!</p>
          ) : (
            <ul className="stats-track-list">
              {stats.topTracks
                .filter((t) => t.playCount > 0)
                .map((t, i) => (
                  <li key={t.id} onClick={() => playTrackId(t.id)}>
                    <span className="st-rank">{i + 1}</span>
                    <div className="st-meta">
                      <strong>{t.name.replace(/\.[^/.]+$/, '')}</strong>
                      <span>{t.artist || 'Unknown Artist'}</span>
                    </div>
                    <span className="plays-badge">{t.playCount} plays</span>
                  </li>
                ))}
            </ul>
          )}
        </div>

        <div className="stats-panel">
          <h3>Library Sources</h3>
          <div className="source-bars">
            {Object.entries(stats.sourceBreakdown).map(([src, count]) => (
              <div key={src} className="source-bar-row">
                <span className="sb-label">{src.toUpperCase()}</span>
                <div className="sb-track">
                  <div
                    className="sb-fill"
                    style={{ width: `${Math.round((count / maxSource) * 100)}%` }}
                  />
                </div>
                <span className="sb-count">{count}</span>
              </div>
            ))}
          </div>

          <h3 style={{ marginTop: '1.75rem' }}>Top Artists</h3>
          {stats.topArtists.length === 0 ? (
            <p className="stats-empty">No artists yet.</p>
          ) : (
            <div className="top-artists-chips">
              {stats.topArtists.map((a) => (
                <span key={a.artist} className="artist-chip">
                  {a.artist}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
