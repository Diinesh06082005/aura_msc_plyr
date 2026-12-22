const { EventEmitter } = require('events');

const bus = new EventEmitter();
bus.setMaxListeners(50);

const sseClients = new Set();
const auditLog = [];
const MAX_AUDIT = 60;

function registerClient(res) {
  sseClients.add(res);
  return () => sseClients.delete(res);
}

function getClientCount() {
  return sseClients.size;
}

function emitCommand(command) {
  const payload = {
    id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...command,
  };
  const data = `event: command\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(data);
    } catch {
      sseClients.delete(res);
    }
  }
  bus.emit('command', payload);
  return { deliveredTo: sseClients.size, command: payload };
}

function recordAudit(entry) {
  const item = {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  auditLog.unshift(item);
  if (auditLog.length > MAX_AUDIT) auditLog.pop();
  const data = `event: audit\ndata: ${JSON.stringify(item)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(data);
    } catch {
      sseClients.delete(res);
    }
  }
  return item;
}

function getAuditLog() {
  return [...auditLog];
}

function clearAuditLog() {
  auditLog.length = 0;
}

module.exports = {
  bus,
  registerClient,
  getClientCount,
  emitCommand,
  recordAudit,
  getAuditLog,
  clearAuditLog,
};
