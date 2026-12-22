# Aura Music Player — MERN Stack Clone

A full MERN stack conversion of the original HTML/CSS/JS **Aura Music Player** (`music-player-devops`), keeping the exact glassmorphic UI, themes, Dynamic Island notifications, Web Audio API radial visualizer, 3-band equalizer, YouTube & Jamendo integrations, Google Drive sync, and Gemini AI features.

Original static source files are preserved in `legacy/`.

## Project Structure

```
.
├── client/                  # React 18 + Vite frontend
│   ├── index.html
│   ├── vite.config.js       # Proxies /api and /uploads to :5000
│   └── src/
│       ├── api/auraApi.js
│       ├── context/AuraContext.jsx
│       ├── components/      # Sidebar, TopBar, ToastContainer, Modals
│       ├── views/           # Home, Player, Video, Jamendo, AI Assistant, Controls, Theme, Account
│       └── styles/          # Original style.css + style-updates.css + react-fixes.css
├── server/                  # Node.js + Express + MongoDB (Mongoose) backend
│   ├── server.js
│   ├── .env.example
│   ├── models/              # AppState, Track, Playlist, ChatMessage
│   ├── routes/              # state, tracks, playlists, history, ai, jamendo, youtube
│   └── uploads/             # Uploaded local audio files (streamed with HTTP Range)
├── legacy/                  # Original HTML/CSS/JS project files
└── package.json             # Root scripts to run both client and server
```

## Setup

1. **Install dependencies** (root, server, and client):
   ```bash
   npm run install:all
   ```

2. **Configure environment variables**:
   Copy `server/.env.example` to `server/.env` and fill in your MongoDB URI and API keys (`GEMINI_API_KEY`, `JAMENDO_CLIENT_ID`, `GOOGLE_API_KEY`, `GOOGLE_CLIENT_ID`).

3. **Start MongoDB**:
   Ensure `mongod` is running locally (default `mongodb://127.0.0.1:27017/aura_music`) or point `MONGODB_URI` to MongoDB Atlas.

4. **Run in development**:
   ```bash
   npm run dev
   ```
   - React frontend: `http://localhost:5173`
   - Express API: `http://localhost:5000`

5. **Build for production**:
   ```bash
   npm run build
   npm start
   ```
   Express serves the built React app from `client/dist/` on `http://localhost:5000`.
