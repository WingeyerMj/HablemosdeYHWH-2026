const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

let sharp = null;
try {
    sharp = require('sharp');
} catch (e) {
    sharp = null;
}

const CACHE_DIR = path.join(os.tmpdir(), 'hablemos-og-cache');
const ALLOWED_ROOTS = [
    path.resolve(__dirname, '../../public'),
    path.resolve(__dirname, '../../../public')
];
const RASTER_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg']);
const MAX_OG_BYTES = 280 * 1024; // WhatsApp / Meta Open Graph friendly (< 300 KB)

function resolveLocalPublicImage(relUrl) {
    if (!relUrl || typeof relUrl !== 'string') return null;
    const raw = relUrl.split('?')[0].split('#')[0].trim();
    if (!raw || /^https?:\/\//i.test(raw) || raw.includes('\0') || raw.includes('\\')) return null;

    let decoded;
    try {
        decoded = decodeURIComponent(raw);
    } catch (e) {
        return null;
    }

    const segments = decoded.split('/').filter(Boolean);
    if (segments.some(s => s === '..' || s.startsWith('.'))) return null;

    const relPath = segments.join('/');
    if (!/^(uploads|assets)\//i.test(relPath)) return null;

    const ext = path.extname(relPath).toLowerCase();
    if (!RASTER_EXTS.has(ext)) return null;

    for (const root of ALLOWED_ROOTS) {
        try {
            const realRoot = fs.realpathSync(root);
            const candidate = path.resolve(realRoot, relPath);
            const relative = path.relative(realRoot, candidate);
            if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) continue;
            const realFile = fs.realpathSync(candidate);
            const realRel = path.relative(realRoot, realFile);
            if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) continue;
            if (fs.statSync(realFile).isFile()) {
                return realFile;
            }
        } catch (e) {
            // Probar siguiente raíz
        }
    }
    return null;
}

async function getOptimizedOgImage(relUrl) {
    const diskPath = resolveLocalPublicImage(relUrl);
    if (!diskPath) return null;

    const stat = await fs.promises.stat(diskPath);
    const ext = path.extname(diskPath).toLowerCase();

    if (!sharp) {
        return { buffer: await fs.promises.readFile(diskPath), contentType: ext === '.png' ? 'image/png' : 'image/jpeg' };
    }

    await fs.promises.mkdir(CACHE_DIR, { recursive: true });
    const cacheKey = crypto
        .createHash('sha1')
        .update(`${diskPath}:${stat.size}:${stat.mtimeMs}`)
        .digest('hex');
    const cacheFile = path.join(CACHE_DIR, `${cacheKey}.jpg`);

    try {
        const cached = await fs.promises.readFile(cacheFile);
        if (cached && cached.length > 0) {
            return { buffer: cached, contentType: 'image/jpeg' };
        }
    } catch (e) {}

    // Redimensionar para vista previa social (WhatsApp/Facebook/Telegram) manteniendo la imagen completa sin recorte
    let quality = 84;
    let width = 1200;
    let outBuf = null;

    for (let attempt = 0; attempt < 4; attempt++) {
        outBuf = await sharp(diskPath)
            .rotate()
            .resize({ width, height: 1200, fit: 'inside', withoutEnlargement: true })
            .flatten({ background: '#140f0a' })
            .jpeg({ quality, mozjpeg: true, progressive: true })
            .toBuffer();

        if (outBuf.length <= MAX_OG_BYTES) break;
        quality = Math.max(58, quality - 10);
        width = Math.max(720, width - 180);
    }

    fs.promises.writeFile(cacheFile, outBuf).catch(() => {});
    return { buffer: outBuf, contentType: 'image/jpeg' };
}

function buildOgImageUrl(rawImg, origin) {
    if (!rawImg || typeof rawImg !== 'string') return `${origin}/assets/img/pagina/og-share.jpg`;
    const clean = rawImg.trim();
    if (!clean) return `${origin}/assets/img/pagina/og-share.jpg`;
    if (/^https?:\/\//i.test(clean)) return clean;

    const normalized = clean.startsWith('/') ? clean : '/' + clean;
    const basePart = normalized.split('?')[0].toLowerCase();
    const ext = path.extname(basePart);
    if (RASTER_EXTS.has(ext) && /^\/(uploads|assets)\//i.test(basePart)) {
        return `${origin}/og-preview?src=${encodeURIComponent(normalized)}`;
    }
    return `${origin}${normalized}`;
}

module.exports = {
    resolveLocalPublicImage,
    getOptimizedOgImage,
    buildOgImageUrl
};
