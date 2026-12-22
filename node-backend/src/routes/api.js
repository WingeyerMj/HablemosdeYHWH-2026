const express = require('express');
const router = express.Router();
let nodemailer = null;
try {
    nodemailer = require('nodemailer');
} catch (err) {
    console.warn('⚠️ nodemailer no está instalado; envío de correos deshabilitado en modo local.');
}
const db = require('../config/db');
const Subscriber = require('../models/Subscriber');
const TorahVivienteDownload = require('../models/TorahVivienteDownload');
const MusicTrack = require('../models/MusicTrack');
const Tefila = require('../models/Tefila');

// Configurar transporte de Gmail
const transporter = nodemailer ? nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: process.env.GMAIL_USER || 'hablemosdeyhwh2024@gmail.com',
        pass: process.env.GMAIL_APP_PASSWORD || ''
    }
}) : {
    sendMail: async () => {
        console.warn('⚠️ Envío de correo omitido (nodemailer no disponible).');
        return { messageId: 'local-mock' };
    }
};

// Rate limiting robusto en memoria con limpieza automática
const rateLimitMap = new Map();

// Limpiar IPs viejas cada 10 minutos para evitar consumo de memoria
setInterval(() => {
    const now = Date.now();
    for (const [ip, record] of rateLimitMap.entries()) {
        if (now - record.start > 120000) {
            rateLimitMap.delete(ip);
        }
    }
}, 600000);

function rateLimit(ip, windowMs = 60000, maxRequests = 3) {
    const now = Date.now();
    const record = rateLimitMap.get(ip) || { count: 0, start: now };
    if (now - record.start > windowMs) {
        record.count = 1;
        record.start = now;
    } else {
        record.count++;
    }
    rateLimitMap.set(ip, record);
    return record.count > maxRequests;
}

// Función auxiliar para escapar texto en HTML y prevenir inyección de código
function escapeHTML(str) {
    if (!str || typeof str !== 'string') return '';
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

// POST /api/contact - Formulario de contacto
router.post('/contact', async (req, res) => {
    try {
        const ip = req.ip || req.connection?.remoteAddress || req.headers['x-forwarded-for'] || 'unknown';
        
        // 1. Anti-Bot Honeypot: si este campo viene lleno, es un bot automatizado
        const { name, email, subject, message, hp_field, b_company_url } = req.body;
        if (hp_field || b_company_url) {
            // Fingir éxito para engañar al bot
            return res.json({ ok: true, message: '¡Mensaje enviado correctamente!' });
        }

        // 2. Rate limiting (máx 3 peticiones por minuto)
        if (rateLimit(ip, 60000, 3)) {
            return res.status(429).json({ ok: false, error: 'Demasiados mensajes enviados. Por favor espera un minuto.' });
        }

        if (!name || !email || !subject || !message) {
            return res.status(400).json({ ok: false, error: 'Todos los campos son obligatorios.' });
        }

        const cleanEmail = email.toLowerCase().trim();
        const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
        
        // Validar formato estricto y descartar caracteres peligrosos
        if (cleanEmail.length > 100 || !emailRegex.test(cleanEmail) || /[<>\r\n;()\"\'`\\]/.test(cleanEmail)) {
            return res.status(400).json({ ok: false, error: 'El correo electrónico no es válido.' });
        }

        // Sanitizar campos de texto
        const safeName = escapeHTML(name.substring(0, 100));
        const safeSubject = escapeHTML(subject.substring(0, 150));
        const safeMessage = escapeHTML(message.substring(0, 3000));

        const mailOptions = {
            from: `"${safeName} - Hablemos de YHWH" <${process.env.GMAIL_USER || 'hablemosdeyhwh2024@gmail.com'}>`,
            to: process.env.GMAIL_USER || 'hablemosdeyhwh2024@gmail.com',
            replyTo: cleanEmail,
            subject: `[Contacto Web] ${safeSubject}`,
            html: `
                <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                    <div style="background: linear-gradient(135deg, #d4a853, #b8860b); padding: 20px; border-radius: 10px 10px 0 0;">
                        <h2 style="color: white; margin: 0;">📩 Nuevo Mensaje de Contacto</h2>
                    </div>
                    <div style="background: #f9f9f9; padding: 20px; border: 1px solid #eee; border-radius: 0 0 10px 10px;">
                        <p><strong>👤 Nombre:</strong> ${safeName}</p>
                        <p><strong>📧 Email:</strong> <a href="mailto:${cleanEmail}">${cleanEmail}</a></p>
                        <p><strong>📋 Asunto:</strong> ${safeSubject}</p>
                        <hr style="border: 1px solid #eee;">
                        <p><strong>💬 Mensaje:</strong></p>
                        <div style="background: white; padding: 15px; border-radius: 8px; border-left: 4px solid #d4a853;">
                            ${safeMessage.replace(/\n/g, '<br>')}
                        </div>
                        <hr style="border: 1px solid #eee;">
                        <p style="font-size: 0.85rem; color: #999;">Enviado desde el formulario de contacto de hablemosdeyhwh.com (IP: ${escapeHTML(ip)})</p>
                    </div>
                </div>
            `
        };

        if (process.env.GMAIL_APP_PASSWORD) {
            await transporter.sendMail(mailOptions);
        }
        res.json({ ok: true });

    } catch (error) {
        console.error('Error enviando email de contacto:', error.message);
        res.status(500).json({ ok: false, error: 'Error al enviar el mensaje. Intenta más tarde.' });
    }
});

// Deactivate rather than delete: repeated requests must never reactivate a subscription.
router.post('/newsletter/unsubscribe', async (req, res) => {
    const message = 'La suscripción de este correo quedó suspendida. Ya no recibirás el boletín ni los avisos de nuevas publicaciones. Puedes volver a suscribirte cuando quieras.';
    try {
        const { email, hp, hp_field, b_company_url } = req.body || {};
        if (hp || hp_field || b_company_url) return res.json({ ok: true, message });
        const ip = req.ip || req.connection?.remoteAddress || 'unknown';
        if (rateLimit(`newsletter-unsubscribe:${ip}`, 60000, 10)) {
            return res.status(429).json({ ok: false, error: 'Demasiados intentos. Espera un minuto y vuelve a intentar.' });
        }
        const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
        if (cleanEmail.length > 100 || !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(cleanEmail)) {
            return res.status(400).json({ ok: false, error: 'Ingresa el correo electrónico con el que te suscribiste.' });
        }
        await Subscriber.unsubscribe(cleanEmail);
        // Same response for unknown addresses and already suspended subscriptions.
        return res.json({ ok: true, message });
    } catch (error) {
        console.error('Error al suspender la suscripción:', error.message);
        return res.status(500).json({ ok: false, error: 'No se pudo suspender la suscripción. Intenta nuevamente.' });
    }
});

// POST /api/newsletter - Suscripción al boletín con protección anti-bot y validación estricta
router.post('/newsletter', async (req, res) => {
    try {
        const ip = req.ip || req.connection?.remoteAddress || req.headers['x-forwarded-for'] || 'unknown';
        
        // 1. Anti-Bot Honeypot: si este campo viene lleno, es un bot automatizado
        const { email, hp, hp_field, b_company_url } = req.body;
        if (hp || hp_field || b_company_url) {
            // Fingir éxito para no alertar al bot atacante
            return res.json({ ok: true, message: '¡Te has suscrito correctamente al boletín!' });
        }

        // 2. Rate limiting estricto (máximo 3 suscripciones por minuto por IP)
        if (rateLimit(ip, 60000, 3)) {
            return res.status(429).json({ ok: false, error: 'Demasiados intentos. Por favor espera un momento.' });
        }

        // 3. Validación estricta de Email
        if (!email || typeof email !== 'string') {
            return res.status(400).json({ ok: false, error: 'Por favor ingresa un correo electrónico válido.' });
        }

        const cleanEmail = email.toLowerCase().trim();

        if (cleanEmail.length < 5 || cleanEmail.length > 100) {
            return res.status(400).json({ ok: false, error: 'Longitud de correo inválida.' });
        }

        // Formato RFC y descarte de inyecciones de cabecera / scripts
        const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
        if (!emailRegex.test(cleanEmail) || /[<>\r\n;()\"\'`\\]/.test(cleanEmail)) {
            return res.status(400).json({ ok: false, error: 'Por favor ingresa un correo electrónico válido.' });
        }

        // Descartar dominios/patrones de spam obvios o cadenas vacías
        const suspiciousPatterns = ['test@test.com', 'admin@admin.com', 'mail@mail.com', 'asdf@', '12345@'];
        if (suspiciousPatterns.some(p => cleanEmail.includes(p))) {
            return res.status(400).json({ ok: false, error: 'Por favor ingresa una dirección de correo real.' });
        }

        // 4. Guardar o reactivar en Base de Datos de forma parametrizada (Protección SQL Injection)
        try {
            const isPostgres = !!process.env.DATABASE_URL;
            if (isPostgres) {
                await db.query(
                    `INSERT INTO newsletter_subscribers (email, ip_address, is_active, subscribed_at)
                     VALUES (?, ?, TRUE, NOW())
                     ON CONFLICT (email) DO UPDATE SET is_active = TRUE, subscribed_at = NOW()`,
                    [cleanEmail, ip]
                );
            } else {
                await db.query(
                    `INSERT INTO newsletter_subscribers (email, ip_address, is_active, subscribed_at)
                     VALUES (?, ?, TRUE, NOW())
                     ON DUPLICATE KEY UPDATE is_active = TRUE, subscribed_at = NOW()`,
                    [cleanEmail, ip]
                );
            }
        } catch (dbErr) {
            console.warn('Aviso al insertar suscriptor en DB:', dbErr.message);
            // Si la tabla no existía, crearla e intentar de nuevo
            try {
                const isPostgres = !!process.env.DATABASE_URL;
                if (isPostgres) {
                    await db.query(`
                        CREATE TABLE IF NOT EXISTS newsletter_subscribers (
                            id SERIAL PRIMARY KEY,
                            email VARCHAR(255) NOT NULL UNIQUE,
                            ip_address VARCHAR(45),
                            is_active BOOLEAN DEFAULT TRUE,
                            subscribed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                        );
                    `);
                    await db.query(
                        `INSERT INTO newsletter_subscribers (email, ip_address, is_active, subscribed_at)
                         VALUES (?, ?, TRUE, NOW())
                         ON CONFLICT (email) DO UPDATE SET is_active = TRUE, subscribed_at = NOW()`,
                        [cleanEmail, ip]
                    );
                } else {
                    await db.query(`
                        CREATE TABLE IF NOT EXISTS newsletter_subscribers (
                            id INT AUTO_INCREMENT PRIMARY KEY,
                            email VARCHAR(255) NOT NULL UNIQUE,
                            ip_address VARCHAR(45),
                            is_active BOOLEAN DEFAULT TRUE,
                            subscribed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                        );
                    `);
                    await db.query(
                        `INSERT INTO newsletter_subscribers (email, ip_address, is_active, subscribed_at)
                         VALUES (?, ?, TRUE, NOW())
                         ON DUPLICATE KEY UPDATE is_active = TRUE, subscribed_at = NOW()`,
                        [cleanEmail, ip]
                    );
                }
            } catch (createErr) {
                console.error('Error creando/insertando en tabla newsletter_subscribers:', createErr.message);
            }
        }

        // 5. Notificación por email a los administradores
        if (process.env.GMAIL_APP_PASSWORD) {
            const mailOptions = {
                from: `"Hablemos de YHWH" <${process.env.GMAIL_USER || 'hablemosdeyhwh2024@gmail.com'}>`,
                to: process.env.GMAIL_USER || 'hablemosdeyhwh2024@gmail.com',
                subject: '📬 [Newsletter] Nueva suscripción al boletín',
                html: `
                    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e0e0e0; border-radius: 12px; overflow: hidden;">
                        <div style="background: linear-gradient(135deg, #d4a853, #b8860b); padding: 24px; text-align: center;">
                            <h2 style="color: white; margin: 0; font-size: 1.4rem;">📬 Nueva Suscripción al Boletín</h2>
                        </div>
                        <div style="background: #ffffff; padding: 24px;">
                            <p style="font-size: 1.05rem; color: #333; margin-bottom: 12px;">Se ha registrado un nuevo suscriptor en el sitio web:</p>
                            <div style="background: #fdfbf7; border-left: 4px solid #d4a853; padding: 14px; margin-bottom: 20px; border-radius: 4px;">
                                <p style="margin: 0; font-size: 1.1rem; color: #111;"><strong>📧 Email:</strong> <a href="mailto:${escapeHTML(cleanEmail)}" style="color: #b8860b;">${escapeHTML(cleanEmail)}</a></p>
                                <p style="margin: 6px 0 0; font-size: 0.88rem; color: #777;"><strong>🌐 IP:</strong> ${escapeHTML(ip)}</p>
                            </div>
                            <p style="font-size: 0.85rem; color: #999; margin: 0;">Enviado automáticamente desde <a href="https://hablemosdeyhwh.com">hablemosdeyhwh.com</a></p>
                        </div>
                    </div>
                `
            };

            transporter.sendMail(mailOptions).catch(err => {
                console.warn('Aviso: No se pudo enviar email de notificación de suscripción:', err.message);
            });
        }

        return res.json({ 
            ok: true, 
            message: '¡Te has suscrito correctamente al boletín!' 
        });

    } catch (error) {
        console.error('Error general en /api/newsletter:', error.message);
        res.status(500).json({ ok: false, error: 'Ocurrió un error al procesar tu solicitud. Intenta nuevamente.' });
    }
});

// POST /api/videoclips/:id/view - Registrar visualización de videoclip
router.post('/videoclips/:id/view', async (req, res) => {
    try {
        const clipId = parseInt(req.params.id, 10);
        if (!clipId || isNaN(clipId)) {
            return res.status(400).json({ ok: false, error: 'ID inválido' });
        }
        const Videoclip = require('../models/Videoclip');
        await Videoclip.incrementViews(clipId);
        return res.json({ ok: true });
    } catch (e) {
        return res.status(500).json({ ok: false, error: 'No se pudo completar la solicitud.' });
    }
});

// POST /api/noticias-shorts/:id/view - Registrar visualización de short de noticias
router.post('/noticias-shorts/:id/view', async (req, res) => {
    try {
        const shortId = parseInt(req.params.id);
        if (!shortId || isNaN(shortId)) {
            return res.status(400).json({ ok: false, error: 'ID inválido' });
        }
        const Noticia = require('../models/Noticia');
        const newCount = await Noticia.incrementShortViews(shortId);
        return res.json({ ok: true, views_count: newCount });
    } catch (e) {
        return res.status(500).json({ ok: false, error: 'No se pudo completar la solicitud.' });
    }
});

// POST /api/semillas-shorts/:id/view - Registrar visualización de short
router.post('/semillas-shorts/:id/view', async (req, res) => {
    try {
        const shortId = parseInt(req.params.id);
        if (!shortId || isNaN(shortId)) {
            return res.status(400).json({ ok: false, error: 'ID inválido' });
        }
        const SemillasShort = require('../models/SemillasShort');
        const newCount = await SemillasShort.incrementViews(shortId);
        return res.json({ ok: true, views_count: newCount });
    } catch (e) {
        return res.status(500).json({ ok: false, error: 'No se pudo completar la solicitud.' });
    }
});

router.post('/shorts/:id/view', async (req, res) => {
    try {
        const shortId = parseInt(req.params.id);
        if (!shortId || isNaN(shortId)) {
            return res.status(400).json({ ok: false, error: 'ID inválido' });
        }
        const SemillasShort = require('../models/SemillasShort');
        const newCount = await SemillasShort.incrementViews(shortId);
        return res.json({ ok: true, views_count: newCount });
    } catch (e) {
        return res.status(500).json({ ok: false, error: 'No se pudo completar la solicitud.' });
    }
});

// POST /api/entity/:table/:id/view - Registrar visualización de item de sección dinámica
router.post('/entity/:table/:id/view', async (req, res) => {
    try {
        const { table, id } = req.params;
        const itemId = parseInt(id);
        if (!table || !itemId || isNaN(itemId)) {
            return res.status(400).json({ ok: false, error: 'Parámetros inválidos' });
        }
        // Only active published dynamic tables may receive public view counts.
        if (!/^[a-z][a-z0-9_]{0,62}$/.test(table)) return res.sendStatus(400);
        const reserved = new Set(['users','newsletter_subscribers','site_settings','dynamic_sections','item_comments','item_likes','sessions']);
        if (reserved.has(table)) return res.sendStatus(404);
        const [sections] = await db.query('SELECT id FROM dynamic_sections WHERE data_table = ? AND is_active = TRUE LIMIT 1', [table]);
        if (!sections.length) return res.sendStatus(404);
        const EntityModel = require('../models/EntityModel');
        await EntityModel.incrementViews(table, itemId);
        return res.json({ ok: true });
    } catch (e) {
        return res.status(500).json({ ok: false, error: 'No se pudo completar la solicitud.' });
    }
});

// ==========================================
// INTERACCIONES: LIKES Y COMENTARIOS
// ==========================================
const Interaction = require('../models/Interaction');

// GET /api/interactions/:entity_type/:entity_id - Obtener likes y comentarios
router.get('/interactions/:entity_type/:entity_id', async (req, res) => {
    try {
        const { entity_type, entity_id } = req.params;
        const id = parseInt(entity_id);
        const ip = req.ip || req.connection?.remoteAddress || req.headers['x-forwarded-for'] || '0.0.0.0';
        const userId = req.session?.userId || null;

        if (!entity_type || !id) {
            return res.status(400).json({ ok: false, error: 'Parámetros inválidos' });
        }

        const [likesCount, userLiked, comments] = await Promise.all([
            Interaction.getLikesCount(entity_type, id),
            Interaction.hasUserLiked(entity_type, id, ip, userId),
            Interaction.getComments(entity_type, id)
        ]);

        return res.json({
            ok: true,
            likesCount,
            userLiked,
            commentsCount: comments.length,
            comments
        });
    } catch (error) {
        console.error('Error GET /api/interactions:', error.message);
        return res.status(500).json({ ok: false, error: 'No se pudo completar la solicitud.' });
    }
});

// POST /api/interactions/like/:entity_type/:entity_id - Dar o quitar Like
router.post('/interactions/like/:entity_type/:entity_id', async (req, res) => {
    try {
        const { entity_type, entity_id } = req.params;
        const id = parseInt(entity_id);
        const ip = req.ip || req.connection?.remoteAddress || req.headers['x-forwarded-for'] || '0.0.0.0';
        const userId = req.session?.userId || null;

        if (!entity_type || !id) {
            return res.status(400).json({ ok: false, error: 'Parámetros inválidos' });
        }

        const result = await Interaction.toggleLike(entity_type, id, ip, userId);
        return res.json({
            ok: true,
            liked: result.liked,
            likesCount: result.count
        });
    } catch (error) {
        console.error('Error POST /api/interactions/like:', error.message);
        return res.status(500).json({ ok: false, error: 'No se pudo completar la solicitud.' });
    }
});

// POST /api/interactions/comment/:entity_type/:entity_id - Publicar comentario
router.post('/interactions/comment/:entity_type/:entity_id', async (req, res) => {
    try {
        const { entity_type, entity_id } = req.params;
        const id = parseInt(entity_id);
        const ip = req.ip || req.connection?.remoteAddress || req.headers['x-forwarded-for'] || '0.0.0.0';

        // 1. Anti-Bot Honeypot
        const { user_name, user_email, comment_text, hp_field, b_company_url } = req.body;
        if (hp_field || b_company_url) {
            return res.json({ ok: true, message: 'Comentario recibido' });
        }

        // 2. Rate limiting (máx 5 comentarios por minuto)
        if (rateLimit(ip, 60000, 5)) {
            return res.status(429).json({ ok: false, error: 'Has publicado varios comentarios recientemente. Por favor espera un momento.' });
        }

        if (!entity_type || !id || !comment_text || !comment_text.trim()) {
            return res.status(400).json({ ok: false, error: 'El comentario no puede estar vacío.' });
        }

        const safeName = escapeHTML((user_name || 'Hermano/a').trim().substring(0, 80));
        const safeEmail = escapeHTML((user_email || '').trim().substring(0, 100));
        const safeText = escapeHTML(comment_text.trim().substring(0, 2500));

        // Todos los comentarios enviados desde la web entran en moderación previa (is_approved = FALSE)
        const newComment = await Interaction.addComment({
            entity_type,
            entity_id: id,
            user_name: safeName || 'Hermano/a en la Fe',
            user_email: safeEmail,
            comment_text: safeText
        });

        const totalComments = await Interaction.getCommentsCount(entity_type, id);

        return res.json({
            ok: true,
            pending_approval: true,
            message: '¡Muchas gracias por tu comentario! Ha sido enviado y se publicará en la página tan pronto sea revisado y aprobado por un administrador.',
            comment: newComment,
            commentsCount: totalComments
        });
    } catch (error) {
        console.error('Error POST /api/interactions/comment:', error.message);
        return res.status(500).json({ ok: false, error: 'No se pudo completar la solicitud.' });
    }
});

// DELETE /api/interactions/comment/:id - Eliminar comentario (Moderación)
router.delete('/interactions/comment/:id', require('../utils/security').csrfApi, async (req, res) => {
    try {
        if (!req.session || !req.session.userId) {
            return res.status(403).json({ ok: false, error: 'No autorizado' });
        }
        const commentId = parseInt(req.params.id);
        await Interaction.deleteComment(commentId);
        return res.json({ ok: true });
    } catch (error) {
        return res.status(500).json({ ok: false, error: 'No se pudo completar la solicitud.' });
    }
});

// PWA Calendario: versión de contenidos controlada manualmente desde el Dashboard y registro anónimo de instalaciones.
router.get('/pwa/version', async (req, res) => {
    try {
        const PwaInstallation = require('../models/PwaInstallation');
        const cfg = await PwaInstallation.getReleaseConfig();
        res.setHeader('Cache-Control', 'no-store, max-age=0');
        res.json({
            ok: true,
            version: cfg.version,
            alertActive: Boolean(cfg.alertActive),
            alertMessage: cfg.alertMessage,
            publishedAt: cfg.publishedAt
        });
    } catch (error) {
        res.json({ ok: true, version: 'calendario-base-v1', alertActive: false });
    }
});

router.post('/pwa/installations', async (req, res) => {
    try {
        const PwaInstallation = require('../models/PwaInstallation');
        const installationId = String(req.body.installationId || '').trim();
        if (!/^[a-zA-Z0-9-]{16,80}$/.test(installationId)) {
            return res.status(400).json({ ok: false, error: 'Identificador inválido' });
        }
        if (rateLimit(`pwa:${installationId}`, 60000, 12)) {
            return res.status(429).json({ ok: false, error: 'Demasiadas actualizaciones' });
        }
        await PwaInstallation.record({
            installationId,
            platform: String(req.body.platform || '').substring(0, 80),
            displayMode: String(req.body.displayMode || '').substring(0, 30),
            userAgent: String(req.body.userAgent || '').substring(0, 500),
            appVersion: String(req.body.appVersion || '').substring(0, 80)
        });
        res.json({ ok: true });
    } catch (error) {
        console.error('Error registrando instalación PWA:', error.message);
        res.status(500).json({ ok: false, error: 'No se pudo registrar la instalación' });
    }
});

// ============================================================
// API Lunisolar: Motor astronómico y cálculo retrospectivo (Año 1 a 2040+)
// ============================================================
const calendarService = require('../services/calendarService');

router.get('/calendar/year/:year', (req, res) => {
    try {
        const year = parseInt(req.params.year, 10);
        if (isNaN(year) || year < 1 || year > 3500) {
            return res.status(400).json({ ok: false, error: 'Año inválido. Debe estar entre 1 y 3500.' });
        }
        const data = calendarService.buildLunisolarYear(year);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.json({ ok: true, data });
    } catch (error) {
        res.status(500).json({ ok: false, error: 'No se pudo completar la solicitud.' });
    }
});

router.get('/calendar/years', (req, res) => {
    try {
        const from = parseInt(req.query.from, 10) || 1;
        const to = parseInt(req.query.to, 10) || 2040;
        const years = calendarService.getRetroSummaryList(from, to);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.json({ ok: true, count: years.length, from, to, years });
    } catch (error) {
        res.status(500).json({ ok: false, error: 'No se pudo completar la solicitud.' });
    }
});

router.get('/calendar/milestones', (req, res) => {
    try {
        const milestoneYears = [2026, 2000, 1582, 1000, 500, 70, 33, 30, 4, 1];
        const milestones = milestoneYears.map(y => calendarService.buildLunisolarYear(y));
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.json({ ok: true, milestones });
    } catch (error) {
        res.status(500).json({ ok: false, error: 'No se pudo completar la solicitud.' });
    }
});

// ============================================================
// Métricas y Registro: Clics de Descarga de Torah Viviente
// ============================================================
router.post('/torah-viviente/click', async (req, res) => {
    try {
        const forwarded = req.headers['x-forwarded-for'];
        const ip = forwarded ? forwarded.split(',')[0].trim() : (req.socket.remoteAddress || req.ip || '0.0.0.0');
        const userAgent = req.headers['user-agent'] || '';
        const referrer = req.headers['referer'] || req.headers['referrer'] || '';
        const { platform, browser } = req.body || {};

        await TorahVivienteDownload.recordClick({
            ip,
            platform,
            browser,
            userAgent,
            referrer
        });

        res.json({ ok: true });
    } catch (error) {
        console.warn('Error al registrar clic de Torah Viviente:', error.message);
        res.json({ ok: false, error: 'No se pudo completar la solicitud.' });
    }
});

// Redirección directa con registro (fallback)
router.get('/torah-viviente/descargar', async (req, res) => {
    try {
        const forwarded = req.headers['x-forwarded-for'];
        const ip = forwarded ? forwarded.split(',')[0].trim() : (req.socket.remoteAddress || req.ip || '0.0.0.0');
        const userAgent = req.headers['user-agent'] || '';
        const referrer = req.headers['referer'] || req.headers['referrer'] || '';

        await TorahVivienteDownload.recordClick({
            ip,
            userAgent,
            referrer
        });
    } catch (e) {
        // No bloquear la redirección aunque falle el registro
    }
    res.redirect(302, 'http://torahviviente.com');
});

// Registrar reproducción de música
router.post('/musica/:id/play', async (req, res) => {
    try {
        await MusicTrack.incrementPlay(req.params.id);
        res.json({ ok: true });
    } catch (e) {
        res.json({ ok: false });
    }
});

// ============================================================
// Tefilot (Lista de Oraciones - Santiago 5:16)
// ============================================================
function stripHtmlTags(str) {
    return String(str || '').replace(/<[^>]*>/g, '').replace(/\u0000/g, '').trim();
}

router.get('/tefilot', async (req, res) => {
    try {
        const forwarded = req.headers['x-forwarded-for'];
        const ip = forwarded ? forwarded.split(',')[0].trim() : (req.socket?.remoteAddress || req.ip || '');
        const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
        const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
        const [items, stats] = await Promise.all([
            Tefila.getPublicList({ category, status, ip, limit: 100 }),
            Tefila.getPublicStats()
        ]);
        res.json({ ok: true, items, stats });
    } catch (error) {
        console.error('Error GET /api/tefilot:', error.message);
        res.status(500).json({ ok: false, error: 'No se pudo cargar la lista de tefilot.' });
    }
});

router.post('/tefilot', async (req, res) => {
    try {
        const forwarded = req.headers['x-forwarded-for'];
        const ip = forwarded ? forwarded.split(',')[0].trim() : (req.socket?.remoteAddress || req.ip || 'unknown');
        const {
            author_name,
            is_anonymous,
            category,
            request_text,
            is_public,
            hp_field,
            b_company_url
        } = req.body || {};

        if (hp_field || b_company_url) {
            return res.json({ ok: true, is_public: true, message: 'Tu tefilá fue recibida. ¡Shalom!' });
        }

        if (rateLimit(`tefila_${ip}`, 60000, 5)) {
            return res.status(429).json({ ok: false, error: 'Has enviado varias peticiones seguidas. Por favor aguarda un minuto.' });
        }

        const cleanText = stripHtmlTags(request_text);
        if (!cleanText || cleanText.length < 8) {
            return res.status(400).json({ ok: false, error: 'Por favor escribe tu petición de oración con al menos 8 caracteres.' });
        }
        if (cleanText.length > 1500) {
            return res.status(400).json({ ok: false, error: 'La petición es demasiado extensa (máximo 1500 caracteres).' });
        }

        const anonFlag = is_anonymous === true || is_anonymous === 'true' || is_anonymous === '1' || is_anonymous === 'on';
        const publicFlag = !(is_public === false || is_public === 'false' || is_public === '0');
        const cleanAuthor = anonFlag ? 'Anónimo' : (stripHtmlTags(author_name).slice(0, 100) || 'Anónimo');
        const cleanCategory = Tefila.normalizeCategory(category);

        const newId = await Tefila.create({
            author_name: cleanAuthor,
            is_anonymous: anonFlag,
            category: cleanCategory,
            request_text: cleanText,
            is_public: publicFlag,
            ip_address: ip
        });

        // Aviso opcional por correo si está configurado SMTP Gmail
        if (process.env.GMAIL_APP_PASSWORD && nodemailer) {
            try {
                await transporter.sendMail({
                    from: `"Tefilot - Hablemos de YHWH" <${process.env.GMAIL_USER || 'hablemosdeyhwh2024@gmail.com'}>`,
                    to: process.env.GMAIL_USER || 'hablemosdeyhwh2024@gmail.com',
                    subject: `[Nueva Tefilá · ${cleanCategory}] ${publicFlag ? 'Pública' : 'Privada'}`,
                    html: `
                        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #d4b895; border-radius: 10px; overflow: hidden;">
                            <div style="background: #1a1510; color: #f5cf7c; padding: 18px 22px;">
                                <h2 style="margin: 0; font-size: 18px;">Nueva Tefilá (Petición de Oración)</h2>
                                <p style="margin: 4px 0 0; color: #ddd; font-size: 13px;">Santiago 5:16 · Lista de Oración Congregacional</p>
                            </div>
                            <div style="padding: 20px 22px; background: #faf8f5; color: #222;">
                                <p><strong>Hermano/a:</strong> ${escapeHTML(cleanAuthor)}</p>
                                <p><strong>Motivo:</strong> ${escapeHTML(cleanCategory)}</p>
                                <p><strong>Visibilidad:</strong> ${publicFlag ? 'Visible en la Lista Pública de Oraciones' : 'Confidencial (Solo Intercesión del Equipo)'}</p>
                                <hr style="border: 0; border-top: 1px solid #e5dccf; margin: 14px 0;">
                                <p style="white-space: pre-wrap; line-height: 1.6;">${escapeHTML(cleanText)}</p>
                            </div>
                        </div>
                    `
                });
            } catch (mailErr) {
                console.warn('Aviso: no se pudo enviar correo de nueva tefilá:', mailErr.message);
            }
        }

        let createdItem = null;
        if (newId && publicFlag) {
            const raw = await Tefila.getById(newId);
            if (raw) {
                createdItem = {
                    ...raw,
                    author_name: raw.is_anonymous ? 'Anónimo' : raw.author_name,
                    has_prayed: false,
                    category_meta: Tefila.getCategoryMeta(raw.category)
                };
            }
        }

        res.json({
            ok: true,
            id: newId,
            is_public: publicFlag,
            item: createdItem,
            message: publicFlag
                ? 'Tu tefilá fue agregada a la lista de oraciones. ¡Oramos contigo!'
                : 'Tu tefilá privada fue recibida con confidencialidad por el equipo de intercesión.'
        });
    } catch (error) {
        console.error('Error POST /api/tefilot:', error.message);
        res.status(500).json({ ok: false, error: 'No se pudo guardar tu petición. Por favor intenta nuevamente.' });
    }
});

router.post('/tefilot/:id/orar', async (req, res) => {
    try {
        const forwarded = req.headers['x-forwarded-for'];
        const ip = forwarded ? forwarded.split(',')[0].trim() : (req.socket?.remoteAddress || req.ip || '0.0.0.0');
        if (rateLimit(`tefila_orar_${ip}`, 60000, 40)) {
            return res.status(429).json({ ok: false, error: 'Demasiadas acciones en poco tiempo.' });
        }
        const result = await Tefila.togglePray(req.params.id, ip);
        if (!result) {
            return res.status(404).json({ ok: false, error: 'Petición de oración no encontrada.' });
        }
        res.json({ ok: true, ...result });
    } catch (error) {
        console.error('Error POST /api/tefilot/:id/orar:', error.message);
        res.status(500).json({ ok: false, error: 'No se pudo registrar tu oración.' });
    }
});

module.exports = router;
