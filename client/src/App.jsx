import React, { lazy, Suspense, useEffect, useState } from 'react';
import { useAura } from './context/AuraContext';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import ToastContainer from './components/ToastContainer';
import Modals from './components/Modals';
import BottomPlayerBar from './components/BottomPlayerBar';
import PartyMiniBar from './components/PartyMiniBar';
import QueueDrawer from './components/QueueDrawer';
import AuthScreen from './views/AuthScreen';
import HomeView from './views/HomeView';

// Lazy-load secondary views & MobileApp so initial load stays ultra-fast
const MobileApp = lazy(() => import('./mobile/MobileApp'));
const PlayerView = lazy(() => import('./views/PlayerView'));
const VideoView = lazy(() => import('./views/VideoView'));
const JamendoView = lazy(() => import('./views/JamendoView'));
const StatsView = lazy(() => import('./views/StatsView'));
const AiAssistantView = lazy(() => import('./views/AiAssistantView'));
const ControlsView = lazy(() => import('./views/ControlsView'));
const ThemeView = lazy(() => import('./views/ThemeView'));
const AccountView = lazy(() => import('./views/AccountView'));
const McpView = lazy(() => import('./views/McpView'));
const AdminView = lazy(() => import('./views/AdminView'));
const PartyView = lazy(() => import('./views/PartyView'));

function ViewFallback() {
  return (
    <div className="skel-view" aria-label="Loading view">
      <div className="skel-box skel-header" />
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="skel-row">
          <div className="skel-box skel-thumb" />
          <div className="skel-lines">
            <div className="skel-box skel-line" />
            <div className="skel-box skel-line short" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function App() {
  const {
    loading,
    currentView,
    setCurrentView,
    settings,
    currentTrackMetadata,
    uploadLocalFiles,
    hasAudioSrc,
    currentIndex,
    isMobileUI,
    authUser,
    authReady,
    isAdmin,
    canUseMcp,
    canAccessView,
  } = useAura();
  const [dragover, setDragover] = useState(false);

  // Redirect back to home if an admin revokes access to the active view
  useEffect(() => {
    if (authUser && !canAccessView(currentView)) {
      setCurrentView('home');
    }
  }, [authUser, currentView, canAccessView, setCurrentView]);

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragover(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragover(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragover(false);
    if (e.dataTransfer?.files?.length) {
      if (currentView !== 'home') setCurrentView('home');
      uploadLocalFiles(e.dataTransfer.files);
    }
  };

  const customBgStyle = settings.customBackground
    ? {
        backgroundImage: `url(${settings.customBackground})`,
        filter: `blur(${settings.backgroundBlur}px)`,
        opacity: 1,
      }
    : { opacity: 0 };

  const screenStyle =
    currentView === 'player' && currentTrackMetadata.picture
      ? { backgroundImage: `url(${currentTrackMetadata.picture})` }
      : { backgroundImage: 'none' };

  const hasBottomBar = hasAudioSrc && currentIndex > -1;

  const renderView = () => {
    switch (currentView) {
      case 'home':
        return <HomeView />;
      case 'Video':
        return <VideoView />;
      case 'jamendo':
        return <JamendoView />;
      case 'stats':
        return <StatsView />;
      case 'ai-assistant':
        return <AiAssistantView />;
      case 'controls':
        return <ControlsView />;
      case 'theme':
        return <ThemeView />;
      case 'account':
        return <AccountView />;
      case 'mcp':
        return canUseMcp ? (
          <McpView />
        ) : (
          <div className="empty-state">
            <i className="fas fa-lock" />
            <p>MCP Hub is restricted to authorized administrators.</p>
          </div>
        );
      case 'admin':
        return isAdmin ? (
          <AdminView />
        ) : (
          <div className="empty-state">
            <i className="fas fa-shield-halved" />
            <p>Administrator access required.</p>
          </div>
        );
      case 'party':
        return <PartyView />;
      case 'player':
        return <PlayerView />;
      default:
        return (
          <div className="empty-state">
            <i className="fas fa-exclamation-triangle" />
            <p>Content not available.</p>
          </div>
        );
    }
  };

  if (!authReady) {
    return (
      <div id="loading-overlay">
        <div className="loading-spinner" />
        <p>Connecting to Aura Studio...</p>
      </div>
    );
  }

  if (!authUser) {
    return (
      <>
        <ToastContainer />
        <AuthScreen />
      </>
    );
  }

  return (
    <>
      <div id="loading-overlay" className={loading ? '' : 'hidden'}>
        <div className="loading-spinner" />
        <p>Loading Your Library...</p>
      </div>

      <div id="custom-bg" style={customBgStyle} />
      <div id="background-gradient" />
      <ToastContainer />

      {isMobileUI ? (
        <Suspense fallback={<ViewFallback />}>
          <MobileApp />
        </Suspense>
      ) : (
        <div className={`app-shell${hasBottomBar ? ' with-bottom-player' : ''}`}>
          <div className="aura-container">
            <Sidebar />
            <div className="main-wrapper">
              <TopBar />
              <main
                className={`aura-screen-container${
                  currentView === 'player' ? ' player-active' : ''
                }${dragover ? ' dragover' : ''}`}
                style={screenStyle}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
              >
                <div id="view-content">
                  <Suspense fallback={<ViewFallback />}>{renderView()}</Suspense>
                </div>
              </main>
            </div>
            <QueueDrawer />
          </div>
          <BottomPlayerBar />
          <PartyMiniBar />
        </div>
      )}

      <Modals />
    </>
  );
}
