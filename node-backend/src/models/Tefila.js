const db = require('../config/db');

const TEFILOT_CATEGORIES = [
    { key: 'Sanidad', label: 'Sanidad y Restauración', icon: 'bi-heart-pulse', color: '#10b981' },
    { key: 'Familia y Hogar', label: 'Familia y Hogar', icon: 'bi-house-heart', color: '#f59e0b' },
    { key: 'Provisión y Trabajo', label: 'Provisión y Trabajo', icon: 'bi-briefcase', color: '#3b82f6' },
    { key: 'Fortaleza Espiritual', label: 'Fortaleza Espiritual y Fe', icon: 'bi-shield-check', color: '#a855f7' },
    { key: 'Salvación y Torá', label: 'Salvación y Regreso a la Torá', icon: 'bi-book', color: '#eab308' },
    { key: 'Acción de Gracias', label: 'Acción de Gracias y Alabanza', icon: 'bi-stars', color: '#ec4899' },
    { key: 'Congregación e Israel', label: 'Congregación, Shalom e Israel', icon: 'bi-globe-americas', color: '#06b6d4' },
    { key: 'Otra Petición', label: 'Otra Petición', icon: 'bi-chat-heart', color: '#d4b895' }
];

const VALID_CATEGORY_KEYS = new Set(TEFILOT_CATEGORIES.map(c => c.key));

class Tefila {
    static get CATEGORIES() {
        return TEFILOT_CATEGORIES;
    }

    static normalizeCategory(cat) {
        const clean = String(cat || '').trim();
        return VALID_CATEGORY_KEYS.has(clean) ? clean : 'Otra Petición';
    }

    static getCategoryMeta(cat) {
        return TEFILOT_CATEGORIES.find(c => c.key === cat) || TEFILOT_CATEGORIES[TEFILOT_CATEGORIES.length - 1];
    }

    static async ensureTable() {
        if (this._tableReady) return;
        const isPostgres = !!process.env.DATABASE_URL;

        if (isPostgres) {
            await db.query(`
                CREATE TABLE IF NOT EXISTS tefilot (
                    id SERIAL PRIMARY KEY,
                    author_name VARCHAR(120) NOT NULL DEFAULT 'Anónimo',
                    is_anonymous BOOLEAN DEFAULT FALSE,
                    category VARCHAR(60) NOT NULL DEFAULT 'Otra Petición',
                    request_text TEXT NOT NULL,
                    is_public BOOLEAN DEFAULT TRUE,
                    is_approved BOOLEAN DEFAULT TRUE,
                    is_answered BOOLEAN DEFAULT FALSE,
                    pray_count INT DEFAULT 0,
                    pastoral_note TEXT DEFAULT NULL,
                    pastoral_author VARCHAR(120) DEFAULT NULL,
                    ip_address VARCHAR(64) DEFAULT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
                CREATE TABLE IF NOT EXISTS tefila_prayers (
                    id SERIAL PRIMARY KEY,
                    tefila_id INT NOT NULL REFERENCES tefilot(id) ON DELETE CASCADE,
                    ip_address VARCHAR(64) NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE (tefila_id, ip_address)
                );
            `);
        } else {
            await db.query(`
                CREATE TABLE IF NOT EXISTS tefilot (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    author_name VARCHAR(120) NOT NULL DEFAULT 'Anónimo',
                    is_anonymous TINYINT(1) DEFAULT 0,
                    category VARCHAR(60) NOT NULL DEFAULT 'Otra Petición',
                    request_text TEXT NOT NULL,
                    is_public TINYINT(1) DEFAULT 1,
                    is_approved TINYINT(1) DEFAULT 1,
                    is_answered TINYINT(1) DEFAULT 0,
                    pray_count INT DEFAULT 0,
                    pastoral_note TEXT NULL,
                    pastoral_author VARCHAR(120) NULL,
                    ip_address VARCHAR(64) NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    INDEX idx_tefilot_public (is_public, is_approved, created_at),
                    INDEX idx_tefilot_category (category)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            `);
            await db.query(`
                CREATE TABLE IF NOT EXISTS tefila_prayers (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    tefila_id INT NOT NULL,
                    ip_address VARCHAR(64) NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE KEY uq_tefila_prayer_ip (tefila_id, ip_address),
                    CONSTRAINT fk_tefila_prayer_id FOREIGN KEY (tefila_id) REFERENCES tefilot(id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            `);
        }

        this._tableReady = true;
    }

    /**
     * Lista pública: únicamente peticiones marcadas públicas (is_public = 1)
     * y aprobadas (is_approved = 1). Oculta siempre peticiones privadas.
     */
    static async getPublicList({ category = '', status = '', ip = '', limit = 80 } = {}) {
        await this.ensureTable();
        const where = ['t.is_public = ?', 't.is_approved = ?'];
        const params = [true, true];

        if (category && VALID_CATEGORY_KEYS.has(category)) {
            where.push('t.category = ?');
            params.push(category);
        }
        if (status === 'answered') {
            where.push('t.is_answered = ?');
            params.push(true);
        } else if (status === 'praying') {
            where.push('t.is_answered = ?');
            params.push(false);
        }

        const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 80, 1), 200);
        const [rows] = await db.query(
            `SELECT t.id, t.author_name, t.is_anonymous, t.category, t.request_text,
                    t.is_answered, t.pray_count, t.pastoral_note, t.pastoral_author, t.created_at
             FROM tefilot t
             WHERE ${where.join(' AND ')}
             ORDER BY t.is_answered ASC, t.created_at DESC, t.id DESC
             LIMIT ${safeLimit}`,
            params
        );

        let prayedIds = new Set();
        if (ip && rows.length > 0) {
            const ids = rows.map(r => r.id);
            const placeholders = ids.map(() => '?').join(',');
            const [prayedRows] = await db.query(
                `SELECT tefila_id FROM tefila_prayers WHERE ip_address = ? AND tefila_id IN (${placeholders})`,
                [ip, ...ids]
            );
            prayedIds = new Set(prayedRows.map(r => Number(r.tefila_id)));
        }

        return rows.map(row => ({
            ...row,
            author_name: row.is_anonymous ? 'Anónimo' : (row.author_name || 'Anónimo'),
            has_prayed: prayedIds.has(Number(row.id)),
            category_meta: this.getCategoryMeta(row.category)
        }));
    }

    static async getPublicStats() {
        await this.ensureTable();
        const [rows] = await db.query(
            `SELECT
                COUNT(*) as total_all,
                SUM(CASE WHEN is_public = ? AND is_approved = ? THEN 1 ELSE 0 END) as public_total,
                SUM(CASE WHEN is_answered = ? AND is_public = ? AND is_approved = ? THEN 1 ELSE 0 END) as public_answered,
                COALESCE(SUM(CASE WHEN is_public = ? AND is_approved = ? THEN pray_count ELSE 0 END), 0) as total_prayers
             FROM tefilot`,
            [true, true, true, true, true, true, true]
        );
        const r = rows[0] || {};
        return {
            totalAll: Number(r.total_all || 0),
            publicTotal: Number(r.public_total || 0),
            publicAnswered: Number(r.public_answered || 0),
            totalPrayers: Number(r.total_prayers || 0)
        };
    }

    static async getAdminStats() {
        await this.ensureTable();
        const [rows] = await db.query(
            `SELECT
                COUNT(*) as total,
                SUM(CASE WHEN is_public = ? AND is_approved = ? THEN 1 ELSE 0 END) as public_visible,
                SUM(CASE WHEN is_public = ? THEN 1 ELSE 0 END) as private_only,
                SUM(CASE WHEN is_approved = ? THEN 1 ELSE 0 END) as paused,
                SUM(CASE WHEN is_answered = ? THEN 1 ELSE 0 END) as answered,
                COALESCE(SUM(pray_count), 0) as total_amens
             FROM tefilot`,
            [true, true, false, false, true]
        );
        const r = rows[0] || {};
        return {
            total: Number(r.total || 0),
            publicVisible: Number(r.public_visible || 0),
            privateOnly: Number(r.private_only || 0),
            paused: Number(r.paused || 0),
            answered: Number(r.answered || 0),
            totalAmens: Number(r.total_amens || 0)
        };
    }

    /**
     * Cantidad de tefilot activas en oración (no respondidas) para mostrar en badge del admin.
     */
    static async getActivePrayerCount() {
        await this.ensureTable();
        const [rows] = await db.query(
            'SELECT COUNT(*) as cnt FROM tefilot WHERE is_answered = ?',
            [false]
        );
        return Number((rows[0] && rows[0].cnt) || 0);
    }

    static async getAllAdmin(filter = 'all') {
        await this.ensureTable();
        const where = [];
        const params = [];

        if (filter === 'public') {
            where.push('is_public = ? AND is_approved = ?');
            params.push(true, true);
        } else if (filter === 'private') {
            where.push('is_public = ?');
            params.push(false);
        } else if (filter === 'paused') {
            where.push('is_approved = ?');
            params.push(false);
        } else if (filter === 'answered') {
            where.push('is_answered = ?');
            params.push(true);
        } else if (filter === 'praying') {
            where.push('is_answered = ?');
            params.push(false);
        }

        const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
        const [rows] = await db.query(
            `SELECT * FROM tefilot ${whereSql} ORDER BY is_answered ASC, created_at DESC, id DESC`,
            params
        );
        return rows.map(row => ({
            ...row,
            category_meta: this.getCategoryMeta(row.category)
        }));
    }

    static async getById(id) {
        await this.ensureTable();
        const numId = parseInt(id, 10);
        if (!numId || numId < 1) return null;
        const [rows] = await db.query('SELECT * FROM tefilot WHERE id = ? LIMIT 1', [numId]);
        return rows[0] || null;
    }

    static async create({ author_name, is_anonymous = false, category = 'Otra Petición', request_text, is_public = true, ip_address = null }) {
        await this.ensureTable();
        const anon = Boolean(is_anonymous);
        const rawAuthor = String(author_name || '').trim().slice(0, 100);
        const safeAuthor = anon ? 'Anónimo' : (rawAuthor || 'Anónimo');
        const safeCategory = this.normalizeCategory(category);
        const safeText = String(request_text || '').trim().slice(0, 1500);
        const publicFlag = Boolean(is_public);
        const isPostgres = !!process.env.DATABASE_URL;

        if (isPostgres) {
            const [rows] = await db.query(
                `INSERT INTO tefilot (author_name, is_anonymous, category, request_text, is_public, is_approved, is_answered, pray_count, ip_address)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?) RETURNING id`,
                [safeAuthor, anon, safeCategory, safeText, publicFlag, true, false, ip_address || null]
            );
            return rows[0]?.id || null;
        } else {
            const [result] = await db.query(
                `INSERT INTO tefilot (author_name, is_anonymous, category, request_text, is_public, is_approved, is_answered, pray_count, ip_address)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
                [safeAuthor, anon ? 1 : 0, safeCategory, safeText, publicFlag ? 1 : 0, 1, 0, ip_address || null]
            );
            return result.insertId || null;
        }
    }

    /**
     * Registra o alterna "Amén · Me uno en oración" por IP.
     */
    static async togglePray(id, ip) {
        await this.ensureTable();
        const numId = parseInt(id, 10);
        if (!numId || numId < 1) return null;
        const cleanIp = String(ip || '0.0.0.0').slice(0, 64);

        const item = await this.getById(numId);
        if (!item || !item.is_public || !item.is_approved) return null;

        const [existing] = await db.query(
            'SELECT id FROM tefila_prayers WHERE tefila_id = ? AND ip_address = ? LIMIT 1',
            [numId, cleanIp]
        );

        let prayed = false;
        if (existing.length > 0) {
            await db.query('DELETE FROM tefila_prayers WHERE id = ?', [existing[0].id]);
            await db.query(
                'UPDATE tefilot SET pray_count = CASE WHEN pray_count > 0 THEN pray_count - 1 ELSE 0 END WHERE id = ?',
                [numId]
            );
            prayed = false;
        } else {
            await db.query('INSERT INTO tefila_prayers (tefila_id, ip_address) VALUES (?, ?)', [numId, cleanIp]);
            await db.query('UPDATE tefilot SET pray_count = COALESCE(pray_count, 0) + 1 WHERE id = ?', [numId]);
            prayed = true;
        }

        const updated = await this.getById(numId);
        return {
            id: numId,
            prayed,
            pray_count: Number(updated?.pray_count || 0)
        };
    }

    static async setApproved(id, approved) {
        await this.ensureTable();
        const val = process.env.DATABASE_URL ? Boolean(approved) : (approved ? 1 : 0);
        await db.query('UPDATE tefilot SET is_approved = ? WHERE id = ?', [val, id]);
    }

    static async setAnswered(id, answered) {
        await this.ensureTable();
        const val = process.env.DATABASE_URL ? Boolean(answered) : (answered ? 1 : 0);
        await db.query('UPDATE tefilot SET is_answered = ? WHERE id = ?', [val, id]);
    }

    static async savePastoralNote(id, note, author = 'Equipo Pastoral') {
        await this.ensureTable();
        const cleanNote = String(note || '').trim().slice(0, 1200);
        if (!cleanNote) {
            await db.query('UPDATE tefilot SET pastoral_note = NULL, pastoral_author = NULL WHERE id = ?', [id]);
            return;
        }
        await db.query(
            'UPDATE tefilot SET pastoral_note = ?, pastoral_author = ? WHERE id = ?',
            [cleanNote, String(author || 'Equipo Pastoral').slice(0, 100), id]
        );
    }

    static async delete(id) {
        await this.ensureTable();
        await db.query('DELETE FROM tefilot WHERE id = ?', [id]);
    }
}

module.exports = Tefila;
