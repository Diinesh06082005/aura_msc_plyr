const mongoose = require('mongoose');

const oauthClientSchema = new mongoose.Schema(
  {
    clientId: { type: String, required: true, unique: true, index: true },
    clientSecretHash: { type: String, default: null },
    clientName: { type: String, default: 'MCP Client' },
    redirectUris: { type: [String], required: true },
    grantTypes: { type: [String], default: ['authorization_code', 'refresh_token'] },
    responseTypes: { type: [String], default: ['code'] },
    tokenEndpointAuthMethod: { type: String, default: 'none' },
    scope: { type: String, default: 'mcp' },
  },
  { timestamps: true }
);

const oauthCodeSchema = new mongoose.Schema(
  {
    codeHash: { type: String, required: true, unique: true, index: true },
    clientId: { type: String, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    redirectUri: { type: String, required: true },
    codeChallenge: { type: String, default: '' },
    codeChallengeMethod: { type: String, default: '' },
    scope: { type: String, default: 'mcp' },
    resource: { type: String, default: '' },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { timestamps: true }
);

const OAuthClient = mongoose.model('OAuthClient', oauthClientSchema);
const OAuthCode = mongoose.model('OAuthCode', oauthCodeSchema);

module.exports = { OAuthClient, OAuthCode };
