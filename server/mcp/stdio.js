/**
 * Aura Music Player - MCP Stdio Server
 * Connect from Antigravity, Claude Desktop, Cursor, or VS Code using:
 *   command: "node"
 *   args: ["c:/Users/dines/Desktop/music/server/mcp/stdio.js"]
 */
const path = require('path');
const readline = require('readline');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const { handleJsonRpc } = require('./mcpServer');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/aura_music';

async function main() {
  try {
    await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    process.stderr.write(`[aura-mcp-stdio] Connected to MongoDB at ${MONGODB_URI}\n`);
  } catch (err) {
    process.stderr.write(`[aura-mcp-stdio] MongoDB error: ${err.message}\n`);
  }

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const msg = JSON.parse(trimmed);
      const response = await handleJsonRpc(msg, { source: 'stdio' });
      if (response) {
        process.stdout.write(`${JSON.stringify(response)}\n`);
      }
    } catch (err) {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: `Parse error: ${err.message}` },
        })}\n`
      );
    }
  });

  rl.on('close', async () => {
    await mongoose.disconnect().catch(() => {});
    process.exit(0);
  });
}

main();
