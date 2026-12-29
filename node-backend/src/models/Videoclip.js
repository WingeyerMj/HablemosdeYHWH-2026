const db = require('../config/db');

let _ensurePromise = null;

class Videoclip {
    static async ensureTable() {
        if (_ensurePromise) return _ensurePromise;
        _ensurePromise = (async () => {
            const isPostgres = !!process.env.DATABASE_URL;
            if (isPostgres) {
                await db.query(`
                    CREATE TABLE IF NOT EXISTS videoclips (
                        id SERIAL PRIMARY KEY,
                        title VARCHAR(255) NOT NULL,
                        artist VARCHAR(150) DEFAULT 'Hablemos de YHWH',
                        category VARCHAR(100) DEFAULT 'Alabanza',
                        target_section VARCHAR(60) DEFAULT 'general',
                        youtube_url VARCHAR(500) DEFAULT NULL,
                        facebook_url VARCHAR(500) DEFAULT NULL,
                        video_file VARCHAR(500) DEFAULT NULL,
                        cover_image VARCHAR(500) DEFAULT NULL,
                        duration_label VARCHAR(40) DEFAULT NULL,
                        release_date DATE DEFAULT NULL,
                        description TEXT DEFAULT NULL,
                        lyrics TEXT DEFAULT NULL,
                        sort_order INT DEFAULT 0,
                        is_featured BOOLEAN DEFAULT FALSE,
                        is_published BOOLEAN DEFAULT TRUE,
                        views_count INT DEFAULT 0,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    );
                    CREATE INDEX IF NOT EXISTS idx_videoclips_published ON videoclips(is_published);
                    CREATE INDEX IF NOT EXISTS idx_videoclips_sort ON videoclips(sort_order, id);
                `);
                let hadTargetCol = false;
                try { await db.query('SELECT target_section FROM videoclips LIMIT 1'); hadTargetCol = true; } catch (e) {}
                if (!hadTargetCol) {
                    try {
                        await db.query(`ALTER TABLE videoclips ADD COLUMN IF NOT EXISTS target_section VARCHAR(60) DEFAULT 'general'`);
                        await db.query(`UPDATE videoclips SET target_section = 'ambas' WHERE (target_section IS NULL OR target_section = 'general') AND (LOWER(COALESCE(artist,'')) LIKE '%semillas%' OR LOWER(COALESCE(category,'')) = 'infantil' OR LOWER(COALESCE(title,'')) LIKE '%semillas%')`);
                    } catch (e) {}
                }
            } else {
                await db.query(`
                    CREATE TABLE IF NOT EXISTS videoclips (
                        id INT AUTO_INCREMENT PRIMARY KEY,
                        title VARCHAR(255) NOT NULL,
                        artist VARCHAR(150) DEFAULT 'Hablemos de YHWH',
                        category VARCHAR(100) DEFAULT 'Alabanza',
                        target_section VARCHAR(60) DEFAULT 'general',
                        youtube_url VARCHAR(500) DEFAULT NULL,
                        facebook_url VARCHAR(500) DEFAULT NULL,
                        video_file VARCHAR(500) DEFAULT NULL,
                        cover_image VARCHAR(500) DEFAULT NULL,
                        duration_label VARCHAR(40) DEFAULT NULL,
                        release_date DATE DEFAULT NULL,
                        description TEXT DEFAULT NULL,
                        lyrics TEXT DEFAULT NULL,
                        sort_order INT DEFAULT 0,
                        is_featured BOOLEAN DEFAULT FALSE,
                        is_published BOOLEAN DEFAULT TRUE,
                        views_count INT DEFAULT 0,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                        INDEX idx_videoclips_published (is_published),
                        INDEX idx_videoclips_sort (sort_order, id)
                    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
                `);
                let hadTargetCol = false;
                try { await db.query('SELECT target_section FROM videoclips LIMIT 1'); hadTargetCol = true; } catch (e) {}
                if (!hadTargetCol) {
                    try {
                        await db.query(`ALTER TABLE videoclips ADD COLUMN target_section VARCHAR(60) DEFAULT 'general' AFTER category`);
                        await db.query(`UPDATE videoclips SET target_section = 'ambas' WHERE (target_section IS NULL OR target_section = 'general') AND (LOWER(COALESCE(artist,'')) LIKE '%semillas%' OR LOWER(COALESCE(category,'')) = 'infantil' OR LOWER(COALESCE(title,'')) LIKE '%semillas%')`);
                    } catch (e) {}
                }
            }
        })().catch((err) => {
            _ensurePromise = null;
            throw err;
        });
        return _ensurePromise;
    }

    static extractYoutubeId(url) {
        if (!url || typeof url !== 'string') return null;
        const m = url.trim().match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|shorts\/|live\/|watch\?v=|watch\?.+&v=))([a-zA-Z0-9_-]{11})/);
        return (m && m[1]) ? m[1] : null;
    }

    static async getAll() {
        await this.ensureTable();
        const [rows] = await db.query(
            'SELECT * FROM videoclips ORDER BY CASE WHEN sort_order > 0 THEN sort_order ELSE 999999 END ASC, id DESC'
        );
        return rows || [];
    }

    static async getPublished() {
        await this.ensureTable();
        const isPostgres = !!process.env.DATABASE_URL;
        const pubVal = isPostgres ? 'TRUE' : '1';
        const [rows] = await db.query(
            `SELECT * FROM videoclips WHERE is_published = ${pubVal} ORDER BY is_featured DESC, CASE WHEN sort_order > 0 THEN sort_order ELSE 999999 END ASC, id DESC`
        );
        return rows || [];
    }

    static async getBySection(section = 'general') {
        await this.ensureTable();
        const isPostgres = !!process.env.DATABASE_URL;
        const pubVal = isPostgres ? 'TRUE' : '1';
        if (section === 'semillas') {
            const [rows] = await db.query(
                `SELECT * FROM videoclips WHERE is_published = ${pubVal} AND (target_section IN ('semillas', 'ambas') OR category = 'Infantil') ORDER BY is_featured DESC, CASE WHEN sort_order > 0 THEN sort_order ELSE 999999 END ASC, id DESC`
            );
            return rows || [];
        }
        const [rows] = await db.query(
            `SELECT * FROM videoclips WHERE is_published = ${pubVal} AND (target_section IN ('general', 'ambas') OR target_section IS NULL) ORDER BY is_featured DESC, CASE WHEN sort_order > 0 THEN sort_order ELSE 999999 END ASC, id DESC`
        );
        return rows || [];
    }

    static async getById(id) {
        await this.ensureTable();
        const [rows] = await db.query('SELECT * FROM videoclips WHERE id = ?', [id]);
        return rows && rows[0] ? rows[0] : null;
    }

    static async create(data) {
        await this.ensureTable();
        const isPostgres = !!process.env.DATABASE_URL;
        const pubVal = isPostgres
            ? (data.is_published === false || data.is_published === 0 || data.is_published === '0' ? false : true)
            : (data.is_published === false || data.is_published === 0 || data.is_published === '0' ? 0 : 1);
        const featVal = isPostgres
            ? (data.is_featured === true || data.is_featured === 1 || data.is_featured === '1' || data.is_featured === 'on')
            : ((data.is_featured === true || data.is_featured === 1 || data.is_featured === '1' || data.is_featured === 'on') ? 1 : 0);

        const validSections = ['general', 'semillas', 'ambas'];
        const targetSection = validSections.includes(data.target_section) ? data.target_section : 'general';

        const params = [
            data.title,
            data.artist || 'Hablemos de YHWH',
            data.category || 'Alabanza',
            targetSection,
            data.youtube_url || null,
            data.facebook_url || null,
            data.video_file || null,
            data.cover_image || null,
            data.duration_label || null,
            data.release_date || null,
            data.description || null,
            data.lyrics || null,
            Number.isFinite(Number(data.sort_order)) ? Number(data.sort_order) : 0,
            featVal,
            pubVal
        ];

        const sql = `
            INSERT INTO videoclips
                (title, artist, category, target_section, youtube_url, facebook_url, video_file, cover_image, duration_label, release_date, description, lyrics, sort_order, is_featured, is_published)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ${isPostgres ? 'RETURNING id' : ''}
        `;
        const [result] = await db.query(sql, params);
        const insertId = isPostgres ? (result && result[0] ? result[0].id : null) : (result && result.insertId ? result.insertId : null);
        if (insertId) {
            const { placeAtTop } = require('../utils/sortOrder');
            await placeAtTop('videoclips', insertId);
        }
        return insertId;
    }

    static async update(id, data) {
        await this.ensureTable();
        const isPostgres = !!process.env.DATABASE_URL;
        const pubVal = isPostgres
            ? (data.is_published === false || data.is_published === 0 || data.is_published === '0' ? false : true)
            : (data.is_published === false || data.is_published === 0 || data.is_published === '0' ? 0 : 1);
        const featVal = isPostgres
            ? (data.is_featured === true || data.is_featured === 1 || data.is_featured === '1' || data.is_featured === 'on')
            : ((data.is_featured === true || data.is_featured === 1 || data.is_featured === '1' || data.is_featured === 'on') ? 1 : 0);

        const validSections = ['general', 'semillas', 'ambas'];
        const targetSection = validSections.includes(data.target_section) ? data.target_section : 'general';

        const params = [
            data.title,
            data.artist || 'Hablemos de YHWH',
            data.category || 'Alabanza',
            targetSection,
            data.youtube_url || null,
            data.facebook_url || null,
            data.video_file || null,
            data.cover_image || null,
            data.duration_label || null,
            data.release_date || null,
            data.description || null,
            data.lyrics || null,
            Number.isFinite(Number(data.sort_order)) ? Number(data.sort_order) : 0,
            featVal,
            pubVal,
            id
        ];

        await db.query(`
            UPDATE videoclips
            SET title = ?,
                artist = ?,
                category = ?,
                target_section = ?,
                youtube_url = ?,
                facebook_url = ?,
                video_file = ?,
                cover_image = ?,
                duration_label = ?,
                release_date = ?,
                description = ?,
                lyrics = ?,
                sort_order = ?,
                is_featured = ?,
                is_published = ?
            WHERE id = ?
        `, params);
        return true;
    }

    static async togglePublished(id) {
        await this.ensureTable();
        const item = await this.getById(id);
        if (!item) return;
        const isPostgres = !!process.env.DATABASE_URL;
        const nextVal = isPostgres ? !item.is_published : (item.is_published ? 0 : 1);
        await db.query('UPDATE videoclips SET is_published = ? WHERE id = ?', [nextVal, id]);
    }

    static async toggleFeatured(id) {
        await this.ensureTable();
        const item = await this.getById(id);
        if (!item) return;
        const isPostgres = !!process.env.DATABASE_URL;
        const nextVal = isPostgres ? !item.is_featured : (item.is_featured ? 0 : 1);
        await db.query('UPDATE videoclips SET is_featured = ? WHERE id = ?', [nextVal, id]);
    }

    static async incrementViews(id) {
        await this.ensureTable();
        await db.query('UPDATE videoclips SET views_count = COALESCE(views_count, 0) + 1 WHERE id = ?', [id]);
    }

    static async delete(id) {
        await this.ensureTable();
        await db.query('DELETE FROM videoclips WHERE id = ?', [id]);
    }
}

module.exports = Videoclip;
