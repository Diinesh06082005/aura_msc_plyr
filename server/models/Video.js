const mongoose = require('mongoose');

const videoSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true },
    artist: { type: String, default: 'Local Video' },
    language: { type: String, default: 'en' },
    filePath: { type: String, required: true },
    fileName: { type: String, required: true },
    mimeType: { type: String, default: 'video/mp4' },
    size: { type: Number, default: 0 },
    views: { type: Number, default: 0 },
    lastWatchedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

videoSchema.methods.toClientJSON = function () {
  return {
    id: this.id,
    title: this.title,
    artist: this.artist,
    language: this.language,
    fileName: this.fileName,
    mimeType: this.mimeType,
    size: this.size,
    views: this.views,
    lastWatchedAt: this.lastWatchedAt,
    streamUrl: `/api/videos/${encodeURIComponent(this.id)}/stream`,
    createdAt: this.createdAt,
  };
};

module.exports = mongoose.model('Video', videoSchema);
