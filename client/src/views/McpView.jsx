import React, { useCallback, useEffect, useState } from 'react';
import { auraApi } from '../api/auraApi';
import { useAura } from '../context/AuraContext';

export default function McpView() {
  const { mcpConnected, mcpAuditLog, setMcpAuditLog, dbConnected, showToast } = useAura();
  const [info, setInfo] = useState(null);
  const [tab, setTab] = useState('tools'); // 'tools' | 'resources' | 'connect' | 'audit'
  const [selectedTool, setSelectedTool] = useState(null);
  const [toolCategory, setToolCategory] = useState('All');
  const [argsText, setArgsText] = useState('{}');
  const [rpcResult, setRpcResult] = useState(null);
  const [running, setRunning] = useState(false);

  const [selectedRes, setSelectedRes] = useState(null);
  const [resOutput, setResOutput] = useState('');

  const loadInfo = useCallback(async () => {
    if (!dbConnected) return;
    try {
      const data = await auraApi.getMcpInfo();
      setInfo(data);
      if (data.auditLog) setMcpAuditLog(data.auditLog);
      if (!selectedTool && data.tools?.length) {
        setSelectedTool(data.tools[0]);
      }
    } catch (err) {
      showToast(`MCP info error: ${err.message}`, 'error');
    }
  }, [dbConnected, selectedTool, setMcpAuditLog, showToast]);

  useEffect(() => {
    loadInfo();
  }, [loadInfo]);

  const handleSelectTool = (tool) => {
    setSelectedTool(tool);
    setRpcResult(null);
    const props = tool.inputSchema?.properties || {};
    const sample = {};
    for (const [k, def] of Object.entries(props)) {
      if (def.default !== undefined) sample[k] = def.default;
      else if (def.enum?.length) sample[k] = def.enum[0];
      else if (def.type === 'number') sample[k] = k === 'volume' ? 0.6 : 10;
      else if (def.type === 'boolean') sample[k] = true;
      else if (def.type === 'string') sample[k] = '';
    }
    setArgsText(JSON.stringify(sample, null, 2));
  };

  const runTool = async (nameOverride, argsOverride) => {
    const toolName = nameOverride || selectedTool?.name;
    if (!toolName) return;
    let parsedArgs = {};
    if (argsOverride !== undefined) {
      parsedArgs = argsOverride;
    } else {
      try {
        parsedArgs = argsText.trim() ? JSON.parse(argsText) : {};
      } catch (err) {
        showToast(`Invalid JSON arguments: ${err.message}`, 'error');
        return;
      }
    }
    setRunning(true);
    try {
      const res = await auraApi.callMcpRpc({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'tools/call',
        params: { name: toolName, arguments: parsedArgs },
      });
      setRpcResult(res);
      showToast(`Executed MCP tool: ${toolName}`, res.result?.isError ? 'error' : 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setRunning(false);
    }
  };

  const readResource = async (uri) => {
    setSelectedRes(uri);
    setResOutput('Loading...');
    try {
      const res = await auraApi.callMcpRpc({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'resources/read',
        params: { uri },
      });
      const text = res.result?.contents?.[0]?.text || JSON.stringify(res, null, 2);
      setResOutput(text);
    } catch (err) {
      setResOutput(`Error: ${err.message}`);
    }
  };

  const copyText = (text, label) => {
    navigator.clipboard?.writeText(text).then(
      () => showToast(`Copied ${label}!`, 'success'),
      () => showToast('Copy failed — select and copy manually.', 'error')
    );
  };

  const stdioConfig = JSON.stringify(
    {
      mcpServers: {
        'aura-music': {
          command: 'node',
          args: ['c:/Users/dines/Desktop/music/server/mcp/stdio.js'],
        },
      },
    },
    null,
    2
  );

  const apiOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5000';
  const httpSnippet = `curl -X POST ${apiOrigin}/api/mcp \\
  -H "Authorization: Bearer <YOUR_ADMIN_JWT>" \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_listening_stats","arguments":{}}}'`;

  return (
    <div className="mcp-view">
      <header className="dashboard-header">
        <div>
          <h2>MCP Control Center</h2>
          <p className="mcp-subtitle">
            Model Context Protocol server · JSON-RPC 2.0 · Protocol {info?.protocolVersion || '2024-11-05'}
          </p>
        </div>
        <div className="mcp-status-row">
          <span className={`db-status-badge ${mcpConnected ? 'connected' : 'disconnected'}`}>
            <i className={`fas ${mcpConnected ? 'fa-plug-circle-check' : 'fa-plug-circle-xmark'}`} />
            {mcpConnected ? 'Live SSE Connected' : 'SSE Offline'}
          </span>
          <button className="action-button secondary" onClick={loadInfo}>
            <i className="fas fa-rotate" /> Refresh
          </button>
        </div>
      </header>

      <div className="stats-kpi-grid mcp-kpis">
        <div className="stats-kpi-card">
          <i className="fas fa-wrench" />
          <div className="kpi-value">{info?.toolCount ?? 0}</div>
          <div className="kpi-label">MCP Tools</div>
        </div>
        <div className="stats-kpi-card">
          <i className="fas fa-database" />
          <div className="kpi-value">{info?.resourceCount ?? 0}</div>
          <div className="kpi-label">Resources</div>
        </div>
        <div className="stats-kpi-card">
          <i className="fas fa-wand-magic-sparkles" />
          <div className="kpi-value">{info?.promptCount ?? 0}</div>
          <div className="kpi-label">Prompts</div>
        </div>
        <div className="stats-kpi-card">
          <i className="fas fa-tower-broadcast" />
          <div className="kpi-value">{info?.sseClients ?? (mcpConnected ? 1 : 0)}</div>
          <div className="kpi-label">Live Clients</div>
        </div>
      </div>

      <div className="yt-tabs mcp-tabs">
        {[
          ['tools', 'fa-wrench', 'Tools & Tester'],
          ['resources', 'fa-database', 'Resources'],
          ['connect', 'fa-plug', 'Connect Clients'],
          ['audit', 'fa-list-check', `Audit Log (${mcpAuditLog.length})`],
        ].map(([key, icon, label]) => (
          <button
            key={key}
            className={`yt-tab-btn${tab === key ? ' active' : ''}`}
            onClick={() => setTab(key)}
          >
            <i className={`fas ${icon}`} /> {label}
          </button>
        ))}
      </div>

      {tab === 'tools' && (
        <div className="mcp-tools-section">
          <div className="mcp-cat-bar">
            {['All', 'Music', 'Playlists', 'Playback', 'Code', 'Settings'].map((cat) => (
              <button
                key={cat}
                className={`filter-chip${toolCategory === cat ? ' active' : ''}`}
                onClick={() => setToolCategory(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
          <div className="mcp-tools-layout">
            <div className="mcp-tool-list">
              {(info?.tools || [])
                .filter((t) => toolCategory === 'All' || t.category === toolCategory)
                .map((t) => (
                  <button
                    key={t.name}
                    className={`mcp-tool-item${selectedTool?.name === t.name ? ' active' : ''}`}
                    onClick={() => handleSelectTool(t)}
                  >
                    <div className="mcp-tool-item-top">
                      <strong>{t.name}</strong>
                      <small className="mcp-cat-tag">{t.category || 'Tool'}</small>
                    </div>
                    <span>{t.description}</span>
                  </button>
                ))}
            </div>

          <div className="mcp-tool-runner">
            {selectedTool ? (
              <>
                <div className="mcp-runner-head">
                  <div>
                    <h3>{selectedTool.name}</h3>
                    <p>{selectedTool.description}</p>
                  </div>
                  <button
                    className="action-button"
                    disabled={running}
                    onClick={() => runTool()}
                  >
                    <i className="fas fa-play" /> {running ? 'Running...' : 'Execute Tool'}
                  </button>
                </div>

                <label className="eb-label">Arguments (JSON)</label>
                <textarea
                  className="mcp-json-input"
                  value={argsText}
                  onChange={(e) => setArgsText(e.target.value)}
                  rows={6}
                  spellCheck={false}
                />

                <div className="mcp-quick-actions">
                  <button className="filter-chip" onClick={() => runTool('get_listening_stats', {})}>
                    Stats
                  </button>
                  <button className="filter-chip" onClick={() => runTool('list_playlists', {})}>
                    Playlists
                  </button>
                  <button className="filter-chip" onClick={() => runTool('list_project_files', { subdir: 'client/src', limit: 40 })}>
                    List Files
                  </button>
                  <button className="filter-chip" onClick={() => runTool('get_code_change_history', {})}>
                    Code History
                  </button>
                  <button className="filter-chip" onClick={() => runTool('run_project_check', { task: 'git-status' })}>
                    Git Status
                  </button>
                  <button className="filter-chip" onClick={() => runTool('next_track', {})}>
                    Next Track
                  </button>
                  <button className="filter-chip" onClick={() => runTool('pause_playback', {})}>
                    Pause
                  </button>
                </div>

                {rpcResult && (
                  <div className="mcp-output-box">
                    <div className="mcp-output-head">
                      <span>JSON-RPC 2.0 Response</span>
                      <button
                        className="qd-text-btn"
                        onClick={() => copyText(JSON.stringify(rpcResult, null, 2), 'response')}
                      >
                        Copy
                      </button>
                    </div>
                    <pre>{JSON.stringify(rpcResult, null, 2)}</pre>
                  </div>
                )}
              </>
            ) : (
              <p className="qd-empty">Select a tool to inspect and execute.</p>
            )}
          </div>
          </div>
        </div>
      )}

      {tab === 'resources' && (
        <div className="mcp-tools-layout">
          <div className="mcp-tool-list">
            {(info?.resources || []).map((r) => (
              <button
                key={r.uri}
                className={`mcp-tool-item${selectedRes === r.uri ? ' active' : ''}`}
                onClick={() => readResource(r.uri)}
              >
                <strong>{r.uri}</strong>
                <span>{r.description}</span>
              </button>
            ))}
          </div>
          <div className="mcp-tool-runner">
            <div className="mcp-output-box" style={{ flex: 1 }}>
              <div className="mcp-output-head">
                <span>{selectedRes || 'Select a resource to read'}</span>
                {resOutput && (
                  <button className="qd-text-btn" onClick={() => copyText(resOutput, 'resource JSON')}>
                    Copy
                  </button>
                )}
              </div>
              <pre>{resOutput || 'Click any aura:// URI on the left to inspect live MongoDB data.'}</pre>
            </div>
          </div>
        </div>
      )}

      {tab === 'connect' && (
        <div className="mcp-connect-grid">
          <div className="stats-panel">
            <div className="mcp-output-head">
              <h3>Stdio Transport (Antigravity / Cursor / Claude Desktop)</h3>
              <button className="qd-text-btn" onClick={() => copyText(stdioConfig, 'MCP config')}>
                Copy JSON
              </button>
            </div>
            <p className="mcp-doc-text">
              Add this entry to your MCP client config so AI assistants can directly manage playlists,
              query your library, and inspect stats via stdin/stdout:
            </p>
            <pre className="mcp-code-block">{stdioConfig}</pre>
            <p className="mcp-doc-text" style={{ marginTop: '0.75rem' }}>
              Or run manually: <code>npm run mcp:stdio</code>
            </p>
          </div>

          <div className="stats-panel">
            <div className="mcp-output-head">
              <h3>HTTP JSON-RPC 2.0 + Live SSE Bridge</h3>
              <button className="qd-text-btn" onClick={() => copyText(httpSnippet, 'curl snippet')}>
                Copy
              </button>
            </div>
            <p className="mcp-doc-text">
              POST standard JSON-RPC requests to <code>http://localhost:5000/api/mcp</code>. Playback
              and settings tools push live events to this browser via{' '}
              <code>GET /api/mcp/events</code> (SSE).
            </p>
            <pre className="mcp-code-block">{httpSnippet}</pre>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="stats-panel">
          <div className="mcp-output-head" style={{ marginBottom: '0.75rem' }}>
            <h3>Recent MCP Tool Invocations</h3>
            {mcpAuditLog.length > 0 && (
              <button
                className="qd-text-btn"
                onClick={async () => {
                  await auraApi.clearMcpAudit().catch(() => {});
                  setMcpAuditLog([]);
                }}
              >
                Clear Log
              </button>
            )}
          </div>
          {mcpAuditLog.length === 0 ? (
            <p className="stats-empty">No MCP calls recorded yet. Run a tool in the Tester tab!</p>
          ) : (
            <ul className="mcp-audit-list">
              {mcpAuditLog.map((entry) => (
                <li key={entry.id} className={`mcp-audit-row ${entry.status}`}>
                  <span className={`mcp-src-badge ${entry.source}`}>{entry.source.toUpperCase()}</span>
                  <strong>{entry.tool}</strong>
                  <span className="mcp-audit-args">{JSON.stringify(entry.args || {})}</span>
                  <span className="mcp-audit-ms">{entry.durationMs}ms</span>
                  <span className={`mcp-audit-status ${entry.status}`}>{entry.status}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
