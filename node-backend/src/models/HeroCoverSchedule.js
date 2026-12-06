const db = require('../config/db');

class HeroCoverSchedule {
    static async ensureTable() {
        if (this._tableReady) return;
        const isPostgres = !!process.env.DATABASE_URL;
        if (isPostgres) {
            await db.query(`
                CREATE TABLE IF NOT EXISTS hero_cover_schedules (
                    id SERIAL PRIMARY KEY,
                    trigger_type VARCHAR(30) NOT NULL,
                    trigger_key VARCHAR(80) NOT NULL,
                    label VARCHAR(255) NOT NULL,
                    image_url VARCHAR(500) NOT NULL,
                    title_override VARCHAR(255) DEFAULT NULL,
                    subtitle_override VARCHAR(500) DEFAULT NULL,
                    bg_position VARCHAR(40) DEFAULT 'center center',
                    start_at VARCHAR(32) DEFAULT NULL,
                    end_at VARCHAR(32) DEFAULT NULL,
                    priority INT DEFAULT 0,
                    is_active BOOLEAN DEFAULT TRUE,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE (trigger_type, trigger_key)
                );
            `);
        } else {
            await db.query(`
                CREATE TABLE IF NOT EXISTS hero_cover_schedules (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    trigger_type VARCHAR(30) NOT NULL,
                    trigger_key VARCHAR(80) NOT NULL,
                    label VARCHAR(255) NOT NULL,
                    image_url VARCHAR(500) NOT NULL,
                    title_override VARCHAR(255) NULL,
                    subtitle_override VARCHAR(500) NULL,
                    bg_position VARCHAR(40) DEFAULT 'center center',
                    start_at VARCHAR(32) NULL,
                    end_at VARCHAR(32) NULL,
                    priority INT DEFAULT 0,
                    is_active TINYINT(1) DEFAULT 1,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    UNIQUE KEY uq_hero_trigger (trigger_type, trigger_key),
                    INDEX idx_hero_type_active (trigger_type, is_active)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            `);
        }
        try {
            await db.query('SELECT bg_position FROM hero_cover_schedules LIMIT 1');
        } catch (e) {
            try {
                if (isPostgres) {
                    await db.query("ALTER TABLE hero_cover_schedules ADD COLUMN IF NOT EXISTS bg_position VARCHAR(40) DEFAULT 'center center'");
                } else {
                    await db.query("ALTER TABLE hero_cover_schedules ADD COLUMN bg_position VARCHAR(40) DEFAULT 'center center' AFTER subtitle_override");
                }
            } catch (alterErr) {
                console.warn('⚠️ Aviso columna bg_position en hero_cover_schedules:', alterErr.message);
            }
        }
        this._tableReady = true;
    }

    static async getAll() {
        await this.ensureTable();
        const [rows] = await db.query(
            'SELECT * FROM hero_cover_schedules ORDER BY trigger_type ASC, priority DESC, id DESC'
        );
        return rows || [];
    }

    static async getActive() {
        await this.ensureTable();
        const [rows] = await db.query(
            'SELECT * FROM hero_cover_schedules WHERE is_active = 1 OR is_active = TRUE ORDER BY priority DESC, id DESC'
        );
        return rows || [];
    }

    static async getById(id) {
        await this.ensureTable();
        const [rows] = await db.query('SELECT * FROM hero_cover_schedules WHERE id = ? LIMIT 1', [id]);
        return rows && rows[0] ? rows[0] : null;
    }

    static async upsert({
        trigger_type,
        trigger_key,
        label,
        image_url,
        title_override = null,
        subtitle_override = null,
        bg_position = 'center center',
        start_at = null,
        end_at = null,
        priority = 0,
        is_active = true
    }) {
        await this.ensureTable();
        const isPostgres = !!process.env.DATABASE_URL;
        const activeVal = isPostgres ? !!is_active : (is_active ? 1 : 0);
        const safePos = bg_position && String(bg_position).trim() ? String(bg_position).trim() : 'center center';

        const [existing] = await db.query(
            'SELECT id FROM hero_cover_schedules WHERE trigger_type = ? AND trigger_key = ? LIMIT 1',
            [trigger_type, String(trigger_key)]
        );

        if (existing && existing.length > 0) {
            await db.query(
                `UPDATE hero_cover_schedules
                 SET label = ?, image_url = ?, title_override = ?, subtitle_override = ?,
                     bg_position = ?, start_at = ?, end_at = ?, priority = ?, is_active = ?
                 WHERE id = ?`,
                [
                    label,
                    image_url,
                    title_override || null,
                    subtitle_override || null,
                    safePos,
                    start_at || null,
                    end_at || null,
                    Number(priority) || 0,
                    activeVal,
                    existing[0].id
                ]
            );
            return existing[0].id;
        }

        const [result] = await db.query(
            `INSERT INTO hero_cover_schedules
                (trigger_type, trigger_key, label, image_url, title_override, subtitle_override, bg_position, start_at, end_at, priority, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                trigger_type,
                String(trigger_key),
                label,
                image_url,
                title_override || null,
                subtitle_override || null,
                safePos,
                start_at || null,
                end_at || null,
                Number(priority) || 0,
                activeVal
            ]
        );
        return result && result.insertId ? result.insertId : null;
    }

    static async toggleActive(id) {
        await this.ensureTable();
        const item = await this.getById(id);
        if (!item) return false;
        const isPostgres = !!process.env.DATABASE_URL;
        const nextVal = isPostgres ? !item.is_active : (item.is_active ? 0 : 1);
        await db.query('UPDATE hero_cover_schedules SET is_active = ? WHERE id = ?', [nextVal, id]);
        return true;
    }

    static async delete(id) {
        await this.ensureTable();
        await db.query('DELETE FROM hero_cover_schedules WHERE id = ?', [id]);
        return true;
    }
}

module.exports = HeroCoverSchedule;
