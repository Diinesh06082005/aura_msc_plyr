import React, { useCallback, useEffect, useState } from 'react';
import { auraApi } from '../api/auraApi';
import { useAura } from '../context/AuraContext';

const DEFAULT_SOURCES = [
  { id: 'audius', name: 'Audius', icon: 'fa-wave-square', badge: 'FULL', configured: true },
  { id: 'archive', name: 'Internet Archive', icon: 'fa-box-archive', badge: 'FULL', configured: true },
  { id: 'radio', name: 'Live Radio', icon: 'fa-radio', badge: 'LIVE', configured: true },
  { id: 'itunes', name: 'iTunes', icon: 'fa-music', badge: '30s', configured: true },
  { id: 'deezer', name: 'Deezer', icon: 'fa-compact-disc', badge: '30s', configured: true },
  { id: 'jamendo', name: 'Jamendo', icon: 'fa-record-vinyl', badge: 'FULL', configured: true },
];

const SOURCE_ICON = {
  audius: 'fa-wave-square',
  archive: 'fa-box-archive',
  radio: 'fa-radio',
  itunes: 'fa-music',
  deezer: 'fa-compact-disc',
  jamendo: 'fa-record-vinyl',
};

const GENRE_TAGS = [
  { id: 'trending', label: 'Trending', icon: 'fa-fire' },
  { id: 'pop', label: 'Pop', icon: 'fa-star' },
  { id: 'lofi', label: 'Lo-Fi', icon: 'fa-headphones' },
  { id: 'rock', label: 'Rock', icon: 'fa-guitar' },
  { id: 'electronic', label: 'Electronic', icon: 'fa-bolt' },
  { id: 'hiphop', label: 'Hip-Hop', icon: 'fa-compact-disc' },
  { id: 'jazz', label: 'Jazz', icon: 'fa-music' },
  { id: 'ambient', label: 'Ambient', icon: 'fa-cloud' },
  { id: 'indie', label: 'Indie', icon: 'fa-record-vinyl' },
  { id: 'classical', label: 'Classical', icon: 'fa-feather' },
];

export default function JamendoView() {
  const { library, addRemoteTrack, addToQueue, playFromList, showToast } = useAura();
  const [sources, setSources] = useState(DEFAULT_SOURCES);
  const [activeSource, setActiveSource] = useState('audius');
  const [query, setQuery] = useState('');
  const [activeTag, setActiveTag] = useState('trending');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    auraApi
      .getDiscoverSources()
      .then((data) => {
        if (Array.isArray(data?.sources) && data.sources.length) {
          setSources(
            data.sources.map((s) => ({
              ...s,
              icon: SOURCE_ICON[s.id] || 'fa-music',
            }))
          );
        }
      })
      .catch(() => {});
  }, []);

  const loadTracks = useCallback(async ({ source, tag = 'trending', q = '' }) => {
    setLoading(true);
    setErrorMsg('');
    setNotice('');
    try {
      const data = await auraApi.discoverMusic({ source, q, tag });
      const items = data.results || [];
      setResults(items);
      if (data.notice) setNotice(data.notice);
      if (!items.length) {
        setErrorMsg(
          q
            ? `No results for "${q}" on ${source}.`
            : `No ${tag} tracks found on ${source} right now.`
        );
      }
    } catch (err) {
      setResults([]);
      setErrorMsg(err.message || `Could not load tracks from ${source}.`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTracks({ source: activeSource, tag: activeTag || 'trending', q: query.trim() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSource]);

  const handleSelectSource = (srcId) => {
    if (srcId === activeSource) return;
    setActiveSource(srcId);
  };

  const handleTagClick = (tagId) => {
    setQuery('');
    setActiveTag(tagId);
    loadTracks({ source: activeSource, tag: tagId, q: '' });
  };

  const handleSearch = () => {
    const q = query.trim();
    if (!q) {
      loadTracks({ source: activeSource, tag: activeTag || 'trending', q: '' });
      return;
    }
    setActiveTag('');
    loadTracks({ source: activeSource, tag: '', q });
  };

  const toAuraTrack = (item) => ({
    id: item.id,
    name: item.name,
    artist: item.artist || 'Unknown Artist',
    album: item.album || '',
    genre: item.genre || '',
    source: item.source || activeSource,
    streamUrl: item.streamUrl,
    thumbnail: item.thumbnail || null,
    duration: Number(item.duration) || 0,
  });

  const handlePlayTrack = async (item) => {
    if (!item.streamUrl) {
      showToast('This track does not have a stream URL.', 'error');
      return;
    }
    const newTrack = toAuraTrack(item);
    const existingIdx = library.findIndex((t) => t.id === newTrack.id);
    if (existingIdx > -1) {
      playFromList(library, existingIdx);
      return;
    }
    const { track } = await addRemoteTrack(newTrack);
    const updatedList = [...library, track];
    playFromList(updatedList, updatedList.length - 1);
  };

  const handleSaveOnly = async (e, item) => {
    e.stopPropagation();
    const { existed } = await addRemoteTrack(toAuraTrack(item));
    showToast(
      existed ? `"${item.name}" is already in your library.` : `Saved "${item.name}"!`,
      existed ? 'info' : 'success'
    );
  };

  const handleQueue = async (e, item) => {
    e.stopPropagation();
    const { track } = await addRemoteTrack(toAuraTrack(item));
    addToQueue(track);
  };

  const currentSourceMeta = sources.find((s) => s.id === activeSource) || sources[0];

  return (
    <>
      <header className="dashboard-header">
        <div>
          <h2>Discover Music</h2>
          <small className="discover-sub">
            {currentSourceMeta?.desc || 'Stream free music through Aura 8D Spatial & Dolby DSP'}
          </small>
        </div>
      </header>

      <div className="jamendo-view-container">
        {/* Streaming API Source Selector */}
        <div className="discover-sources-bar" role="tablist" aria-label="Music Streaming Sources">
          {sources.map((src) => (
            <button
              key={src.id}
              type="button"
              role="tab"
              aria-selected={activeSource === src.id}
              className={`ds-tab-btn${activeSource === src.id ? ' active' : ''}${
                src.configured === false ? ' unconfigured' : ''
              }`}
              onClick={() => handleSelectSource(src.id)}
              title={src.configured === false ? 'Add API key in server/.env' : src.desc}
            >
              <i className={`fas ${src.icon}`} />
              <span>{src.name}</span>
              <span className={`ds-badge badge-${src.badge.toLowerCase()}`}>{src.badge}</span>
            </button>
          ))}
        </div>

        <div className="jamendo-search-container">
          <input
            type="text"
            id="jamendo-search-input"
            placeholder={`Search ${currentSourceMeta?.name || 'music'} (artists, songs, moods)...`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSearch();
            }}
          />
          <button id="jamendo-search-btn" className="action-button" onClick={handleSearch}>
            <i className="fas fa-search" /> Search
          </button>
        </div>

        <div className="genre-pills-row">
          {GENRE_TAGS.map((g) => (
            <button
              key={g.id}
              className={`genre-pill${activeTag === g.id ? ' active' : ''}`}
              onClick={() => handleTagClick(g.id)}
            >
              <i className={`fas ${g.icon}`} /> {g.label}
            </button>
          ))}
        </div>

        {notice && (
          <div className="eb-tip" style={{ marginBottom: '0.75rem' }}>
            <i className="fas fa-circle-info" /> {notice}
          </div>
        )}

        <div id="jamendo-results-grid" className="discover-grid">
          {loading ? (
            <div className="loading-spinner" style={{ margin: '3rem auto', gridColumn: '1 / -1' }} />
          ) : results.length === 0 ? (
            <div className="empty-state" style={{ gridColumn: '1 / -1' }}>
              <i className={`fas ${SOURCE_ICON[activeSource] || 'fa-compact-disc'}`} />
              <p>{errorMsg || 'Search for music to get started.'}</p>
            </div>
          ) : (
            results.map((item) => (
              <div
                key={item.id}
                className="discover-card"
                onClick={() => handlePlayTrack(item)}
              >
                <div className="dc-art-wrap">
                  {item.thumbnail ? (
                    <img src={item.thumbnail} alt={item.name} loading="lazy" />
                  ) : (
                    <div className="dc-art-fallback">
                      <i className={`fas ${SOURCE_ICON[item.source] || 'fa-music'}`} />
                    </div>
                  )}
                  <span className={`dc-source-badge badge-${(item.badge || 'FULL').toLowerCase()}`}>
                    {item.badge || 'FULL'}
                  </span>
                  <button className="dc-play-fab" title="Play now">
                    <i className="fas fa-play" />
                  </button>
                </div>
                <div className="dc-meta">
                  <div className="dc-title" title={item.name}>{item.name}</div>
                  <div className="dc-artist">{item.artist}</div>
                </div>
                <div className="dc-actions">
                  <button
                    className="dc-mini-btn"
                    title="Add to Queue"
                    onClick={(e) => handleQueue(e, item)}
                  >
                    <i className="fas fa-list-ul" />
                  </button>
                  <button
                    className="dc-mini-btn"
                    title="Save to Library"
                    onClick={(e) => handleSaveOnly(e, item)}
                  >
                    <i className="fas fa-plus" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </>
  );
}
