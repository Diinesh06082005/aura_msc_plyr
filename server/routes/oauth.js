const crypto = require('crypto');
const express = require('express');
const User = require('../models/User');
const { OAuthClient, OAuthCode } = require('../models/OAuth');
const { signToken, verifyToken } = require('../utils/token');

const router = express.Router();

function getOrigin(req) {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:5000')
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function sha256Base64Url(value) {
  return crypto
    .createHash('sha256')
    .update(String(value))
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isAllowedRedirectUri(rawUri) {
  try {
    const u = new URL(rawUri);
    if (u.protocol === 'https:') return true;
    if (
      u.protocol === 'http:' &&
      (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function parseBasicAuth(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Basic ')) return null;
  try {
    const decoded = Buffer.from(header.slice(6).trim(), 'base64').toString('utf8');
    const idx = decoded.indexOf(':');
    if (idx === -1) return null;
    return {
      clientId: decodeURIComponent(decoded.slice(0, idx)),
      clientSecret: decodeURIComponent(decoded.slice(idx + 1)),
    };
  } catch {
    return null;
  }
}

function buildProtectedResourceMetadata(req, resourcePath = '/mcp') {
  const origin = getOrigin(req);
  const cleanPath = resourcePath.startsWith('/') ? resourcePath : `/${resourcePath}`;
  return {
    resource: `${origin}${cleanPath}`,
    authorization_servers: [origin],
    bearer_methods_supported: ['header'],
    scopes_supported: ['mcp'],
    resource_name: 'Aura Music MCP Server',
    resource_documentation: `${origin}/`,
  };
}

function buildAuthorizationServerMetadata(req) {
  const origin = getOrigin(req);
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: ['mcp', 'offline_access'],
    service_documentation: `${origin}/`,
  };
}

function renderAuthorizePage({
  clientName,
  redirectOrigin,
  scope,
  params,
  error = '',
  username = '',
}) {
  const hiddenInputs = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(
      ([k, v]) =>
        `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}" />`
    )
    .join('\n');

  const errorBanner = error
    ? `<div class="error">${escapeHtml(error)}</div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Authorize MCP Access · Aura Music</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: radial-gradient(circle at top, #1f1b3a 0%, #0b0c14 60%, #07080d 100%);
      color: #f3f4f8;
    }
    .card {
      width: 100%;
      max-width: 420px;
      background: rgba(20, 22, 34, 0.94);
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 18px;
      padding: 28px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 18px;
    }
    .logo {
      width: 38px;
      height: 38px;
      border-radius: 11px;
      background: linear-gradient(135deg, #7c5cff, #ff4fa3);
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 800;
      font-size: 18px;
    }
    h1 { font-size: 20px; font-weight: 700; }
    .sub { font-size: 13px; color: #9ea4bd; margin-top: 2px; }
    .info {
      background: rgba(124, 92, 255, 0.12);
      border: 1px solid rgba(124, 92, 255, 0.3);
      border-radius: 12px;
      padding: 12px 14px;
      font-size: 13px;
      line-height: 1.45;
      color: #d9d6ff;
      margin-bottom: 18px;
    }
    .info strong { color: #fff; }
    .error {
      background: rgba(255, 77, 109, 0.15);
      border: 1px solid rgba(255, 77, 109, 0.45);
      color: #ffb3c1;
      border-radius: 10px;
      padding: 10px 12px;
      font-size: 13px;
      margin-bottom: 14px;
    }
    label {
      display: block;
      font-size: 12px;
      font-weight: 600;
      color: #b7bdd6;
      margin-bottom: 6px;
    }
    input[type="text"], input[type="password"] {
      width: 100%;
      padding: 11px 13px;
      border-radius: 10px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(10, 11, 18, 0.9);
      color: #fff;
      font-size: 14px;
      margin-bottom: 14px;
      outline: none;
    }
    input:focus { border-color: #7c5cff; }
    .actions {
      display: flex;
      gap: 10px;
      margin-top: 6px;
    }
    button {
      flex: 1;
      padding: 12px;
      border-radius: 11px;
      border: none;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-primary {
      background: linear-gradient(135deg, #7c5cff, #ff4fa3);
      color: #fff;
    }
    .btn-cancel {
      background: rgba(255, 255, 255, 0.08);
      color: #d6daea;
      flex: 0.6;
    }
    .note {
      font-size: 11.5px;
      color: #828aa6;
      margin-top: 14px;
      line-height: 1.4;
      text-align: center;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="brand">
      <div class="logo">A</div>
      <div>
        <h1>Authorize Aura MCP</h1>
        <div class="sub">Aura Music Studio · OAuth 2.1</div>
      </div>
    </div>
    <div class="info">
      <strong>${escapeHtml(clientName)}</strong> is requesting access to your Aura MCP server
      (scope: <strong>${escapeHtml(scope || 'mcp')}</strong>).<br/>
      Redirect back to: <strong>${escapeHtml(redirectOrigin)}</strong>
    </div>
    ${errorBanner}
    <form method="POST" action="/oauth/authorize">
      ${hiddenInputs}
      <label for="username">Aura Admin / MCP Username</label>
      <input id="username" name="username" type="text" autocomplete="username" required value="${escapeHtml(username)}" />
      <label for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required />
      <div class="actions">
        <button type="submit" name="decision" value="deny" formnovalidate class="btn-cancel">Cancel</button>
        <button type="submit" name="decision" value="allow" class="btn-primary">Authorize</button>
      </div>
    </form>
    <p class="note">
      Only active Aura administrators or accounts granted <code>canUseMcp</code> permission can authorize external AI clients.
    </p>
  </div>
</body>
</html>`;
}

function redirectWithError(res, redirectUri, error, description, state) {
  const target = new URL(redirectUri);
  target.searchParams.set('error', error);
  if (description) target.searchParams.set('error_description', description);
  if (state) target.searchParams.set('state', state);
  return res.redirect(302, target.toString());
}

// Dynamic Client Registration (RFC 7591)
router.post('/register', async (req, res) => {
  try {
    const body = req.body || {};
    const redirectUris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
    if (redirectUris.length === 0 || !redirectUris.every(isAllowedRedirectUri)) {
      return res.status(400).json({
        error: 'invalid_redirect_uri',
        error_description: 'redirect_uris must be a non-empty array of valid https:// or localhost URLs.',
      });
    }

    const authMethod = ['none', 'client_secret_post', 'client_secret_basic'].includes(
      body.token_endpoint_auth_method
    )
      ? body.token_endpoint_auth_method
      : 'none';

    const clientId = `aura_${crypto.randomBytes(16).toString('hex')}`;
    const rawSecret =
      authMethod === 'none' ? null : crypto.randomBytes(24).toString('hex');

    const grantTypes = Array.isArray(body.grant_types) && body.grant_types.length > 0
      ? body.grant_types.filter((g) => g === 'authorization_code' || g === 'refresh_token')
      : ['authorization_code', 'refresh_token'];
    if (!grantTypes.includes('authorization_code')) grantTypes.unshift('authorization_code');

    const client = await OAuthClient.create({
      clientId,
      clientSecretHash: rawSecret ? sha256Hex(rawSecret) : null,
      clientName: String(body.client_name || 'MCP Client').slice(0, 120),
      redirectUris,
      grantTypes,
      responseTypes: ['code'],
      tokenEndpointAuthMethod: authMethod,
      scope: String(body.scope || 'mcp'),
    });

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    const response = {
      client_id: client.clientId,
      client_name: client.clientName,
      redirect_uris: client.redirectUris,
      grant_types: client.grantTypes,
      response_types: client.responseTypes,
      token_endpoint_auth_method: client.tokenEndpointAuthMethod,
      scope: client.scope,
      client_id_issued_at: Math.floor(Date.now() / 1000),
    };
    if (rawSecret) {
      response.client_secret = rawSecret;
      response.client_secret_expires_at = 0;
    }
    return res.status(201).json(response);
  } catch (err) {
    return res.status(500).json({ error: 'server_error', error_description: err.message });
  }
});

// Authorization Endpoint (GET shows sign-in/consent screen)
router.get('/authorize', async (req, res) => {
  try {
    const {
      response_type: responseType,
      client_id: clientId,
      redirect_uri: redirectUri,
      state = '',
      scope = 'mcp',
      code_challenge: codeChallenge = '',
      code_challenge_method: codeChallengeMethod = '',
      resource = '',
    } = req.query;

    if (!clientId) {
      return res.status(400).send('Missing client_id parameter.');
    }

    const client = await OAuthClient.findOne({ clientId: String(clientId) });
    if (!client) {
      return res.status(400).send('Unknown client_id. Please register via /oauth/register.');
    }

    const chosenRedirect = redirectUri ? String(redirectUri) : client.redirectUris[0];
    if (!chosenRedirect || !client.redirectUris.includes(chosenRedirect)) {
      return res.status(400).send('Invalid redirect_uri for this client.');
    }

    if (responseType !== 'code') {
      return redirectWithError(
        res,
        chosenRedirect,
        'unsupported_response_type',
        'Only response_type=code is supported.',
        state
      );
    }

    if (codeChallenge && codeChallengeMethod !== 'S256') {
      return redirectWithError(
        res,
        chosenRedirect,
        'invalid_request',
        'Only S256 code_challenge_method is supported.',
        state
      );
    }

    if (client.tokenEndpointAuthMethod === 'none' && !codeChallenge) {
      return redirectWithError(
        res,
        chosenRedirect,
        'invalid_request',
        'PKCE code_challenge (S256) is required for public clients.',
        state
      );
    }

    const redirectOrigin = new URL(chosenRedirect).origin;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Frame-Options', 'DENY');
    return res.status(200).send(
      renderAuthorizePage({
        clientName: client.clientName,
        redirectOrigin,
        scope: String(scope || 'mcp'),
        params: {
          response_type: 'code',
          client_id: client.clientId,
          redirect_uri: chosenRedirect,
          state: String(state || ''),
          scope: String(scope || 'mcp'),
          code_challenge: String(codeChallenge || ''),
          code_challenge_method: String(codeChallengeMethod || ''),
          resource: String(resource || ''),
        },
      })
    );
  } catch (err) {
    return res.status(500).send(`OAuth error: ${err.message}`);
  }
});

// Authorization Endpoint (POST verifies Aura credentials and redirects with code)
router.post('/authorize', async (req, res) => {
  try {
    const {
      decision,
      username: rawUsername = '',
      password = '',
      client_id: clientId = '',
      redirect_uri: redirectUri = '',
      state = '',
      scope = 'mcp',
      code_challenge: codeChallenge = '',
      code_challenge_method: codeChallengeMethod = '',
      resource = '',
    } = req.body || {};

    const client = await OAuthClient.findOne({ clientId: String(clientId) });
    if (!client || !client.redirectUris.includes(String(redirectUri))) {
      return res.status(400).send('Invalid OAuth client or redirect_uri.');
    }

    if (decision === 'deny') {
      return redirectWithError(res, String(redirectUri), 'access_denied', 'User denied access.', state);
    }

    const username = String(rawUsername || '').trim().toLowerCase();
    const redirectOrigin = new URL(String(redirectUri)).origin;
    const formParams = {
      response_type: 'code',
      client_id: client.clientId,
      redirect_uri: String(redirectUri),
      state: String(state || ''),
      scope: String(scope || 'mcp'),
      code_challenge: String(codeChallenge || ''),
      code_challenge_method: String(codeChallengeMethod || ''),
      resource: String(resource || ''),
    };

    const user = await User.findOne({ username });
    if (!user || !user.verifyPassword(String(password || ''))) {
      return res.status(401).send(
        renderAuthorizePage({
          clientName: client.clientName,
          redirectOrigin,
          scope: formParams.scope,
          params: formParams,
          username,
          error: 'Invalid username or password.',
        })
      );
    }

    if (!user.isActive) {
      return res.status(403).send(
        renderAuthorizePage({
          clientName: client.clientName,
          redirectOrigin,
          scope: formParams.scope,
          params: formParams,
          username,
          error: 'This account is suspended.',
        })
      );
    }

    const canUseMcp = user.role === 'admin' || user.permissions?.canUseMcp === true;
    if (!canUseMcp) {
      return res.status(403).send(
        renderAuthorizePage({
          clientName: client.clientName,
          redirectOrigin,
          scope: formParams.scope,
          params: formParams,
          username,
          error: 'This account does not have MCP access (admin or canUseMcp required).',
        })
      );
    }

    const rawCode = `ac_${crypto.randomBytes(24).toString('base64url')}`;
    await OAuthCode.create({
      codeHash: sha256Hex(rawCode),
      clientId: client.clientId,
      userId: user._id,
      redirectUri: String(redirectUri),
      codeChallenge: String(codeChallenge || ''),
      codeChallengeMethod: String(codeChallengeMethod || ''),
      scope: formParams.scope || 'mcp',
      resource: String(resource || ''),
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    });

    const target = new URL(String(redirectUri));
    target.searchParams.set('code', rawCode);
    if (state) target.searchParams.set('state', String(state));
    return res.redirect(302, target.toString());
  } catch (err) {
    return res.status(500).send(`OAuth authorization failed: ${err.message}`);
  }
});

// Token Endpoint (authorization_code & refresh_token)
router.post('/token', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');

  try {
    const body = req.body || {};
    const basic = parseBasicAuth(req);
    const clientId = String(basic?.clientId || body.client_id || '');
    const clientSecret = String(basic?.clientSecret || body.client_secret || '');
    const grantType = String(body.grant_type || '');

    const client = clientId ? await OAuthClient.findOne({ clientId }) : null;
    if (client && client.clientSecretHash) {
      if (!clientSecret || !safeEqual(sha256Hex(clientSecret), client.clientSecretHash)) {
        return res.status(401).json({
          error: 'invalid_client',
          error_description: 'Client authentication failed.',
        });
      }
    }

    if (grantType === 'authorization_code') {
      const code = String(body.code || '');
      const redirectUri = String(body.redirect_uri || '');
      const codeVerifier = String(body.code_verifier || '');

      if (!code) {
        return res.status(400).json({ error: 'invalid_request', error_description: 'Missing code.' });
      }

      const authCode = await OAuthCode.findOneAndDelete({ codeHash: sha256Hex(code) });
      if (!authCode || authCode.expiresAt < new Date()) {
        return res.status(400).json({
          error: 'invalid_grant',
          error_description: 'Authorization code is invalid or expired.',
        });
      }

      if (clientId && authCode.clientId !== clientId) {
        return res.status(400).json({
          error: 'invalid_grant',
          error_description: 'Authorization code was issued to a different client.',
        });
      }

      if (redirectUri && authCode.redirectUri !== redirectUri) {
        return res.status(400).json({
          error: 'invalid_grant',
          error_description: 'redirect_uri mismatch.',
        });
      }

      if (authCode.codeChallenge) {
        if (!codeVerifier) {
          return res.status(400).json({
            error: 'invalid_grant',
            error_description: 'PKCE code_verifier is required.',
          });
        }
        const computed = sha256Base64Url(codeVerifier);
        if (!safeEqual(computed, authCode.codeChallenge)) {
          return res.status(400).json({
            error: 'invalid_grant',
            error_description: 'PKCE verification failed.',
          });
        }
      }

      const user = await User.findById(authCode.userId);
      if (!user || !user.isActive || (user.role !== 'admin' && user.permissions?.canUseMcp !== true)) {
        return res.status(400).json({
          error: 'invalid_grant',
          error_description: 'User account is inactive or lacks MCP permission.',
        });
      }

      const accessExpiresIn = 60 * 60 * 24; // 24 hours
      const refreshExpiresIn = 60 * 60 * 24 * 90; // 90 days
      const accessToken = signToken(
        {
          sub: user._id.toString(),
          role: user.role,
          username: user.username,
          scope: authCode.scope || 'mcp',
          typ: 'access',
          clientId: authCode.clientId,
        },
        accessExpiresIn
      );
      const refreshToken = signToken(
        {
          sub: user._id.toString(),
          scope: authCode.scope || 'mcp',
          typ: 'refresh',
          clientId: authCode.clientId,
        },
        refreshExpiresIn
      );

      return res.json({
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: accessExpiresIn,
        refresh_token: refreshToken,
        scope: authCode.scope || 'mcp',
      });
    }

    if (grantType === 'refresh_token') {
      const incoming = String(body.refresh_token || '');
      const decoded = verifyToken(incoming);
      if (!decoded || decoded.typ !== 'refresh' || !decoded.sub) {
        return res.status(400).json({
          error: 'invalid_grant',
          error_description: 'Invalid or expired refresh token.',
        });
      }
      if (clientId && decoded.clientId && decoded.clientId !== clientId) {
        return res.status(400).json({
          error: 'invalid_grant',
          error_description: 'Refresh token was issued to a different client.',
        });
      }
      const user = await User.findById(decoded.sub);
      if (!user || !user.isActive || (user.role !== 'admin' && user.permissions?.canUseMcp !== true)) {
        return res.status(400).json({
          error: 'invalid_grant',
          error_description: 'User account is inactive or lacks MCP permission.',
        });
      }

      const accessExpiresIn = 60 * 60 * 24;
      const refreshExpiresIn = 60 * 60 * 24 * 90;
      const scope = decoded.scope || 'mcp';
      const accessToken = signToken(
        {
          sub: user._id.toString(),
          role: user.role,
          username: user.username,
          scope,
          typ: 'access',
          clientId: decoded.clientId || clientId,
        },
        accessExpiresIn
      );
      const refreshToken = signToken(
        {
          sub: user._id.toString(),
          scope,
          typ: 'refresh',
          clientId: decoded.clientId || clientId,
        },
        refreshExpiresIn
      );

      return res.json({
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: accessExpiresIn,
        refresh_token: refreshToken,
        scope,
      });
    }

    return res.status(400).json({
      error: 'unsupported_grant_type',
      error_description: 'Supported grant types: authorization_code, refresh_token.',
    });
  } catch (err) {
    return res.status(500).json({ error: 'server_error', error_description: err.message });
  }
});

module.exports = {
  router,
  getOrigin,
  buildProtectedResourceMetadata,
  buildAuthorizationServerMetadata,
};
