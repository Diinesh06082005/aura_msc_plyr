const mongoose = require('mongoose');

const eqValuesSchema = new mongoose.Schema(
  {
    low: { type: Number, default: 0 },
    mid: { type: Number, default: 0 },
    high: { type: Number, default: 0 },
  },
  { _id: false }
);

const settingsSchema = new mongoose.Schema(
  {
    titleGlow: { type: Boolean, default: true },
    dynamicIsland: { type: Boolean, default: true },
    showMessages: { type: Boolean, default: true },
    visualEffects: { type: Boolean, default: true },
    skeletonMode: { type: Boolean, default: false },
    musicVisualizer: { type: Boolean, default: true },
    aiDjEnabled: { type: Boolean, default: false },
    aiFeaturesEnabled: { type: Boolean, default: true },
    activeTheme: { type: String, default: 'aura-default' },
    activeEqPreset: { type: String, default: 'flat' },
    customEqValues: { type: eqValuesSchema, default: () => ({}) },
    playerSkin: { type: String, default: 'skin-default' },
    controlStyle: { type: String, default: 'standard' },
    fontStyle: { type: String, default: 'font-inter' },
    customPrimaryColor: { type: String, default: '#00c6ff' },
    customSecondaryColor: { type: String, default: '#0072ff' },
    useCustomTheme: { type: Boolean, default: false },
    animationSpeed: { type: Number, default: 1 },
    colorIntensity: { type: Number, default: 100 },
    customBackground: { type: String, default: '' },
    backgroundBlur: { type: Number, default: 5 },
    crossfadeEnabled: { type: Boolean, default: true },
    playbackRate: { type: Number, default: 1 },
    autoPlay: { type: Boolean, default: true },
    earbudsAutoPause: { type: Boolean, default: true },
    earbudsAutoResume: { type: Boolean, default: false },
    earbudsSafeVolume: { type: Boolean, default: true },
    earbudsAudioMode: { type: String, default: 'standard' },
    spatialAudioEnabled: { type: Boolean, default: false },
    spatialPattern: { type: String, enum: ['orbit', 'sweep', 'figure8'], default: 'orbit' },
    spatialSpeed: { type: Number, default: 0.14 },
    spatialDepth: { type: Number, default: 0.95 },
    spatialAutoOnEarbuds: { type: Boolean, default: true },
    dolbySurroundEnabled: { type: Boolean, default: false },
    dolbyReverbMix: { type: Number, default: 0.28 },
    monoAudioEnabled: { type: Boolean, default: false },
    uiMode: { type: String, enum: ['auto', 'desktop', 'mobile'], default: 'auto' },
    language: { type: String, default: 'en' },
    defaultStorageTarget: { type: String, enum: ['device', 'gridfs', 'drive', 'local'], default: 'device' },
    opusBitrate: { type: String, enum: ['48k', '64k', '96k', 'original'], default: '64k' },
  },
  { _id: false }
);

const ytHistoryItemSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    title: { type: String, default: 'YouTube Video' },
    author: { type: String, default: 'Unknown Author' },
    thumbnail: { type: String, default: '' },
  },
  { _id: false }
);

const appStateSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'default', unique: true },
    userName: { type: String, default: 'Aura User' },
    userEmail: { type: String, default: '' },
    userProfilePic: { type: String, default: '' },
    lastVolume: { type: Number, default: 1, min: 0, max: 1 },
    isYtAudioOnly: { type: Boolean, default: false },
    settings: { type: settingsSchema, default: () => ({}) },
    recents: { type: [String], default: [] },
    ytHistory: { type: [ytHistoryItemSchema], default: [] },
  },
  { timestamps: true }
);

module.exports = mongoose.model('AppState', appStateSchema);
