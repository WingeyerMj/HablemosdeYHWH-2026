const db = require('../config/db');
const path = require('path');
const fs = require('fs');
const Team = require('./Team');
const { applyTeamImagesToNormalizedRow } = require('../utils/teamImageSync');

class Haftara {
    static async ensureColumns() {
        try {
            const [colsAuthors] = await db.query("SHOW COLUMNS FROM haftarot LIKE 'authors'");
            if (!colsAuthors || colsAuthors.length === 0) {
                await db.query("ALTER TABLE haftarot ADD COLUMN authors LONGTEXT DEFAULT NULL AFTER author_img");
                console.log('✅ Columna authors agregada a haftarot');
            }
        } catch (e) {
            try {
                await db.query("ALTER TABLE haftarot ADD COLUMN IF NOT EXISTS authors TEXT DEFAULT NULL");
            } catch (errPG) {}
        }

        try {
            const [colsParasha] = await db.query("SHOW COLUMNS FROM haftarot LIKE 'parasha_id'");
            if (!colsParasha || colsParasha.length === 0) {
                await db.query("ALTER TABLE haftarot ADD COLUMN parasha_id INT DEFAULT NULL AFTER id");
                console.log('✅ Columna parasha_id agregada a haftarot');
            }
        } catch (e) {
            try {
                await db.query("ALTER TABLE haftarot ADD COLUMN IF NOT EXISTS parasha_id INT DEFAULT NULL");
            } catch (errPG) {}
        }

        try {
            const [colsViews] = await db.query("SHOW COLUMNS FROM haftarot LIKE 'views'");
            if (!colsViews || colsViews.length === 0) {
                await db.query("ALTER TABLE haftarot ADD COLUMN views INT DEFAULT 0");
                console.log('✅ Columna views agregada a haftarot');
            }
            await db.query("UPDATE haftarot SET views = 0 WHERE views IS NULL");
        } catch (e) {
            try {
                await db.query("ALTER TABLE haftarot ADD COLUMN IF NOT EXISTS views INT DEFAULT 0");
                await db.query("UPDATE haftarot SET views = 0 WHERE views IS NULL");
            } catch (errPG) {}
        }

        try {
            const [colsGain] = await db.query("SHOW COLUMNS FROM haftarot LIKE 'gain_db'");
            if (!colsGain || colsGain.length === 0) {
                await db.query("ALTER TABLE haftarot ADD COLUMN gain_db INT DEFAULT 0 AFTER audio_url");
                console.log('✅ Columna gain_db agregada a haftarot');
            }
            await db.query("UPDATE haftarot SET gain_db = 0 WHERE gain_db IS NULL");
        } catch (e) {
            try {
                await db.query("ALTER TABLE haftarot ADD COLUMN IF NOT EXISTS gain_db INT DEFAULT 0");
                await db.query("UPDATE haftarot SET gain_db = 0 WHERE gain_db IS NULL");
            } catch (errPG) {}
        }

        // Auto-link Haftarot to Parashot if unlinked
        
        try {
            const [colsPdf] = await db.query("SHOW COLUMNS FROM haftarot LIKE 'pdf_url'");
            if (!colsPdf || colsPdf.length === 0) {
                await db.query("ALTER TABLE haftarot ADD COLUMN pdf_url VARCHAR(255) DEFAULT NULL AFTER audio_url");
                console.log('✅ Columna pdf_url agregada a haftarot');
            }
        } catch (e) {
            try {
                await db.query("ALTER TABLE haftarot ADD COLUMN IF NOT EXISTS pdf_url VARCHAR(255) DEFAULT NULL");
            } catch (errPG) {}
        }
    
        await Haftara.autoLinkParashot();

        // Auto-limpiar imágenes de personas que se hubieran guardado como portada de Haftará
        try {
            await db.query("UPDATE haftarot SET image_url = NULL WHERE image_url LIKE '%kaleb.jpg%' OR image_url LIKE '%/team/%'");
        } catch(e) {}

        // Sincronizar portada oficial de la Parashá si la Haftará no tiene imagen propia
        try {
            await db.query(`
                UPDATE haftarot h
                JOIN parashot p ON h.parasha_id = p.id
                SET h.image_url = p.image_url
                WHERE (h.image_url IS NULL OR h.image_url = '' OR h.image_url LIKE '%kaleb.jpg%' OR h.image_url LIKE '%/team/%')
                  AND p.image_url IS NOT NULL AND p.image_url != ''
            `);
        } catch(e) {}

        // Asegurar columnas de ciclo en haftarot
        try {
            const [colsCycle] = await db.query("SHOW COLUMNS FROM haftarot LIKE 'cycle_name'");
            if (!colsCycle || colsCycle.length === 0) {
                await db.query("ALTER TABLE haftarot ADD COLUMN cycle_name VARCHAR(150) NULL");
            }
            const [colsCycleId] = await db.query("SHOW COLUMNS FROM haftarot LIKE 'cycle_id'");
            if (!colsCycleId || colsCycleId.length === 0) {
                await db.query("ALTER TABLE haftarot ADD COLUMN cycle_id INT NULL");
            }

            // Sincronizar ciclo desde parashot vinculada cuando la parashá tenga ciclo asignado
            await db.query(`
                UPDATE haftarot h
                JOIN parashot p ON h.parasha_id = p.id
                SET h.cycle_name = p.cycle_name,
                    h.cycle_id = p.cycle_id
                WHERE p.cycle_name IS NOT NULL AND p.cycle_name != ''
            `);

            // Asignar ciclo por defecto únicamente a las que no tengan ciclo asignado (NULL o vacío)
            await db.query("UPDATE haftarot SET cycle_name = 'Ciclo 2025 - 2026' WHERE cycle_name IS NULL OR cycle_name = ''");
        } catch(e) {}
    }

    static async autoLinkParashot() {
        try {
            await db.query(`
                UPDATE haftarot h
                JOIN parashot p ON (
                    h.parasha_id IS NULL AND (
                        h.title LIKE CONCAT('%', p.title, '%')
                        OR h.parasha_reference LIKE CONCAT('%', p.title, '%')
                        OR (h.subtitle IS NOT NULL AND h.subtitle != '' AND (h.subtitle LIKE CONCAT('%', p.title, '%') OR p.subtitle LIKE CONCAT('%', h.subtitle, '%')))
                        OR p.title LIKE CONCAT('%', REPLACE(REPLACE(h.title, 'Haftará', ''), 'Parashá', ''), '%')
                    )
                )
                SET h.parasha_id = p.id
                WHERE h.parasha_id IS NULL
            `);
        } catch(e) {}
    }

    static extractYoutubeId(url) {
        if (!url || typeof url !== 'string') return '';
        const match = url.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|live\/|shorts\/))([\w-]{11})/);
        if (match && match[1]) return match[1];
        if (url.includes('watch?v=')) {
            return url.split('watch?v=')[1].split('&')[0];
        } else if (url.includes('youtu.be/')) {
            return url.split('youtu.be/')[1].split('?')[0];
        } else if (url.includes('embed/')) {
            return url.split('embed/')[1].split('?')[0];
        }
        return '';
    }

    static normalize(row, teamIndex = null) {
        if (!row) return null;
        let authorsList = [];

        if (row.authors) {
            try {
                const parsed = typeof row.authors === 'string' ? JSON.parse(row.authors) : row.authors;
                if (Array.isArray(parsed) && parsed.length > 0) {
                    authorsList = parsed.filter(a => a && (a.name || a.nombre)).map(a => ({
                        name: (a.name || a.nombre || '').trim(),
                        role: (a.role || a.rol || 'Moréh').trim(),
                        img: (a.img || a.foto || a.image_url || '/assets/img/team/kaleb.jpg').trim()
                    }));
                }
            } catch (e) {
                // Fallback to author field
            }
        }

        if (authorsList.length === 0) {
            const defaultName = row.author || 'Moréh';
            const isKaleb = defaultName.toLowerCase().includes('kale');
            authorsList = [{
                name: defaultName,
                role: row.author_role || 'Moréh',
                img: row.author_img || (isKaleb ? '/assets/img/team/kaleb.jpg' : `https://ui-avatars.com/api/?name=${encodeURIComponent(defaultName)}&background=d4a853&color=111&bold=true`)
            }];
        } else {
            authorsList = authorsList.map(a => {
                const isKaleb = a.name && a.name.toLowerCase().includes('kale');
                const img = a.img || (isKaleb ? '/assets/img/team/kaleb.jpg' : `https://ui-avatars.com/api/?name=${encodeURIComponent(a.name || 'M')}&background=d4a853&color=111&bold=true`);
                return { ...a, img };
            });
        }

        row.authors_list = authorsList;
        
        if (authorsList.length === 1) {
            row.authors_display = authorsList[0].name;
        } else if (authorsList.length === 2) {
            row.authors_display = `${authorsList[0].name} y ${authorsList[1].name}`;
        } else {
            const last = authorsList[authorsList.length - 1].name;
            const rest = authorsList.slice(0, -1).map(a => a.name).join(', ');
            row.authors_display = `${rest} y ${last}`;
        }

        if (!row.author && authorsList.length > 0) {
            row.author = authorsList[0].name;
        }
        if (!row.author_role && authorsList.length > 0) {
            row.author_role = authorsList[0].role;
        }
        if (!row.author_img && authorsList.length > 0) {
            row.author_img = authorsList[0].img;
        }

        // Parasha Link normalization
        if (!row.parasha_id && row.matched_parasha_id) {
            row.parasha_id = row.matched_parasha_id;
        }

        // YouTube Thumbnail helper
        const ytId = Haftara.extractYoutubeId(row.youtube_link);
        row.youtube_id = ytId;
        row.youtube_thumbnail = ytId ? `https://img.youtube.com/vi/${ytId}/hqdefault.jpg` : '';

        // Smart Display image helper (Avoid using team portraits as Haftará cover)
        let chosenImg = '';
        if (row.image_url && row.image_url.trim() !== '' && !row.image_url.includes('kaleb.jpg') && !row.image_url.includes('/team/')) {
            const cleanImg = row.image_url.trim();
            if (cleanImg.startsWith('http://') || cleanImg.startsWith('https://')) {
                chosenImg = cleanImg;
            } else {
                // Check if local file exists on disk
                const relPath = cleanImg.startsWith('/') ? cleanImg.slice(1) : cleanImg;
                const p1 = path.join(__dirname, '../../public', relPath);
                const p2 = path.join(__dirname, '../../../public', relPath);
                const p3 = path.join(process.cwd(), 'public', relPath);
                const p4 = path.join(process.cwd(), relPath);
                if (fs.existsSync(p1) || fs.existsSync(p2) || fs.existsSync(p3) || fs.existsSync(p4)) {
                    chosenImg = cleanImg.startsWith('/') ? cleanImg : '/' + cleanImg;
                } else if (row.youtube_thumbnail) {
                    chosenImg = row.youtube_thumbnail;
                } else if (row.parasha_image_url) {
                    chosenImg = row.parasha_image_url;
                } else {
                    chosenImg = cleanImg.startsWith('/') ? cleanImg : '/' + cleanImg;
                }
            }
        } else if (row.youtube_thumbnail) {
            chosenImg = row.youtube_thumbnail;
        } else if (row.parasha_image_url) {
            chosenImg = row.parasha_image_url;
        }
        row.display_image = chosenImg;

        if (teamIndex) {
            applyTeamImagesToNormalizedRow(row, teamIndex);
        }

        return row;
    }

    static async getAll() {
        await Haftara.ensureColumns();
        const [rows] = await db.query(`
            SELECT h.*, 
                   COALESCE(p.id, p_match.id) AS matched_parasha_id,
                   COALESCE(p.title, p_match.title) AS parasha_title, 
                   COALESCE(p.subtitle, p_match.subtitle) AS parasha_subtitle, 
                   COALESCE(p.parasha_number, p_match.parasha_number) AS parasha_number,
                   COALESCE(p.image_url, p_match.image_url) AS parasha_image_url,
                   COALESCE(h.cycle_name, p.cycle_name, p_match.cycle_name, 'Ciclo 2025 - 2026') AS cycle_name
            FROM haftarot h
            LEFT JOIN parashot p ON h.parasha_id = p.id
            LEFT JOIN parashot p_match ON (
                h.parasha_id IS NULL AND (
                    h.title LIKE CONCAT('%', p_match.title, '%')
                    OR h.parasha_reference LIKE CONCAT('%', p_match.title, '%')
                    OR p_match.title LIKE CONCAT('%', REPLACE(REPLACE(h.title, 'Haftará', ''), 'Parashá', ''), '%')
                )
            )
            ORDER BY CASE WHEN h.sort_order > 0 THEN h.sort_order ELSE 999999 END ASC, h.id DESC
        `);
        const teamIndex = await Team.getImageIndex();
        return (rows || []).map(r => Haftara.normalize(r, teamIndex));
    }

    static async getLatest(limit = 4) {
        await Haftara.ensureColumns();
        const [rows] = await db.query(`
            SELECT h.*, 
                   COALESCE(p.id, p_match.id) AS matched_parasha_id,
                   COALESCE(p.title, p_match.title) AS parasha_title, 
                   COALESCE(p.subtitle, p_match.subtitle) AS parasha_subtitle, 
                   COALESCE(p.parasha_number, p_match.parasha_number) AS parasha_number,
                   COALESCE(p.image_url, p_match.image_url) AS parasha_image_url,
                   COALESCE(h.cycle_name, p.cycle_name, p_match.cycle_name, 'Ciclo 2025 - 2026') AS cycle_name
            FROM haftarot h
            LEFT JOIN parashot p ON h.parasha_id = p.id
            LEFT JOIN parashot p_match ON (
                h.parasha_id IS NULL AND (
                    h.title LIKE CONCAT('%', p_match.title, '%')
                    OR h.parasha_reference LIKE CONCAT('%', p_match.title, '%')
                    OR p_match.title LIKE CONCAT('%', REPLACE(REPLACE(h.title, 'Haftará', ''), 'Parashá', ''), '%')
                )
            )
            WHERE h.is_published = TRUE 
            ORDER BY CASE WHEN h.sort_order > 0 THEN h.sort_order ELSE 999999 END ASC, 
                (COALESCE(h.cycle_name, p.cycle_name, p_match.cycle_name, '') LIKE '%2026 - 2027%') DESC,
                h.created_at DESC, 
                h.id DESC 
            LIMIT ?
        `, [limit]);
        const teamIndex = await Team.getImageIndex();
        return (rows || []).map(r => Haftara.normalize(r, teamIndex));
    }

    static async getPublished() {
        await Haftara.ensureColumns();
        const [rows] = await db.query(`
            SELECT h.*, 
                   COALESCE(p.id, p_match.id) AS matched_parasha_id,
                   COALESCE(p.title, p_match.title) AS parasha_title, 
                   COALESCE(p.subtitle, p_match.subtitle) AS parasha_subtitle, 
                   COALESCE(p.parasha_number, p_match.parasha_number) AS parasha_number,
                   COALESCE(p.image_url, p_match.image_url) AS parasha_image_url,
                   COALESCE(h.cycle_name, p.cycle_name, p_match.cycle_name, 'Ciclo 2025 - 2026') AS cycle_name
            FROM haftarot h
            LEFT JOIN parashot p ON h.parasha_id = p.id
            LEFT JOIN parashot p_match ON (
                h.parasha_id IS NULL AND (
                    h.title LIKE CONCAT('%', p_match.title, '%')
                    OR h.parasha_reference LIKE CONCAT('%', p_match.title, '%')
                    OR p_match.title LIKE CONCAT('%', REPLACE(REPLACE(h.title, 'Haftará', ''), 'Parashá', ''), '%')
                )
            )
            WHERE h.is_published = TRUE 
            ORDER BY CASE WHEN h.sort_order > 0 THEN h.sort_order ELSE 999999 END ASC, h.id DESC
        `);
        const teamIndex = await Team.getImageIndex();
        return (rows || []).map(r => Haftara.normalize(r, teamIndex));
    }

    static async getById(id) {
        await Haftara.ensureColumns();
        const [rows] = await db.query(`
            SELECT h.*, 
                   COALESCE(p.id, p_match.id) AS matched_parasha_id,
                   COALESCE(p.title, p_match.title) AS parasha_title, 
                   COALESCE(p.subtitle, p_match.subtitle) AS parasha_subtitle, 
                   COALESCE(p.parasha_number, p_match.parasha_number) AS parasha_number,
                   COALESCE(p.image_url, p_match.image_url) AS parasha_image_url,
                   p.description AS parasha_description,
                   COALESCE(h.cycle_name, p.cycle_name, p_match.cycle_name, 'Ciclo 2025 - 2026') AS cycle_name
            FROM haftarot h
            LEFT JOIN parashot p ON h.parasha_id = p.id
            LEFT JOIN parashot p_match ON (
                h.parasha_id IS NULL AND (
                    h.title LIKE CONCAT('%', p_match.title, '%')
                    OR h.parasha_reference LIKE CONCAT('%', p_match.title, '%')
                    OR p_match.title LIKE CONCAT('%', REPLACE(REPLACE(h.title, 'Haftará', ''), 'Parashá', ''), '%')
                )
            )
            WHERE h.id = ?
        `, [id]);
        if (!rows || !rows[0]) return null;
        const teamIndex = await Team.getImageIndex();
        return Haftara.normalize(rows[0], teamIndex);
    }

    static async getByParashaId(parashaId) {
        await Haftara.ensureColumns();
        if (!parashaId) return null;
        const [rows] = await db.query(`
            SELECT h.*, 
                   p.title AS parasha_title, 
                   p.subtitle AS parasha_subtitle, 
                   p.parasha_number,
                   p.image_url AS parasha_image_url,
                   p.description AS parasha_description,
                   COALESCE(h.cycle_name, p.cycle_name, 'Ciclo 2025 - 2026') AS cycle_name
            FROM haftarot h
            LEFT JOIN parashot p ON h.parasha_id = p.id
            WHERE h.parasha_id = ? AND h.is_published = TRUE
            ORDER BY h.id DESC
            LIMIT 1
        `, [parashaId]);
        if (!rows || !rows[0]) return null;
        const teamIndex = await Team.getImageIndex();
        return Haftara.normalize(rows[0], teamIndex);
    }

    static async getByParashaTitle(parashaTitle) {
        await Haftara.ensureColumns();
        if (!parashaTitle || typeof parashaTitle !== 'string') return null;
        const cleanTitle = parashaTitle.replace(/parash[aá]/gi, '').trim();
        if (!cleanTitle) return null;

        const [rows] = await db.query(`
            SELECT h.*, 
                   COALESCE(p.id, p_match.id) AS matched_parasha_id,
                   COALESCE(p.title, p_match.title) AS parasha_title, 
                   COALESCE(p.subtitle, p_match.subtitle) AS parasha_subtitle, 
                   COALESCE(p.parasha_number, p_match.parasha_number) AS parasha_number,
                   COALESCE(p.image_url, p_match.image_url) AS parasha_image_url,
                   COALESCE(p.description, p_match.description) AS parasha_description,
                   COALESCE(h.cycle_name, p.cycle_name, p_match.cycle_name, 'Ciclo 2025 - 2026') AS cycle_name
            FROM haftarot h
            LEFT JOIN parashot p ON h.parasha_id = p.id
            LEFT JOIN parashot p_match ON (
                h.parasha_id IS NULL AND (
                    h.title LIKE CONCAT('%', p_match.title, '%')
                    OR h.parasha_reference LIKE CONCAT('%', p_match.title, '%')
                    OR p_match.title LIKE CONCAT('%', REPLACE(REPLACE(h.title, 'Haftará', ''), 'Parashá', ''), '%')
                )
            )
            WHERE (h.title LIKE ? OR h.subtitle LIKE ? OR h.parasha_reference LIKE ?) 
              AND h.is_published = TRUE
            ORDER BY h.id DESC
            LIMIT 1
        `, [`%${cleanTitle}%`, `%${cleanTitle}%`, `%${cleanTitle}%`]);
        if (!rows || !rows[0]) return null;
        const teamIndex = await Team.getImageIndex();
        return Haftara.normalize(rows[0], teamIndex);
    }

    static async create(data) {
        await Haftara.ensureColumns();
        const { parasha_id, title, subtitle, parasha_reference, description, content, image_url, youtube_link, audio_url, pdf_url, author, author_role, author_img, authors, is_published } = data;

        let authorsList = [];
        if (authors) {
            try {
                authorsList = typeof authors === 'string' ? JSON.parse(authors) : authors;
                if (!Array.isArray(authorsList)) authorsList = [];
            } catch(e) {
                authorsList = [];
            }
        }

        if (authorsList.length === 0 && (author || author_role || author_img)) {
            authorsList = [{
                name: author || 'Moréh Kalev Aquerman',
                role: author_role || 'Moreh מורה',
                img: author_img || '/assets/img/team/kaleb.jpg'
            }];
        }

        const primaryAuthor = authorsList.length > 0 ? authorsList[0].name : (author || 'Moréh Kalev Aquerman');
        const primaryRole = authorsList.length > 0 ? authorsList[0].role : (author_role || 'Moreh מורה');
        const primaryImg = authorsList.length > 0 ? authorsList[0].img : (author_img || '/assets/img/team/kaleb.jpg');
        const authorsJson = JSON.stringify(authorsList);
        const parsedParashaId = parasha_id ? parseInt(parasha_id) : null;

        let cycleId = data.cycle_id || null;
        let cycleName = data.cycle_name || null;
        if (!cycleName && parsedParashaId) {
            try {
                const [pRow] = await db.query('SELECT cycle_id, cycle_name FROM parashot WHERE id = ?', [parsedParashaId]);
                if (pRow && pRow[0]) {
                    cycleId = cycleId || pRow[0].cycle_id;
                    cycleName = pRow[0].cycle_name;
                }
            } catch(e) {}
        }

        // Si no se proporcionó portada, heredar automáticamente la portada de la Parashá vinculada
        let finalImageUrl = (image_url || '').trim();
        if (!finalImageUrl && parsedParashaId) {
            try {
                const [pImgRow] = await db.query('SELECT image_url FROM parashot WHERE id = ?', [parsedParashaId]);
                if (pImgRow && pImgRow[0] && pImgRow[0].image_url) {
                    finalImageUrl = pImgRow[0].image_url;
                }
            } catch(e) {}
        }

        const cleanGain = Math.max(0, Math.min(24, Number(data.gain_db) || 0));

        let insertResult;
        try {
            insertResult = await db.query(
                `INSERT INTO haftarot (parasha_id, title, subtitle, parasha_reference, description, content, image_url, youtube_link, audio_url, pdf_url, gain_db, author, author_role, author_img, authors, is_published, cycle_id, cycle_name) 
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    parsedParashaId,
                    title,
                    subtitle || '',
                    parasha_reference || '',
                    description || '',
                    content || '',
                    finalImageUrl,
                    youtube_link || '',
                    audio_url || '',
                    pdf_url || null,
                    cleanGain,
                    primaryAuthor,
                    primaryRole,
                    primaryImg,
                    authorsJson,
                    is_published !== undefined ? is_published : true,
                    cycleId,
                    cycleName
                ]
            );
        } catch (err) {
            console.error('Error en INSERT completo de haftarot, intentando fallback:', err.message);
            insertResult = await db.query(
                `INSERT INTO haftarot (title, subtitle, parasha_reference, description, content, image_url, youtube_link, audio_url, pdf_url, gain_db, author, author_role, author_img, is_published, cycle_id, cycle_name) 
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    title,
                    subtitle || '',
                    parasha_reference || '',
                    description || '',
                    content || '',
                    image_url || '',
                    youtube_link || '',
                    audio_url || '',
                    pdf_url || null,
                    cleanGain,
                    primaryAuthor,
                    primaryRole,
                    primaryImg,
                    is_published !== undefined ? is_published : true,
                    cycleId,
                    cycleName
                ]
            );
        }

        const newId = insertResult && insertResult[0] && insertResult[0].insertId;
        if (newId) {
            const { placeAtTop } = require('../utils/sortOrder');
            await placeAtTop('haftarot', newId);
        }
        return insertResult;
    }

    static async update(id, data) {
        await Haftara.ensureColumns();
        const { parasha_id, title, subtitle, parasha_reference, description, content, image_url, youtube_link, audio_url, pdf_url, author, author_role, author_img, authors, is_published } = data;

        let authorsList = [];
        if (authors) {
            try {
                authorsList = typeof authors === 'string' ? JSON.parse(authors) : authors;
                if (!Array.isArray(authorsList)) authorsList = [];
            } catch(e) {
                authorsList = [];
            }
        }

        if (authorsList.length === 0 && (author || author_role || author_img)) {
            authorsList = [{
                name: author || 'Moréh Kalev Aquerman',
                role: author_role || 'Moreh מורה',
                img: author_img || '/assets/img/team/kaleb.jpg'
            }];
        }

        const primaryAuthor = authorsList.length > 0 ? authorsList[0].name : (author || 'Moréh Kalev Aquerman');
        const primaryRole = authorsList.length > 0 ? authorsList[0].role : (author_role || 'Moreh מורה');
        const primaryImg = authorsList.length > 0 ? authorsList[0].img : (author_img || '/assets/img/team/kaleb.jpg');
        const authorsJson = JSON.stringify(authorsList);
        const parsedParashaId = parasha_id ? parseInt(parasha_id) : null;

        const cleanGain = data.gain_db !== undefined ? Math.max(0, Math.min(24, Number(data.gain_db) || 0)) : 0;

        // Si no se proporcionó imagen, heredar la de la Parashá vinculada o mantener la existente
        let finalImageUrl = (image_url || '').trim();
        if (!finalImageUrl && parsedParashaId) {
            try {
                const [pImgRow] = await db.query('SELECT image_url FROM parashot WHERE id = ?', [parsedParashaId]);
                if (pImgRow && pImgRow[0] && pImgRow[0].image_url) {
                    finalImageUrl = pImgRow[0].image_url;
                }
            } catch(e) {}
        }
        if (!finalImageUrl) {
            try {
                const [currHaf] = await db.query('SELECT image_url FROM haftarot WHERE id = ?', [id]);
                if (currHaf && currHaf[0] && currHaf[0].image_url) {
                    finalImageUrl = currHaf[0].image_url;
                }
            } catch(e) {}
        }

        try {
            return await db.query(
                `UPDATE haftarot SET 
                    parasha_id = ?,
                    title = ?, 
                    subtitle = ?, 
                    parasha_reference = ?, 
                    description = ?, 
                    content = ?, 
                    image_url = ?, 
                    youtube_link = ?, 
                    audio_url = ?, 
                    pdf_url = ?, 
                    gain_db = ?, 
                    author = ?, 
                    author_role = ?, 
                    author_img = ?, 
                    authors = ?, 
                    is_published = ?,
                    updated_at = CURRENT_TIMESTAMP 
                 WHERE id = ?`,
                [
                    parsedParashaId,
                    title,
                    subtitle || '',
                    parasha_reference || '',
                    description || '',
                    content || '',
                    finalImageUrl,
                    youtube_link || '',
                    audio_url || '',
                    pdf_url || null,
                    cleanGain,
                    primaryAuthor,
                    primaryRole,
                    primaryImg,
                    authorsJson,
                    is_published !== undefined ? is_published : true,
                    id
                ]
            );
        } catch (err) {
            console.error('Error en UPDATE completo de haftarot, intentando fallback:', err.message);
            return await db.query(
                `UPDATE haftarot SET 
                    title = ?, 
                    subtitle = ?, 
                    parasha_reference = ?, 
                    description = ?, 
                    content = ?, 
                    image_url = ?, 
                    youtube_link = ?, 
                    audio_url = ?, 
                    pdf_url = ?, 
                    gain_db = ?, 
                    author = ?, 
                    author_role = ?, 
                    author_img = ?, 
                    is_published = ? 
                 WHERE id = ?`,
                [
                    title,
                    subtitle || '',
                    parasha_reference || '',
                    description || '',
                    content || '',
                    image_url || '',
                    youtube_link || '',
                    audio_url || '',
                    pdf_url || null,
                    cleanGain,
                    primaryAuthor,
                    primaryRole,
                    primaryImg,
                    is_published !== undefined ? is_published : true,
                    id
                ]
            );
        }
    }

    static async delete(id) {
        return await db.query('DELETE FROM haftarot WHERE id = ?', [id]);
    }

    static async count() {
        const [rows] = await db.query('SELECT COUNT(*) as total FROM haftarot');
        return rows[0] ? rows[0].total : 0;
    }

    static async incrementViews(id) {
        try {
            await Haftara.ensureColumns();
            await db.query('UPDATE haftarot SET views = COALESCE(views, 0) + 1 WHERE id = ?', [id]);
        } catch (e) {
            console.warn('Aviso incrementViews haftarot:', e.message);
        }
    }
}

module.exports = Haftara;
