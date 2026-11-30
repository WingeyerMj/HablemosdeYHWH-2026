const db = require('../config/db');

class Testimonial {
    static async getAll() {
        const [rows] = await db.query('SELECT * FROM testimonials ORDER BY CASE WHEN sort_order > 0 THEN sort_order ELSE 999999 END ASC, created_at DESC');
        return rows;
    }

    static async create(data) {
        const { name, role, text, img } = data;
        const [result] = await db.query(
            'INSERT INTO testimonials (name, role, text, img) VALUES (?, ?, ?, ?)',
            [name, role, text, img]
        );
        if (result && result.insertId) {
            const { placeAtTop } = require('../utils/sortOrder');
            await placeAtTop('testimonials', result.insertId);
        }
        return [result];
    }

    static async delete(id) {
        return await db.query('DELETE FROM testimonials WHERE id = ?', [id]);
    }
}

module.exports = Testimonial;
