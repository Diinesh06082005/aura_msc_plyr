const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', 'uploads']);
const BLOCKED_WRITE_SEGMENTS = ['.env', '.git', 'node_modules', 'uploads'];
const MAX_BACKUPS = 30;
const editBackups = [];

function resolveSafePath(relPath) {
  if (!relPath || typeof relPath !== 'string') {
    throw new Error('A relative file path is required.');
  }
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const full = path.resolve(PROJECT_ROOT, normalized);
  if (full !== PROJECT_ROOT && !full.startsWith(PROJECT_ROOT + path.sep)) {
    throw new Error('Access denied: path escapes project workspace.');
  }
  return { full, rel: path.relative(PROJECT_ROOT, full).replace(/\\/g, '/') };
}

function assertNotSecret(rel) {
  const parts = rel.split('/');
  const base = parts[parts.length - 1].toLowerCase();
  if (base === '.env' || (base.startsWith('.env.') && base !== '.env.example')) {
    throw new Error('Access denied: secret .env files cannot be accessed via MCP.');
  }
}

function assertWritable(rel) {
  assertNotSecret(rel);
  const parts = rel.toLowerCase().split('/');
  for (const seg of BLOCKED_WRITE_SEGMENTS) {
    if (parts.includes(seg)) {
      throw new Error(`Access denied: "${rel}" is inside a protected directory/file.`);
    }
  }
}

function pushBackup(rel, action, previousContent, existed) {
  editBackups.unshift({
    id: `bak-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    file: rel,
    action,
    existed,
    previousContent,
  });
  if (editBackups.length > MAX_BACKUPS) editBackups.pop();
}

function listProjectFiles({ subdir = '', extension = '', limit = 150 } = {}) {
  const { full: startDir } = subdir ? resolveSafePath(subdir) : { full: PROJECT_ROOT };
  if (!fs.existsSync(startDir) || !fs.statSync(startDir).isDirectory()) {
    throw new Error(`Directory not found: ${subdir || '.'}`);
  }
  const extFilter = extension ? (extension.startsWith('.') ? extension.toLowerCase() : `.${extension.toLowerCase()}`) : '';
  const max = Math.min(400, Math.max(1, Number(limit) || 150));
  const files = [];

  function walk(dir) {
    if (files.length >= max) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (files.length >= max) break;
      const abs = path.join(dir, entry.name);
      const rel = path.relative(PROJECT_ROOT, abs).replace(/\\/g, '/');
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) walk(abs);
      } else {
        const lower = entry.name.toLowerCase();
        if (lower === '.env' || (lower.startsWith('.env.') && lower !== '.env.example')) continue;
        if (!extFilter || lower.endsWith(extFilter)) {
          const stat = fs.statSync(abs);
          files.push({ path: rel, size: stat.size });
        }
      }
    }
  }

  walk(startDir);
  return { root: PROJECT_ROOT, count: files.length, files };
}

function readProjectFile({ filePath, startLine = 1, endLine }) {
  const { full, rel } = resolveSafePath(filePath);
  assertNotSecret(rel);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
    throw new Error(`File not found: ${rel}`);
  }
  const content = fs.readFileSync(full, 'utf8');
  const lines = content.split(/\r?\n/);
  const s = Math.max(1, Number(startLine) || 1);
  const e = endLine ? Math.min(lines.length, Number(endLine)) : Math.min(lines.length, s + 399);
  const slice = lines.slice(s - 1, e).join('\n');
  return {
    path: rel,
    totalLines: lines.length,
    startLine: s,
    endLine: e,
    content: slice,
  };
}

function searchProjectCode({ query, subdir = '', limit = 40 }) {
  if (!query || !String(query).trim()) throw new Error('Search query is required.');
  const needle = String(query).toLowerCase();
  const { files } = listProjectFiles({ subdir, limit: 350 });
  const textExts = ['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.css', '.html', '.json', '.md'];
  const max = Math.min(100, Math.max(1, Number(limit) || 40));
  const matches = [];

  for (const f of files) {
    if (matches.length >= max) break;
    if (!textExts.some((ext) => f.path.toLowerCase().endsWith(ext))) continue;
    try {
      const full = path.join(PROJECT_ROOT, f.path);
      const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].toLowerCase().includes(needle)) {
          matches.push({ path: f.path, line: i + 1, text: lines[i].trim().slice(0, 180) });
          if (matches.length >= max) break;
        }
      }
    } catch {
      // skip unreadable files
    }
  }
  return { query, count: matches.length, matches };
}

function writeProjectFile({ filePath, content, overwrite = true }) {
  if (typeof content !== 'string') throw new Error('String content is required.');
  const { full, rel } = resolveSafePath(filePath);
  assertWritable(rel);
  const existed = fs.existsSync(full);
  if (existed && !overwrite) {
    throw new Error(`File "${rel}" already exists (pass overwrite: true to replace).`);
  }
  const previousContent = existed ? fs.readFileSync(full, 'utf8') : null;
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
  pushBackup(rel, existed ? 'overwrite' : 'create', previousContent, existed);
  return { path: rel, action: existed ? 'overwritten' : 'created', bytes: Buffer.byteLength(content, 'utf8') };
}

function editProjectFile({ filePath, target, replacement, replaceAll = false }) {
  if (typeof target !== 'string' || target.length === 0) {
    throw new Error('Non-empty target string is required.');
  }
  if (typeof replacement !== 'string') {
    throw new Error('Replacement string is required.');
  }
  const { full, rel } = resolveSafePath(filePath);
  assertWritable(rel);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
    throw new Error(`File not found: ${rel}`);
  }
  const original = fs.readFileSync(full, 'utf8');
  if (!original.includes(target)) {
    throw new Error(`Target text not found in "${rel}".`);
  }
  const updated = replaceAll ? original.split(target).join(replacement) : original.replace(target, replacement);
  const occurrences = replaceAll ? original.split(target).length - 1 : 1;
  fs.writeFileSync(full, updated, 'utf8');
  pushBackup(rel, 'edit', original, true);
  return { path: rel, replacements: occurrences, bytes: Buffer.byteLength(updated, 'utf8') };
}

function deleteProjectFile({ filePath }) {
  const { full, rel } = resolveSafePath(filePath);
  assertWritable(rel);
  const protectedRoots = ['package.json', 'server/server.js', 'client/index.html', 'client/package.json', 'server/package.json'];
  if (protectedRoots.includes(rel.toLowerCase())) {
    throw new Error(`Safety block: "${rel}" is a critical project file and cannot be deleted via MCP.`);
  }
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
    throw new Error(`File not found: ${rel}`);
  }
  const previousContent = fs.readFileSync(full, 'utf8');
  fs.unlinkSync(full);
  pushBackup(rel, 'delete', previousContent, true);
  return { deleted: true, path: rel, undoAvailable: true };
}

function undoLastCodeEdit() {
  const last = editBackups.shift();
  if (!last) {
    throw new Error('No code edit backups available to undo.');
  }
  const { full, rel } = resolveSafePath(last.file);
  if (last.existed) {
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, last.previousContent, 'utf8');
    return { restored: true, file: rel, revertedAction: last.action };
  }
  if (fs.existsSync(full)) fs.unlinkSync(full);
  return { removedCreatedFile: true, file: rel, revertedAction: last.action };
}

function getCodeChangeHistory() {
  return {
    count: editBackups.length,
    changes: editBackups.map(({ id, timestamp, file, action, existed }) => ({
      id,
      timestamp,
      file,
      action,
      existed,
    })),
  };
}

function runProjectCheck({ task = 'build' }) {
  return new Promise((resolve, reject) => {
    const allowed = {
      build: { cmd: process.platform === 'win32' ? 'npm.cmd' : 'npm', args: ['run', 'build'] },
      'git-status': { cmd: 'git', args: ['status', '--short'] },
      'syntax-server': { cmd: 'node', args: ['--check', 'server/server.js'] },
    };
    const spec = allowed[task];
    if (!spec) {
      return reject(new Error(`Unsupported task "${task}". Allowed: build, git-status, syntax-server`));
    }
    execFile(
      spec.cmd,
      spec.args,
      { cwd: PROJECT_ROOT, timeout: 60000, shell: process.platform === 'win32' && task === 'build' },
      (err, stdout, stderr) => {
        resolve({
          task,
          ok: !err,
          exitCode: err?.code ?? 0,
          stdout: (stdout || '').slice(-3000),
          stderr: (stderr || '').slice(-2000),
        });
      }
    );
  });
}

module.exports = {
  listProjectFiles,
  readProjectFile,
  searchProjectCode,
  writeProjectFile,
  editProjectFile,
  deleteProjectFile,
  undoLastCodeEdit,
  getCodeChangeHistory,
  runProjectCheck,
};
