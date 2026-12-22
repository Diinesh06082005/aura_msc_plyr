import React, { useCallback, useEffect, useState } from 'react';
import { auraApi } from '../api/auraApi';
import { useAura } from '../context/AuraContext';

const PERM_LABELS = [
  ['canUseMcp', 'MCP Hub (Admin/Dev)', 'fa-plug'],
  ['canUseAi', 'AI Features', 'fa-wand-magic-sparkles'],
  ['canUseVideo', 'Video Studio', 'fa-film'],
  ['canUseDiscover', 'Discover / Streaming', 'fa-broadcast-tower'],
  ['canUploadMedia', 'Upload Audio/Video', 'fa-upload'],
];

const VIEW_LABELS = [
  ['home', 'Home'],
  ['Video', 'Video'],
  ['jamendo', 'Discover'],
  ['stats', 'Stats'],
  ['ai-assistant', 'AI Chat'],
  ['controls', 'Controls'],
  ['theme', 'Theme'],
  ['account', 'Account'],
];

export default function AdminView() {
  const { authUser, showToast, refreshAuthUser, settings, updateSettings } = useAura();
  const [tab, setTab] = useState('users'); // 'users' | 'resources' | 'create'
  const [overview, setOverview] = useState(null);
  const [resources, setResources] = useState(null);
  const [storageStats, setStorageStats] = useState(null);
  const [migrating, setMigrating] = useState(false);
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState(null);
  const [loading, setLoading] = useState(true);

  // Create user form
  const [newUser, setNewUser] = useState({
    username: '',
    displayName: '',
    email: '',
    password: '',
    role: 'user',
    canUseMcp: false,
    maxTracks: 100,
    maxVideos: 20,
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, us, rs, ss] = await Promise.all([
        auraApi.getAdminOverview(),
        auraApi.getAdminUsers(search),
        auraApi.getAdminResources(),
        auraApi.getStorageStats(),
      ]);
      setOverview(ov);
      setUsers(us.users || []);
      setResources(rs);
      setStorageStats(ss);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [search, showToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const patchUser = async (id, payload, msg = 'Updated user permissions.') => {
    try {
      const { user } = await auraApi.updateAdminUser(id, payload);
      setUsers((prev) => prev.map((u) => (u.id === id ? user : u)));
      if (id === authUser?.id) refreshAuthUser();
      showToast(msg, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleTogglePerm = (u, key) => {
    const next = { ...u.permissions, [key]: !u.permissions?.[key] };
    patchUser(u.id, { permissions: next }, `${u.username}: ${key} = ${next[key]}`);
  };

  const handleToggleView = (u, viewKey) => {
    const cur = new Set(u.allowedViews || VIEW_LABELS.map(([v]) => v));
    if (viewKey === 'home') return; // always keep home enabled
    if (cur.has(viewKey)) cur.delete(viewKey);
    else cur.add(viewKey);
    patchUser(u.id, { allowedViews: Array.from(cur) }, `Updated UI views for ${u.username}`);
  };

  const handleDeleteUser = async (u) => {
    try {
      await auraApi.deleteAdminUser(u.id);
      setUsers((prev) => prev.filter((item) => item.id !== u.id));
      showToast(`Deleted user "${u.username}"`, 'info');
      loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    try {
      await auraApi.createAdminUser({
        username: newUser.username,
        displayName: newUser.displayName,
        email: newUser.email,
        password: newUser.password,
        role: newUser.role,
        permissions: {
          canUseMcp: newUser.role === 'admin' ? true : newUser.canUseMcp,
          canUseAi: true,
          canUseVideo: true,
          canUseDiscover: true,
          canUploadMedia: true,
        },
        quotas: {
          maxTracks: Number(newUser.maxTracks) || 100,
          maxVideos: Number(newUser.maxVideos) || 20,
        },
      });
      showToast(`Created ${newUser.role} "${newUser.username}"!`, 'success');
      setNewUser({
        username: '',
        displayName: '',
        email: '',
        password: '',
        role: 'user',
        canUseMcp: false,
        maxTracks: 100,
        maxVideos: 20,
      });
      setTab('users');
      loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  return (
    <div className="admin-view">
      <header className="dashboard-header">
        <div>
          <h2>
            <i className="fas fa-shield-halved" style={{ marginRight: '0.6rem', color: 'var(--primary-color)' }} />
            Admin Console
          </h2>
          <p className="mcp-subtitle">
            Manage users, UI dashboard access, authorization, MCP permissions &amp; Atlas resources
          </p>
        </div>
        <div className="mcp-status-row">
          {overview?.database?.state === 'connected' && (
            <span className="db-status-badge connected">
              <i className="fas fa-cloud" /> Atlas: {overview.database.name}
            </span>
          )}
          <button className="action-button secondary" onClick={loadAll}>
            <i className="fas fa-rotate" /> Refresh
          </button>
        </div>
      </header>

      <div className="stats-kpi-grid">
        <div className="stats-kpi-card">
          <i className="fas fa-users" />
          <div className="kpi-value">{overview?.users?.total ?? 0}</div>
          <div className="kpi-label">Total Users ({overview?.users?.admins ?? 0} admin)</div>
        </div>
        <div className="stats-kpi-card">
          <i className="fas fa-user-check" style={{ color: 'var(--success-color)' }} />
          <div className="kpi-value">{overview?.users?.active ?? 0}</div>
          <div className="kpi-label">Active ({overview?.users?.suspended ?? 0} suspended)</div>
        </div>
        <div className="stats-kpi-card">
          <i className="fas fa-compact-disc" />
          <div className="kpi-value">{overview?.resources?.tracks ?? 0}</div>
          <div className="kpi-label">Tracks · {overview?.resources?.playlists ?? 0} playlists</div>
        </div>
        <div className="stats-kpi-card">
          <i className="fas fa-hard-drive" />
          <div className="kpi-value">{overview?.resources?.storageMB ?? 0} MB</div>
          <div className="kpi-label">{overview?.resources?.uploadFiles ?? 0} media files</div>
        </div>
      </div>

      <div className="yt-tabs">
        {[
          ['users', 'fa-users-gear', `Users & Auth (${users.length})`],
          ['resources', 'fa-server', 'Resources & Storage'],
          ['create', 'fa-user-plus', 'Create User'],
        ].map(([k, icon, label]) => (
          <button
            key={k}
            className={`yt-tab-btn${tab === k ? ' active' : ''}`}
            onClick={() => setTab(k)}
          >
            <i className={`fas ${icon}`} /> {label}
          </button>
        ))}
      </div>

      {tab === 'users' && (
        <div className="admin-users-wrap">
          <div className="admin-search-row">
            <input
              type="text"
              className="admin-search-input"
              placeholder="Search users by username, name, or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          {loading && users.length === 0 ? (
            <div className="loading-spinner" style={{ margin: '2rem auto' }} />
          ) : (
            <div className="admin-user-list">
              {users.map((u) => {
                const isExpanded = expandedId === u.id;
                const isSelf = u.id === authUser?.id;
                return (
                  <div
                    key={u.id}
                    className={`admin-user-card${!u.isActive ? ' suspended' : ''}`}
                  >
                    <div
                      className="au-summary"
                      onClick={() => setExpandedId(isExpanded ? null : u.id)}
                    >
                      <div className="au-avatar">
                        {(u.displayName || u.username).slice(0, 1).toUpperCase()}
                      </div>
                      <div className="au-identity">
                        <strong>
                          {u.displayName || u.username}{' '}
                          <span className={`role-badge ${u.role}`}>{u.role.toUpperCase()}</span>
                          {!u.isActive && <span className="role-badge suspended">SUSPENDED</span>}
                          {u.permissions?.canUseMcp && <span className="role-badge mcp">MCP</span>}
                        </strong>
                        <small>
                          @{u.username}
                          {u.email ? ` · ${u.email}` : ''}
                        </small>
                      </div>
                      <div className="au-actions-inline" onClick={(e) => e.stopPropagation()}>
                        <button
                          className="filter-chip"
                          disabled={isSelf}
                          onClick={() =>
                            patchUser(
                              u.id,
                              { role: u.role === 'admin' ? 'user' : 'admin' },
                              `Changed ${u.username} role`
                            )
                          }
                        >
                          {u.role === 'admin' ? 'Make User' : 'Make Admin'}
                        </button>
                        <button
                          className="filter-chip"
                          disabled={isSelf}
                          onClick={() =>
                            patchUser(
                              u.id,
                              { isActive: !u.isActive },
                              u.isActive ? `Suspended ${u.username}` : `Activated ${u.username}`
                            )
                          }
                        >
                          {u.isActive ? 'Suspend' : 'Activate'}
                        </button>
                        <button
                          className="qd-icon-btn"
                          title="Configure permissions & UI views"
                          onClick={() => setExpandedId(isExpanded ? null : u.id)}
                        >
                          <i className={`fas fa-chevron-${isExpanded ? 'up' : 'down'}`} />
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="au-details">
                        <div className="au-detail-col">
                          <h4>Feature Authorization</h4>
                          <div className="au-perm-list">
                            {PERM_LABELS.map(([key, label, icon]) => (
                              <label key={key} className="eb-switch-row">
                                <span>
                                  <i className={`fas ${icon}`} style={{ width: 18 }} /> {label}
                                </span>
                                <input
                                  type="checkbox"
                                  disabled={u.role === 'admin' && key === 'canUseMcp'}
                                  checked={Boolean(u.permissions?.[key])}
                                  onChange={() => handleTogglePerm(u, key)}
                                />
                              </label>
                            ))}
                          </div>
                        </div>

                        <div className="au-detail-col">
                          <h4>Allowed UI Dashboard Views</h4>
                          <div className="au-views-grid">
                            {VIEW_LABELS.map(([vKey, vLabel]) => (
                              <button
                                key={vKey}
                                className={`filter-chip${
                                  (u.allowedViews || []).includes(vKey) ? ' active' : ''
                                }`}
                                disabled={u.role === 'admin' || vKey === 'home'}
                                onClick={() => handleToggleView(u, vKey)}
                              >
                                {vLabel}
                              </button>
                            ))}
                          </div>

                          <h4 style={{ marginTop: '1rem' }}>Resource Quotas</h4>
                          <div className="au-quota-row">
                            <label>
                              Max Tracks
                              <input
                                type="number"
                                defaultValue={u.quotas?.maxTracks ?? 100}
                                onBlur={(e) =>
                                  patchUser(u.id, {
                                    quotas: { ...u.quotas, maxTracks: Number(e.target.value) || 100 },
                                  })
                                }
                              />
                            </label>
                            <label>
                              Max Videos
                              <input
                                type="number"
                                defaultValue={u.quotas?.maxVideos ?? 20}
                                onBlur={(e) =>
                                  patchUser(u.id, {
                                    quotas: { ...u.quotas, maxVideos: Number(e.target.value) || 20 },
                                  })
                                }
                              />
                            </label>
                          </div>

                          {!isSelf && (
                            <button
                              className="action-button secondary au-del-btn"
                              onClick={() => handleDeleteUser(u)}
                            >
                              <i className="fas fa-trash" /> Delete User
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'resources' && (
        <div className="mcp-connect-grid">
          <div className="stats-panel">
            <h3>MongoDB Atlas Connection</h3>
            <div className="admin-kv-list">
              <div><span>Status</span><strong style={{ color: 'var(--success-color)' }}>{overview?.database?.state}</strong></div>
              <div><span>Database</span><strong>{overview?.database?.name}</strong></div>
              <div><span>Host</span><strong style={{ fontSize: '0.8rem' }}>{overview?.database?.host}</strong></div>
              <div><span>Live MCP Clients</span><strong>{overview?.mcp?.liveSseClients ?? 0}</strong></div>
              <div><span>MCP Audit Entries</span><strong>{overview?.mcp?.recentAudits ?? 0}</strong></div>
            </div>
          </div>

          <div className="stats-panel">
            <h3>Media &amp; Storage Breakdown</h3>
            <div className="admin-kv-list">
              <div><span>Atlas GridFS (512 MB tier)</span><strong>{storageStats?.gridFs?.usedMB ?? 0} MB ({storageStats?.gridFs?.usedPercent ?? 0}%)</strong></div>
              <div><span>Compression Savings</span><strong style={{ color: 'var(--success-color)' }}>{storageStats?.compression?.savedMB ?? 0} MB ({storageStats?.compression?.savedPercent ?? 0}%)</strong></div>
              <div><span>Deduplicated Uploads</span><strong>{storageStats?.compression?.dedupCount ?? 0} reused</strong></div>
              <div><span>Local Disk Storage</span><strong>{resources?.storage?.totalMB ?? 0} MB ({resources?.storage?.totalFiles ?? 0} files)</strong></div>
              <div><span>Covers / Videos</span><strong>{resources?.storage?.coversMB ?? 0} MB / {resources?.storage?.videosMB ?? 0} MB</strong></div>
            </div>

            <div className="atlas-meter-track" style={{ marginTop: '0.85rem' }}>
              <div
                className={`atlas-meter-fill${(storageStats?.gridFs?.usedPercent ?? 0) >= 85 ? ' warn' : ''}`}
                style={{ width: `${Math.min(100, storageStats?.gridFs?.usedPercent ?? 0)}%` }}
              />
            </div>

            <div className="storage-prefs-grid" style={{ marginTop: '1rem' }}>
              <div className="storage-pref-box">
                <label>Global Default Target</label>
                <select
                  className="aura-select"
                  value={settings.defaultStorageTarget || 'gridfs'}
                  onChange={(e) => updateSettings({ defaultStorageTarget: e.target.value })}
                >
                  <option value="gridfs">MongoDB Atlas (Opus)</option>
                  <option value="drive">Google Drive</option>
                  <option value="local">Local Server Disk</option>
                </select>
              </div>
              <div className="storage-pref-box">
                <label>Opus Bitrate</label>
                <select
                  className="aura-select"
                  value={settings.opusBitrate || '64k'}
                  onChange={(e) => updateSettings({ opusBitrate: e.target.value })}
                >
                  <option value="48k">48k Eco</option>
                  <option value="64k">64k Balanced</option>
                  <option value="96k">96k HD</option>
                  <option value="original">Original</option>
                </select>
              </div>
            </div>

            <button
              className="action-button"
              style={{ marginTop: '1rem', width: '100%' }}
              disabled={migrating}
              onClick={async () => {
                setMigrating(true);
                try {
                  showToast('Compressing 5 disk songs into Atlas GridFS Opus...', 'info');
                  const res = await auraApi.migrateDiskToGridFs(5, settings.opusBitrate || '64k');
                  showToast(`Compressed & migrated ${res.migratedCount} songs to Atlas!`, 'success');
                  loadAll();
                } catch (err) {
                  showToast(err.message, 'error');
                } finally {
                  setMigrating(false);
                }
              }}
            >
              <i className={`fas ${migrating ? 'fa-spinner fa-spin' : 'fa-compress'}`} />{' '}
              {migrating ? 'Compressing...' : 'Compress & Migrate 5 Disk Songs → Atlas Opus'}
            </button>
          </div>
        </div>
      )}

      {tab === 'create' && (
        <form className="stats-panel admin-create-form" onSubmit={handleCreateUser}>
          <h3>Create New User Account</h3>
          <div className="admin-form-grid">
            <label>
              Username *
              <input
                required
                minLength={3}
                value={newUser.username}
                onChange={(e) => setNewUser((p) => ({ ...p, username: e.target.value }))}
              />
            </label>
            <label>
              Display Name
              <input
                value={newUser.displayName}
                onChange={(e) => setNewUser((p) => ({ ...p, displayName: e.target.value }))}
              />
            </label>
            <label>
              Email
              <input
                type="email"
                value={newUser.email}
                onChange={(e) => setNewUser((p) => ({ ...p, email: e.target.value }))}
              />
            </label>
            <label>
              Password *
              <input
                required
                minLength={6}
                type="password"
                value={newUser.password}
                onChange={(e) => setNewUser((p) => ({ ...p, password: e.target.value }))}
              />
            </label>
            <label>
              Role
              <select
                className="aura-select"
                value={newUser.role}
                onChange={(e) => setNewUser((p) => ({ ...p, role: e.target.value }))}
              >
                <option value="user">User</option>
                <option value="admin">Admin</option>
              </select>
            </label>
            <label>
              Max Tracks
              <input
                type="number"
                value={newUser.maxTracks}
                onChange={(e) => setNewUser((p) => ({ ...p, maxTracks: e.target.value }))}
              />
            </label>
          </div>
          {newUser.role === 'user' && (
            <label className="eb-switch-row" style={{ marginTop: '0.75rem' }}>
              <span>Grant MCP Hub Access (usually Admin only)</span>
              <input
                type="checkbox"
                checked={newUser.canUseMcp}
                onChange={(e) => setNewUser((p) => ({ ...p, canUseMcp: e.target.checked }))}
              />
            </label>
          )}
          <button type="submit" className="action-button" style={{ marginTop: '1rem' }}>
            <i className="fas fa-user-plus" /> Create User
          </button>
        </form>
      )}
    </div>
  );
}
