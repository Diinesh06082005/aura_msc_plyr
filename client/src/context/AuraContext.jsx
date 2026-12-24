import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { apiUrl, auraApi, getAuthToken, setAuthToken } from '../api/auraApi';
import {
  buildAuraDspGraph,
  computeSpatialPosition,
  playSpatialTestSweep,
  SPATIAL_PATTERNS,
} from '../audio/spatialEngine';
import { TRANSLATIONS } from '../i18n/translations';

export { SPATIAL_PATTERNS };

const AuraContext = createContext(null);

export const EQ_PRESETS = {
  flat: { name: 'Flat', icon: 'fa-minus', values: { low: 0, mid: 0, high: 0 } },
  bassBoost: { name: 'Bass Boost', icon: 'fa-drum', values: { low: 6, mid: -2, high: -2 } },
  vocalBoost: { name: 'Vocal Boost', icon: 'fa-microphone-lines', values: { low: -2, mid: 5, high: 0 } },
  trebleBoost: { name: 'Treble Boost', icon: 'fa-guitar', values: { low: -2, mid: -2, high: 6 } },
  custom: { name: 'Custom', icon: 'fa-sliders', values: {} },
};

export const THEMES = {
  'aura-default': { name: 'Aura Default', colors: ['#12121c', '#00c6ff', '#0072ff', '#e0e0e0'] },
  'theme-neon-nights': { name: 'Neon Nights', colors: ['#0d0221', '#f900f9', '#00f5ff', '#ffffff'] },
  'theme-forest-calm': { name: 'Forest Calm', colors: ['#141d1a', '#2dc46b', '#ffc857', '#f0f5f1'] },
  'theme-solar-warm': { name: 'Solar Warm', colors: ['#14120f', '#FF7A18', '#FFD166', '#fff'] },
  'theme-midnight-rose': { name: 'Midnight Rose', colors: ['#0b0611', '#ff4d9a', '#6f42c1', '#fff'] },
  'theme-ocean-deep': { name: 'Ocean Deep', colors: ['#071325', '#00d2ff', '#0077ff', '#e6f7ff'] },
};

export const PLAYLIST_GRADIENTS = [
  'linear-gradient(135deg, #00c6ff, #0072ff)',
  'linear-gradient(135deg, #ff4d9a, #6f42c1)',
  'linear-gradient(135deg, #1db954, #191414)',
  'linear-gradient(135deg, #ff7a18, #ffd166)',
  'linear-gradient(135deg, #667eea, #764ba2)',
  'linear-gradient(135deg, #f900f9, #00f5ff)',
  'linear-gradient(135deg, #2dc46b, #ffc857)',
  'linear-gradient(135deg, #eb3349, #f45c43)',
];

export const EARBUDS_MODES = {
  standard: {
    name: 'Standard',
    icon: 'fa-headphones',
    desc: 'Balanced natural sound',
    eq: { low: 0, mid: 0, high: 0 },
  },
  spatial: {
    name: 'Spatial',
    icon: 'fa-cube',
    desc: 'Wide airy soundstage feel',
    eq: { low: 3, mid: -1, high: 5 },
  },
  bass: {
    name: 'Deep Bass',
    icon: 'fa-drum',
    desc: 'Punchy low-end for earbuds',
    eq: { low: 7, mid: -1, high: 1 },
  },
  vocal: {
    name: 'Vocal Clear',
    icon: 'fa-microphone-lines',
    desc: 'Crisp voices & podcasts',
    eq: { low: -3, mid: 5, high: 2 },
  },
  night: {
    name: 'Night Safe',
    icon: 'fa-moon',
    desc: 'Soft lows & gentle highs',
    eq: { low: -4, mid: 1, high: -3 },
  },
};

const HEADSET_REGEX =
  /airpods|buds|earbud|earphone|headphone|headset|bluetooth|wireless|tws|beats|sony|wh-|wf-|bose|jbl|boat|oneplus|nothing|cmf|boult|mivi|ptron|hammer|oppo enco|redmi|xiaomi|huawei|freebuds|skullcandy|marshall|jabra|sennheiser|galaxy buds|pixel buds|realme|noise|anker|soundcore|akg|audio-technica|hyperx|razer|logitech|a2dp|hands-free/i;

const BUILTIN_SPEAKER_REGEX =
  /realtek|built-in|internal speaker|display audio|nvidia high definition|amd high definition|hdmi|digital output/i;

/**
 * Turns messy OS audio labels like:
 *   "Default - Headphones (OnePlus Buds 3 Stereo)"
 *   "Communications - Headset (boAt Airdopes 141 Hands-Free AG Audio)"
 * into clean human names like "OnePlus Buds 3" / "boAt Airdopes 141".
 */
export function cleanAudioDeviceName(rawLabel = '') {
  if (!rawLabel) return '';
  let name = String(rawLabel).trim();
  // Strip Windows routing prefixes
  name = name.replace(/^(default|communications)\s*-\s*/i, '');
  // If formatted like "Headphones (Actual Name Stereo)", unwrap Actual Name
  const parenMatch = name.match(
    /^(?:headphones|headset|earphones|earbuds|speakers|audio output)\s*\((.+)\)$/i
  );
  if (parenMatch && parenMatch[1]) {
    name = parenMatch[1].trim();
  }
  // Remove noisy Bluetooth profile suffixes
  name = name
    .replace(/\s*\(?(hands-free\s*ag\s*audio|hands-free\s*audio|hands-free|stereo|a2dp|avrcp|headset|ag audio)\)?\s*$/gi, '')
    .replace(/\s*-\s*(find my|stereo|hands-free)$/i, '')
    .trim();
  return name || rawLabel.trim();
}

const STREAMING_SOURCES = new Set(['jamendo', 'audius', 'archive', 'radio', 'itunes', 'deezer']);

export const DEFAULT_SETTINGS = {
  titleGlow: true,
  dynamicIsland: true,
  showMessages: true,
  visualEffects: true,
  skeletonMode: false,
  musicVisualizer: true,
  aiDjEnabled: false,
  aiFeaturesEnabled: true,
  activeTheme: 'aura-default',
  activeEqPreset: 'flat',
  customEqValues: { low: 0, mid: 0, high: 0 },
  playerSkin: 'skin-default',
  controlStyle: 'standard',
  fontStyle: 'font-inter',
  customPrimaryColor: '#00c6ff',
  customSecondaryColor: '#0072ff',
  useCustomTheme: false,
  animationSpeed: 1,
  colorIntensity: 100,
  customBackground: '',
  backgroundBlur: 5,
  crossfadeEnabled: true,
  playbackRate: 1,
  autoPlay: true,
  earbudsAutoPause: true,
  earbudsAutoResume: false,
  earbudsSafeVolume: true,
  earbudsAudioMode: 'standard',
  spatialAudioEnabled: false,
  spatialPattern: 'orbit',
  spatialSpeed: 0.14,
  spatialDepth: 0.95,
  spatialAutoOnEarbuds: true,
  dolbySurroundEnabled: false,
  dolbyReverbMix: 0.28,
  monoAudioEnabled: false,
  uiMode: 'auto',
  language: 'en',
  defaultStorageTarget: 'device',
  opusBitrate: '64k',
};

export function formatTime(s) {
  if (Number.isNaN(s) || !Number.isFinite(s) || s < 0) return '0:00';
  return `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`;
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function hexToRgb(hex) {
  const res = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return res
    ? { r: parseInt(res[1], 16), g: parseInt(res[2], 16), b: parseInt(res[3], 16) }
    : null;
}

export function AuraProvider({ children }) {
  const [loading, setLoading] = useState(true);
  const [dbConnected, setDbConnected] = useState(false);

  const [library, setLibrary] = useState([]);
  const [playlists, setPlaylists] = useState({
    'Liked Songs': { name: 'Liked Songs', description: 'Your favorite tracks', coverGradient: '', tracks: [], isSystem: true },
  });
  const [recents, setRecents] = useState([]);
  const [ytHistory, setYtHistory] = useState([]);
  const [chatHistory, setChatHistory] = useState([]);

  const [userName, setUserName] = useState('Aura User');
  const [userEmail, setUserEmail] = useState('');
  const [userProfilePic, setUserProfilePic] = useState('');

  const [currentView, setCurrentView] = useState('home');
  const [currentTracklistSource, setCurrentTracklistSource] = useState({
    type: 'library',
    name: 'Library',
  });

  const [queue, setQueueState] = useState([]);
  const [originalQueue, setOriginalQueue] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isShuffle, setIsShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState('none');
  const [volume, setVolumeState] = useState(1);
  const [lastVolume, setLastVolume] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [hasAudioSrc, setHasAudioSrc] = useState(false);
  const [queueDrawerOpen, setQueueDrawerOpen] = useState(false);

  // Sleep Timer (minutes or 'end-of-track' or null)
  const [sleepTimerMode, setSleepTimerMode] = useState(null);
  const [sleepSecondsLeft, setSleepSecondsLeft] = useState(0);
  const sleepTimerModeRef = useRef(null);
  useEffect(() => {
    sleepTimerModeRef.current = sleepTimerMode;
  }, [sleepTimerMode]);

  const [currentTrackMetadata, setCurrentTrackMetadata] = useState({
    title: null,
    artist: null,
    picture: null,
  });

  const [settings, setSettings] = useState(() => {
    try {
      const savedSkel = localStorage.getItem('auraSkeletonMode') === '1';
      return { ...DEFAULT_SETTINGS, skeletonMode: savedSkel };
    } catch {
      return DEFAULT_SETTINGS;
    }
  });
  const [showClock, setShowClock] = useState(false);
  const appStartTimeRef = useRef(Date.now());

  // YouTube view shared state
  const ytPlayerRef = useRef(null);
  const [currentYtInfo, setCurrentYtInfo] = useState({ id: null, title: '', author: '' });
  const [isYtAudioOnly, setIsYtAudioOnly] = useState(false);
  const [pendingYtVideoId, setPendingYtVideoId] = useState(null);

  // Google Drive integration state
  const [serverConfig, setServerConfig] = useState({
    googleApiKeyConfigured: false,
    googleClientId: '',
    jamendoConfigured: false,
    geminiConfigured: false,
  });
  const [googleApiReady, setGoogleApiReady] = useState(false);
  const [googleDriveSignedIn, setGoogleDriveSignedIn] = useState(false);
  const [googleUser, setGoogleUser] = useState({ name: '', email: '', picture: '' });
  const googleTokenClientRef = useRef(null);
  const googleAccessTokenRef = useRef(null);

  // Toasts (Dynamic Island)
  const [toasts, setToasts] = useState([]);
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Modals
  const [confirmModal, setConfirmModal] = useState({
    open: false,
    title: '',
    message: '',
    onConfirm: null,
  });
  const [createPlaylistModal, setCreatePlaylistModal] = useState({
    open: false,
    isAiMode: false,
  });
  const [editPlaylistModal, setEditPlaylistModal] = useState({
    open: false,
    playlist: null,
  });
  const [editTrackModal, setEditTrackModal] = useState({
    open: false,
    track: null,
  });
  const [addToPlaylistModal, setAddToPlaylistModal] = useState({
    open: false,
    track: null,
  });
  const [aiContentModal, setAiContentModal] = useState({
    open: false,
    title: 'AI is thinking...',
    loading: false,
    content: '',
  });
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);
  const [authUser, setAuthUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [mcpConnected, setMcpConnected] = useState(false);
  const [mcpAuditLog, setMcpAuditLog] = useState([]);
  const libraryRef = useRef(library);
  useEffect(() => {
    libraryRef.current = library;
  }, [library]);

  // Earbuds / Bluetooth Audio Output State
  const [audioDevices, setAudioDevices] = useState([]);
  const [selectedSinkId, setSelectedSinkId] = useState('default');
  const [earbudsDetected, setEarbudsDetected] = useState(false);
  const [earbudsForceMode, setEarbudsForceMode] = useState(false);
  const [earbudsDeviceName, setEarbudsDeviceName] = useState('');
  const [earbudsPanelOpen, setEarbudsPanelOpen] = useState(false);
  const [sinkSupported, setSinkSupported] = useState(false);
  const [audioLabelsHidden, setAudioLabelsHidden] = useState(false);
  const [bluetoothSupported, setBluetoothSupported] = useState(false);
  const prevEarbudsRef = useRef(false);
  const prevEarbudsNameRef = useRef('');
  const pausedByDisconnectRef = useRef(false);

  // Automatic Mobile Detection (viewport width + touch/coarse pointer + mobile UA)
  const detectMobileDevice = () => {
    if (typeof window === 'undefined') return false;
    const narrow = window.innerWidth <= 820;
    const coarseTouch =
      window.matchMedia?.('(pointer: coarse)')?.matches && window.innerWidth <= 1024;
    const mobileUa = /Android|iPhone|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent || ''
    );
    return narrow || coarseTouch || mobileUa;
  };
  const [viewportIsMobile, setViewportIsMobile] = useState(detectMobileDevice);
  useEffect(() => {
    const onResize = () => setViewportIsMobile(detectMobileDevice());
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);
  const isMobileUI =
    settings.uiMode === 'mobile' || (settings.uiMode === 'auto' && viewportIsMobile);
  const isEarbudsActive = earbudsDetected || earbudsForceMode;

  // Audio & Web Audio API refs
  const audioRef = useRef(null);
  const audioCtxRef = useRef(null);
  const sourceNodeRef = useRef(null);
  const analyserRef = useRef(null);
  const eqFiltersRef = useRef({ low: null, mid: null, high: null });
  const dspNodesRef = useRef(null);
  const lastFadeTimerRef = useRef(null);

  // Spatial Audio animation & earbud auto-activation refs
  const spatialPhaseRef = useRef(0);
  const spatialPosRef = useRef({ x: 0, z: 0, active: false });
  const spatialSubscribersRef = useRef(new Set());
  const autoEnabledSpatialRef = useRef(false);
  const testSweepCancelRef = useRef(null);
  const [spatialTestActive, setSpatialTestActive] = useState(false);

  // Latest playback refs for audio event listeners
  const queueRef = useRef(queue);
  const currentIndexRef = useRef(currentIndex);
  const repeatModeRef = useRef(repeatMode);
  const isPlayingRef = useRef(isPlaying);
  const metadataRef = useRef(currentTrackMetadata);
  const volumeRef = useRef(volume);
  const homeSearchFocusRef = useRef(null);

  useEffect(() => { queueRef.current = queue; }, [queue]);
  useEffect(() => { currentIndexRef.current = currentIndex; }, [currentIndex]);
  useEffect(() => { repeatModeRef.current = repeatMode; }, [repeatMode]);
  useEffect(() => { isPlayingRef.current = isPlaying; }, [isPlaying]);
  useEffect(() => { metadataRef.current = currentTrackMetadata; }, [currentTrackMetadata]);
  useEffect(() => { volumeRef.current = volume; }, [volume]);

  // --- Toast Helper ---
  const showToast = useCallback((message, type = 'info') => {
    const s = settingsRef.current;
    if (!s.showMessages && type === 'info') return;
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const dynamic = s.dynamicIsland;

    setToasts((prev) => [...prev.slice(-3), { id, message, type, dynamic, phase: 'init' }]);

    if (dynamic) {
      setTimeout(() => {
        setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, phase: 'show' } : t)));
      }, 10);
      setTimeout(() => {
        setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, phase: 'show expand' } : t)));
      }, 260);
      setTimeout(() => {
        setToasts((prev) =>
          prev.map((t) => (t.id === id ? { ...t, phase: 'show expand glow' } : t))
        );
      }, 700);
      setTimeout(() => {
        setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, phase: 'show' } : t)));
        setTimeout(() => {
          setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, phase: 'hide' } : t)));
          setTimeout(() => {
            setToasts((prev) => prev.filter((t) => t.id !== id));
          }, 400);
        }, 450);
      }, 3600);
    } else {
      setTimeout(() => {
        setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, phase: 'legacy show' } : t)));
      }, 10);
      setTimeout(() => {
        setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, phase: 'legacy hide' } : t)));
        setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, 400);
      }, 3600);
    }
  }, []);

  // --- Apply theme & custom colors ---
  useEffect(() => {
    const themeClass = settings.activeTheme || 'aura-default';
    document.body.classList.remove(
      'aura-default',
      'theme-neon-nights',
      'theme-forest-calm',
      'theme-solar-warm',
      'theme-midnight-rose',
      'theme-ocean-deep',
      'theme-custom'
    );
    const root = document.documentElement;
    if (settings.useCustomTheme) {
      document.body.classList.add('theme-custom');
      root.style.setProperty('--primary-color', settings.customPrimaryColor || '#00c6ff');
      root.style.setProperty('--secondary-color', settings.customSecondaryColor || '#0072ff');
      const rgb = hexToRgb(settings.customPrimaryColor || '#00c6ff');
      if (rgb) {
        root.style.setProperty('--glass-border', `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.28)`);
      }
    } else {
      root.style.removeProperty('--primary-color');
      root.style.removeProperty('--secondary-color');
      root.style.removeProperty('--glass-border');
      document.body.classList.add(themeClass);
    }
    const isSkeleton = Boolean(settings.skeletonMode);
    document.documentElement.classList.toggle('skeleton-mode', isSkeleton);
    document.body.classList.toggle('skeleton-mode', isSkeleton);
    document.body.classList.toggle('performance-mode', !settings.visualEffects || isSkeleton);
    try {
      localStorage.setItem('auraSkeletonMode', isSkeleton ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    root.style.setProperty('--animation-speed-multiplier', String(settings.animationSpeed ?? 1));
    root.style.setProperty('--color-intensity', `${settings.colorIntensity ?? 100}%`);
  }, [settings]);

  // Apply playbackRate whenever changed
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = settings.playbackRate || 1;
    }
  }, [settings.playbackRate]);

  // --- Sleep Timer Countdown ---
  useEffect(() => {
    if (typeof sleepTimerMode !== 'number' || sleepTimerMode <= 0) {
      setSleepSecondsLeft(0);
      return undefined;
    }
    setSleepSecondsLeft(sleepTimerMode * 60);
    const id = setInterval(() => {
      setSleepSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(id);
          if (audioRef.current && !audioRef.current.paused) audioRef.current.pause();
          setSleepTimerMode(null);
          showToast('Sleep timer finished — playback paused.', 'info');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [sleepTimerMode, showToast]);

  const applyHydratedState = useCallback((data) => {
    setLibrary(data.library || []);
    setPlaylists(
      Object.keys(data.playlists || {}).length > 0
        ? data.playlists
        : { 'Liked Songs': { name: 'Liked Songs', description: 'Your favorite tracks', coverGradient: '', tracks: [], isSystem: true } }
    );
    setRecents(data.recents || []);
    setYtHistory(data.ytHistory || []);
    setChatHistory(data.chatHistory || []);
    setUserName(data.userName || 'Aura User');
    setUserEmail(data.userEmail || '');
    setUserProfilePic(data.userProfilePic || '');
    setSettings({ ...DEFAULT_SETTINGS, ...(data.settings || {}) });
    const vol = typeof data.lastVolume === 'number' ? data.lastVolume : 1;
    setVolumeState(vol);
    setLastVolume(vol > 0 ? vol : 1);
    setIsYtAudioOnly(Boolean(data.isYtAudioOnly));
    if (audioRef.current) {
      audioRef.current.volume = vol;
      audioRef.current.playbackRate = data.settings?.playbackRate || 1;
    }
  }, []);

  // --- Bootstrap auth + state from MERN Backend (MongoDB Atlas) ---
  useEffect(() => {
    let mounted = true;
    async function hydrate() {
      try {
        const [health, config] = await Promise.all([
          auraApi.getHealth().catch(() => ({ mongoState: 'disconnected' })),
          auraApi.getConfig().catch(() => ({})),
        ]);
        if (!mounted) return;
        setServerConfig((prev) => ({ ...prev, ...config }));
        setGoogleApiReady(Boolean(config.googleClientId));

        if (health.mongoState === 'connected') {
          setDbConnected(true);
          const token = getAuthToken();
          if (token) {
            try {
              const { user } = await auraApi.getMe();
              if (!mounted) return;
              setAuthUser(user);
              setUserName(user.displayName || user.username);
              const data = await auraApi.getState();
              if (!mounted) return;
              applyHydratedState(data);
            } catch {
              setAuthToken('');
              setAuthUser(null);
            }
          }
        } else {
          setDbConnected(false);
          showToast('MongoDB not connected. Check MONGODB_URI in server/.env.', 'error');
        }
      } catch (err) {
        console.error('Bootstrap error:', err);
        if (mounted) {
          setDbConnected(false);
          showToast('Could not reach backend API server.', 'error');
        }
      } finally {
        if (mounted) {
          setAuthReady(true);
          setLoading(false);
        }
      }
    }
    hydrate();
    return () => {
      mounted = false;
    };
  }, [applyHydratedState, showToast]);

  const login = useCallback(
    async (username, password) => {
      const { token, user } = await auraApi.login(username, password);
      setAuthToken(token);
      setAuthUser(user);
      setUserName(user.displayName || user.username);
      setCurrentView('home');
      const data = await auraApi.getState();
      applyHydratedState(data);
      showToast(`Welcome back, ${user.displayName || user.username}!`, 'success');
      return user;
    },
    [applyHydratedState, showToast]
  );

  const register = useCallback(
    async (payload) => {
      const { token, user } = await auraApi.register(payload);
      setAuthToken(token);
      setAuthUser(user);
      setUserName(user.displayName || user.username);
      setCurrentView('home');
      const data = await auraApi.getState();
      applyHydratedState(data);
      showToast(`Account created! Welcome, ${user.displayName || user.username}.`, 'success');
      return user;
    },
    [applyHydratedState, showToast]
  );

  const logout = useCallback(() => {
    setAuthToken('');
    setAuthUser(null);
    setMcpConnected(false);
    setMcpAuditLog([]);
    setCurrentView('home');
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
    }
    setHasAudioSrc(false);
    setIsPlaying(false);
    setCurrentIndex(-1);
    showToast('Signed out cleanly.', 'info');
  }, [showToast]);

  const refreshAuthUser = useCallback(async () => {
    if (!getAuthToken()) return;
    try {
      const { user } = await auraApi.getMe();
      setAuthUser(user);
    } catch {
      // ignore
    }
  }, []);

  // --- Settings update helper ---
  const updateSettings = useCallback(
    async (partial) => {
      setSettings((prev) => ({ ...prev, ...partial }));
      if (dbConnected) {
        try {
          await auraApi.saveSettings(partial);
        } catch (err) {
          console.warn('Failed to persist settings:', err.message);
        }
      }
    },
    [dbConnected]
  );

  // --- Web Audio API & EQ ---
  const applyEqValues = useCallback((presetName, customValuesOverride) => {
    const preset = EQ_PRESETS[presetName];
    if (!preset) return;
    const values =
      presetName === 'custom'
        ? customValuesOverride || settingsRef.current.customEqValues
        : preset.values;
    const ctx = audioCtxRef.current;
    const filters = eqFiltersRef.current;
    if (ctx && filters.low && filters.mid && filters.high) {
      filters.low.gain.setValueAtTime(values.low, ctx.currentTime);
      filters.mid.gain.setValueAtTime(values.mid, ctx.currentTime);
      filters.high.gain.setValueAtTime(values.high, ctx.currentTime);
    }
  }, []);

  const applyDspRouting = useCallback((sOverride) => {
    const ctx = audioCtxRef.current;
    const nodes = dspNodesRef.current;
    if (!ctx || !nodes) return;
    const s = sOverride || settingsRef.current;
    const now = ctx.currentTime;
    const tc = 0.06; // smooth click-free transition

    // True Mono vs Stereo crossfade
    const mono = Boolean(s.monoAudioEnabled);
    nodes.stereoBusGain.gain.setTargetAtTime(mono ? 0 : 1, now, tc);
    nodes.monoBusGain.gain.setTargetAtTime(mono ? 1 : 0, now, tc);

    // Dolby-Style Surround parallel wet/dry
    const dolby = Boolean(s.dolbySurroundEnabled);
    const revMix = Math.max(0, Math.min(1, Number(s.dolbyReverbMix ?? 0.28)));
    nodes.dolbyDryGain.gain.setTargetAtTime(dolby ? 0.35 : 1, now, tc);
    nodes.dolbyWetGain.gain.setTargetAtTime(dolby ? 0.85 : 0, now, tc);
    nodes.widenerGain.gain.setTargetAtTime(dolby ? 0.24 : 0, now, tc);
    nodes.dolbyReverbGain.gain.setTargetAtTime(dolby ? revMix * 0.48 : 0, now, tc);

    // Spatial Moving Engine (bypass vs stereo sweep vs HRTF 3D orbit/figure8)
    const spatial = Boolean(s.spatialAudioEnabled);
    const isSweep = s.spatialPattern === 'sweep';
    nodes.spatialBypassGain.gain.setTargetAtTime(spatial ? 0 : 1, now, tc);
    nodes.sweepGain.gain.setTargetAtTime(spatial && isSweep ? 1 : 0, now, tc);
    nodes.hrtfGain.gain.setTargetAtTime(spatial && !isSweep ? 1.15 : 0, now, tc);
    nodes.orbitReverbGain.gain.setTargetAtTime(spatial && !isSweep ? 0.22 : 0, now, tc);

    if (!spatial) {
      nodes.sweepPanner.pan.setTargetAtTime(0, now, tc);
      if (nodes.hrtfPanner.positionX) {
        nodes.hrtfPanner.positionX.setTargetAtTime(0, now, tc);
        nodes.hrtfPanner.positionY.setTargetAtTime(0, now, tc);
        nodes.hrtfPanner.positionZ.setTargetAtTime(-1, now, tc);
      } else {
        nodes.hrtfPanner.setPosition(0, 0, -1);
      }
    }
  }, []);

  const setupAudioContext = useCallback(() => {
    if (audioCtxRef.current || !audioRef.current) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(audioRef.current);
      const { eq, analyser, nodes } = buildAuraDspGraph(ctx, source);

      audioCtxRef.current = ctx;
      sourceNodeRef.current = source;
      analyserRef.current = analyser;
      eqFiltersRef.current = eq;
      dspNodesRef.current = nodes;

      applyEqValues(settingsRef.current.activeEqPreset, settingsRef.current.customEqValues);
      applyDspRouting(settingsRef.current);
    } catch (err) {
      console.error('Could not initialize Web Audio API:', err);
      showToast('Audio effects disabled.', 'error');
    }
  }, [applyDspRouting, applyEqValues, showToast]);

  // Keep DSP routing synced with settings changes
  useEffect(() => {
    applyDspRouting(settings);
  }, [
    applyDspRouting,
    settings.monoAudioEnabled,
    settings.dolbySurroundEnabled,
    settings.dolbyReverbMix,
    settings.spatialAudioEnabled,
    settings.spatialPattern,
  ]);

  // Notify DOM subscribers of live L <-> R spatial position (zero React re-renders)
  const notifySpatialSubscribers = useCallback((x, z, active, testing = false) => {
    spatialPosRef.current = { x, z, active, testing };
    spatialSubscribersRef.current.forEach((cb) => {
      try {
        cb(x, z, active, testing);
      } catch {
        // ignore listener errors
      }
    });
  }, []);

  const subscribeSpatialPosition = useCallback((cb) => {
    spatialSubscribersRef.current.add(cb);
    const { x, z, active, testing } = spatialPosRef.current;
    cb(x, z, active, testing);
    return () => {
      spatialSubscribersRef.current.delete(cb);
    };
  }, []);

  // Continuous smooth 60fps Spatial L <-> R animation loop
  useEffect(() => {
    if (!settings.spatialAudioEnabled) {
      if (!spatialTestActive) {
        notifySpatialSubscribers(0, 0, false, false);
      }
      return undefined;
    }

    let rafId = null;
    let lastTs = performance.now();

    const step = (ts) => {
      const dt = Math.min(0.1, (ts - lastTs) / 1000);
      lastTs = ts;

      const s = settingsRef.current;
      const speedHz = Math.max(0.05, Math.min(0.8, Number(s.spatialSpeed) || 0.14));
      const depth = Math.max(0, Math.min(1, Number(s.spatialDepth ?? 0.95)));
      const pattern = s.spatialPattern || 'orbit';

      // Advance phase even if paused slightly slower so indicator stays calm or live
      if (isPlayingRef.current || !audioRef.current?.src) {
        spatialPhaseRef.current =
          (spatialPhaseRef.current + dt * speedHz * Math.PI * 2) % (Math.PI * 2);
      }

      const { x, z, y } = computeSpatialPosition(spatialPhaseRef.current, pattern, depth);

      const ctx = audioCtxRef.current;
      const nodes = dspNodesRef.current;
      if (ctx && nodes) {
        const now = ctx.currentTime;
        if (pattern === 'sweep') {
          nodes.sweepPanner.pan.setTargetAtTime(x, now, 0.03);
        } else {
          // Place sound source on a 3D ring around the listener's head
          const px = x * 2.8;
          const pz = -z * 2.2; // negative Z is in front of listener in Web Audio
          const py = y * 1.1;
          if (nodes.hrtfPanner.positionX) {
            nodes.hrtfPanner.positionX.setTargetAtTime(px, now, 0.035);
            nodes.hrtfPanner.positionY.setTargetAtTime(py, now, 0.035);
            nodes.hrtfPanner.positionZ.setTargetAtTime(pz, now, 0.035);
          } else {
            nodes.hrtfPanner.setPosition(px, py, pz);
          }
        }
      }

      if (!spatialTestActive) {
        notifySpatialSubscribers(x, z, true, false);
      }
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [notifySpatialSubscribers, settings.spatialAudioEnabled, spatialTestActive]);

  // Cancel test chime on unmount
  useEffect(() => () => {
    testSweepCancelRef.current?.();
  }, []);

  const runSpatialTest = useCallback(() => {
    if (testSweepCancelRef.current) {
      testSweepCancelRef.current();
      testSweepCancelRef.current = null;
      setSpatialTestActive(false);
      return;
    }
    setSpatialTestActive(true);
    showToast('Testing earbuds sweep: Left → Center → Right → Left', 'info');
    testSweepCancelRef.current = playSpatialTestSweep(
      audioCtxRef.current,
      (x, z) => notifySpatialSubscribers(x, z, true, true),
      () => {
        testSweepCancelRef.current = null;
        setSpatialTestActive(false);
        if (!settingsRef.current.spatialAudioEnabled) {
          notifySpatialSubscribers(0, 0, false, false);
        }
      }
    );
  }, [notifySpatialSubscribers, showToast]);

  const toggleSpatialAudio = useCallback(() => {
    autoEnabledSpatialRef.current = false;
    const next = !settingsRef.current.spatialAudioEnabled;
    if (next && audioRef.current?.src) {
      setupAudioContext();
      audioCtxRef.current?.resume().catch(() => {});
    }
    updateSettings({ spatialAudioEnabled: next });
    const patternName =
      SPATIAL_PATTERNS[settingsRef.current.spatialPattern || 'orbit']?.name || '8D Orbit';
    showToast(
      next ? `Spatial Audio ON — ${patternName} (L ↔ R)` : 'Spatial Audio OFF (Normal Stereo)',
      next ? 'success' : 'info'
    );
  }, [setupAudioContext, showToast, updateSettings]);

  const setSpatialPattern = useCallback(
    (pattern) => {
      if (!SPATIAL_PATTERNS[pattern]) return;
      autoEnabledSpatialRef.current = false;
      if (audioRef.current?.src) {
        setupAudioContext();
        audioCtxRef.current?.resume().catch(() => {});
      }
      updateSettings({ spatialPattern: pattern, spatialAudioEnabled: true });
      showToast(`Spatial Mode: ${SPATIAL_PATTERNS[pattern].name}`, 'success');
    },
    [setupAudioContext, showToast, updateSettings]
  );

  const toggleDolbySurround = useCallback(() => {
    const next = !settingsRef.current.dolbySurroundEnabled;
    if (next && audioRef.current?.src) {
      setupAudioContext();
      audioCtxRef.current?.resume().catch(() => {});
    }
    updateSettings({ dolbySurroundEnabled: next });
    showToast(
      next ? 'Dolby-Style Surround ON (Wide & Punchy)' : 'Dolby-Style Surround OFF',
      next ? 'success' : 'info'
    );
  }, [setupAudioContext, showToast, updateSettings]);

  const toggleMonoAudio = useCallback(() => {
    const next = !settingsRef.current.monoAudioEnabled;
    if (next && audioRef.current?.src) {
      setupAudioContext();
      audioCtxRef.current?.resume().catch(() => {});
    }
    updateSettings({ monoAudioEnabled: next });
    showToast(
      next ? 'Mono Audio ON (L+R combined equally)' : 'Mono Audio OFF (Stereo)',
      next ? 'success' : 'info'
    );
  }, [setupAudioContext, showToast, updateSettings]);

  const setEqPreset = useCallback(
    (presetName) => {
      applyEqValues(presetName);
      updateSettings({ activeEqPreset: presetName });
    },
    [applyEqValues, updateSettings]
  );

  const setEqBand = useCallback(
    (band, value) => {
      const nextCustom = { ...settingsRef.current.customEqValues, [band]: value };
      applyEqValues('custom', nextCustom);
      updateSettings({ activeEqPreset: 'custom', customEqValues: nextCustom });
    },
    [applyEqValues, updateSettings]
  );

  // --- Metadata reading helper (jsmediatags) ---
  const readMetadataFromBlob = (blob, fallbackName) =>
    new Promise((resolve) => {
      const fallback = {
        title: (fallbackName || 'Unknown Track').replace(/\.[^/.]+$/, ''),
        artist: 'Unknown Artist',
        picture: null,
      };
      if (!window.jsmediatags || !blob) return resolve(fallback);
      window.jsmediatags.read(blob, {
        onSuccess: (tag) => {
          const { tags } = tag;
          let picture = null;
          if (tags.picture) {
            const { data, format } = tags.picture;
            let binary = '';
            for (let i = 0; i < data.length; i++) binary += String.fromCharCode(data[i]);
            picture = `data:${format};base64,${window.btoa(binary)}`;
          }
          resolve({
            title: tags.title || fallback.title,
            artist: tags.artist || fallback.artist,
            picture,
          });
        },
        onError: () => resolve(fallback),
      });
    });

  // --- Smooth fade-in volume helper for crossfade feel ---
  const smoothFadeIn = (audio, targetVol) => {
    if (lastFadeTimerRef.current) clearInterval(lastFadeTimerRef.current);
    if (!settingsRef.current.crossfadeEnabled || targetVol <= 0) {
      audio.volume = targetVol;
      return;
    }
    audio.volume = 0;
    const steps = 10;
    let step = 0;
    lastFadeTimerRef.current = setInterval(() => {
      step += 1;
      audio.volume = Math.min(targetVol, (targetVol * step) / steps);
      if (step >= steps) {
        clearInterval(lastFadeTimerRef.current);
        lastFadeTimerRef.current = null;
      }
    }, 35);
  };

  // --- Add to Recents ---
  const addToRecents = useCallback(
    async (trackName) => {
      setRecents((prev) => [trackName, ...prev.filter((t) => t !== trackName)].slice(0, 20));
      if (dbConnected) {
        try {
          await auraApi.addRecent(trackName);
        } catch (err) {
          console.warn('Failed to save recent:', err.message);
        }
      }
    },
    [dbConnected]
  );

  // --- Core Play Track ---
  const playTrackAtIndex = useCallback(
    async (queueList, index, { openPlayerView = false } = {}) => {
      if (!queueList || index < 0 || index >= queueList.length) return;
      const track = queueList[index];
      const audio = audioRef.current;
      if (!audio) return;

      if (ytPlayerRef.current && typeof ytPlayerRef.current.stopVideo === 'function') {
        try {
          ytPlayerRef.current.stopVideo();
        } catch {
          // ignore
        }
        if (isYtAudioOnly) {
          setIsYtAudioOnly(false);
          if (dbConnected) auraApi.savePreferences({ isYtAudioOnly: false }).catch(() => {});
        }
      }

      if (track.source === 'youtube') {
        const videoId = track.id.replace('yt-', '');
        setPendingYtVideoId(videoId);
        setCurrentView('Video');
        showToast(`Opening "${track.name}" in Video Player...`, 'info');
        return;
      }

      if (audio.src && audio.src.startsWith('blob:')) {
        URL.revokeObjectURL(audio.src);
      }

      if (track.source === 'drive' || STREAMING_SOURCES.has(track.source)) {
        showToast(
          track.source === 'radio'
            ? `Tuning live radio "${track.name}"...`
            : `Loading "${track.name.replace(/\.[^/.]+$/, '')}"...`,
          'info'
        );
      }

      try {
        let audioUrl = '';
        let metadata = {
          title: track.name.replace(/\.[^/.]+$/, ''),
          artist: track.artist || 'Unknown Artist',
          picture: track.thumbnail || null,
        };

        if (track.source === 'local' || track.source === 'mongodb' || track.storageType === 'gridfs') {
          if (track.localFile) {
            audioUrl = URL.createObjectURL(track.localFile);
            metadata = await readMetadataFromBlob(track.localFile, track.name);
          } else if (track.streamUrl) {
            audioUrl = apiUrl(track.streamUrl);
          } else {
            throw new Error('Audio stream not available.');
          }
        } else if (STREAMING_SOURCES.has(track.source)) {
          if (!track.streamUrl) throw new Error(`${track.source} track is missing a stream URL.`);
          audioUrl = apiUrl(track.streamUrl);
        } else if (track.source === 'drive') {
          if (!googleAccessTokenRef.current) throw new Error('Google Drive disconnected.');
          const res = await fetch(
            `https://www.googleapis.com/drive/v3/files/${track.id}?alt=media`,
            { headers: { Authorization: `Bearer ${googleAccessTokenRef.current}` } }
          );
          if (!res.ok) throw new Error(`Google Drive fetch failed: ${res.statusText}`);
          const blob = await res.blob();
          audioUrl = URL.createObjectURL(blob);
          metadata = await readMetadataFromBlob(blob, track.name);
        }

        setCurrentTrackMetadata(metadata);
        setCurrentIndex(index);
        if (openPlayerView) setCurrentView('player');

        setupAudioContext();
        if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
          await audioCtxRef.current.resume().catch(() => {});
        }
        audio.src = audioUrl;
        audio.playbackRate = settingsRef.current.playbackRate || 1;
        setHasAudioSrc(true);
        smoothFadeIn(audio, volumeRef.current);
        await audio.play();
        addToRecents(track.name);

        // Update playCount & lastPlayedAt in MongoDB
        if (dbConnected) {
          auraApi
            .recordTrackPlay(track.id)
            .then(({ track: updated }) => {
              setLibrary((prev) => prev.map((t) => (t.id === updated.id ? { ...t, ...updated } : t)));
            })
            .catch(() => {});
        }
      } catch (err) {
        console.error('Playback Error:', err);
        showToast(`Error playing ${track.name}: ${err.message}`, 'error');
      }
    },
    [addToRecents, dbConnected, isYtAudioOnly, setupAudioContext, showToast]
  );

  const playFromList = useCallback(
    (tracks, startIndex, options = {}) => {
      if (!tracks || startIndex < 0 || startIndex >= tracks.length) return;
      const orig = [...tracks];
      const startTrack = tracks[startIndex];
      const shouldShuffle = options.forceShuffle !== undefined ? options.forceShuffle : isShuffle;
      if (options.forceShuffle !== undefined) setIsShuffle(options.forceShuffle);
      const nextQueue = shouldShuffle ? shuffleArray(tracks) : [...tracks];
      const nextIndex = options.forceShuffle
        ? 0
        : Math.max(0, nextQueue.findIndex((t) => t.id === startTrack.id));
      setOriginalQueue(orig);
      setQueueState(nextQueue);
      queueRef.current = nextQueue;
      playTrackAtIndex(nextQueue, nextIndex, { openPlayerView: Boolean(options.openPlayerView) });
    },
    [isShuffle, playTrackAtIndex]
  );

  const playTrackByName = useCallback(
    (trackName) => {
      const idx = library.findIndex((t) => t.name === trackName);
      if (idx > -1) {
        playFromList(library, idx);
      } else {
        showToast(`"${trackName}" is not in your current library.`, 'info');
      }
    },
    [library, playFromList, showToast]
  );

  // --- Queue management (Spotify-style) ---
  const addToQueue = useCallback(
    (track) => {
      if (!track) return;
      if (queueRef.current.length === 0) {
        playFromList([track], 0);
        return;
      }
      setQueueState((prev) => [...prev, track]);
      setOriginalQueue((prev) => [...prev, track]);
      showToast(`Added "${track.name.replace(/\.[^/.]+$/, '')}" to queue`, 'success');
    },
    [playFromList, showToast]
  );

  const playNextInQueue = useCallback(
    (track) => {
      if (!track) return;
      if (queueRef.current.length === 0 || currentIndexRef.current < 0) {
        playFromList([track], 0);
        return;
      }
      const insertAt = currentIndexRef.current + 1;
      setQueueState((prev) => {
        const copy = [...prev];
        copy.splice(insertAt, 0, track);
        return copy;
      });
      setOriginalQueue((prev) => [...prev, track]);
      showToast(`"${track.name.replace(/\.[^/.]+$/, '')}" will play next`, 'success');
    },
    [playFromList, showToast]
  );

  const removeFromQueue = useCallback((index) => {
    setQueueState((prev) => {
      const next = prev.filter((_, i) => i !== index);
      if (index < currentIndexRef.current) {
        setCurrentIndex((ci) => Math.max(0, ci - 1));
      } else if (index === currentIndexRef.current && next.length === 0) {
        setCurrentIndex(-1);
        setIsPlaying(false);
        if (audioRef.current) audioRef.current.src = '';
        setHasAudioSrc(false);
      }
      return next;
    });
  }, []);

  const moveQueueItem = useCallback((fromIdx, toIdx) => {
    setQueueState((prev) => {
      if (toIdx < 0 || toIdx >= prev.length || fromIdx === toIdx) return prev;
      const copy = [...prev];
      const [item] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, item);
      if (currentIndexRef.current === fromIdx) {
        setCurrentIndex(toIdx);
      } else if (fromIdx < currentIndexRef.current && toIdx >= currentIndexRef.current) {
        setCurrentIndex((ci) => ci - 1);
      } else if (fromIdx > currentIndexRef.current && toIdx <= currentIndexRef.current) {
        setCurrentIndex((ci) => ci + 1);
      }
      return copy;
    });
  }, []);

  const clearQueue = useCallback(() => {
    if (currentIndexRef.current >= 0 && queueRef.current[currentIndexRef.current]) {
      const current = queueRef.current[currentIndexRef.current];
      setQueueState([current]);
      setOriginalQueue([current]);
      setCurrentIndex(0);
    } else {
      setQueueState([]);
      setOriginalQueue([]);
      setCurrentIndex(-1);
    }
    showToast('Cleared upcoming queue.', 'info');
  }, [showToast]);

  const jumpToQueueIndex = useCallback(
    (index) => {
      playTrackAtIndex(queueRef.current, index);
    },
    [playTrackAtIndex]
  );

  const togglePlayPause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !audio.src) return;
    if (audio.paused) {
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      audio.play().catch((err) => showToast(`Playback failed: ${err.message}`, 'error'));
    } else {
      audio.pause();
    }
  }, [showToast]);

  const speakAiTransition = async (currentSong, nextSong) => {
    try {
      const { text } = await auraApi.getAiDjTransition(currentSong, nextSong);
      if (text && 'speechSynthesis' in window) {
        await new Promise((resolve) => {
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.onend = resolve;
          utterance.onerror = resolve;
          window.speechSynthesis.speak(utterance);
        });
      }
    } catch (err) {
      console.warn('AI DJ transition failed:', err.message);
    }
  };

  const playNext = useCallback(async (fromTrackEnd = false) => {
    if (fromTrackEnd && sleepTimerModeRef.current === 'end-of-track') {
      setSleepTimerMode(null);
      setIsPlaying(false);
      showToast('Sleep timer stopped playback at end of track.', 'info');
      return;
    }

    const q = queueRef.current;
    const idx = currentIndexRef.current;
    if (q.length === 0) return;

    if (fromTrackEnd && repeatModeRef.current === 'one' && audioRef.current) {
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(() => {});
      return;
    }

    let nextIdx = idx + 1;
    if (nextIdx >= q.length) {
      if (repeatModeRef.current === 'all') {
        nextIdx = 0;
      } else {
        setIsPlaying(false);
        if (audioRef.current) audioRef.current.src = '';
        setHasAudioSrc(false);
        setCurrentIndex(-1);
        return;
      }
    }

    if (
      settingsRef.current.aiDjEnabled &&
      settingsRef.current.aiFeaturesEnabled &&
      idx > -1 &&
      q.length > 1
    ) {
      audioRef.current?.pause();
      const nextTrack = q[nextIdx];
      showToast('AI DJ is preparing the transition...', 'info');
      await speakAiTransition(
        { title: metadataRef.current.title, artist: metadataRef.current.artist },
        { title: nextTrack.name.replace(/\.[^/.]+$/, ''), artist: nextTrack.artist || 'Unknown' }
      );
    }

    playTrackAtIndex(q, nextIdx);
  }, [playTrackAtIndex, showToast]);

  const playPrev = useCallback(() => {
    const q = queueRef.current;
    if (q.length === 0) return;
    if (audioRef.current && audioRef.current.currentTime > 3) {
      audioRef.current.currentTime = 0;
    } else {
      const prevIdx = (currentIndexRef.current - 1 + q.length) % q.length;
      playTrackAtIndex(q, prevIdx);
    }
  }, [playTrackAtIndex]);

  const seek = useCallback((value) => {
    if (audioRef.current && audioRef.current.src) {
      const clamped = Math.max(0, Math.min(audioRef.current.duration || 0, Number(value)));
      audioRef.current.currentTime = clamped;
      setCurrentTime(clamped);
    }
  }, []);

  const setVolume = useCallback(
    (val) => {
      const num = Math.max(0, Math.min(1, Number(val)));
      setVolumeState(num);
      if (audioRef.current) audioRef.current.volume = num;
      if (num > 0) {
        setLastVolume(num);
        if (dbConnected) auraApi.savePreferences({ lastVolume: num }).catch(() => {});
      }
    },
    [dbConnected]
  );

  const toggleMute = useCallback(() => {
    const nextVol = volume > 0 ? 0 : lastVolume || 1;
    setVolumeState(nextVol);
    if (audioRef.current) audioRef.current.volume = nextVol;
  }, [volume, lastVolume]);

  const toggleShuffle = useCallback(() => {
    setIsShuffle((prev) => {
      const next = !prev;
      showToast(`Shuffle is ${next ? 'ON' : 'OFF'}.`, 'info');
      if (queueRef.current.length > 0) {
        const currentTrack = queueRef.current[currentIndexRef.current];
        const nextQueue = next ? shuffleArray(originalQueue) : [...originalQueue];
        setQueueState(nextQueue);
        queueRef.current = nextQueue;
        if (currentTrack) {
          setCurrentIndex(nextQueue.findIndex((t) => t.id === currentTrack.id));
        }
      }
      return next;
    });
  }, [originalQueue, showToast]);

  const toggleRepeat = useCallback(() => {
    const modes = ['none', 'all', 'one'];
    setRepeatMode((prev) => {
      const next = modes[(modes.indexOf(prev) + 1) % modes.length];
      showToast(`Repeat mode: ${next}.`, 'info');
      return next;
    });
  }, [showToast]);

  // --- Wire <audio> events ---
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onTimeUpdate = () => setCurrentTime(audio.currentTime || 0);
    const onLoadedMetadata = () => setDuration(audio.duration || 0);
    const onEnded = () => playNext(true);

    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('ended', onEnded);
    return () => {
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('ended', onEnded);
    };
  }, [playNext]);

  // --- Library Actions ---
  const uploadSingleToGoogleDrive = async (file) => {
    const token = googleAccessTokenRef.current;
    if (!token) throw new Error('Connect Google Drive in Account settings first.');
    const metadata = { name: file.name, mimeType: file.type || 'audio/mpeg' };
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
    form.append('file', file);
    const res = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,thumbnailLink',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      }
    );
    if (!res.ok) throw new Error(`Google Drive upload failed (${res.status})`);
    const uploaded = await res.json();
    const { track } = await auraApi.addTrack({
      id: uploaded.id,
      name: uploaded.name.replace(/\.[^/.]+$/, ''),
      artist: 'Google Drive',
      source: 'drive',
      thumbnail: uploaded.thumbnailLink || null,
    });
    return track;
  };

  const uploadLocalFiles = useCallback(
    async (fileList, opts = {}) => {
      const audioFiles = Array.from(fileList || []).filter(
        (f) => f.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac|webm)$/i.test(f.name)
      );
      if (audioFiles.length === 0) return;

      const explicitCloud = Boolean(opts.explicitUpload);
      const requestedTarget = opts.target || (explicitCloud ? settingsRef.current.defaultStorageTarget : 'device');
      const target = explicitCloud && requestedTarget === 'device' ? 'gridfs' : requestedTarget;
      const bitrate = opts.bitrate || settingsRef.current.opusBitrate || '64k';

      // Default: keep imported local files directly in the browser (NO auto-upload or compression)
      if (!explicitCloud || target === 'device') {
        const newLocal = audioFiles
          .filter((f) => !library.some((t) => t.name === f.name && (t.localFile || t.source === 'local')))
          .map((f) => ({
            id: `local-${Date.now()}-${f.name}-${f.lastModified}`,
            name: f.name,
            artist: 'Local Device File',
            source: 'local',
            storageType: 'device',
            localFile: f,
            size: f.size,
            playCount: 0,
          }));
        if (newLocal.length > 0) {
          setLibrary((prev) => [...prev, ...newLocal]);
          setCurrentTracklistSource({ type: 'library', name: 'Library' });
          showToast(
            `${newLocal.length} song(s) imported locally (not uploaded to MongoDB). Click Upload to save to cloud.`,
            'success'
          );
        } else {
          showToast('Selected song(s) are already in your local list.', 'info');
        }
        return;
      }

      // Option 1: Upload directly to user's Google Drive (15 GB free)
      if (target === 'drive') {
        if (!googleAccessTokenRef.current) {
          showToast('Connect Google Drive in My Account first, or pick Atlas / Local.', 'error');
          return;
        }
        showToast(`Uploading ${audioFiles.length} file(s) to Google Drive...`, 'info');
        const added = [];
        for (const f of audioFiles) {
          try {
            const track = await uploadSingleToGoogleDrive(f);
            added.push(track);
          } catch (err) {
            showToast(err.message, 'error');
          }
        }
        if (added.length > 0) {
          setLibrary((prev) => [...prev, ...added]);
          setCurrentTracklistSource({ type: 'library', name: 'Library' });
          showToast(`Saved ${added.length} song(s) to Google Drive (metadata in Atlas)!`, 'success');
        }
        return;
      }

      // Option 2 & 3: Explicit MongoDB Atlas GridFS (Opus + SHA-256 dedup) or Local Server Disk
      if (dbConnected) {
        try {
          if (target === 'gridfs') {
            showToast(
              bitrate === 'original'
                ? `Uploading ${audioFiles.length} song(s) to Atlas GridFS...`
                : `Compressing (${bitrate} Opus) & uploading to Atlas GridFS...`,
              'info'
            );
          }
          const { tracks, summaries } = await auraApi.uploadTracks(audioFiles, { target, bitrate });
          if (tracks.length > 0) {
            setLibrary((prev) => [...prev, ...tracks]);
            setCurrentTracklistSource({ type: 'library', name: 'Library' });
            if (target === 'gridfs' && summaries?.length) {
              const first = summaries[0];
              const msg =
                summaries.length === 1
                  ? first.deduplicated
                    ? `Duplicate detected — reused Atlas blob (0 extra MB)!`
                    : `Saved "${first.name}" in Atlas! ${first.originalMB}MB → ${first.storedMB}MB (${first.savedPercent}% saved)`
                  : `Uploaded ${tracks.length} song(s) to Atlas GridFS (${bitrate} Opus)!`;
              showToast(msg, 'success');
            } else {
              showToast(`${tracks.length} new song(s) uploaded to Local Disk!`, 'success');
            }
          } else {
            showToast('No new songs uploaded.', 'info');
          }
          return;
        } catch (err) {
          showToast(`Upload failed: ${err.message}`, 'error');
          return;
        }
      }

      showToast('MongoDB is disconnected. Songs can still be imported locally.', 'error');
    },
    [dbConnected, library, showToast]
  );

  // Explicitly upload a single device-local track to MongoDB Atlas (or Drive / Server Disk)
  const uploadTrackToCloud = useCallback(
    async (track, opts = {}) => {
      if (!track?.localFile) {
        showToast('This track is already saved on cloud/server.', 'info');
        return;
      }
      const pref = opts.target || settingsRef.current.defaultStorageTarget;
      const target = !pref || pref === 'device' ? 'gridfs' : pref;
      const bitrate = opts.bitrate || settingsRef.current.opusBitrate || '64k';

      if (target === 'drive') {
        if (!googleAccessTokenRef.current) {
          showToast('Connect Google Drive in My Account first.', 'error');
          return;
        }
        try {
          showToast(`Uploading "${track.name}" to Google Drive...`, 'info');
          const saved = await uploadSingleToGoogleDrive(track.localFile);
          setLibrary((prev) => prev.map((t) => (t.id === track.id ? saved : t)));
          setQueue((prev) => prev.map((t) => (t.id === track.id ? saved : t)));
          showToast(`Saved "${track.name}" to Google Drive!`, 'success');
        } catch (err) {
          showToast(`Upload failed: ${err.message}`, 'error');
        }
        return;
      }

      if (!dbConnected) {
        showToast('MongoDB is disconnected right now.', 'error');
        return;
      }
      try {
        showToast(
          bitrate === 'original'
            ? `Uploading "${track.name}" to MongoDB...`
            : `Compressing (${bitrate} Opus) & uploading "${track.name}" to MongoDB...`,
          'info'
        );
        const { tracks, summaries } = await auraApi.uploadTracks([track.localFile], { target, bitrate });
        if (tracks?.[0]) {
          const uploaded = tracks[0];
          setLibrary((prev) => prev.map((t) => (t.id === track.id ? uploaded : t)));
          setQueue((prev) => prev.map((t) => (t.id === track.id ? uploaded : t)));
          const sum = summaries?.[0];
          if (target === 'gridfs' && sum) {
            showToast(
              sum.deduplicated
                ? `Duplicate detected — reused Atlas blob!`
                : `Uploaded "${sum.name}"! ${sum.originalMB}MB → ${sum.storedMB}MB (${sum.savedPercent}% saved)`,
              'success'
            );
          } else {
            showToast(`Uploaded "${track.name}" to MongoDB!`, 'success');
          }
        }
      } catch (err) {
        showToast(`Upload failed: ${err.message}`, 'error');
      }
    },
    [dbConnected, showToast]
  );

  const addRemoteTrack = useCallback(
    async (track) => {
      const existing = library.find((t) => t.id === track.id);
      if (existing) return { track: existing, existed: true };
      if (dbConnected) {
        try {
          const res = await auraApi.addTrack(track);
          setLibrary((prev) =>
            prev.some((t) => t.id === res.track.id) ? prev : [...prev, res.track]
          );
          return res;
        } catch (err) {
          showToast(`Could not save track: ${err.message}`, 'error');
        }
      }
      setLibrary((prev) => [...prev, track]);
      return { track, existed: false };
    },
    [dbConnected, library, showToast]
  );

  const updateTrackMetadata = useCallback(
    async (trackId, updates) => {
      if (dbConnected) {
        try {
          const { track } = await auraApi.updateTrack(trackId, updates);
          setLibrary((prev) => prev.map((t) => (t.id === trackId ? track : t)));
          setQueueState((prev) => prev.map((t) => (t.id === trackId ? { ...t, ...track } : t)));
          showToast('Track info updated!', 'success');
          return true;
        } catch (err) {
          showToast(`Update failed: ${err.message}`, 'error');
          return false;
        }
      }
      setLibrary((prev) => prev.map((t) => (t.id === trackId ? { ...t, ...updates } : t)));
      showToast('Track info updated!', 'success');
      return true;
    },
    [dbConnected, showToast]
  );

  const deleteTrack = useCallback(
    async (track) => {
      setConfirmModal({
        open: true,
        title: 'Delete From Library',
        message: `Are you sure you want to remove "${track.name}"?`,
        onConfirm: async () => {
          if (dbConnected) {
            try {
              await auraApi.deleteTrack(track.id);
            } catch (err) {
              showToast(`Delete failed: ${err.message}`, 'error');
              return;
            }
          }
          setLibrary((prev) => prev.filter((t) => t.id !== track.id));
          setPlaylists((prev) => {
            const next = {};
            for (const [k, p] of Object.entries(prev)) {
              next[k] = { ...p, tracks: p.tracks.filter((id) => id !== track.id) };
            }
            return next;
          });
          showToast(`Removed "${track.name}" from library`, 'info');
        },
      });
    },
    [dbConnected, showToast]
  );

  // --- Playlist Actions ---
  const toggleLike = useCallback(
    async (trackId) => {
      if (!trackId) return;
      if (dbConnected) {
        try {
          const { isLiked, tracks } = await auraApi.toggleLikedTrack(trackId);
          setPlaylists((prev) => ({
            ...prev,
            'Liked Songs': {
              ...(prev['Liked Songs'] || { name: 'Liked Songs', description: 'Your favorite tracks', coverGradient: '', isSystem: true }),
              tracks,
            },
          }));
          showToast(isLiked ? 'Added to Liked Songs' : 'Removed from Liked Songs', 'info');
          return;
        } catch (err) {
          showToast(`Failed to update Liked Songs: ${err.message}`, 'error');
          return;
        }
      }
      setPlaylists((prev) => {
        const liked = prev['Liked Songs'] || { name: 'Liked Songs', tracks: [], isSystem: true };
        const has = liked.tracks.includes(trackId);
        return {
          ...prev,
          'Liked Songs': {
            ...liked,
            tracks: has ? liked.tracks.filter((id) => id !== trackId) : [...liked.tracks, trackId],
          },
        };
      });
    },
    [dbConnected, showToast]
  );

  const createPlaylist = useCallback(
    async (rawName, description = '', coverGradient = '') => {
      const name = (rawName || '').trim();
      if (!name) return false;
      if (playlists[name]) {
        showToast(`Playlist "${name}" already exists.`, 'error');
        return false;
      }
      if (dbConnected) {
        try {
          const { playlist } = await auraApi.createPlaylist(name, [], description, coverGradient);
          setPlaylists((prev) => ({ ...prev, [playlist.name]: playlist }));
          showToast(`Playlist "${name}" created!`, 'success');
          return true;
        } catch (err) {
          showToast(err.message, 'error');
          return false;
        }
      }
      setPlaylists((prev) => ({
        ...prev,
        [name]: { name, description, coverGradient, tracks: [], isSystem: false },
      }));
      showToast(`Playlist "${name}" created!`, 'success');
      return true;
    },
    [dbConnected, playlists, showToast]
  );

  const editPlaylist = useCallback(
    async (originalName, updates) => {
      if (dbConnected) {
        try {
          const { oldName, playlist } = await auraApi.updatePlaylist(originalName, updates);
          setPlaylists((prev) => {
            const copy = { ...prev };
            if (oldName !== playlist.name) delete copy[oldName];
            copy[playlist.name] = playlist;
            return copy;
          });
          if (
            currentTracklistSource.type === 'playlist' &&
            currentTracklistSource.name === oldName
          ) {
            setCurrentTracklistSource({ type: 'playlist', name: playlist.name });
          }
          showToast('Playlist updated!', 'success');
          return true;
        } catch (err) {
          showToast(err.message, 'error');
          return false;
        }
      }
      return false;
    },
    [currentTracklistSource, dbConnected, showToast]
  );

  const removeTrackFromPlaylist = useCallback(
    async (playlistName, trackId) => {
      if (dbConnected) {
        try {
          const { playlist } = await auraApi.removeTrackFromPlaylist(playlistName, trackId);
          setPlaylists((prev) => ({ ...prev, [playlist.name]: playlist }));
          showToast(`Removed from "${playlistName}"`, 'info');
          return;
        } catch (err) {
          showToast(err.message, 'error');
          return;
        }
      }
      setPlaylists((prev) => {
        const p = prev[playlistName];
        if (!p) return prev;
        return { ...prev, [playlistName]: { ...p, tracks: p.tracks.filter((id) => id !== trackId) } };
      });
    },
    [dbConnected, showToast]
  );

  const deletePlaylist = useCallback(
    (name) => {
      setConfirmModal({
        open: true,
        title: 'Delete Playlist',
        message: `Are you sure you want to delete "${name}"?`,
        onConfirm: async () => {
          if (dbConnected) {
            try {
              await auraApi.deletePlaylist(name);
            } catch (err) {
              showToast(err.message, 'error');
              return;
            }
          }
          setPlaylists((prev) => {
            const copy = { ...prev };
            delete copy[name];
            return copy;
          });
          if (
            currentTracklistSource.type === 'playlist' &&
            currentTracklistSource.name === name
          ) {
            setCurrentTracklistSource({ type: 'library', name: 'Library' });
          }
          showToast(`Deleted playlist "${name}".`, 'info');
        },
      });
    },
    [currentTracklistSource, dbConnected, showToast]
  );

  const addTrackToPlaylist = useCallback(
    async (playlistName, trackId) => {
      if (dbConnected) {
        try {
          const { existed, playlist } = await auraApi.addTrackToPlaylist(playlistName, trackId);
          setPlaylists((prev) => ({ ...prev, [playlist.name]: playlist }));
          showToast(
            existed ? `Song already in "${playlistName}"` : `Added to "${playlistName}"`,
            existed ? 'info' : 'success'
          );
          return;
        } catch (err) {
          showToast(err.message, 'error');
          return;
        }
      }
      const p = playlists[playlistName];
      if (!p) return;
      if (p.tracks.includes(trackId)) {
        showToast(`Song already in "${playlistName}"`, 'info');
        return;
      }
      setPlaylists((prev) => ({
        ...prev,
        [playlistName]: { ...p, tracks: [...p.tracks, trackId] },
      }));
      showToast(`Added to "${playlistName}"`, 'success');
    },
    [dbConnected, playlists, showToast]
  );

  const createAiPlaylist = useCallback(
    async (prompt) => {
      if (!prompt.trim()) {
        showToast('Please describe the playlist you want.', 'error');
        return false;
      }
      setCreatePlaylistModal({ open: false, isAiMode: false });
      showToast('AI is creating your playlist...', 'info');
      try {
        const res = await auraApi.createAiPlaylist(prompt);
        setPlaylists((prev) => ({ ...prev, [res.playlist.name]: res.playlist }));
        showToast(
          `Created playlist "${res.playlist.name}" with ${res.foundCount} song(s) from your library!`,
          'success'
        );
        if (res.notFoundCount > 0) {
          setTimeout(
            () =>
              showToast(`Could not find ${res.notFoundCount} song(s) in your library.`, 'info'),
            4100
          );
        }
        return true;
      } catch (err) {
        showToast(err.message, 'error');
        return false;
      }
    },
    [showToast]
  );

  // --- AI Lyrics, Insights, Recommendations ---
  const openAiLyrics = useCallback(
    async (title, artist) => {
      setAiContentModal({
        open: true,
        title: `Lyrics Theme for ${title}`,
        loading: true,
        content: '',
      });
      try {
        const { content } = await auraApi.getAiLyrics(title, artist);
        setAiContentModal({
          open: true,
          title: `Lyrics Theme for ${title}`,
          loading: false,
          content,
        });
      } catch (err) {
        showToast(err.message, 'error');
        setAiContentModal((prev) => ({ ...prev, open: false }));
      }
    },
    [showToast]
  );

  const openAiInsights = useCallback(
    async (title, artist) => {
      setAiContentModal({
        open: true,
        title: `Insights for ${title}`,
        loading: true,
        content: '',
      });
      try {
        const { content } = await auraApi.getAiInsights(title, artist);
        setAiContentModal({
          open: true,
          title: `Insights for ${title}`,
          loading: false,
          content,
        });
      } catch (err) {
        showToast(err.message, 'error');
        setAiContentModal((prev) => ({ ...prev, open: false }));
      }
    },
    [showToast]
  );

  const openAiRecommendations = useCallback(async () => {
    setAiContentModal({
      open: true,
      title: 'Aura AI Picks for You',
      loading: true,
      content: '',
    });
    try {
      const { content } = await auraApi.getAiRecommendations();
      setAiContentModal({
        open: true,
        title: 'Aura AI Picks for You',
        loading: false,
        content,
      });
    } catch (err) {
      showToast(err.message, 'error');
      setAiContentModal((prev) => ({ ...prev, open: false }));
    }
  }, [showToast]);

  // --- Profile Update ---
  const saveProfile = useCallback(
    async (updates) => {
      if (updates.userName !== undefined) setUserName(updates.userName);
      if (updates.userProfilePic !== undefined) setUserProfilePic(updates.userProfilePic);
      if (dbConnected) {
        try {
          await auraApi.saveProfile(updates);
          showToast('Profile saved!', 'success');
        } catch (err) {
          showToast(`Failed to save profile: ${err.message}`, 'error');
        }
      } else {
        showToast('Profile updated locally.', 'info');
      }
    },
    [dbConnected, showToast]
  );

  // --- YouTube History ---
  const recordYtHistory = useCallback(
    async (entry) => {
      setYtHistory((prev) => [entry, ...prev.filter((i) => i.id !== entry.id)].slice(0, 50));
      if (dbConnected) {
        try {
          await auraApi.addYtHistory(entry);
        } catch (err) {
          console.warn('Failed to save YT history:', err.message);
        }
      }
    },
    [dbConnected]
  );

  const clearYtHistory = useCallback(async () => {
    setYtHistory([]);
    if (dbConnected) {
      try {
        await auraApi.clearYtHistory();
      } catch (err) {
        console.warn('Failed to clear YT history:', err.message);
      }
    }
    showToast('YouTube history cleared.', 'info');
  }, [dbConnected, showToast]);

  const toggleYtAudioOnly = useCallback(() => {
    setIsYtAudioOnly((prev) => {
      const next = !prev;
      if (dbConnected) auraApi.savePreferences({ isYtAudioOnly: next }).catch(() => {});
      return next;
    });
  }, [dbConnected]);

  // --- Global Keyboard Shortcuts (Spotify-style) ---
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = e.target?.tagName?.toLowerCase();
      const isTyping = tag === 'input' || tag === 'textarea' || e.target?.isContentEditable;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCurrentView('home');
        setTimeout(() => homeSearchFocusRef.current?.(), 60);
        return;
      }

      if (isTyping) return;

      if (e.code === 'Space') {
        if (hasAudioSrc) {
          e.preventDefault();
          togglePlayPause();
        }
      } else if (e.key === 'ArrowRight' && e.shiftKey) {
        e.preventDefault();
        playNext(false);
      } else if (e.key === 'ArrowLeft' && e.shiftKey) {
        e.preventDefault();
        playPrev();
      } else if (e.key === 'ArrowRight') {
        if (hasAudioSrc) {
          e.preventDefault();
          seek((audioRef.current?.currentTime || 0) + 5);
        }
      } else if (e.key === 'ArrowLeft') {
        if (hasAudioSrc) {
          e.preventDefault();
          seek((audioRef.current?.currentTime || 0) - 5);
        }
      } else if (e.key.toLowerCase() === 'm') {
        toggleMute();
      } else if (e.key.toLowerCase() === 's') {
        toggleShuffle();
      } else if (e.key.toLowerCase() === 'r') {
        toggleRepeat();
      } else if (e.key.toLowerCase() === 'q') {
        setQueueDrawerOpen((prev) => !prev);
      } else if (e.key.toLowerCase() === 'l') {
        const cur = queueRef.current[currentIndexRef.current];
        if (cur) toggleLike(cur.id);
      } else if (e.key === '/') {
        e.preventDefault();
        setCurrentView('home');
        setTimeout(() => homeSearchFocusRef.current?.(), 60);
      } else if (e.key === '?') {
        setShortcutsModalOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setQueueDrawerOpen(false);
        setShortcutsModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    hasAudioSrc,
    playNext,
    playPrev,
    seek,
    toggleLike,
    toggleMute,
    togglePlayPause,
    toggleRepeat,
    toggleShuffle,
  ]);

  // --- Google Drive Optional Client OAuth ---
  const syncGoogleDrive = useCallback(async () => {
    if (!googleAccessTokenRef.current) return;
    showToast('Syncing music from Google Drive...', 'info');
    try {
      const params = new URLSearchParams({
        pageSize: '200',
        fields: 'nextPageToken,files(id,name,thumbnailLink)',
        q: "mimeType contains 'audio/' and trashed = false",
        spaces: 'drive',
      });
      const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, {
        headers: { Authorization: `Bearer ${googleAccessTokenRef.current}` },
      });
      if (!res.ok) throw new Error(`Drive API error (${res.status})`);
      const data = await res.json();
      const files = data.files || [];
      let addedCount = 0;
      for (const file of files) {
        if (!library.some((t) => t.id === file.id)) {
          await addRemoteTrack({
            id: file.id,
            name: file.name,
            source: 'drive',
            artist: 'Google Drive',
            thumbnail: file.thumbnailLink || null,
          });
          addedCount++;
        }
      }
      showToast(
        addedCount > 0
          ? `Found ${addedCount} new song(s) in your Drive!`
          : files.length > 0
            ? 'Your cloud music library is up to date.'
            : 'No music files found in your Google Drive.',
        addedCount > 0 ? 'success' : 'info'
      );
    } catch (err) {
      showToast(`Syncing Drive files failed: ${err.message}`, 'error');
    }
  }, [addRemoteTrack, library, showToast]);

  const connectGoogleDrive = useCallback(() => {
    if (!serverConfig.googleClientId) {
      showToast('GOOGLE_CLIENT_ID is not configured on the server.', 'error');
      return;
    }
    const startOAuth = () => {
      if (!window.google?.accounts?.oauth2) {
        showToast('Google Identity Services script failed to load.', 'error');
        return;
      }
      if (!googleTokenClientRef.current) {
        googleTokenClientRef.current = window.google.accounts.oauth2.initTokenClient({
          client_id: serverConfig.googleClientId,
          scope:
            'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file',
          callback: async (resp) => {
            if (resp.error) {
              showToast('Google Drive connection failed.', 'error');
              return;
            }
            googleAccessTokenRef.current = resp.access_token;
            setGoogleDriveSignedIn(true);
            showToast('Successfully connected to Google Drive!', 'success');
            try {
              const profileRes = await fetch(
                'https://www.googleapis.com/drive/v3/about?fields=user',
                { headers: { Authorization: `Bearer ${resp.access_token}` } }
              );
              if (profileRes.ok) {
                const { user } = await profileRes.json();
                setGoogleUser({
                  name: user?.displayName || 'Google User',
                  email: user?.emailAddress || '',
                  picture: user?.photoLink || '',
                });
              }
            } catch {
              // ignore
            }
            syncGoogleDrive();
          },
          error_callback: () => showToast('Google Drive Authentication failed.', 'error'),
        });
      }
      googleTokenClientRef.current.requestAccessToken({ prompt: 'consent' });
    };

    if (window.google?.accounts?.oauth2) {
      startOAuth();
    } else {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = startOAuth;
      script.onerror = () => showToast('Could not load Google Auth library.', 'error');
      document.body.appendChild(script);
    }
  }, [serverConfig.googleClientId, showToast, syncGoogleDrive]);

  const disconnectGoogleDrive = useCallback(() => {
    if (googleAccessTokenRef.current && window.google?.accounts?.oauth2) {
      window.google.accounts.oauth2.revoke(googleAccessTokenRef.current, () => {});
    }
    googleAccessTokenRef.current = null;
    setGoogleDriveSignedIn(false);
    setGoogleUser({ name: '', email: '', picture: '' });
    showToast('Disconnected from Google Drive.', 'info');
  }, [showToast]);

  const downloadTrack = useCallback(
    async (track) => {
      try {
        if (track.source === 'local' && track.streamUrl) {
          const a = document.createElement('a');
          a.href = apiUrl(`/api/tracks/${encodeURIComponent(track.id)}/download`);
          a.download = track.name;
          document.body.appendChild(a);
          a.click();
          a.remove();
          showToast('Download started!', 'success');
        } else if (STREAMING_SOURCES.has(track.source) && track.streamUrl) {
          if (track.source === 'radio') {
            showToast('Live radio streams cannot be downloaded.', 'info');
            return;
          }
          const a = document.createElement('a');
          a.href = track.streamUrl;
          a.target = '_blank';
          a.download = `${track.name}.mp3`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          showToast('Download started!', 'success');
        } else if (track.source === 'drive') {
          if (!googleAccessTokenRef.current) {
            showToast('Please connect to Google Drive to download.', 'error');
            return;
          }
          const res = await fetch(
            `https://www.googleapis.com/drive/v3/files/${track.id}?alt=media`,
            { headers: { Authorization: `Bearer ${googleAccessTokenRef.current}` } }
          );
          if (!res.ok) throw new Error(res.statusText);
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = track.name;
          document.body.appendChild(a);
          a.click();
          a.remove();
          URL.revokeObjectURL(url);
          showToast('Download started!', 'success');
        } else {
          showToast('Open this track in YouTube to play via official player.', 'info');
        }
      } catch (err) {
        showToast(`Download failed: ${err.message}`, 'error');
      }
    },
    [showToast]
  );

  // --- Earbuds / Audio Output Detection (real Web APIs + clean model names) ---
  const refreshAudioDevices = useCallback(
    async ({ announce = false, forceAnnounce = false } = {}) => {
      if (!navigator.mediaDevices?.enumerateDevices) return { connected: false, name: '' };
      try {
        const all = await navigator.mediaDevices.enumerateDevices();
        const outputs = all.filter((d) => d.kind === 'audiooutput');
        const inputs = all.filter((d) => d.kind === 'audioinput');
        setAudioDevices(outputs);

        // Browser hides real device names until audio permission is granted once
        const hasAnyLabel = [...outputs, ...inputs].some((d) => Boolean(d.label && d.label.trim()));
        setAudioLabelsHidden(!hasAnyLabel && outputs.length > 0);

        // Find all matching headset/earbud outputs (preferring Stereo/A2DP over Hands-Free)
        const candidates = [...outputs, ...inputs].filter(
          (d) =>
            d.label &&
            HEADSET_REGEX.test(d.label) &&
            !BUILTIN_SPEAKER_REGEX.test(d.label)
        );
        const preferred =
          candidates.find((d) => d.kind === 'audiooutput' && /stereo|a2dp/i.test(d.label)) ||
          candidates.find((d) => d.kind === 'audiooutput' && !/hands-free/i.test(d.label)) ||
          candidates.find((d) => d.kind === 'audiooutput') ||
          candidates[0] ||
          null;

        const connected = Boolean(preferred);
        const label = preferred ? cleanAudioDeviceName(preferred.label) : '';

        setEarbudsDetected(connected);
        setEarbudsDeviceName(label);

        const changed = prevEarbudsRef.current !== connected || prevEarbudsNameRef.current !== label;
        if ((announce && changed) || (forceAnnounce && connected)) {
          if (connected) {
            showToast(`Earbuds connected: ${label || 'Bluetooth Headset'}`, 'success');
            if (settingsRef.current.earbudsSafeVolume && volumeRef.current > 0.7) {
              if (audioRef.current) audioRef.current.volume = 0.7;
              setVolumeState(0.7);
              showToast('Hearing Safe Volume capped at 70%.', 'info');
            }
            if (
              settingsRef.current.spatialAutoOnEarbuds &&
              !settingsRef.current.spatialAudioEnabled
            ) {
              autoEnabledSpatialRef.current = true;
              updateSettings({ spatialAudioEnabled: true });
              const pat =
                SPATIAL_PATTERNS[settingsRef.current.spatialPattern || 'orbit']?.name || '8D Orbit';
              showToast(`${label || 'Earbuds'} — Spatial ${pat} ON (L ↔ R)!`, 'success');
            }
            if (settingsRef.current.earbudsAutoResume && pausedByDisconnectRef.current) {
              pausedByDisconnectRef.current = false;
              audioRef.current?.play().catch(() => {});
              showToast(`Resumed playback on ${label || 'earbuds'}.`, 'info');
            }
          } else {
            showToast('Earbuds disconnected.', 'info');
            if (autoEnabledSpatialRef.current) {
              autoEnabledSpatialRef.current = false;
              updateSettings({ spatialAudioEnabled: false });
              showToast('Spatial audio paused (normal stereo restored).', 'info');
            }
            if (settingsRef.current.earbudsAutoPause && audioRef.current && !audioRef.current.paused) {
              audioRef.current.pause();
              pausedByDisconnectRef.current = true;
              showToast('Auto-paused playback to protect privacy.', 'info');
            }
          }
        }
        prevEarbudsRef.current = connected;
        prevEarbudsNameRef.current = label;
        return { connected, name: label };
      } catch (err) {
        console.warn('Could not enumerate audio devices:', err.message);
        return { connected: false, name: '' };
      }
    },
    [showToast, updateSettings]
  );

  // Unlock real OS device labels (one-time browser audio permission, mic immediately released)
  const unlockAudioDeviceLabels = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      showToast('Audio device label permission is not supported in this browser.', 'info');
      return null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Immediately release the microphone — we only needed permission to read output names
      stream.getTracks().forEach((t) => t.stop());
      setAudioLabelsHidden(false);
      const res = await refreshAudioDevices({ announce: true, forceAnnounce: true });
      if (!res.connected) {
        showToast('Device names unlocked! No Bluetooth earbuds detected yet.', 'info');
      }
      return res;
    } catch (err) {
      showToast('Permission needed to read your Bluetooth earbud name.', 'error');
      return null;
    }
  }, [refreshAudioDevices, showToast]);

  // Optional Web Bluetooth picker to directly read the exact paired earbud name
  const scanBluetoothDevice = useCallback(async () => {
    if (!navigator.bluetooth?.requestDevice) {
      showToast('Web Bluetooth not supported here — use "Detect Earbud Name".', 'info');
      return;
    }
    try {
      const device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: ['battery_service'],
      });
      if (device?.name) {
        const clean = cleanAudioDeviceName(device.name);
        setEarbudsDetected(true);
        setEarbudsDeviceName(clean);
        prevEarbudsRef.current = true;
        prevEarbudsNameRef.current = clean;
        showToast(`Bluetooth earbuds detected: ${clean}`, 'success');
        if (
          settingsRef.current.spatialAutoOnEarbuds &&
          !settingsRef.current.spatialAudioEnabled
        ) {
          autoEnabledSpatialRef.current = true;
          updateSettings({ spatialAudioEnabled: true });
          showToast(`${clean} — 8D Spatial Audio ON (L ↔ R)!`, 'success');
        }
      }
    } catch (err) {
      if (err?.name !== 'NotFoundError') {
        showToast(`Bluetooth scan cancelled or failed: ${err.message}`, 'info');
      }
    }
  }, [showToast, updateSettings]);

  useEffect(() => {
    setSinkSupported(
      typeof HTMLMediaElement !== 'undefined' &&
        typeof HTMLMediaElement.prototype.setSinkId === 'function'
    );
    setBluetoothSupported(typeof navigator !== 'undefined' && Boolean(navigator.bluetooth?.requestDevice));
    refreshAudioDevices({ announce: false });
    const onChange = () => refreshAudioDevices({ announce: true });
    const onFocus = () => refreshAudioDevices({ announce: true });
    navigator.mediaDevices?.addEventListener?.('devicechange', onChange);
    window.addEventListener('focus', onFocus);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', onChange);
      window.removeEventListener('focus', onFocus);
    };
  }, [refreshAudioDevices]);

  const selectAudioOutput = useCallback(
    async (deviceId) => {
      const audio = audioRef.current;
      if (!audio || typeof audio.setSinkId !== 'function') {
        showToast('Output switching is supported on Chrome/Edge desktop.', 'info');
        return;
      }
      try {
        await audio.setSinkId(deviceId);
        setSelectedSinkId(deviceId);
        const found = audioDevices.find((d) => d.deviceId === deviceId);
        showToast(`Output: ${found?.label || 'Default Speakers'}`, 'success');
      } catch (err) {
        showToast(`Could not switch output: ${err.message}`, 'error');
      }
    },
    [audioDevices, showToast]
  );

  const setEarbudsAudioMode = useCallback(
    (modeKey) => {
      const mode = EARBUDS_MODES[modeKey];
      if (!mode) return;
      const ctx = audioCtxRef.current;
      const filters = eqFiltersRef.current;
      if (ctx && filters.low && filters.mid && filters.high) {
        filters.low.gain.setValueAtTime(mode.eq.low, ctx.currentTime);
        filters.mid.gain.setValueAtTime(mode.eq.mid, ctx.currentTime);
        filters.high.gain.setValueAtTime(mode.eq.high, ctx.currentTime);
      }
      const extra =
        modeKey === 'spatial'
          ? { spatialAudioEnabled: true, dolbySurroundEnabled: true }
          : modeKey === 'standard'
            ? { spatialAudioEnabled: false, dolbySurroundEnabled: false }
            : {};
      updateSettings({
        earbudsAudioMode: modeKey,
        activeEqPreset: 'custom',
        customEqValues: mode.eq,
        ...extra,
      });
      if (extra.spatialAudioEnabled) {
        autoEnabledSpatialRef.current = false;
        if (audioRef.current?.src) {
          setupAudioContext();
          audioCtxRef.current?.resume().catch(() => {});
        }
      }
      showToast(
        modeKey === 'spatial'
          ? 'Earbuds mode: Spatial + Dolby Surround (L ↔ R)'
          : `Earbuds mode: ${mode.name}`,
        'success'
      );
    },
    [setupAudioContext, showToast, updateSettings]
  );

  const toggleEarbudsForceMode = useCallback(() => {
    setEarbudsForceMode((prev) => {
      const next = !prev;
      showToast(
        next ? 'Earbuds Mode turned ON manually.' : 'Earbuds Mode turned OFF.',
        next ? 'success' : 'info'
      );
      if (next) {
        if (settingsRef.current.earbudsSafeVolume && volumeRef.current > 0.7) {
          if (audioRef.current) audioRef.current.volume = 0.7;
          setVolumeState(0.7);
        }
        if (
          settingsRef.current.spatialAutoOnEarbuds &&
          !settingsRef.current.spatialAudioEnabled
        ) {
          autoEnabledSpatialRef.current = true;
          if (audioRef.current?.src) {
            setupAudioContext();
            audioCtxRef.current?.resume().catch(() => {});
          }
          updateSettings({ spatialAudioEnabled: true });
          showToast('Spatial Audio moving Left ↔ Right earbuds!', 'success');
        }
      } else if (autoEnabledSpatialRef.current) {
        autoEnabledSpatialRef.current = false;
        updateSettings({ spatialAudioEnabled: false });
      }
      return next;
    });
  }, [setupAudioContext, showToast, updateSettings]);

  // --- Hardware Earbud Tap Controls & Lock Screen (Media Session API) ---
  useEffect(() => {
    if (!('mediaSession' in navigator)) return undefined;
    const track = currentIndex > -1 ? queue[currentIndex] : null;
    if (track) {
      const artworkUrl = currentTrackMetadata.picture || track.thumbnail || '';
      const absArt = artworkUrl
        ? artworkUrl.startsWith('http') || artworkUrl.startsWith('data:')
          ? artworkUrl
          : `${window.location.origin}${artworkUrl}`
        : '';
      try {
        navigator.mediaSession.metadata = new window.MediaMetadata({
          title: currentTrackMetadata.title || track.name.replace(/\.[^/.]+$/, ''),
          artist: currentTrackMetadata.artist || track.artist || 'Unknown Artist',
          album: track.album || 'Aura Music Player',
          artwork: absArt ? [{ src: absArt, sizes: '512x512', type: 'image/jpeg' }] : [],
        });
      } catch {
        // ignore unsupported browser shapes
      }
    }
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';

    const handlers = [
      ['play', () => audioRef.current?.play().catch(() => {})],
      ['pause', () => audioRef.current?.pause()],
      ['previoustrack', () => playPrev()],
      ['nexttrack', () => playNext(false)],
      ['seekbackward', (d) => seek((audioRef.current?.currentTime || 0) - (d.seekOffset || 10))],
      ['seekforward', (d) => seek((audioRef.current?.currentTime || 0) + (d.seekOffset || 10))],
      ['seekto', (d) => { if (typeof d.seekTime === 'number') seek(d.seekTime); }],
      ['stop', () => { if (audioRef.current) { audioRef.current.pause(); seek(0); } }],
    ];
    for (const [action, fn] of handlers) {
      try {
        navigator.mediaSession.setActionHandler(action, fn);
      } catch {
        // action unsupported on this browser
      }
    }
    return () => {
      for (const [action] of handlers) {
        try {
          navigator.mediaSession.setActionHandler(action, null);
        } catch {
          // ignore
        }
      }
    };
  }, [currentIndex, queue, currentTrackMetadata, isPlaying, playPrev, playNext, seek]);

  useEffect(() => {
    if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
    if (duration > 0 && currentTime >= 0 && currentTime <= duration) {
      try {
        navigator.mediaSession.setPositionState({
          duration,
          playbackRate: settings.playbackRate || 1,
          position: currentTime,
        });
      } catch {
        // ignore
      }
    }
  }, [currentTime, duration, settings.playbackRate]);

  const [partyInviteCode, setPartyInviteCode] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      const code = new URLSearchParams(window.location.search).get('party') || '';
      return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
    } catch {
      return '';
    }
  });

  useEffect(() => {
    if (authUser && partyInviteCode) {
      setCurrentView('party');
    }
  }, [authUser, partyInviteCode]);

  const isAdmin = authUser?.role === 'admin';
  const canUseMcp = Boolean(isAdmin || authUser?.permissions?.canUseMcp);
  const canAccessView = useCallback(
    (viewKey) => {
      if (!authUser) return false;
      if (isAdmin) return true;
      if (viewKey === 'admin') return false;
      if (viewKey === 'mcp') return canUseMcp;
      if (viewKey === 'player' || viewKey === 'party') return true;
      if (viewKey === 'ai-assistant' && authUser.permissions?.canUseAi === false) return false;
      if (viewKey === 'Video' && authUser.permissions?.canUseVideo === false) return false;
      if (viewKey === 'jamendo' && authUser.permissions?.canUseDiscover === false) return false;
      if (Array.isArray(authUser.allowedViews) && authUser.allowedViews.length > 0) {
        return authUser.allowedViews.includes(viewKey);
      }
      return true;
    },
    [authUser, isAdmin, canUseMcp]
  );

  // --- Live MCP SSE Bridge (ONLY for Admin / MCP-authorized users!) ---
  useEffect(() => {
    const token = getAuthToken();
    if (!dbConnected || !authUser || !canUseMcp || !token || typeof EventSource === 'undefined') {
      setMcpConnected(false);
      return undefined;
    }
    let source;
    try {
      source = new EventSource(apiUrl(`/api/mcp/events?token=${encodeURIComponent(token)}`));
    } catch {
      return undefined;
    }

    source.addEventListener('connected', () => setMcpConnected(true));
    source.addEventListener('audit', (evt) => {
      try {
        const entry = JSON.parse(evt.data);
        setMcpAuditLog((prev) => [entry, ...prev].slice(0, 40));
      } catch {
        // ignore
      }
    });

    source.addEventListener('command', async (evt) => {
      try {
        const cmd = JSON.parse(evt.data);
        const { action, payload = {} } = cmd;
        if (action === 'sync_state') {
          const data = await auraApi.getState();
          setLibrary(data.library || []);
          setPlaylists(data.playlists || {});
          setRecents(data.recents || []);
          setYtHistory(data.ytHistory || []);
        } else if (action === 'apply_settings') {
          setSettings((prev) => ({ ...prev, ...payload }));
          showToast('MCP updated app settings.', 'info');
        } else if (action === 'play_track') {
          const list = libraryRef.current;
          const idx = list.findIndex((t) => t.id === payload.trackId);
          if (idx > -1) {
            playFromList(list, idx);
            showToast(`MCP playing: ${payload.name || list[idx].name}`, 'success');
          }
        } else if (action === 'pause') {
          audioRef.current?.pause();
        } else if (action === 'resume') {
          audioRef.current?.play().catch(() => {});
        } else if (action === 'next') {
          playNext(false);
        } else if (action === 'prev') {
          playPrev();
        } else if (action === 'set_volume' && typeof payload.volume === 'number') {
          setVolume(payload.volume);
        } else if (action === 'add_to_queue') {
          const track = libraryRef.current.find((t) => t.id === payload.trackId);
          if (track) addToQueue(track);
        } else if (action === 'set_sleep_timer') {
          setSleepTimerMode(payload.mode ?? null);
          showToast(`MCP sleep timer: ${payload.mode ?? 'Off'}`, 'info');
        } else if (action === 'navigate' && payload.view) {
          setCurrentView(payload.view);
        }
      } catch (err) {
        console.warn('MCP command failed:', err.message);
      }
    });

    source.onerror = () => setMcpConnected(false);
    return () => {
      source.close();
      setMcpConnected(false);
    };
  }, [dbConnected, authUser, canUseMcp, addToQueue, playFromList, playNext, playPrev, setVolume, showToast]);

  const value = {
    loading,
    dbConnected,
    library,
    playlists,
    recents,
    ytHistory,
    chatHistory,
    setChatHistory,
    userName,
    userEmail,
    userProfilePic,
    saveProfile,
    currentView,
    setCurrentView,
    currentTracklistSource,
    setCurrentTracklistSource,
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
    settings,
    updateSettings,
    showClock,
    setShowClock,
    appStartTime: appStartTimeRef.current,
    audioRef,
    analyserRef,
    homeSearchFocusRef,
    playFromList,
    playTrackByName,
    addToQueue,
    playNextInQueue,
    removeFromQueue,
    moveQueueItem,
    clearQueue,
    jumpToQueueIndex,
    queueDrawerOpen,
    setQueueDrawerOpen,
    sleepTimerMode,
    setSleepTimerMode,
    sleepSecondsLeft,
    togglePlayPause,
    playNext,
    playPrev,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    toggleRepeat,
    setEqPreset,
    setEqBand,
    uploadLocalFiles,
    uploadTrackToCloud,
    addRemoteTrack,
    updateTrackMetadata,
    deleteTrack,
    toggleLike,
    createPlaylist,
    editPlaylist,
    removeTrackFromPlaylist,
    deletePlaylist,
    addTrackToPlaylist,
    createAiPlaylist,
    openAiLyrics,
    openAiInsights,
    openAiRecommendations,
    ytPlayerRef,
    currentYtInfo,
    setCurrentYtInfo,
    isYtAudioOnly,
    toggleYtAudioOnly,
    pendingYtVideoId,
    setPendingYtVideoId,
    recordYtHistory,
    clearYtHistory,
    googleApiReady,
    googleDriveSignedIn,
    googleUser,
    connectGoogleDrive,
    disconnectGoogleDrive,
    syncGoogleDrive,
    downloadTrack,
    toasts,
    showToast,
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
    mcpConnected,
    mcpAuditLog,
    setMcpAuditLog,
    authUser,
    authReady,
    isAdmin,
    canUseMcp,
    canAccessView,
    partyInviteCode,
    setPartyInviteCode,
    login,
    register,
    logout,
    refreshAuthUser,
    audioDevices,
    selectedSinkId,
    selectAudioOutput,
    sinkSupported,
    refreshAudioDevices,
    earbudsDetected,
    earbudsForceMode,
    isEarbudsActive,
    earbudsDeviceName,
    earbudsPanelOpen,
    setEarbudsPanelOpen,
    audioLabelsHidden,
    unlockAudioDeviceLabels,
    scanBluetoothDevice,
    bluetoothSupported,
    setEarbudsAudioMode,
    toggleEarbudsForceMode,
    toggleSpatialAudio,
    setSpatialPattern,
    toggleDolbySurround,
    toggleMonoAudio,
    runSpatialTest,
    spatialTestActive,
    subscribeSpatialPosition,
    isMobileUI,
    viewportIsMobile,
    setUiMode: (mode) => updateSettings({ uiMode: mode }),
    language: settings.language || 'en',
    setLanguage: (lang) => {
      updateSettings({ language: lang });
      showToast(`Language changed: ${lang.toUpperCase()}`, 'success');
    },
    t: (key) => {
      const lang = settings.language || 'en';
      return TRANSLATIONS[lang]?.[key] || TRANSLATIONS.en[key] || key;
    },
  };

  return (
    <AuraContext.Provider value={value}>
      {children}
      <audio ref={audioRef} id="audio-player" crossOrigin="anonymous" />
    </AuraContext.Provider>
  );
}

export function useAura() {
  const ctx = useContext(AuraContext);
  if (!ctx) throw new Error('useAura must be used within AuraProvider');
  return ctx;
}
