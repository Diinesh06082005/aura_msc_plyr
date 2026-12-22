const fs = require('fs');
const path = require('path');

function readSyncSafeInt(buf, offset) {
  return (
    ((buf[offset] & 0x7f) << 21) |
    ((buf[offset + 1] & 0x7f) << 14) |
    ((buf[offset + 2] & 0x7f) << 7) |
    (buf[offset + 3] & 0x7f)
  );
}

function decodeText(encoding, data) {
  if (!data || data.length === 0) return '';
  let str = '';
  if (encoding === 0) {
    str = data.toString('latin1');
  } else if (encoding === 1) {
    // UTF-16 with BOM
    if (data.length >= 2 && data[0] === 0xff && data[1] === 0xfe) {
      str = data.subarray(2).toString('utf16le');
    } else if (data.length >= 2 && data[0] === 0xfe && data[1] === 0xff) {
      const swapped = Buffer.from(data.subarray(2));
      for (let i = 0; i + 1 < swapped.length; i += 2) {
        const tmp = swapped[i];
        swapped[i] = swapped[i + 1];
        swapped[i + 1] = tmp;
      }
      str = swapped.toString('utf16le');
    } else {
      str = data.toString('utf16le');
    }
  } else if (encoding === 2) {
    const swapped = Buffer.from(data);
    for (let i = 0; i + 1 < swapped.length; i += 2) {
      const tmp = swapped[i];
      swapped[i] = swapped[i + 1];
      swapped[i + 1] = tmp;
    }
    str = swapped.toString('utf16le');
  } else {
    str = data.toString('utf8');
  }
  return str.replace(/\0/g, '').trim();
}

function findNullTerminator(buf, start, encoding) {
  if (encoding === 1 || encoding === 2) {
    for (let i = start; i + 1 < buf.length; i += 2) {
      if (buf[i] === 0 && buf[i + 1] === 0) return i;
    }
    return buf.length;
  }
  const idx = buf.indexOf(0, start);
  return idx === -1 ? buf.length : idx;
}

function mimeToExt(mime) {
  const m = (mime || '').toLowerCase();
  if (m.includes('png')) return '.png';
  if (m.includes('webp')) return '.webp';
  if (m.includes('gif')) return '.gif';
  return '.jpg';
}

function parseId3v2(filePath) {
  const result = { title: '', artist: '', album: '', genre: '', picture: null };
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const header = Buffer.alloc(10);
    const bytesRead = fs.readSync(fd, header, 0, 10, 0);
    if (bytesRead < 10 || header.toString('ascii', 0, 3) !== 'ID3') return result;

    const major = header[3];
    const tagSize = readSyncSafeInt(header, 6);
    if (tagSize <= 0 || tagSize > 25 * 1024 * 1024) return result;

    const tagBuf = Buffer.alloc(tagSize);
    fs.readSync(fd, tagBuf, 0, tagSize, 10);

    let offset = 0;
    // Skip extended header if present
    if ((header[5] & 0x40) !== 0 && tagBuf.length >= 4) {
      const extSize = major === 4 ? readSyncSafeInt(tagBuf, 0) : tagBuf.readUInt32BE(0);
      offset = major === 4 ? extSize : extSize + 4;
    }

    while (offset + (major === 2 ? 6 : 10) <= tagBuf.length) {
      let frameId;
      let frameSize;
      let headerLen;

      if (major === 2) {
        frameId = tagBuf.toString('ascii', offset, offset + 3);
        frameSize = (tagBuf[offset + 3] << 16) | (tagBuf[offset + 4] << 8) | tagBuf[offset + 5];
        headerLen = 6;
      } else {
        frameId = tagBuf.toString('ascii', offset, offset + 4);
        frameSize =
          major === 4 ? readSyncSafeInt(tagBuf, offset + 4) : tagBuf.readUInt32BE(offset + 4);
        headerLen = 10;
      }

      if (!frameId || /^[\0\s]+$/.test(frameId) || frameSize <= 0) break;
      const dataStart = offset + headerLen;
      const dataEnd = Math.min(tagBuf.length, dataStart + frameSize);
      const data = tagBuf.subarray(dataStart, dataEnd);
      offset = dataEnd;

      if (frameId === 'TIT2' || frameId === 'TT2') {
        result.title = decodeText(data[0], data.subarray(1));
      } else if (frameId === 'TPE1' || frameId === 'TP1') {
        result.artist = decodeText(data[0], data.subarray(1));
      } else if (frameId === 'TALB' || frameId === 'TAL') {
        result.album = decodeText(data[0], data.subarray(1));
      } else if (frameId === 'TCON' || frameId === 'TCO') {
        result.genre = decodeText(data[0], data.subarray(1));
      } else if ((frameId === 'APIC' || frameId === 'PIC') && !result.picture && data.length > 16) {
        const encoding = data[0];
        if (frameId === 'PIC') {
          const fmt = data.toString('ascii', 1, 4).toLowerCase();
          const mime = fmt === 'png' ? 'image/png' : 'image/jpeg';
          const descEnd = findNullTerminator(data, 5, encoding);
          const sepLen = encoding === 1 || encoding === 2 ? 2 : 1;
          const imgData = data.subarray(descEnd + sepLen);
          if (imgData.length > 64) {
            result.picture = { mime, ext: mimeToExt(mime), data: Buffer.from(imgData) };
          }
        } else {
          const mimeEnd = data.indexOf(0, 1);
          if (mimeEnd > 1) {
            const mime = data.toString('latin1', 1, mimeEnd) || 'image/jpeg';
            const descStart = mimeEnd + 2; // skip null + picture type byte
            const descEnd = findNullTerminator(data, descStart, encoding);
            const sepLen = encoding === 1 || encoding === 2 ? 2 : 1;
            const imgData = data.subarray(descEnd + sepLen);
            if (imgData.length > 64) {
              result.picture = { mime, ext: mimeToExt(mime), data: Buffer.from(imgData) };
            }
          }
        }
      }
    }
  } catch {
    // ignore malformed tags
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
  return result;
}

function extractAndSaveMetadata(audioPath, coversDir, trackId) {
  const tags = parseId3v2(audioPath);
  let thumbnail = null;
  if (tags.picture && tags.picture.data.length > 64) {
    if (!fs.existsSync(coversDir)) fs.mkdirSync(coversDir, { recursive: true });
    const safeId = trackId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const coverFile = `${safeId}${tags.picture.ext}`;
    fs.writeFileSync(path.join(coversDir, coverFile), tags.picture.data);
    thumbnail = `/uploads/covers/${coverFile}`;
  }
  return {
    title: tags.title || '',
    artist: tags.artist || '',
    album: tags.album || '',
    genre: tags.genre || '',
    thumbnail,
  };
}

module.exports = { parseId3v2, extractAndSaveMetadata };
