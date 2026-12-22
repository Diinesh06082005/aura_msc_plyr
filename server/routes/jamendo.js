const express = require('express');

const router = express.Router();

router.get('/search', async (req, res, next) => {
  try {
    const query = (req.query.q || '').trim();
    if (!query) return res.status(400).json({ error: 'Search query is required.' });

    const clientId = process.env.JAMENDO_CLIENT_ID;
    if (!clientId) {
      return res.status(500).json({ error: 'JAMENDO_CLIENT_ID is not configured on the server.' });
    }

    const url = `https://api.jamendo.com/v3.0/tracks/?client_id=${encodeURIComponent(
      clientId
    )}&format=json&search=${encodeURIComponent(query)}&limit=50&imagesize=200`;
    const response = await fetch(url);
    if (!response.ok) {
      return res.status(response.status).json({ error: `Jamendo API error: ${response.statusText}` });
    }
    const data = await response.json();
    res.json({ results: data.results || [], status: data.headers?.status || 'success' });
  } catch (err) {
    next(err);
  }
});

router.get('/featured', async (req, res, next) => {
  try {
    const tag = (req.query.tag || '').trim().toLowerCase();
    const clientId = process.env.JAMENDO_CLIENT_ID;
    if (!clientId) {
      return res.status(500).json({ error: 'JAMENDO_CLIENT_ID is not configured on the server.' });
    }

    const params = new URLSearchParams({
      client_id: clientId,
      format: 'json',
      limit: '24',
      imagesize: '200',
      order: tag && tag !== 'trending' ? 'popularity_total' : 'popularity_week',
    });
    if (tag && tag !== 'trending') {
      params.set('tags', tag);
    }

    const response = await fetch(`https://api.jamendo.com/v3.0/tracks/?${params.toString()}`);
    if (!response.ok) {
      return res.status(response.status).json({ error: `Jamendo API error: ${response.statusText}` });
    }
    const data = await response.json();
    res.json({ results: data.results || [], status: data.headers?.status || 'success' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
