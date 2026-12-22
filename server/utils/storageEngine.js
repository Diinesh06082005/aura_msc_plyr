const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const mongoose = require('mongoose');
const Track = require('../models/Track');

const ATLAS_FREE_LIMIT_BYTES = 512 * 1024 * 1024;
const ATLAS_SOFT_WARN_BYTES = 450 * 1024 * 1024;
const ALLOWED_BITRATES = new Set(['48k', '64k', '96k', 'original']);

function getFfmpegPath() {
  try {
    return require('ffmpeg-static');
  } catch {
    return 'ffmpeg';
  }
}

function getGridFsBucket() {
  if (!mongoose.connection.db) {
    throw new Error('MongoDB connection is not ready for GridFS.');
  }
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, {
    bucketName: 'aura_audio',
  });
}

function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function transcodeToOpus(inputPath, bitrate = '64k') {
  const safeBitrate = ALLOWED_BITRATES.has(bitrate) ? bitrate : '64k';
  if (safeBitrate === 'original') {
    return Promise.resolve({
      outputPath: inputPath,
      mimeType: null,
      codec: 'original',
      bitrate: 'original',
      tempCreated: false,
    });
  }

  const ffmpeg = getFfmpegPath();
  const outPath = path.join(
    os.tmpdir(),
    `aura-opus-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.ogg`
  );

  const args = [
    '-y',
    '-i',
    inputPath,
    '-vn', // strip embedded high-res cover art (stored separately as small thumbnail)
    '-c:a',
    'libopus',
    '-b:a',
    safeBitrate,
    '-vbr',
    'on',
    '-compression_level',
    '10',
    '-application',
    'audio',
    outPath,
  ];

  return new Promise((resolve, reject) => {
    execFile(ffmpeg, args, { timeout: 120000 }, (err, _stdout, stderr) => {
      if (err) {
        if (fs.existsSync(outPath)) fs.unlink(outPath, () => {});
        return reject(new Error(`Opus transcode failed: ${(stderr || err.message).slice(-240)}`));
      }
      resolve({
        outputPath: outPath,
        mimeType: 'audio/ogg; codecs=opus',
        codec: 'opus',
        bitrate: safeBitrate,
        tempCreated: true,
      });
    });
  });
}

async function getGridFsUsage() {
  if (!mongoose.connection.db) return { bytes: 0, fileCount: 0 };
  const coll = mongoose.connection.db.collection('aura_audio.files');
  const agg = await coll
    .aggregate([{ $group: { _id: null, bytes: { $sum: '$length' }, count: { $sum: 1 } } }])
    .toArray();
  return {
    bytes: agg[0]?.bytes || 0,
    fileCount: agg[0]?.count || 0,
    limitBytes: ATLAS_FREE_LIMIT_BYTES,
    softWarnBytes: ATLAS_SOFT_WARN_BYTES,
    usedMB: Number(((agg[0]?.bytes || 0) / (1024 * 1024)).toFixed(2)),
    limitMB: 512,
    usedPercent: Number((((agg[0]?.bytes || 0) / ATLAS_FREE_LIMIT_BYTES) * 100).toFixed(1)),
  };
}

/**
 * Store an audio file inside MongoDB Atlas GridFS with:
 *   1. SHA-256 deduplication (identical uploads reuse existing GridFS blob!)
 *   2. Smart Opus transcoding (70%–85% smaller than MP3!)
 */
async function storeAudioInGridFs(inputPath, { originalName, mimeType, bitrate = '64k' }) {
  const originalSize = fs.statSync(inputPath).size;
  const sha256 = await computeFileSha256(inputPath);

  // Deduplication check — reuse identical audio bytes already in Atlas GridFS
  const existingTrack = await Track.findOne({ sha256, storageType: 'gridfs', gridFsId: { $ne: null } });
  if (existingTrack) {
    return {
      gridFsId: existingTrack.gridFsId,
      sha256,
      originalSize,
      compressedSize: existingTrack.compressedSize || existingTrack.size || originalSize,
      mimeType: existingTrack.mimeType || 'audio/ogg; codecs=opus',
      codec: existingTrack.codec || 'opus',
      bitrate: existingTrack.bitrate || bitrate,
      deduplicated: true,
    };
  }

  // Enforce soft storage limit before uploading new bytes to Atlas 512MB tier
  const usage = await getGridFsUsage();
  if (usage.bytes >= ATLAS_SOFT_WARN_BYTES) {
    throw new Error(
      `Atlas GridFS soft limit reached (${usage.usedMB} MB / 512 MB). Switch upload target to Google Drive or delete old tracks.`
    );
  }

  let encoded;
  let finalPath = inputPath;
  let finalMime = mimeType || 'audio/mpeg';
  let finalCodec = 'original';
  let finalBitrate = 'original';
  let tempToClean = null;

  try {
    encoded = await transcodeToOpus(inputPath, bitrate);
    finalPath = encoded.outputPath;
    if (encoded.tempCreated) tempToClean = encoded.outputPath;
    const encodedSize = fs.statSync(finalPath).size;

    // Only keep transcoded file if it actually saved space
    if (encoded.tempCreated && encodedSize < originalSize) {
      finalMime = encoded.mimeType;
      finalCodec = encoded.codec;
      finalBitrate = encoded.bitrate;
    } else if (encoded.tempCreated) {
      fs.unlink(finalPath, () => {});
      tempToClean = null;
      finalPath = inputPath;
    }

    const compressedSize = fs.statSync(finalPath).size;
    const bucket = getGridFsBucket();
    const uploadFilename =
      finalCodec === 'opus'
        ? `${originalName.replace(/\.[^/.]+$/, '')}.ogg`
        : originalName;

    const uploadStream = bucket.openUploadStream(uploadFilename, {
      contentType: finalMime,
      metadata: { sha256, originalName, originalSize, compressedSize, codec: finalCodec, bitrate: finalBitrate },
    });

    await new Promise((resolve, reject) => {
      fs.createReadStream(finalPath)
        .pipe(uploadStream)
        .on('error', reject)
        .on('finish', resolve);
    });

    return {
      gridFsId: uploadStream.id.toString(),
      sha256,
      originalSize,
      compressedSize,
      mimeType: finalMime,
      codec: finalCodec,
      bitrate: finalBitrate,
      deduplicated: false,
    };
  } finally {
    if (tempToClean && fs.existsSync(tempToClean)) {
      fs.unlink(tempToClean, () => {});
    }
  }
}

async function deleteGridFsIfUnreferenced(gridFsId, excludingTrackId) {
  if (!gridFsId) return false;
  const stillUsed = await Track.countDocuments({
    gridFsId,
    id: { $ne: excludingTrackId },
  });
  if (stillUsed > 0) return false;
  try {
    const bucket = getGridFsBucket();
    await bucket.delete(new mongoose.Types.ObjectId(gridFsId));
    return true;
  } catch {
    return false;
  }
}

async function streamFromGridFs(req, res, track) {
  const bucket = getGridFsBucket();
  const objId = new mongoose.Types.ObjectId(track.gridFsId);
  const files = await mongoose.connection.db
    .collection('aura_audio.files')
    .find({ _id: objId })
    .toArray();

  if (!files || files.length === 0) {
    return res.status(404).json({ error: 'GridFS audio file missing.' });
  }

  const fileDoc = files[0];
  const total = fileDoc.length;
  const contentType = track.mimeType || fileDoc.contentType || 'audio/ogg';
  const range = req.headers.range;

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : total - 1;
    if (Number.isNaN(start) || start >= total || end >= total) {
      return res.status(416).set('Content-Range', `bytes */${total}`).end();
    }
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
    });
    bucket.openDownloadStream(objId, { start, end: end + 1 }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': total,
      'Accept-Ranges': 'bytes',
      'Content-Type': contentType,
    });
    bucket.openDownloadStream(objId).pipe(res);
  }
}

module.exports = {
  storeAudioInGridFs,
  deleteGridFsIfUnreferenced,
  streamFromGridFs,
  getGridFsUsage,
  transcodeToOpus,
  ATLAS_FREE_LIMIT_BYTES,
};
