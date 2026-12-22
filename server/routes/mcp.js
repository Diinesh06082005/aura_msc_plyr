const express = require('express');
const { handleJsonRpc, getMetadata } = require('../mcp/mcpServer');
const eventBus = require('../mcp/eventBus');

const router = express.Router();

// Server metadata, tool catalog, SSE status
router.get('/info', (req, res) => {
  res.json({
    ...getMetadata(),
    endpoint: '/api/mcp',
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

// Standard MCP JSON-RPC 2.0 HTTP endpoint
router.post('/', async (req, res) => {
  const source = req.headers['x-aura-mcp-source'] === 'ui' ? 'ui' : 'http';
  if (Array.isArray(req.body)) {
    const responses = [];
    for (const item of req.body) {
      const r = await handleJsonRpc(item, { source });
      if (r) responses.push(r);
    }
    return res.json(responses);
  }
  const response = await handleJsonRpc(req.body, { source });
  if (!response) return res.status(204).end();
  return res.json(response);
});

module.exports = router;
