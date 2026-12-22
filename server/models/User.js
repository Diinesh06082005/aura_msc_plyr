const mongoose = require('mongoose');
const crypto = require('crypto');

const ALL_VIEWS = [
  'home',
  'Video',
  'jamendo',
  'stats',
  'ai-assistant',
  'controls',
  'theme',
  'account',
];

const permissionsSchema = new mongoose.Schema(
  {
    canUseMcp: { type: Boolean, default: false },
    canUseAi: { type: Boolean, default: true },
    canUseVideo: { type: Boolean, default: true },
    canUseDiscover: { type: Boolean, default: true },
    canUploadMedia: { type: Boolean, default: true },
    canManageUsers: { type: Boolean, default: false },
  },
  { _id: false }
);

const quotasSchema = new mongoose.Schema(
  {
    maxTracks: { type: Number, default: 100 },
    maxVideos: { type: Number, default: 20 },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      minlength: 3,
      maxlength: 32,
    },
    displayName: { type: String, default: '' },
    email: { type: String, default: '', trim: true, lowercase: true },
    passwordHash: { type: String, required: true },
    passwordSalt: { type: String, required: true },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
    isActive: { type: Boolean, default: true },
    avatar: { type: String, default: '' },
    permissions: { type: permissionsSchema, default: () => ({}) },
    allowedViews: { type: [String], default: () => [...ALL_VIEWS] },
    quotas: { type: quotasSchema, default: () => ({}) },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true }
);

userSchema.methods.setPassword = function (plainPassword) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(plainPassword), salt, 64).toString('hex');
  this.passwordSalt = salt;
  this.passwordHash = hash;
};

userSchema.methods.verifyPassword = function (plainPassword) {
  if (!this.passwordHash || !this.passwordSalt) return false;
  const candidate = crypto.scryptSync(String(plainPassword), this.passwordSalt, 64);
  const stored = Buffer.from(this.passwordHash, 'hex');
  if (candidate.length !== stored.length) return false;
  return crypto.timingSafeEqual(candidate, stored);
};

userSchema.methods.toSafeJSON = function () {
  return {
    id: this._id.toString(),
    username: this.username,
    displayName: this.displayName || this.username,
    email: this.email || '',
    role: this.role,
    isActive: this.isActive,
    avatar: this.avatar || '',
    permissions: {
      canUseMcp: this.role === 'admin' ? true : Boolean(this.permissions?.canUseMcp),
      canUseAi: Boolean(this.permissions?.canUseAi ?? true),
      canUseVideo: Boolean(this.permissions?.canUseVideo ?? true),
      canUseDiscover: Boolean(this.permissions?.canUseDiscover ?? true),
      canUploadMedia: Boolean(this.permissions?.canUploadMedia ?? true),
      canManageUsers: this.role === 'admin' ? true : Boolean(this.permissions?.canManageUsers),
    },
    allowedViews:
      this.role === 'admin'
        ? [...ALL_VIEWS, 'mcp', 'admin']
        : Array.isArray(this.allowedViews) && this.allowedViews.length > 0
          ? this.allowedViews
          : [...ALL_VIEWS],
    quotas: {
      maxTracks: this.quotas?.maxTracks ?? 100,
      maxVideos: this.quotas?.maxVideos ?? 20,
    },
    lastLoginAt: this.lastLoginAt,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

module.exports = mongoose.model('User', userSchema);
module.exports.ALL_VIEWS = ALL_VIEWS;
