const mongoose = require('mongoose');

const trackSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    artist: { type: String, default: 'Unknown Artist' },
    album: { type: String, default: '' },
    genre: { type: String, default: '' },
    duration: { type: Number, default: 0 },
    playCount: { type: Number, default: 0 },
    lastPlayedAt: { type: Date, default: null },
    source: {
      type: String,
      enum: ['local', 'drive', 'youtube', 'jamendo', 'audius', 'itunes', 'radio', 'saavn', 'mongodb'],
      default: 'local',
    },
    storageType: {
      type: String,
      enum: ['local', 'gridfs', 'drive', 'external'],
      default: 'local',
    },
    gridFsId: { type: String, default: null, index: true },
    sha256: { type: String, default: null, index: true },
    originalSize: { type: Number, default: 0 },
    compressedSize: { type: Number, default: 0 },
    bitrate: { type: String, default: '' },
    codec: { type: String, default: '' },
    deduplicated: { type: Boolean, default: false },
    thumbnail: { type: String, default: null },
    streamUrl: { type: String, default: null },
    filePath: { type: String, default: null },
    fileName: { type: String, default: null },
    mimeType: { type: String, default: 'audio/mpeg' },
    size: { type: Number, default: 0 },
    uploadedBy: { type: String, default: null },
  },
  { timestamps: true }
);

trackSchema.methods.toClientJSON = function () {
  const isStoredLocally = (this.storageType === 'local' || !this.storageType) && this.filePath;
  const isStoredGridFs = this.storageType === 'gridfs' && this.gridFsId;
  return {
    id: this.id,
    name: this.name,
    artist: this.artist,
    album: this.album || '',
    genre: this.genre || '',
    duration: this.duration || 0,
    playCount: this.playCount || 0,
    lastPlayedAt: this.lastPlayedAt || null,
    source: this.source,
    storageType: this.storageType || (this.source === 'local' ? 'local' : this.source === 'drive' ? 'drive' : 'external'),
    gridFsId: this.gridFsId || null,
    originalSize: this.originalSize || this.size || 0,
    compressedSize: this.compressedSize || this.size || 0,
    bitrate: this.bitrate || '',
    codec: this.codec || '',
    deduplicated: Boolean(this.deduplicated),
    thumbnail: this.thumbnail,
    streamUrl:
      isStoredGridFs || isStoredLocally
        ? `/api/tracks/${encodeURIComponent(this.id)}/stream`
        : this.streamUrl,
    mimeType: this.mimeType,
    size: this.size,
    uploadedBy: this.uploadedBy || null,
    createdAt: this.createdAt,
  };
};

module.exports = mongoose.model('Track', trackSchema);
