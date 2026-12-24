import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/style.css';
import './styles/style-updates.css';
import './styles/react-fixes.css';
import './styles/spotify-features.css';
import './styles/mobile-app.css';
import './styles/video-i18n.css';
import './styles/mcp-view.css';
import './styles/auth-screen.css';
import './styles/admin-view.css';
import './styles/storage-ui.css';
import './styles/party-view.css';
import './styles/skeleton-mode.css';
import { AuraProvider } from './context/AuraContext';
import { PartyProvider } from './context/PartyContext';
import App from './App';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AuraProvider>
      <PartyProvider>
        <App />
      </PartyProvider>
    </AuraProvider>
  </React.StrictMode>
);
