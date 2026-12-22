const express = require('express');

const router = express.Router();

router.get('/search', async (req, res, next) => {
  try {
    const query = (req.query.q || '').trim();
    if (!query) return res.status(400).json({ error: 'Search query is required.' });

    const apiKey = process.env.GOOGLE_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: 'GOOGLE_API_KEY is not configured on the server.' });
    }

    const params = new URLSearchParams({
      part: 'snippet',
      q: query,
      type: 'video',
      maxResults: '15',
      key: apiKey,
    });
    if (req.query.musicOnly === 'true') {
      params.set('videoCategoryId', '10');
    }
    const response = await fetch(`https://youtube.googleapis.com/youtube/v3/search?${params.toString()}`);
    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error: data?.error?.message || 'YouTube search request failed.',
      });
    }

    res.json({ items: data.items || [] });
  } catch (err) {
    next(err);
  }
});

router.get('/config', (req, res) => {
  res.json({
    googleApiKeyConfigured: Boolean(process.env.GOOGLE_API_KEY),
    googleClientId: process.env.GOOGLE_CLIENT_ID || '',
    jamendoConfigured: Boolean(process.env.JAMENDO_CLIENT_ID),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEYS),
  });
});

module.exports = router;
