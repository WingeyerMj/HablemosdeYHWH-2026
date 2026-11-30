const db = require('../config/db');

class Parasha {
    static async getLatest(limit = 8) {
        await this.ensureColumns();
        try {
            const TorahCycle = require('./TorahCycle');
            const currentCycle = await TorahCycle.getCurrentCycle().catch(() => null);
            const cycleName = (currentCycle && currentCycle.name) ? currentCycle.name : 'Ciclo 2026 - 2027';
            const cleanCycle = cycleName.replace('Ciclo ', '').trim();

            // Parashot del ciclo activo actual ordenadas canónicamente por número o sort_order
            const [rows] = await db.query(`
                SELECT * FROM parashot 
                WHERE (cycle_name LIKE ? OR (cycle_id IS NOT NULL AND cycle_id = ?))
                ORDER BY 
                    CASE WHEN sort_order > 0 THEN sort_order ELSE 999999 END ASC,
                    parasha_number ASC, 
                    id ASC
            `, [`%${cleanCycle}%`, (currentCycle ? currentCycle.id : 0)]);

            if (rows && rows.length > 0) {
                return (limit && rows.length > limit) ? rows.slice(0, limit) : rows;
            }
        } catch (e) {
            console.warn('Aviso getLatest parashot ciclo activo:', e.message);
        }

        // Fallback general ordenado por número de parashá
        const [fallback] = await db.query(`
            SELECT * FROM parashot 
            ORDER BY 
                CASE WHEN sort_order > 0 THEN sort_order ELSE 999999 END ASC,
                parasha_number ASC, 
                id ASC 
            LIMIT ?
        `, [limit || 8]);
        return fallback;
    }

    static async getAll() {
        await this.ensureColumns();
        const [rows] = await db.query('SELECT * FROM parashot ORDER BY CASE WHEN sort_order > 0 THEN sort_order ELSE 999999 END ASC, parasha_number ASC, id ASC');
        return rows;
    }

    static async getAllAsc() {
        await this.ensureColumns();
        const [rows] = await db.query('SELECT * FROM parashot ORDER BY CASE WHEN sort_order > 0 THEN sort_order ELSE 999999 END ASC, parasha_number ASC, id ASC');
        return rows;
    }

    static async getPublished() {
        const [rows] = await db.query('SELECT * FROM parashot WHERE is_published = TRUE ORDER BY CASE WHEN sort_order > 0 THEN sort_order ELSE 999999 END ASC, parasha_number DESC, id DESC');
        return rows;
    }

    static async ensureColumns() {
        try {
            const [cols] = await db.query("SHOW COLUMNS FROM parashot LIKE 'cycle_id'");
            if (!cols || cols.length === 0) {
                await db.query("ALTER TABLE parashot ADD COLUMN cycle_id INT NULL");
            }
            const [colsName] = await db.query("SHOW COLUMNS FROM parashot LIKE 'cycle_name'");
            if (!colsName || colsName.length === 0) {
                await db.query("ALTER TABLE parashot ADD COLUMN cycle_name VARCHAR(150) NULL");
            }

            // Solo establecer valor por defecto en parashot que no tengan ciclo asignado (NULL o vacío)
            await db.query("UPDATE parashot SET cycle_name = 'Ciclo 2026 - 2027' WHERE (cycle_name IS NULL OR cycle_name = '') AND parasha_number = 1");
            await db.query("UPDATE parashot SET cycle_name = 'Ciclo 2025 - 2026' WHERE (cycle_name IS NULL OR cycle_name = '') AND (parasha_number IS NULL OR parasha_number != 1)");

            // Sincronizar parashot que tengan audios cargados para un ciclo más reciente (ej: 2026 - 2027)
            await db.query(`
                UPDATE parashot p 
                INNER JOIN aliyot a ON a.parasha_id = p.id 
                SET p.cycle_name = 'Ciclo 2026 - 2027' 
                WHERE a.audio_url LIKE '%2026 - 2027%'
            `);

            // Sincronizar cycle_id con torah_cycles
            try {
                await db.query(`
                    UPDATE parashot p
                    INNER JOIN torah_cycles c ON c.name = p.cycle_name
                    SET p.cycle_id = c.id
                    WHERE p.cycle_id IS NULL OR p.cycle_id = 0
                `);
            } catch(e) {}
        } catch(err) {
            console.warn('Aviso en ensureColumns Parasha:', err.message);
        }
    }

    static async create(data) {
        await this.ensureColumns();
        const { parasha_number, title, description, icon, link, subtitle, content, image_url, pdf_file, youtube_link, cycle_id, cycle_name } = data;
        const [result] = await db.query(
            `INSERT INTO parashot (parasha_number, title, subtitle, description, content, image_url, pdf_file, icon, link, youtube_link, cycle_id, cycle_name) 
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
                title = VALUES(title),
                subtitle = VALUES(subtitle),
                description = VALUES(description),
                content = VALUES(content),
                image_url = IF(VALUES(image_url) != '', VALUES(image_url), image_url),
                pdf_file = IF(VALUES(pdf_file) != '', VALUES(pdf_file), pdf_file),
                icon = VALUES(icon),
                link = VALUES(link),
                youtube_link = VALUES(youtube_link),
                cycle_id = VALUES(cycle_id),
                cycle_name = VALUES(cycle_name),
                views = 0,
                updated_at = CURRENT_TIMESTAMP`,
            [parasha_number || null, title, subtitle || '', description || '', content || '', image_url || '', pdf_file || '', icon || 'bi-journal-text', link || '', youtube_link || '', cycle_id || null, cycle_name || null]
        );
        if (result && result.insertId) {
            const { placeAtTop } = require('../utils/sortOrder');
            await placeAtTop('parashot', result.insertId);
        }
        return [result];
    }

    static async update(id, data) {
        await this.ensureColumns();
        const { parasha_number, title, description, icon, link, subtitle, content, image_url, pdf_file, youtube_link, cycle_id, cycle_name } = data;
        return await db.query(
            'UPDATE parashot SET parasha_number = ?, title = ?, subtitle = ?, description = ?, content = ?, image_url = ?, pdf_file = ?, icon = ?, link = ?, youtube_link = ?, cycle_id = ?, cycle_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
            [parasha_number || null, title, subtitle || '', description || '', content || '', image_url || '', pdf_file || '', icon || 'bi-journal-text', link || '', youtube_link || '', cycle_id || null, cycle_name || null, id]
        );
    }

    static async getById(id) {
        const [rows] = await db.query('SELECT * FROM parashot WHERE id = ?', [id]);
        return rows[0];
    }

    static async delete(id) {
        return await db.query('DELETE FROM parashot WHERE id = ?', [id]);
    }

    static async count() {
        const [rows] = await db.query('SELECT COUNT(*) as total FROM parashot');
        return rows[0].total;
    }

    static async incrementViews(id) {
        try {
            await db.query('UPDATE parashot SET views = COALESCE(views, 0) + 1, updated_at = updated_at WHERE id = ?', [id]);
        } catch (e) {
            console.warn('Aviso incrementViews parashot:', e.message);
        }
    }

    static async getByTitleOrMatch(title, subtitle, reference) {
        if (!title && !subtitle && !reference) return null;
        const candidates = [title, subtitle, reference].filter(Boolean);
        for (const cand of candidates) {
            const clean = cand.replace(/haftará|haftara|parashá|parasha/gi, '').trim();
            if (clean.length >= 3) {
                const [rows] = await db.query('SELECT * FROM parashot WHERE title LIKE ? OR subtitle LIKE ? LIMIT 1', [`%${clean}%`, `%${clean}%`]);
                if (rows && rows.length > 0) return rows[0];
            }
        }
        return null;
    }
}

module.exports = Parasha;
