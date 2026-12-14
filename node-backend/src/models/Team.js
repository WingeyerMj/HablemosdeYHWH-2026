const db = require('../config/db');
const { buildTeamImageIndex, syncStoredTeamImages } = require('../utils/teamImageSync');

let cachedIndex = null;
let cachedAt = 0;

class Team {
    static invalidateCache() {
        cachedIndex = null;
        cachedAt = 0;
    }

    static async getImageIndex() {
        const now = Date.now();
        if (cachedIndex && (now - cachedAt) < 30 * 1000) {
            return cachedIndex;
        }
        try {
            const rows = await Team.getAll();
            cachedIndex = buildTeamImageIndex(rows);
            cachedAt = now;
            return cachedIndex;
        } catch (e) {
            return buildTeamImageIndex([]);
        }
    }

    static async ensureColumns() {
        try {
            await db.query(`
                ALTER TABLE team 
                ADD COLUMN IF NOT EXISTS is_active TINYINT(1) NOT NULL DEFAULT 1
            `);
        } catch (e) {
            try {
                const [cols] = await db.query(`SHOW COLUMNS FROM team LIKE 'is_active'`);
                if (!cols || cols.length === 0) {
                    await db.query(`ALTER TABLE team ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1`);
                }
            } catch(err) {
                console.warn('Aviso asegurando columna is_active en team:', err.message);
            }
        }
    }

    static async getAll() {
        await this.ensureColumns();
        const [rows] = await db.query('SELECT * FROM team ORDER BY CASE WHEN sort_order > 0 THEN sort_order ELSE 999999 END ASC, created_at DESC');
        return rows;
    }

    static async getActive() {
        await this.ensureColumns();
        const [rows] = await db.query('SELECT * FROM team WHERE is_active = 1 ORDER BY CASE WHEN sort_order > 0 THEN sort_order ELSE 999999 END ASC, created_at DESC');
        return rows;
    }

    static async getById(id) {
        await this.ensureColumns();
        const [rows] = await db.query('SELECT * FROM team WHERE id = ?', [id]);
        return rows[0] || null;
    }

    static async create(data) {
        await this.ensureColumns();
        const { name, role, description, img, is_active } = data;
        const activeVal = (is_active === 0 || is_active === '0') ? 0 : 1;
        const [result] = await db.query(
            'INSERT INTO team (name, role, description, img, is_active) VALUES (?, ?, ?, ?, ?)',
            [name, role, description || '', img || '', activeVal]
        );
        if (result && result.insertId) {
            const { placeAtTop } = require('../utils/sortOrder');
            await placeAtTop('team', result.insertId);
        }
        Team.invalidateCache();
        try { await syncStoredTeamImages(db); } catch (e) {}
        return [result];
    }

    static async update(id, data) {
        await this.ensureColumns();
        const { name, role, description, img, is_active } = data;
        const activeVal = (is_active === 0 || is_active === '0') ? 0 : 1;
        const res = await db.query(
            'UPDATE team SET name = ?, role = ?, description = ?, img = ?, is_active = ? WHERE id = ?',
            [name, role, description || '', img || '', activeVal, id]
        );
        Team.invalidateCache();
        try { await syncStoredTeamImages(db); } catch (e) {}
        return res;
    }

    static async toggleStatus(id) {
        await this.ensureColumns();
        const res = await db.query('UPDATE team SET is_active = IF(is_active = 1, 0, 1) WHERE id = ?', [id]);
        Team.invalidateCache();
        return res;
    }

    static async delete(id) {
        const res = await db.query('DELETE FROM team WHERE id = ?', [id]);
        Team.invalidateCache();
        return res;
    }
}

module.exports = Team;
