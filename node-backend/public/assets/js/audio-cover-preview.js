/**
 * Previsualización instantánea de carátula al subir música:
 * - Si el usuario elige un MP3/M4A que ya tiene carátula incrustada (ID3v2 APIC/PIC o MP4 covr),
 *   la detecta y la muestra en vivo antes de guardar.
 * - Si el usuario elige una imagen de portada manualmente, la previsualiza al instante.
 */
(function () {
    'use strict';

    function detectImageMime(bytes) {
        if (!bytes || bytes.length < 12) return null;
        if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
        if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
        if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
            bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
        if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
        return null;
    }

    function findImageSlice(bytes) {
        const direct = detectImageMime(bytes);
        if (direct) return { bytes, mime: direct };
        const lim = Math.min(bytes.length - 12, 64);
        for (let i = 1; i <= lim; i++) {
            const sub = bytes.subarray(i);
            const m = detectImageMime(sub);
            if (m) return { bytes: sub, mime: m };
        }
        return null;
    }

    function synchsafe(b, o) {
        return ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);
    }

    function u32(b, o) {
        return ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
    }

    function ascii(b, s, n) {
        let out = '';
        for (let i = 0; i < n && s + i < b.length; i++) out += String.fromCharCode(b[s + i]);
        return out;
    }

    function skipTerm(b, off, enc) {
        if (enc === 1 || enc === 2) {
            for (let i = off; i + 1 < b.length; i += 2) {
                if (b[i] === 0 && b[i + 1] === 0) return i + 2;
            }
            return b.length;
        }
        for (let i = off; i < b.length; i++) {
            if (b[i] === 0) return i + 1;
        }
        return b.length;
    }

    function extractCoverFromBytes(bytes) {
        if (!bytes || bytes.length < 16) return null;

        // 1. ID3v2 (MP3)
        if (ascii(bytes, 0, 3) === 'ID3') {
            const ver = bytes[3];
            const flags = bytes[5];
            const tagSize = synchsafe(bytes, 6);
            const end = Math.min(bytes.length, 10 + tagSize);
            const body = bytes.subarray(10, end);
            let pos = 0;
            if (flags & 0x40) {
                pos += ver === 3 ? (4 + u32(body, 0)) : synchsafe(body, 0);
            }
            let fallback = null;
            if (ver === 2) {
                while (pos + 6 <= body.length) {
                    const id = ascii(body, pos, 3);
                    if (!/^[A-Z0-9]{3}$/.test(id)) break;
                    const sz = (body[pos + 3] << 16) | (body[pos + 4] << 8) | body[pos + 5];
                    pos += 6;
                    if (sz <= 0 || pos + sz > body.length) break;
                    if (id === 'PIC') {
                        const fd = body.subarray(pos, pos + sz);
                        const picType = fd[4];
                        const imgOff = skipTerm(fd, 5, fd[0]);
                        const found = findImageSlice(fd.subarray(imgOff));
                        if (found) {
                            if (picType === 3) return found;
                            if (!fallback) fallback = found;
                        }
                    }
                    pos += sz;
                }
                return fallback;
            }
            if (ver === 3 || ver === 4) {
                while (pos + 10 <= body.length) {
                    const id = ascii(body, pos, 4);
                    if (!/^[A-Z0-9]{4}$/.test(id)) break;
                    let sz = ver === 4 ? synchsafe(body, pos + 4) : u32(body, pos + 4);
                    if (ver === 4 && (pos + 10 + sz > body.length || sz <= 0)) {
                        const alt = u32(body, pos + 4);
                        if (alt > 0 && pos + 10 + alt <= body.length) sz = alt;
                    }
                    const fFlags = (body[pos + 8] << 8) | body[pos + 9];
                    pos += 10;
                    if (sz <= 0 || pos + sz > body.length) break;
                    if (id === 'APIC') {
                        let fd = body.subarray(pos, pos + sz);
                        if (ver === 4 && (fFlags & 0x0001)) fd = fd.subarray(4);
                        const enc = fd[0];
                        let mimeEnd = -1;
                        for (let i = 1; i < fd.length; i++) {
                            if (fd[i] === 0) { mimeEnd = i; break; }
                        }
                        if (mimeEnd > 0 && mimeEnd + 2 < fd.length) {
                            const picType = fd[mimeEnd + 1];
                            const imgOff = skipTerm(fd, mimeEnd + 2, enc);
                            const found = findImageSlice(fd.subarray(imgOff));
                            if (found) {
                                if (picType === 3) return found;
                                if (!fallback) fallback = found;
                            }
                        }
                    }
                    pos += sz;
                }
                return fallback;
            }
        }

        // 2. MP4 / M4A (covr)
        if (ascii(bytes, 4, 4) === 'ftyp') {
            const containers = { moov: 1, udta: 1, meta: 1, ilst: 1, covr: 1 };
            function walk(s, e) {
                let p = s;
                while (p + 8 <= e) {
                    let sz = u32(bytes, p);
                    const tp = ascii(bytes, p + 4, 4);
                    let hdr = 8;
                    if (sz === 1 && p + 16 <= e) {
                        sz = u32(bytes, p + 12);
                        hdr = 16;
                    } else if (sz === 0) {
                        sz = e - p;
                    }
                    if (sz < hdr || p + sz > e) break;
                    const boxEnd = p + sz;
                    if (tp === 'data') {
                        const found = findImageSlice(bytes.subarray(p + hdr + 8, boxEnd));
                        if (found) return found;
                    } else if (containers[tp]) {
                        const found = walk(p + hdr + (tp === 'meta' ? 4 : 0), boxEnd);
                        if (found) return found;
                    }
                    p = boxEnd;
                }
                return null;
            }
            return walk(0, bytes.length);
        }

        return null;
    }

    function setupMusicCoverPreview(form) {
        if (!form || form.dataset.coverPreviewReady) return;
        form.dataset.coverPreviewReady = '1';

        const audioInput = form.querySelector('input[name="audio_file"]');
        const coverInput = form.querySelector('input[name="cover_image_file"]');
        const titleInput = form.querySelector('input[name="title"]');
        const previewImg = form.querySelector('.music-cover-preview-img');
        const previewFallback = form.querySelector('.music-cover-preview-fallback');
        const statusEl = form.querySelector('.music-cover-preview-status');

        const lyricsArea = form.querySelector('textarea[name="lyrics"]');
        const lyricsTxtInput = form.querySelector('.music-lyrics-txt-input');
        const lyricsCounter = form.querySelector('.music-lyrics-counter');
        const lyricsStatus = form.querySelector('.music-lyrics-status');

        function refreshLyricsCounter() {
            if (!lyricsArea || !lyricsCounter) return;
            const lines = lyricsArea.value.split(/\r?\n/).filter(l => l.trim().length > 0).length;
            lyricsCounter.textContent = lines + (lines === 1 ? ' línea' : ' líneas');
        }
        if (lyricsArea) {
            refreshLyricsCounter();
            lyricsArea.addEventListener('input', refreshLyricsCounter);
        }
        if (lyricsTxtInput && lyricsArea) {
            lyricsTxtInput.addEventListener('change', function () {
                const file = this.files && this.files[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = function (ev) {
                    const txt = typeof ev.target.result === 'string' ? ev.target.result : '';
                    lyricsArea.value = txt.replace(/^\uFEFF/, '').trim();
                    refreshLyricsCounter();
                    if (lyricsStatus) {
                        lyricsStatus.innerHTML = '<span class="text-success fw-semibold"><i class="bi bi-check-circle-fill me-1"></i>Letra cargada desde "' + file.name.replace(/[<>&"]/g, '') + '". Revisa el texto y guarda la canción.</span>';
                    }
                };
                reader.readAsText(file, 'UTF-8');
            });
        }

        if (!previewImg || !statusEl) return;

        let lastObjectUrl = null;
        function setPreview(url, statusHtml) {
            if (lastObjectUrl && lastObjectUrl !== url) {
                try { URL.revokeObjectURL(lastObjectUrl); } catch (e) {}
                lastObjectUrl = null;
            }
            if (url && url.startsWith('blob:')) lastObjectUrl = url;

            if (url) {
                previewImg.src = url;
                previewImg.classList.remove('d-none');
                if (previewFallback) previewFallback.classList.add('d-none');
            } else {
                previewImg.classList.add('d-none');
                if (previewFallback) previewFallback.classList.remove('d-none');
            }
            statusEl.innerHTML = statusHtml;
        }

        if (coverInput) {
            coverInput.addEventListener('change', function () {
                const file = this.files && this.files[0];
                if (!file) return;
                const url = URL.createObjectURL(file);
                setPreview(
                    url,
                    '<span class="text-success fw-semibold"><i class="bi bi-check-circle-fill me-1"></i>Portada elegida. También se incrustará en el MP3.</span>'
                );
            });
        }

        if (audioInput) {
            audioInput.addEventListener('change', async function () {
                const file = this.files && this.files[0];
                if (!file) return;

                // Si el título está vacío, sugerir el nombre del archivo sin extensión
                if (titleInput && !titleInput.value.trim()) {
                    const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[_]+/g, ' ').trim();
                    if (cleanName) titleInput.value = cleanName;
                }

                // Si el usuario ya eligió manualmente una portada, respetarla
                if (coverInput && coverInput.files && coverInput.files.length > 0) return;

                try {
                    const slice = file.slice(0, Math.min(file.size, 8 * 1024 * 1024));
                    const buf = await slice.arrayBuffer();
                    const found = extractCoverFromBytes(new Uint8Array(buf));
                    if (found) {
                        const blob = new Blob([found.bytes], { type: found.mime });
                        const url = URL.createObjectURL(blob);
                        setPreview(
                            url,
                            '<span class="text-success fw-semibold"><i class="bi bi-stars me-1"></i>¡Carátula detectada dentro del audio! Se guardará automáticamente.</span>'
                        );
                    } else if (!previewImg.dataset.existingCover) {
                        setPreview(
                            '',
                            '<span class="text-white-50"><i class="bi bi-info-circle me-1"></i>Este audio no trae carátula incrustada. Puedes subir una imagen aquí y se incrustará en el MP3.</span>'
                        );
                    }
                } catch (e) {
                    // Silencioso; el servidor igual intentará extraerla al subir
                }
            });
        }
    }

    function init() {
        document.querySelectorAll('form[data-music-cover-form="1"]').forEach(setupMusicCoverPreview);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
