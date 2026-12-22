const crypto = require('crypto');
const express = require('express');
const { handleJsonRpc, getMetadata } = require('../mcp/mcpServer');
const eventBus = require('../mcp/eventBus');

const router = express.Router();

// Server metadata, tool catalog, SSE status
router.get('/info', (req, res) => {
  res.json({
    ...getMetadata(),
    endpoint: '/mcp',
    legacyEndpoint: '/api/mcp',
    eventsEndpoint: '/api/mcp/events',
    stdioCommand: 'node server/mcp/stdio.js',
    auditLog: eventBus.getAuditLog().slice(0, 20),
  });
});

// Audit log endpoints
router.get('/audit', (req, res) => {
  res.json({ auditLog: eventBus.getAuditLog() });
});

router.delete('/audit', (req, res) => {
  eventBus.clearAuditLog();
  res.json({ cleared: true });
});

// Live SSE command bridge for React player
router.get('/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(`event: connected\ndata: ${JSON.stringify({ status: 'ok', time: new Date().toISOString() })}\n\n`);

  const unregister = eventBus.registerClient(res);
  const heartbeat = setInterval(() => {
    try {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    } catch {
      clearInterval(heartbeat);
      unregister();
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unregister();
  });
});

// Streamable HTTP: no standalone GET SSE stream on root endpoint
router.get('/', (req, res) => {
  res.setHeader('Allow', 'POST, OPTIONS, DELETE');
  return res.status(405).json({
    jsonrpc: '2.0',
    id: null,
    error: { code: -32000, message: 'Method Not Allowed. Use POST for MCP Streamable HTTP.' },
  });
});

// Streamable HTTP: session termination
router.delete('/', (req, res) => {
  return res.status(204).end();
});

// Standard MCP Streamable HTTP JSON-RPC 2.0 endpoint
router.post('/', async (req, res) => {
  const source = req.headers['x-aura-mcp-source'] === 'ui' ? 'ui' : 'http';
  const sessionId = req.headers['mcp-session-id'] || crypto.randomUUID();

  if (Array.isArray(req.body)) {
    const responses = [];
    for (const item of req.body) {
      const r = await handleJsonRpc(item, { source });
      if (r) responses.push(r);
    }
    if (responses.length === 0) return res.status(202).end();
    res.setHeader('Mcp-Session-Id', String(sessionId));
    return res.json(responses);
  }

  if (req.body?.method === 'initialize') {
    res.setHeader('Mcp-Session-Id', String(sessionId));
  } else if (req.headers['mcp-session-id']) {
    res.setHeader('Mcp-Session-Id', String(req.headers['mcp-session-id']));
  }

  const response = await handleJsonRpc(req.body, { source });
  if (!response) return res.status(202).end();
  return res.json(response);
});

module.exports = router;
