import React, { useCallback, useEffect, useRef, useState } from 'react';
import { auraApi } from '../api/auraApi';
import { formatTime, useAura } from '../context/AuraContext';
import { LANGUAGES } from '../i18n/translations';

function getYtVideoId(url) {
  let videoId = null;
  try {
    const urlObj = new URL(url);
    if (urlObj.hostname === 'youtu.be') videoId = urlObj.pathname.slice(1);
    else if (urlObj.hostname.includes('youtube.com')) videoId = urlObj.searchParams.get('v');
  } catch {
    // fallback regex
  }
  if (!videoId) {
    const regex =
      /(?:youtube\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?/\s]{11})/i;
    const match = regex.exec(url);
    if (match && match[1]) videoId = match[1];
  }
  return videoId;
}

function srtToVtt(srtText) {
  const cleaned = srtText.replace(/\r+/g, '').trim();
  const converted = cleaned.replace(
    /(\d{2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}),(\d{3})/g,
    '$1.$2 --> $3.$4'
  );
  return `WEBVTT\n\n${converted}\n`;
}

const SPEED_LIST = [0.5, 0.75, 1, 1.25, 1.5, 2];
const LANG_SEARCH_CHIPS = [
  { label: 'English Hits', q: 'English hit music video' },
  { label: 'हिन्दी Hindi', q: 'Hindi latest music video' },
  { label: 'తెలుగు Telugu', q: 'Telugu hit video song' },
  { label: 'தமிழ் Tamil', q: 'Tamil hit video song' },
  { label: 'Español', q: 'Spanish music video hits' },
  { label: '한국어 K-Pop', q: 'K-Pop official music video' },
  { label: '日本語 J-Pop', q: 'J-Pop official music video' },
];

export default function VideoView() {
  const {
    ytPlayerRef,
    ytHistory,
    recordYtHistory,
    clearYtHistory,
    currentYtInfo,
    setCurrentYtInfo,
    isYtAudioOnly,
    toggleYtAudioOnly,
    pendingYtVideoId,
    setPendingYtVideoId,
    addRemoteTrack,
    audioRef,
    dbConnected,
    language,
    t,
    showToast,
  } = useAura();

  const [activeTab, setActiveTab] = useState('local'); // 'local' | 'link' | 'search'
  const [theaterMode, setTheaterMode] = useState(false);

  // Local Video Cinema Player state
  const [localVideos, setLocalVideos] = useState([]);
  const [activeLocalVideo, setActiveLocalVideo] = useState(null);
  const [vidPlaying, setVidPlaying] = useState(false);
  const [vidTime, setVidTime] = useState(0);
  const [vidDuration, setVidDuration] = useState(0);
  const [vidVolume, setVidVolume] = useState(1);
  const [vidMuted, setVidMuted] = useState(false);
  const [vidSpeed, setVidSpeed] = useState(1);
  const [vidLoop, setVidLoop] = useState(false);
  const [subTracks, setSubTracks] = useState([]); // { id, label, lang, url }
  const [activeSubId, setActiveSubId] = useState('off');
  const [subSize, setSubSize] = useState('md'); // sm | md | lg
  const [newSubLang, setNewSubLang] = useState(language || 'en');
  const [showControls, setShowControls] = useState(true);

  const videoRef = useRef(null);
  const videoStageRef = useRef(null);
  const videoFileInputRef = useRef(null);
  const subFileInputRef = useRef(null);
  const hideTimerRef = useRef(null);

  // YouTube state
  const [urlInput, setUrlInput] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [musicOnly, setMusicOnly] = useState(true);
  const [hasLoadedVideo, setHasLoadedVideo] = useState(Boolean(currentYtInfo.id));

  // Load persisted local videos from MongoDB
  useEffect(() => {
    if (!dbConnected) return;
    auraApi
      .getVideos()
      .then((d) => setLocalVideos(d.videos || []))
      .catch(() => {});
  }, [dbConnected]);

  // Apply subtitle selection directly to <video> textTracks
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !v.textTracks) return;
    for (let i = 0; i < v.textTracks.length; i++) {
      const tr = v.textTracks[i];
      tr.mode = activeSubId !== 'off' && tr.id === activeSubId ? 'showing' : 'hidden';
    }
  }, [activeSubId, subTracks]);

  const wakeControls = () => {
    setShowControls(true);
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    if (vidPlaying) {
      hideTimerRef.current = setTimeout(() => setShowControls(false), 2600);
    }
  };

  const handleUploadVideos = async (fileList) => {
    const files = Array.from(fileList || []).filter(
      (f) => f.type.startsWith('video/') || /\.(mp4|webm|mkv|mov|m4v|ogv)$/i.test(f.name)
    );
    if (files.length === 0) return;

    if (dbConnected) {
      try {
        showToast('Uploading video(s)...', 'info');
        const { videos } = await auraApi.uploadVideos(files, language);
        setLocalVideos((prev) => [...videos, ...prev]);
        if (videos[0]) playLocalVideo(videos[0]);
        showToast(`${videos.length} video(s) uploaded!`, 'success');
        return;
      } catch (err) {
        showToast(`Upload failed: ${err.message}`, 'error');
      }
    }

    // In-memory fallback
    const localObj = files.map((f) => ({
      id: `tmp-vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: f.name.replace(/\.[^/.]+$/, ''),
      artist: 'Local Video',
      language,
      streamUrl: URL.createObjectURL(f),
    }));
    setLocalVideos((prev) => [...localObj, ...prev]);
    if (localObj[0]) playLocalVideo(localObj[0]);
  };

  const playLocalVideo = (vid) => {
    if (audioRef.current && audioRef.current.src) audioRef.current.pause();
    if (ytPlayerRef.current?.stopVideo) {
      try { ytPlayerRef.current.stopVideo(); } catch { /* ignore */ }
    }
    setActiveLocalVideo(vid);
    setActiveTab('local');
    setVidPlaying(false);
    setVidTime(0);
    if (dbConnected && !vid.id.startsWith('tmp-')) {
      auraApi.recordVideoView(vid.id).catch(() => {});
    }
    setTimeout(() => {
      videoRef.current?.play().then(() => setVidPlaying(true)).catch(() => {});
    }, 120);
  };

  const handleDeleteLocalVideo = async (vid) => {
    if (dbConnected && !vid.id.startsWith('tmp-')) {
      try {
        await auraApi.deleteVideo(vid.id);
      } catch (err) {
        showToast(err.message, 'error');
        return;
      }
    }
    setLocalVideos((prev) => prev.filter((v) => v.id !== vid.id));
    if (activeLocalVideo?.id === vid.id) setActiveLocalVideo(null);
    showToast(`Deleted "${vid.title}"`, 'info');
  };

  const handleUploadSubtitle = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const raw = await file.text();
    const isSrt = file.name.toLowerCase().endsWith('.srt');
    const vttText = isSrt ? srtToVtt(raw) : raw;
    const blob = new Blob([vttText], { type: 'text/vtt' });
    const url = URL.createObjectURL(blob);
    const langObj = LANGUAGES.find((l) => l.code === newSubLang) || { code: newSubLang, name: newSubLang };
    const id = `sub-${Date.now()}`;
    setSubTracks((prev) => [...prev, { id, label: `${langObj.name} (${file.name})`, lang: langObj.code, url }]);
    setActiveSubId(id);
    showToast(`Loaded ${langObj.name} subtitles!`, 'success');
    e.target.value = '';
  };

  const toggleVidPlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };

  const skipVid = (delta) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + delta));
  };

  const togglePiP = async () => {
    const v = videoRef.current;
    if (!v || !document.pictureInPictureEnabled) {
      showToast('Picture-in-Picture is not supported on this browser.', 'info');
      return;
    }
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await v.requestPictureInPicture();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const toggleFullscreen = () => {
    const el = videoStageRef.current;
    if (!el) return;
    if (!document.fullscreenElement) el.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
  };

  const takeSnapshot = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = v.videoWidth;
      canvas.height = v.videoHeight;
      canvas.getContext('2d').drawImage(v, 0, 0);
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = `${activeLocalVideo?.title || 'aura-snapshot'}.png`;
      a.click();
      showToast('Saved video frame snapshot!', 'success');
    } catch {
      showToast('Could not capture frame.', 'error');
    }
  };

  // --- YouTube IFrame API (with Multi-Language hl + captions pref!) ---
  const initOrLoadPlayer = useCallback(
    (videoId) => {
      if (!videoId) return;
      if (audioRef.current && audioRef.current.src) audioRef.current.pause();
      if (videoRef.current && !videoRef.current.paused) videoRef.current.pause();
      setHasLoadedVideo(true);
      setCurrentYtInfo((prev) => ({ ...prev, id: videoId }));

      const createPlayer = () => {
        if (ytPlayerRef.current && typeof ytPlayerRef.current.destroy === 'function') {
          try { ytPlayerRef.current.destroy(); } catch { /* ignore */ }
        }
        if (!window.YT || !window.YT.Player) {
          setTimeout(createPlayer, 250);
          return;
        }
        ytPlayerRef.current = new window.YT.Player('yt-player-container', {
          height: '100%',
          width: '100%',
          videoId,
          playerVars: {
            playsinline: 1,
            autoplay: 1,
            controls: 1,
            rel: 0,
            modestbranding: 1,
            hl: language || 'en',
            cc_lang_pref: language || 'en',
            cc_load_policy: 1,
          },
          events: {
            onReady: (event) => {
              const data = event.target.getVideoData?.() || {};
              const title = data.title || 'YouTube Video';
              const author = data.author || 'YouTube';
              const vid = data.video_id || videoId;
              setCurrentYtInfo({ id: vid, title, author });
              recordYtHistory({
                id: vid,
                title,
                author,
                thumbnail: `https://i.ytimg.com/vi/${vid}/default.jpg`,
              });
            },
          },
        });
      };

      if (ytPlayerRef.current && typeof ytPlayerRef.current.loadVideoById === 'function') {
        try {
          ytPlayerRef.current.loadVideoById(videoId);
          return;
        } catch {
          createPlayer();
          return;
        }
      }
      createPlayer();
    },
    [audioRef, language, recordYtHistory, setCurrentYtInfo, ytPlayerRef]
  );

  useEffect(() => {
    if (pendingYtVideoId) {
      setUrlInput(`https://www.youtube.com/watch?v=${pendingYtVideoId}`);
      setActiveTab('link');
      initOrLoadPlayer(pendingYtVideoId);
      setPendingYtVideoId(null);
    }
  }, [pendingYtVideoId, initOrLoadPlayer, setPendingYtVideoId]);

  const handleLoadUrl = (overrideUrl) => {
    const raw = typeof overrideUrl === 'string' ? overrideUrl : urlInput;
    const videoId = getYtVideoId(raw);
    if (!videoId) {
      showToast('Please enter a valid YouTube URL.', 'error');
      return;
    }
    initOrLoadPlayer(videoId);
  };

  const handleSearch = async (overrideQuery) => {
    const query = (typeof overrideQuery === 'string' ? overrideQuery : searchInput).trim();
    if (!query) return showToast('Please enter a search term.', 'info');
    if (typeof overrideQuery === 'string') setSearchInput(query);
    setSearching(true);
    setSearchError('');
    try {
      const { items } = await auraApi.searchYouTube(query, musicOnly);
      const videoItems = (items || []).filter((i) => i.id && i.id.videoId);
      setSearchResults(videoItems);
      if (videoItems.length === 0) setSearchError(`No videos found for "${query}".`);
    } catch (err) {
      showToast(`YouTube search failed: ${err.message}`, 'error');
      setSearchError('Search failed. Check API key restrictions or network.');
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  };

  const handleAddToLibrary = async () => {
    if (!currentYtInfo.id) return showToast('Please load a video first', 'error');
    const newTrack = {
      id: `yt-${currentYtInfo.id}`,
      name: currentYtInfo.title || `YouTube Video (${currentYtInfo.id})`,
      artist: currentYtInfo.author || 'YouTube',
      source: 'youtube',
      thumbnail: `https://i.ytimg.com/vi/${currentYtInfo.id}/hqdefault.jpg`,
    };
    const { existed } = await addRemoteTrack(newTrack);
    showToast(existed ? 'Already in your library.' : 'Added to library!', existed ? 'info' : 'success');
  };

  const vidPct = vidDuration > 0 ? Math.min(100, (vidTime / vidDuration) * 100) : 0;

  return (
    <div className={`yt-view-container cinema-studio${theaterMode ? ' theater-mode' : ''}`}>
      <div className="yt-main-content">
        <div className="yt-tabs cinema-tabs">
          <button
            className={`yt-tab-btn${activeTab === 'local' ? ' active' : ''}`}
            onClick={() => setActiveTab('local')}
          >
            <i className="fas fa-film" /> {t('localVideos')} ({localVideos.length})
          </button>
          <button
            className={`yt-tab-btn${activeTab === 'link' ? ' active' : ''}`}
            onClick={() => setActiveTab('link')}
          >
            <i className="fas fa-link" /> {t('pasteLink')}
          </button>
          <button
            className={`yt-tab-btn${activeTab === 'search' ? ' active' : ''}`}
            onClick={() => setActiveTab('search')}
          >
            <i className="fab fa-youtube" /> {t('searchYouTube')}
          </button>
          <div className="cinema-tab-spacer" />
          <button
            className={`cinema-mini-btn${theaterMode ? ' active' : ''}`}
            onClick={() => setTheaterMode((p) => !p)}
            title={t('theaterMode')}
          >
            <i className="fas fa-tv" /> {t('theaterMode')}
          </button>
        </div>

        {/* === LOCAL CINEMA VIDEO PLAYER TAB === */}
        {activeTab === 'local' && (
          <div className="cinema-local-pane">
            <div className="cinema-upload-row">
              <button
                className="action-button"
                onClick={() => videoFileInputRef.current?.click()}
              >
                <i className="fas fa-upload" /> {t('uploadVideo')}
              </button>
              <input
                ref={videoFileInputRef}
                type="file"
                accept="video/*"
                multiple
                hidden
                onChange={(e) => {
                  handleUploadVideos(e.target.files);
                  e.target.value = '';
                }}
              />

              <select
                className="aura-select"
                value={newSubLang}
                onChange={(e) => setNewSubLang(e.target.value)}
                title="Subtitle language"
              >
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.flag} {l.name}
                  </option>
                ))}
              </select>

              <button
                className="action-button secondary"
                onClick={() => subFileInputRef.current?.click()}
              >
                <i className="fas fa-closed-captioning" /> {t('addSubtitle')}
              </button>
              <input
                ref={subFileInputRef}
                type="file"
                accept=".vtt,.srt"
                hidden
                onChange={handleUploadSubtitle}
              />
            </div>

            <div
              ref={videoStageRef}
              className={`cinema-stage sub-size-${subSize}`}
              onMouseMove={wakeControls}
              onMouseLeave={() => vidPlaying && setShowControls(false)}
            >
              {activeLocalVideo ? (
                <>
                  <video
                    ref={videoRef}
                    src={activeLocalVideo.streamUrl}
                    loop={vidLoop}
                    playsInline
                    onClick={toggleVidPlay}
                    onPlay={() => setVidPlaying(true)}
                    onPause={() => setVidPlaying(false)}
                    onTimeUpdate={(e) => setVidTime(e.target.currentTime || 0)}
                    onLoadedMetadata={(e) => {
                      setVidDuration(e.target.duration || 0);
                      e.target.playbackRate = vidSpeed;
                      e.target.volume = vidVolume;
                      e.target.muted = vidMuted;
                    }}
                  >
                    {subTracks.map((sub) => (
                      <track
                        key={sub.id}
                        id={sub.id}
                        kind="subtitles"
                        src={sub.url}
                        srcLang={sub.lang}
                        label={sub.label}
                        default={sub.id === activeSubId}
                      />
                    ))}
                  </video>

                  <div className={`cinema-controls-overlay${showControls ? ' visible' : ''}`}>
                    <div className="cc-progress-row">
                      <input
                        type="range"
                        className="bp-seek"
                        min="0"
                        max={vidDuration || 0}
                        step="0.2"
                        value={vidTime}
                        style={{ '--seek-pct': `${vidPct}%` }}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value);
                          if (videoRef.current) videoRef.current.currentTime = val;
                          setVidTime(val);
                        }}
                      />
                    </div>
                    <div className="cc-bar">
                      <div className="cc-left">
                        <button onClick={toggleVidPlay} title="Play/Pause">
                          <i className={`fas ${vidPlaying ? 'fa-pause' : 'fa-play'}`} />
                        </button>
                        <button onClick={() => skipVid(-10)} title="-10s">
                          <i className="fas fa-rotate-left" />
                        </button>
                        <button onClick={() => skipVid(10)} title="+10s">
                          <i className="fas fa-rotate-right" />
                        </button>
                        <button
                          onClick={() => {
                            const next = !vidMuted;
                            setVidMuted(next);
                            if (videoRef.current) videoRef.current.muted = next;
                          }}
                          title="Mute"
                        >
                          <i className={`fas ${vidMuted || vidVolume === 0 ? 'fa-volume-xmark' : 'fa-volume-high'}`} />
                        </button>
                        <input
                          type="range"
                          className="cc-vol"
                          min="0"
                          max="1"
                          step="0.02"
                          value={vidMuted ? 0 : vidVolume}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            setVidVolume(val);
                            setVidMuted(val === 0);
                            if (videoRef.current) {
                              videoRef.current.volume = val;
                              videoRef.current.muted = val === 0;
                            }
                          }}
                        />
                        <span className="cc-time">
                          {formatTime(vidTime)} / {formatTime(vidDuration)}
                        </span>
                      </div>
                      <div className="cc-right">
                        {subTracks.length > 0 && (
                          <select
                            className="cc-select"
                            value={activeSubId}
                            onChange={(e) => setActiveSubId(e.target.value)}
                            title={t('subtitles')}
                          >
                            <option value="off">CC: {t('off')}</option>
                            {subTracks.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                        )}
                        {subTracks.length > 0 && (
                          <button
                            onClick={() =>
                              setSubSize((s) => (s === 'sm' ? 'md' : s === 'md' ? 'lg' : 'sm'))
                            }
                            title="Subtitle size"
                          >
                            {subSize.toUpperCase()}
                          </button>
                        )}
                        <button
                          onClick={() => {
                            const idx = SPEED_LIST.indexOf(vidSpeed);
                            const next = SPEED_LIST[(idx + 1) % SPEED_LIST.length];
                            setVidSpeed(next);
                            if (videoRef.current) videoRef.current.playbackRate = next;
                          }}
                          title="Speed"
                        >
                          {vidSpeed}x
                        </button>
                        <button
                          className={vidLoop ? 'active' : ''}
                          onClick={() => setVidLoop((p) => !p)}
                          title="Loop"
                        >
                          <i className="fas fa-repeat" />
                        </button>
                        <button onClick={takeSnapshot} title={t('snapshot')}>
                          <i className="fas fa-camera" />
                        </button>
                        <button onClick={togglePiP} title={t('pip')}>
                          <i className="fas fa-clone" />
                        </button>
                        <button onClick={toggleFullscreen} title={t('fullscreen')}>
                          <i className="fas fa-expand" />
                        </button>
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="yt-placeholder">
                  <i className="fas fa-film" style={{ color: 'var(--primary-color)' }} />
                  <p>Upload MP4 / WebM / MKV videos with multi-language subtitles (.vtt / .srt)</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* === YOUTUBE LINK TAB === */}
        <div
          id="yt-link-tab"
          className="yt-tab-content"
          style={{ display: activeTab === 'link' ? 'flex' : 'none' }}
        >
          <div className="yt-input-container">
            <input
              type="text"
              id="yt-url-input"
              placeholder="Paste a YouTube video link here..."
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleLoadUrl();
              }}
            />
            <button id="yt-load-btn" className="action-button" onClick={() => handleLoadUrl()}>
              Load Video
            </button>
          </div>
        </div>

        {/* === YOUTUBE SEARCH TAB === */}
        <div
          id="yt-search-tab"
          className="yt-tab-content"
          style={{ display: activeTab === 'search' ? 'flex' : 'none', flexDirection: 'column', gap: '0.85rem' }}
        >
          <div className="yt-input-container">
            <input
              type="text"
              id="yt-search-input"
              placeholder="Search music videos in any language..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSearch();
              }}
            />
            <button id="yt-search-api-btn" className="action-button" onClick={() => handleSearch()}>
              <i className="fas fa-search" /> Search
            </button>
            <label className="yt-music-filter">
              <input
                type="checkbox"
                checked={musicOnly}
                onChange={(e) => setMusicOnly(e.target.checked)}
              />
              <span>{t('musicOnly')}</span>
            </label>
          </div>

          <div className="genre-pills-row">
            {LANG_SEARCH_CHIPS.map((c) => (
              <button key={c.label} className="genre-pill" onClick={() => handleSearch(c.q)}>
                {c.label}
              </button>
            ))}
          </div>

          <ul id="yt-search-results" className="yt-search-results-list">
            {searching ? (
              <div className="loading-spinner" style={{ margin: '2rem auto' }} />
            ) : searchResults.length === 0 ? (
              <div className="empty-state">
                <i className={searchError ? 'fas fa-exclamation-triangle' : 'fab fa-youtube'} />
                <p>{searchError || 'Pick a language chip or search YouTube to get started.'}</p>
              </div>
            ) : (
              searchResults.map((item) => {
                const videoId = item.id.videoId;
                return (
                  <li key={videoId} className="yt-search-item">
                    <img src={item.snippet.thumbnails?.default?.url} alt="thumbnail" />
                    <div className="info">
                      <span className="title">{item.snippet.title}</span>
                      <span className="author">{item.snippet.channelTitle}</span>
                    </div>
                    <button
                      className="yt-load-item-btn action-button secondary"
                      title="Load Video"
                      onClick={() => {
                        const url = `https://www.youtube.com/watch?v=${videoId}`;
                        setActiveTab('link');
                        setUrlInput(url);
                        handleLoadUrl(url);
                      }}
                    >
                      <i className="fas fa-play" />
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>

        {/* YouTube Player wrapper (kept mounted when on link/search tabs) */}
        <div
          className="yt-player-wrapper"
          style={{ display: activeTab === 'local' ? 'none' : 'block' }}
        >
          <div id="yt-player-container" className={isYtAudioOnly ? 'audio-only' : ''} />
          {!hasLoadedVideo && (
            <div className="yt-placeholder" id="yt-placeholder">
              <i className="fab fa-youtube" />
              <p>YouTube player with captions ({language.toUpperCase()}) will appear here</p>
            </div>
          )}
        </div>

        {activeTab !== 'local' && hasLoadedVideo && (
          <div className="yt-info-and-controls" id="yt-info-and-controls">
            <div className={`yt-audio-thumbnail${isYtAudioOnly ? '' : ' hidden'}`}>
              {currentYtInfo.id && (
                <img
                  id="yt-audio-thumb-img"
                  alt="thumbnail"
                  src={`https://i.ytimg.com/vi/${currentYtInfo.id}/hqdefault.jpg`}
                />
              )}
            </div>
            <div className="yt-video-info">
              <h3 id="yt-video-title">{currentYtInfo.title || 'Loading video...'}</h3>
              <p id="yt-video-author">{currentYtInfo.author || ''}</p>
            </div>
            <div className="yt-actions-container">
              <button
                id="yt-toggle-video-btn"
                className="action-button secondary"
                onClick={toggleYtAudioOnly}
              >
                <i className={`fas ${isYtAudioOnly ? 'fa-eye' : 'fa-eye-slash'}`} />{' '}
                {isYtAudioOnly ? t('videoMode') : t('audioOnly')}
              </button>
              <button
                className="action-button"
                id="yt-add-to-library-btn"
                onClick={handleAddToLibrary}
              >
                <i className="fas fa-plus" /> {t('addToLibrary')}
              </button>
              <button
                className="action-button secondary"
                onClick={() =>
                  currentYtInfo.id &&
                  window.open(`https://www.youtube.com/watch?v=${currentYtInfo.id}`, '_blank', 'noopener')
                }
              >
                <i className="fab fa-youtube" /> Open on YouTube
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Right Sidebar: Local Videos + YT History (auto-hidden in Theater Mode) */}
      {!theaterMode && (
        <div className="yt-history-sidebar">
          {localVideos.length > 0 && (
            <div style={{ marginBottom: '1rem' }}>
              <h3>{t('localVideos')}</h3>
              <ul className="cinema-local-list">
                {localVideos.map((v) => (
                  <li
                    key={v.id}
                    className={`yt-history-item${activeLocalVideo?.id === v.id ? ' active' : ''}`}
                    onClick={() => playLocalVideo(v)}
                  >
                    <div className="cinema-vid-icon"><i className="fas fa-film" /></div>
                    <div className="info" style={{ flex: 1 }}>
                      <span className="title">{v.title}</span>
                      <span className="author">{v.views || 0} views</span>
                    </div>
                    <button
                      className="qd-icon-btn danger"
                      title={t('delete')}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteLocalVideo(v);
                      }}
                    >
                      <i className="fas fa-trash" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="sidebar-section-header">
            <h3>{t('history')}</h3>
            {ytHistory.length > 0 && (
              <button className="qd-text-btn" onClick={clearYtHistory}>
                {t('clear')}
              </button>
            )}
          </div>
          <ul id="yt-history-list">
            {ytHistory.length === 0 ? (
              <div className="yt-history-empty">No videos in history.</div>
            ) : (
              ytHistory.map((item) => (
                <li
                  key={item.id}
                  className="yt-history-item"
                  onClick={() => {
                    const url = `https://www.youtube.com/watch?v=${item.id}`;
                    setActiveTab('link');
                    setUrlInput(url);
                    handleLoadUrl(url);
                  }}
                >
                  <img src={item.thumbnail} alt="thumbnail" />
                  <div className="info">
                    <span className="title">{item.title}</span>
                    <span className="author">{item.author}</span>
                  </div>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
