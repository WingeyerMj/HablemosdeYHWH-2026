/**
 * Utilidad sin dependencias externas para:
 * 1. Extraer la carátula incrustada (ID3v2 APIC/PIC en MP3, covr en M4A/MP4, PICTURE en FLAC)
 * 2. Incrustar una carátula (JPEG/PNG) como etiqueta ID3v2.3 APIC dentro de un archivo MP3
 *    para que al descargarse muestre la portada en Windows Explorer, celulares y reproductores.
 */
const fs = require('fs');
const path = require('path');

function detectImageType(buf) {
    if (!buf || buf.length < 12) return null;
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
        return { ext: '.jpg', mime: 'image/jpeg' };
    }
    if (
        buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
        buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
    ) {
        return { ext: '.png', mime: 'image/png' };
    }
    if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
        return { ext: '.webp', mime: 'image/webp' };
    }
    const gifHdr = buf.subarray(0, 6).toString('ascii');
    if (gifHdr === 'GIF87a' || gifHdr === 'GIF89a') {
        return { ext: '.gif', mime: 'image/gif' };
    }
    return null;
}

function findImageStart(buf) {
    if (!buf || buf.length < 12) return null;
    const direct = detectImageType(buf);
    if (direct) return { buffer: buf, ...direct };
    // Buscar firma JPEG/PNG dentro de los primeros 64 bytes por si hubiera padding nulo extra
    const scanLimit = Math.min(buf.length - 12, 64);
    for (let i = 1; i <= scanLimit; i++) {
        const sub = buf.subarray(i);
        const found = detectImageType(sub);
        if (found) return { buffer: sub, ...found };
    }
    return null;
}

function readSynchsafeInt(buf, offset) {
    return (
        ((buf[offset] & 0x7f) << 21) |
        ((buf[offset + 1] & 0x7f) << 14) |
        ((buf[offset + 2] & 0x7f) << 7) |
        (buf[offset + 3] & 0x7f)
    );
}

function writeSynchsafeInt(value) {
    const out = Buffer.alloc(4);
    out[0] = (value >>> 21) & 0x7f;
    out[1] = (value >>> 14) & 0x7f;
    out[2] = (value >>> 7) & 0x7f;
    out[3] = value & 0x7f;
    return out;
}

function undoUnsync(buf) {
    const out = [];
    for (let i = 0; i < buf.length; i++) {
        out.push(buf[i]);
        if (buf[i] === 0xff && i + 1 < buf.length && buf[i + 1] === 0x00) {
            i++;
        }
    }
    return Buffer.from(out);
}

function skipTerminatedString(buf, offset, encoding) {
    if (encoding === 1 || encoding === 2) {
        // UTF-16: buscar 0x00 0x00 alineado de a 2 bytes
        for (let i = offset; i + 1 < buf.length; i += 2) {
            if (buf[i] === 0x00 && buf[i + 1] === 0x00) {
                return i + 2;
            }
        }
        return buf.length;
    }
    const zeroIdx = buf.indexOf(0x00, offset);
    return zeroIdx === -1 ? buf.length : zeroIdx + 1;
}

function parseApicFrame(frameData) {
    if (!frameData || frameData.length < 16) return null;
    const encoding = frameData[0];
    const mimeEnd = frameData.indexOf(0x00, 1);
    if (mimeEnd === -1 || mimeEnd + 2 >= frameData.length) return null;
    const pictureType = frameData[mimeEnd + 1];
    const imgOffset = skipTerminatedString(frameData, mimeEnd + 2, encoding);
    if (imgOffset >= frameData.length) return null;
    const img = findImageStart(frameData.subarray(imgOffset));
    if (!img) return null;
    return { ...img, pictureType };
}

function parsePicFrameV22(frameData) {
    if (!frameData || frameData.length < 16) return null;
    const encoding = frameData[0];
    // 3 bytes format (JPG/PNG), 1 byte pictureType
    const pictureType = frameData[4];
    const imgOffset = skipTerminatedString(frameData, 5, encoding);
    if (imgOffset >= frameData.length) return null;
    const img = findImageStart(frameData.subarray(imgOffset));
    if (!img) return null;
    return { ...img, pictureType };
}

function extractCoverFromId3(fileBuf) {
    if (!fileBuf || fileBuf.length < 10 || fileBuf.subarray(0, 3).toString('ascii') !== 'ID3') {
        return null;
    }
    const version = fileBuf[3];
    const flags = fileBuf[5];
    const tagSize = readSynchsafeInt(fileBuf, 6);
    const tagEnd = Math.min(fileBuf.length, 10 + tagSize);
    let body = fileBuf.subarray(10, tagEnd);

    if ((flags & 0x80) && version < 4) {
        body = undoUnsync(body);
    }

    let pos = 0;
    if (flags & 0x40) {
        if (version === 3 && body.length >= 4) {
            const extSize = body.readUInt32BE(0);
            pos += 4 + extSize;
        } else if (version === 4 && body.length >= 4) {
            const extSize = readSynchsafeInt(body, 0);
            pos += extSize;
        }
    }

    let bestCover = null;

    if (version === 2) {
        while (pos + 6 <= body.length) {
            const id = body.subarray(pos, pos + 3).toString('ascii');
            if (!/^[A-Z0-9]{3}$/.test(id)) break;
            const size = (body[pos + 3] << 16) | (body[pos + 4] << 8) | body[pos + 5];
            pos += 6;
            if (size <= 0 || pos + size > body.length) break;
            if (id === 'PIC') {
                const parsed = parsePicFrameV22(body.subarray(pos, pos + size));
                if (parsed) {
                    if (parsed.pictureType === 3) return parsed;
                    if (!bestCover) bestCover = parsed;
                }
            }
            pos += size;
        }
        return bestCover;
    }

    if (version === 3 || version === 4) {
        while (pos + 10 <= body.length) {
            const id = body.subarray(pos, pos + 4).toString('ascii');
            if (!/^[A-Z0-9]{4}$/.test(id)) break;
            let size = version === 4 ? readSynchsafeInt(body, pos + 4) : body.readUInt32BE(pos + 4);
            // Fallback por si un codificador escribió tamaño entero normal en ID3v2.4
            if (version === 4 && (pos + 10 + size > body.length || size <= 0)) {
                const rawSize = body.readUInt32BE(pos + 4);
                if (rawSize > 0 && pos + 10 + rawSize <= body.length) {
                    size = rawSize;
                }
            }
            const frameFlags = body.readUInt16BE(pos + 8);
            pos += 10;
            if (size <= 0 || pos + size > body.length) break;

            if (id === 'APIC') {
                let frameData = body.subarray(pos, pos + size);
                if (version === 4) {
                    if (frameFlags & 0x0001) {
                        frameData = frameData.subarray(4);
                    }
                    if ((frameFlags & 0x0002) || (flags & 0x80)) {
                        frameData = undoUnsync(frameData);
                    }
                }
                const parsed = parseApicFrame(frameData);
                if (parsed) {
                    if (parsed.pictureType === 3) return parsed;
                    if (!bestCover) bestCover = parsed;
                }
            }
            pos += size;
        }
    }

    return bestCover;
}

function extractCoverFromMp4(fileBuf) {
    if (!fileBuf || fileBuf.length < 16 || fileBuf.subarray(4, 8).toString('ascii') !== 'ftyp') {
        return null;
    }

    const containers = new Set(['moov', 'udta', 'meta', 'ilst', 'covr']);

    function walk(start, end) {
        let pos = start;
        while (pos + 8 <= end) {
            let size = fileBuf.readUInt32BE(pos);
            const type = fileBuf.subarray(pos + 4, pos + 8).toString('ascii');
            let headerSize = 8;
            if (size === 1) {
                if (pos + 16 > end) break;
                size = Number(fileBuf.readBigUInt64BE(pos + 8));
                headerSize = 16;
            } else if (size === 0) {
                size = end - pos;
            }
            if (size < headerSize || pos + size > end) break;

            const boxEnd = pos + size;
            if (type === 'data') {
                const payloadStart = pos + headerSize + 8; // 4 bytes dataType + 4 bytes locale
                if (payloadStart < boxEnd) {
                    const img = findImageStart(fileBuf.subarray(payloadStart, boxEnd));
                    if (img) return img;
                }
            } else if (containers.has(type)) {
                const childStart = pos + headerSize + (type === 'meta' ? 4 : 0);
                if (childStart < boxEnd) {
                    const found = walk(childStart, boxEnd);
                    if (found) return found;
                }
            }
            pos = boxEnd;
        }
        return null;
    }

    return walk(0, fileBuf.length);
}

function extractCoverFromFlac(fileBuf) {
    if (!fileBuf || fileBuf.length < 12 || fileBuf.subarray(0, 4).toString('ascii') !== 'fLaC') {
        return null;
    }
    let pos = 4;
    while (pos + 4 <= fileBuf.length) {
        const header = fileBuf[pos];
        const isLast = (header & 0x80) !== 0;
        const type = header & 0x7f;
        const len = (fileBuf[pos + 1] << 16) | (fileBuf[pos + 2] << 8) | fileBuf[pos + 3];
        pos += 4;
        if (pos + len > fileBuf.length) break;

        if (type === 6 && len > 32) {
            const block = fileBuf.subarray(pos, pos + len);
            let p = 4; // picture type
            const mimeLen = block.readUInt32BE(p); p += 4 + mimeLen;
            if (p + 4 <= block.length) {
                const descLen = block.readUInt32BE(p); p += 4 + descLen + 16;
                if (p + 4 <= block.length) {
                    const dataLen = block.readUInt32BE(p); p += 4;
                    if (p + dataLen <= block.length) {
                        const img = findImageStart(block.subarray(p, p + dataLen));
                        if (img) return img;
                    }
                }
            }
        }
        pos += len;
        if (isLast) break;
    }
    return null;
}

/**
 * Extrae la carátula incrustada de un archivo de audio (MP3, M4A/MP4, FLAC).
 * Devuelve { buffer, ext, mime } o null si no tiene carátula.
 */
function extractCoverFromAudioBuffer(fileBuf) {
    if (!fileBuf || fileBuf.length < 16) return null;
    if (fileBuf.subarray(0, 3).toString('ascii') === 'ID3') {
        return extractCoverFromId3(fileBuf);
    }
    if (fileBuf.subarray(4, 8).toString('ascii') === 'ftyp') {
        return extractCoverFromMp4(fileBuf);
    }
    if (fileBuf.subarray(0, 4).toString('ascii') === 'fLaC') {
        return extractCoverFromFlac(fileBuf);
    }
    return null;
}

async function extractAndSaveCoverFromAudio(audioFilePath, destDir) {
    if (!audioFilePath || !fs.existsSync(audioFilePath)) return null;
    try {
        const stat = await fs.promises.stat(audioFilePath);
        // Evitar leer archivos gigantes completos en memoria si no es necesario;
        // para MP3/FLAC la portada está al principio; para MP4 puede estar al principio o al final.
        const maxRead = Math.min(stat.size, 30 * 1024 * 1024);
        let fileBuf;
        if (stat.size <= maxRead) {
            fileBuf = await fs.promises.readFile(audioFilePath);
        } else {
            const handle = await fs.promises.open(audioFilePath, 'r');
            try {
                fileBuf = Buffer.alloc(12 * 1024 * 1024);
                const { bytesRead } = await handle.read(fileBuf, 0, fileBuf.length, 0);
                fileBuf = fileBuf.subarray(0, bytesRead);
            } finally {
                await handle.close();
            }
        }

        const cover = extractCoverFromAudioBuffer(fileBuf);
        if (!cover || !cover.buffer || cover.buffer.length < 64) return null;

        if (!fs.existsSync(destDir)) {
            await fs.promises.mkdir(destDir, { recursive: true });
        }
        const filename = `cover-${Date.now()}-${Math.round(Math.random() * 1e9)}${cover.ext}`;
        const outPath = path.join(destDir, filename);
        await fs.promises.writeFile(outPath, cover.buffer);
        return { filename, filePath: outPath, mime: cover.mime, ext: cover.ext };
    } catch (err) {
        console.warn('⚠️ No se pudo extraer carátula incrustada del audio:', err.message);
        return null;
    }
}

function buildId3v23TextFrame(frameId, text) {
    if (!text) return null;
    const bom = Buffer.from([0x01, 0xff, 0xfe]); // UTF-16LE con BOM (compatible con Windows Explorer y tildes/ñ)
    const strBuf = Buffer.from(String(text), 'utf16le');
    const payload = Buffer.concat([bom, strBuf]);
    const header = Buffer.alloc(10);
    header.write(frameId, 0, 4, 'ascii');
    header.writeUInt32BE(payload.length, 4);
    header.writeUInt16BE(0, 8);
    return Buffer.concat([header, payload]);
}

function buildId3v23UsltFrame(lyrics) {
    if (!lyrics || !String(lyrics).trim()) return null;
    const lang = Buffer.from('spa', 'ascii');
    const bomDesc = Buffer.from([0xff, 0xfe, 0x00, 0x00]); // descripción vacía UTF-16LE terminada en nulo
    const bomText = Buffer.from([0xff, 0xfe]);
    const textBuf = Buffer.from(String(lyrics).trim(), 'utf16le');
    const payload = Buffer.concat([Buffer.from([0x01]), lang, bomDesc, bomText, textBuf]);
    const header = Buffer.alloc(10);
    header.write('USLT', 0, 4, 'ascii');
    header.writeUInt32BE(payload.length, 4);
    header.writeUInt16BE(0, 8);
    return Buffer.concat([header, payload]);
}

function buildId3v23ApicFrame(imgBuf, mime) {
    const mimeBuf = Buffer.from(mime + '\0', 'ascii');
    const payload = Buffer.concat([
        Buffer.from([0x00]),     // encoding ISO-8859-1
        mimeBuf,                 // MIME type null-terminated
        Buffer.from([0x03]),     // 0x03 = Cover (front)
        Buffer.from([0x00]),     // descripción vacía null-terminated
        imgBuf
    ]);
    const header = Buffer.alloc(10);
    header.write('APIC', 0, 4, 'ascii');
    header.writeUInt32BE(payload.length, 4);
    header.writeUInt16BE(0, 8);
    return Buffer.concat([header, payload]);
}

/**
 * Incrusta la carátula (JPEG/PNG) y metadatos básicos en un archivo MP3 usando ID3v2.3.
 * Así el MP3 descargado conserva la carátula visible en Windows Explorer, celulares y reproductores.
 */
async function embedCoverIntoMp3(mp3Path, imagePath, meta = {}) {
    if (!mp3Path || !imagePath) return false;
    const ext = path.extname(mp3Path).toLowerCase();
    if (ext !== '.mp3' && ext !== '.mpeg') return false;
    if (!fs.existsSync(mp3Path) || !fs.existsSync(imagePath)) return false;

    try {
        const imgBuf = await fs.promises.readFile(imagePath);
        const imgInfo = detectImageType(imgBuf);
        // Windows Explorer y reproductores estándar muestran mejor JPEG y PNG en APIC
        if (!imgInfo || (imgInfo.mime !== 'image/jpeg' && imgInfo.mime !== 'image/png')) {
            return false;
        }

        const mp3Buf = await fs.promises.readFile(mp3Path);
        let audioStart = 0;

        // Saltar etiqueta ID3v2 previa si existe (incluso si hay más de una encadenada)
        while (audioStart + 10 <= mp3Buf.length && mp3Buf.subarray(audioStart, audioStart + 3).toString('ascii') === 'ID3') {
            const flags = mp3Buf[audioStart + 5];
            const tagSize = readSynchsafeInt(mp3Buf, audioStart + 6);
            const footerSize = (flags & 0x10) ? 10 : 0;
            const nextStart = audioStart + 10 + tagSize + footerSize;
            if (nextStart <= audioStart || nextStart > mp3Buf.length) break;
            audioStart = nextStart;
        }

        const audioFrames = mp3Buf.subarray(audioStart);
        const frames = [];
        if (meta.title) frames.push(buildId3v23TextFrame('TIT2', meta.title));
        if (meta.artist) frames.push(buildId3v23TextFrame('TPE1', meta.artist));
        frames.push(buildId3v23TextFrame('TALB', meta.album || 'Hablemos de YHWH'));
        if (meta.lyrics) frames.push(buildId3v23UsltFrame(meta.lyrics));
        frames.push(buildId3v23ApicFrame(imgBuf, imgInfo.mime));

        const framesBuf = Buffer.concat(frames.filter(Boolean));
        const id3Header = Buffer.concat([
            Buffer.from('ID3', 'ascii'),
            Buffer.from([0x03, 0x00, 0x00]), // ID3v2.3.0, sin flags
            writeSynchsafeInt(framesBuf.length)
        ]);

        const finalBuf = Buffer.concat([id3Header, framesBuf, audioFrames]);
        const tmpPath = `${mp3Path}.tmp-${Date.now()}`;
        await fs.promises.writeFile(tmpPath, finalBuf);
        await fs.promises.rename(tmpPath, mp3Path);
        return true;
    } catch (err) {
        console.warn('⚠️ No se pudo incrustar carátula en MP3:', err.message);
        return false;
    }
}

module.exports = {
    detectImageType,
    extractCoverFromAudioBuffer,
    extractAndSaveCoverFromAudio,
    embedCoverIntoMp3
};
