const express = require('express');
const AppState = require('../models/AppState');
const Track = require('../models/Track');
const Playlist = require('../models/Playlist');
const ChatMessage = require('../models/ChatMessage');

const router = express.Router();

function getGeminiKeys() {
  const raw = process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || '';
  return raw
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
}

async function callGemini(prompt, useGoogleSearch = false) {
  const keys = getGeminiKeys();
  if (keys.length === 0) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  const modelCandidates = [
    process.env.GEMINI_MODEL || 'gemini-2.0-flash',
    'gemini-2.5-flash',
    'gemini-1.5-flash-latest',
  ].filter((v, i, a) => a.indexOf(v) === i);
  let lastError = null;

  for (const apiKey of keys) {
    for (const model of modelCandidates) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const payload = { contents: [{ parts: [{ text: prompt }] }] };
      if (useGoogleSearch) {
        payload.tools = [{ google_search: {} }];
      }

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorText = await response.text();
        lastError = new Error(`AI API returned ${response.status}: ${errorText.slice(0, 200)}`);
        if (response.status === 404) continue;
        if (response.status === 400 || response.status === 403) break;
        throw lastError;
      }

      const result = await response.json();
      const text = result.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text) return text;
      throw new Error('AI returned an unexpected response structure.');
    }
  }

  throw lastError || new Error('All configured Gemini API keys failed.');
}

async function ensureAiEnabled() {
  const appState = await AppState.findOne({ key: 'default' });
  if (appState && appState.settings && appState.settings.aiFeaturesEnabled === false) {
    return false;
  }
  return true;
}

router.post('/chat', async (req, res, next) => {
  try {
    if (!(await ensureAiEnabled())) {
      return res.status(403).json({
        error: 'AI features are currently turned off. Click "AI Ready" to enable.',
      });
    }
    const message = (req.body.message || '').trim();
    if (!message) return res.status(400).json({ error: 'Message is required.' });

    const library = await Track.find({}, { name: 1, artist: 1, _id: 0 }).lean();
    const userDoc = await ChatMessage.create({ role: 'user', content: message });

    const prompt = `You are Aura, a helpful and friendly music assistant. A user sent this message: "${message}". The user's current music library is: ${JSON.stringify(
      library.map((t) => ({ title: t.name, artist: t.artist }))
    )}. Provide a concise, helpful response. If they ask to create a playlist, tell them to use the "AI Playlist" button on the home screen.`;

    const reply = await callGemini(prompt);
    const assistantDoc = await ChatMessage.create({ role: 'assistant', content: reply });

    res.json({
      userMessage: { id: userDoc._id.toString(), role: 'user', content: userDoc.content },
      assistantMessage: { id: assistantDoc._id.toString(), role: 'assistant', content: assistantDoc.content },
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/chat', async (req, res, next) => {
  try {
    await ChatMessage.deleteMany({});
    res.json({ cleared: true });
  } catch (err) {
    next(err);
  }
});

router.post('/lyrics', async (req, res, next) => {
  try {
    if (!(await ensureAiEnabled())) {
      return res.status(403).json({
        error: 'AI features are currently turned off. Click "AI Ready" to enable.',
      });
    }
    const { title, artist } = req.body;
    if (!title) return res.status(400).json({ error: 'Song title is required.' });
    const prompt = `Give a brief section-by-section lyrical theme summary and mood breakdown for the song "${title}" by ${artist || 'Unknown Artist'}. If you do not recognize the song, state that clearly.`;
    const content = await callGemini(prompt);
    res.json({ content });
  } catch (err) {
    next(err);
  }
});

router.post('/insights', async (req, res, next) => {
  try {
    if (!(await ensureAiEnabled())) {
      return res.status(403).json({
        error: 'AI features are currently turned off. Click "AI Ready" to enable.',
      });
    }
    const { title, artist } = req.body;
    if (!title) return res.status(400).json({ error: 'Song title is required.' });
    const prompt = `You are a music expert. Provide fascinating insights about the song "${title}" by ${artist || 'Unknown Artist'}. Structure your response using Markdown headings: ### The Story Behind the Song, ### Musical Breakdown, and ### Fun Facts. Keep each section concise (2-3 sentences).`;
    const content = await callGemini(prompt, true);
    res.json({ content });
  } catch (err) {
    next(err);
  }
});

router.post('/dj-transition', async (req, res, next) => {
  try {
    if (!(await ensureAiEnabled())) {
      return res.json({ text: '' });
    }
    const { currentSong, nextSong } = req.body;
    const prompt = `You are Aura DJ, an AI radio host. Write one short, smooth transition line (under 25 words) introducing "${nextSong?.title || 'the next track'}" by ${nextSong?.artist || 'an artist'} after playing "${currentSong?.title || 'the previous track'}" by ${currentSong?.artist || 'an artist'}.`;
    const text = await callGemini(prompt);
    res.json({ text });
  } catch (err) {
    next(err);
  }
});

router.post('/playlist', async (req, res, next) => {
  try {
    if (!(await ensureAiEnabled())) {
      return res.status(403).json({
        error: 'AI features are currently turned off. Click "AI Ready" to enable.',
      });
    }
    const description = (req.body.prompt || '').trim();
    if (!description) return res.status(400).json({ error: 'Please describe the playlist you want.' });

    const creationPrompt = `Create a playlist of 10 songs matching this description: "${description}". Return ONLY a valid JSON array of objects with "title" and "artist" keys.`;
    const responseText = await callGemini(creationPrompt);
    const jsonMatch = responseText.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      return res.status(502).json({ error: 'AI did not return a valid playlist format.' });
    }

    let suggestions;
    try {
      suggestions = JSON.parse(jsonMatch[0]);
    } catch {
      return res.status(502).json({ error: 'AI returned malformed playlist JSON. Please try again.' });
    }
    if (!Array.isArray(suggestions) || suggestions.length === 0) {
      return res.status(502).json({ error: 'AI did not return a valid list of songs.' });
    }
    const library = await Track.find().lean();
    const foundTrackIds = [];
    const notFound = [];

    for (const song of suggestions) {
      const match = library.find(
        (libTrack) =>
          libTrack.name.toLowerCase().includes((song.title || '').toLowerCase()) &&
          (!song.artist || (libTrack.artist && libTrack.artist.toLowerCase().includes(song.artist.toLowerCase())))
      );
      if (match && !foundTrackIds.includes(match.id)) {
        foundTrackIds.push(match.id);
      } else if (!match) {
        notFound.push(`${song.title} by ${song.artist}`);
      }
    }

    if (foundTrackIds.length === 0) {
      return res.status(404).json({
        error: "Couldn't find any of the suggested songs in your current library.",
        suggestions,
      });
    }

    const playlistName = `AI: ${description.substring(0, 20)}...`;
    const exists = await Playlist.findOne({ name: playlistName });
    if (exists) {
      return res.status(409).json({ error: `Playlist "${playlistName}" already exists.` });
    }

    const created = await Playlist.create({
      name: playlistName,
      tracks: foundTrackIds,
      isSystem: false,
    });

    res.status(201).json({
      playlist: { name: created.name, tracks: created.tracks, isSystem: created.isSystem },
      foundCount: foundTrackIds.length,
      notFoundCount: notFound.length,
      suggestions,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/recommend', async (req, res, next) => {
  try {
    if (!(await ensureAiEnabled())) {
      return res.status(403).json({
        error: 'AI features are currently turned off. Click "AI Ready" to enable.',
      });
    }
    const library = await Track.find({}, { name: 1, artist: 1, playCount: 1, _id: 0 })
      .sort({ playCount: -1 })
      .limit(20)
      .lean();
    const prompt = `Based on these tracks the user listens to: ${JSON.stringify(
      library.map((t) => ({ title: t.name, artist: t.artist, plays: t.playCount || 0 }))
    )}, recommend 6 fresh songs/artists with a short 1-sentence reason each. Format with clean Markdown headings (###) and bullets.`;
    const content = await callGemini(prompt);
    res.json({ content });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
