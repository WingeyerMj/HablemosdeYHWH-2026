const express = require('express');
const router = express.Router();
const adminActions = require('../controllers/adminController');
const upload = require('../config/multer');
const { loginLimit, protectAction } = require('../utils/security');
const adminController = Object.fromEntries(Object.entries(adminActions).map(([name, action]) => [name, protectAction(action)]));

// Old links must never perform writes, even when followed from another website.
router.use((req, res, next) => {
    if ((req.method === 'GET' || req.method === 'HEAD') && /(?:^|\/)(?:delete(?:-audio|-item|-reply)?|toggle(?:-status)?|logout)(?:\/|$)/.test(req.path)) {
        res.setHeader('Allow', 'POST');
        return res.status(405).send('Esta acción requiere enviar el formulario correspondiente.');
    }
    next();
});

// Middleware para proteger rutas
const isAuthenticated = (req, res, next) => {
    if (req.session.userId) {
        return next();
    }
    if (req.xhr || req.headers.accept?.includes('application/json') || req.path.includes('/api/')) {
        return res.status(401).json({ success: false, error: 'Tu sesión ha expirado. Por favor inicia sesión nuevamente en otra pestaña o recarga la página.' });
    }
    res.redirect('/admin/login');
};

const isStaff = (req, res, next) => {
    if (req.session.role === 'admin' || req.session.role === 'editor') {
        return next();
    }
    if (req.xhr || req.headers.accept?.includes('application/json') || req.path.includes('/api/')) {
        return res.status(403).json({ success: false, error: 'Acceso denegado: Se requieren permisos de Administrador o Editor.' });
    }
    res.status(403).send('Acceso denegado.');
};

const isStrictAdmin = (req, res, next) => {
    if (req.session.role === 'admin') {
        return next();
    }
    if (req.xhr || req.headers.accept?.includes('application/json') || req.path.includes('/api/')) {
        return res.status(403).json({ success: false, error: 'Acceso denegado: Se requieren permisos de Administrador Principal.' });
    }
    res.status(403).send('Acceso denegado: Se requieren permisos de Administrador Principal.');
};

const isAdmin = isStaff;

// Middleware para pasar datos del usuario y página activa a todas las vistas
router.use(async (req, res, next) => {
    res.locals.activePage = ''; // Inicializar siempre
    res.locals.pendingCommentsCount = 0;
    res.locals.activeTefilotCount = 0;
    if (req.session.userId) {
        res.locals.username = req.session.username;
        res.locals.role = req.session.role;
        
        // Determinar activePage basado en la URL
        const path = req.path;
        if (path === '/dashboard') res.locals.activePage = 'dashboard';
        else if (path.includes('/comentarios')) res.locals.activePage = 'comentarios';
        else if (path.includes('/tefilot')) res.locals.activePage = 'tefilot';
        else if (path.includes('/semillas-articulos')) res.locals.activePage = 'semillas-articulos';
        else if (path.includes('/aliyot')) res.locals.activePage = 'aliyot';
        else if (path.includes('/dynamic-sections')) res.locals.activePage = 'dynamic-sections';
        else if (path.includes('/sections')) res.locals.activePage = 'sections';
        else if (path.includes('/portadas')) res.locals.activePage = 'portadas';
        else if (path.includes('/entity/footer_links')) res.locals.activePage = 'footer';
        else if (path.includes('/settings')) res.locals.activePage = 'settings';
        else if (path.includes('/users')) res.locals.activePage = 'users';
        else if (path.includes('/ciclos-tora')) res.locals.activePage = 'ciclos-tora';
        else if (path.includes('/pwa-installations')) res.locals.activePage = 'pwa-installations';
        else if (path.includes('/torah-viviente-descargas')) res.locals.activePage = 'torah-viviente-descargas';
        else if (path.includes('/parashot-infantiles')) res.locals.activePage = 'parashot-infantiles';
        else if (path.includes('/semillas-manualidades')) res.locals.activePage = 'semillas-manualidades';
        else if (path.includes('/reuniones-shabat-ninos')) res.locals.activePage = 'reuniones-shabat-ninos';
        else if (path.includes('/musica')) res.locals.activePage = 'musica';
        else if (path.includes('/videoclips')) res.locals.activePage = 'videoclips';

        try {
            const Interaction = require('../models/Interaction');
            res.locals.pendingCommentsCount = await Interaction.getPendingCount();
        } catch (e) {
            res.locals.pendingCommentsCount = 0;
        }
        try {
            const Tefila = require('../models/Tefila');
            res.locals.activeTefilotCount = await Tefila.getActivePrayerCount();
        } catch (e) {
            res.locals.activeTefilotCount = 0;
        }
    }
    next();
});

router.get('/login', adminController.loginPage);
router.post('/login', loginLimit, adminController.login);
router.post('/logout', adminController.logout);

router.get('/', isAuthenticated, (req, res) => res.redirect('/admin/dashboard'));
router.get('/dashboard', isAuthenticated, adminController.dashboard);

// Moderación y Gestión de Comentarios
router.get('/comentarios', isAuthenticated, adminController.commentsPage);
router.post('/comentarios/approve/:id', isAuthenticated, adminController.approveComment);
router.post('/comentarios/unapprove/:id', isAuthenticated, adminController.unapproveComment);
router.post('/comentarios/reply/:id', isAuthenticated, adminController.replyComment);
router.post('/comentarios/delete-reply/:id', isAuthenticated, adminController.deleteReply);
router.post('/comentarios/delete/:id', isAuthenticated, adminController.deleteComment);

// Tefilot (Peticiones de Oración - Santiago 5:16)
router.get('/tefilot', isAuthenticated, adminController.tefilotPage);
router.post('/tefilot/approve/:id', isAuthenticated, adminController.toggleTefilaApproval);
router.post('/tefilot/answered/:id', isAuthenticated, adminController.toggleTefilaAnswered);
router.post('/tefilot/reply/:id', isAuthenticated, adminController.replyTefila);
router.post('/tefilot/delete/:id', isAuthenticated, adminController.deleteTefila);

// Parashot (Solo Admin)
router.post('/parashot/create', isAuthenticated, isAdmin, upload.fields([
    { name: 'image_file', maxCount: 1 },
    { name: 'pdf_upload', maxCount: 1 }
]), adminController.createParasha);
router.get('/parashot/edit/:id', isAuthenticated, isAdmin, adminController.editParashaPage);
router.post('/parashot/update', isAuthenticated, isAdmin, upload.fields([
    { name: 'image_file', maxCount: 1 },
    { name: 'pdf_upload', maxCount: 1 }
]), adminController.updateParasha);
router.post('/parashot/delete/:id', isAuthenticated, isAdmin, adminController.deleteParasha);

// Aliyot (Lecturas Diarias por Parashá - Solo Admin)
router.get('/aliyot', isAuthenticated, isAdmin, adminController.aliyotIndex);
router.post('/aliyot/create', isAuthenticated, isAdmin, upload.fields([
    { name: 'audio_file', maxCount: 10 },
    { name: 'audio_files', maxCount: 20 }
]), adminController.createAliyahSingle);
router.get('/aliyot/edit-item/:id', isAuthenticated, isAdmin, adminController.editAliyahSinglePage);
router.get('/aliyot/edit_item/:id', isAuthenticated, isAdmin, adminController.editAliyahSinglePage);
router.post('/aliyot/update-item', isAuthenticated, isAdmin, upload.fields([
    { name: 'audio_file', maxCount: 10 },
    { name: 'audio_files', maxCount: 20 }
]), adminController.updateAliyahSingle);
router.post('/aliyot/update_item', isAuthenticated, isAdmin, upload.fields([
    { name: 'audio_file', maxCount: 10 },
    { name: 'audio_files', maxCount: 20 }
]), adminController.updateAliyahSingle);
router.post('/aliyot/link', isAuthenticated, isAdmin, adminController.linkAliyahToParasha);
router.post('/aliyot/reorder', isAuthenticated, isAdmin, adminController.reorderAliyot);
// Orden manual genérico (arrastrar y soltar) para todas las secciones del panel
router.post('/reorder/:key', isAuthenticated, async (req, res) => {
    try {
        const { saveOrder } = require('../utils/sortOrder');
        const count = await saveOrder(req.params.key, req.body && req.body.order);
        res.json({ success: true, count });
    } catch (error) {
        console.error('Error reorder genérico:', error.message);
        res.status(400).json({ success: false, message: error.message });
    }
});
router.post('/aliyot/move-single', isAuthenticated, isAdmin, adminController.moveAliyahSingle);
router.post('/aliyot/move-to-position', isAuthenticated, isAdmin, adminController.moveAliyahToPosition);
router.post('/aliyot/auto-organize', isAuthenticated, isAdmin, adminController.autoOrganizeAliyot);
router.post('/aliyot/reset-order', isAuthenticated, isAdmin, adminController.resetAliyotToUploadOrder);
router.post('/aliyot/delete-item/:id', isAuthenticated, isAdmin, adminController.deleteAliyahSingle);
router.get('/aliyot/edit/:parashaId', isAuthenticated, isAdmin, adminController.editAliyotPage);
router.post('/aliyot/save', isAuthenticated, isAdmin, upload.fields([
    { name: 'audio_file', maxCount: 10 },
    { name: 'audio_files', maxCount: 20 }
]), adminController.saveAliyah);
router.post('/aliyot/delete-audio/:id/:parashaId/:aliyahNumber', isAuthenticated, isAdmin, adminController.deleteAliyahAudio);
router.post('/aliyot/api/transliterate', isAuthenticated, isAdmin, adminController.apiTransliterateHebrew);
router.post('/aliyot/api/fetch-verses', isAuthenticated, isAdmin, adminController.apiFetchVerses);
router.post('/aliyot/api/translate-spanish', isAuthenticated, isAdmin, adminController.apiTranslateSpanishToHebrew);

// Eventos (Portfolio) - Admin y Editor
router.post('/portfolio/create', isAuthenticated, upload.any(), adminController.createPortfolio);
router.get('/portfolio/edit/:id', isAuthenticated, adminController.editPortfolioPage);
router.post('/portfolio/update', isAuthenticated, upload.any(), adminController.updatePortfolio);
router.post('/portfolio/delete/:id', isAuthenticated, adminController.deletePortfolio);

// Enseñanzas (Solo Admin)
router.post('/ensenanzas/create', isAuthenticated, isAdmin, upload.single('image_file'), adminController.createEnsenanza);
router.get('/ensenanzas/edit/:id', isAuthenticated, isAdmin, adminController.editEnsenanzaPage);
router.post('/ensenanzas/update', isAuthenticated, isAdmin, upload.single('image_file'), adminController.updateEnsenanza);
router.post('/ensenanzas/delete/:id', isAuthenticated, isAdmin, adminController.deleteEnsenanza);

// Haftará (Lecturas Proféticas - Solo Admin)
router.post('/haftara/create', isAuthenticated, isAdmin, upload.fields([
    { name: 'image_file', maxCount: 1 },
    { name: 'audio_file', maxCount: 1 },
    { name: 'pdf_file', maxCount: 1 }
]), adminController.createHaftara);
router.get('/haftara/edit/:id', isAuthenticated, isAdmin, adminController.editHaftaraPage);
router.post('/haftara/update', isAuthenticated, isAdmin, upload.fields([
    { name: 'image_file', maxCount: 1 },
    { name: 'audio_file', maxCount: 1 },
    { name: 'pdf_file', maxCount: 1 }
]), adminController.updateHaftara);
router.post('/haftara/delete/:id', isAuthenticated, isAdmin, adminController.deleteHaftara);

// Semillas de Torah (Infantil) - Admin y Editor
router.post('/semillas/create', isAuthenticated, upload.any(), adminController.createSemillas);
router.get('/semillas/edit/:id', isAuthenticated, adminController.editSemillasPage);
router.post('/semillas/update', isAuthenticated, upload.any(), adminController.updateSemillas);
router.post('/semillas/delete/:id', isAuthenticated, adminController.deleteSemillas);
router.post('/semillas/portada/update', isAuthenticated, upload.single('cover_image_file'), adminController.updateSemillasPortada);
router.post('/semillas/portada/reset', isAuthenticated, adminController.resetSemillasPortada);

// Semillas Shorts / Aliyot con Niños (Novedades)
router.post('/semillas-shorts/create', isAuthenticated, upload.any(), adminController.createSemillasShort);
router.get('/semillas-shorts/edit/:id', isAuthenticated, adminController.editSemillasShortPage);
router.post('/semillas-shorts/update', isAuthenticated, upload.any(), adminController.updateSemillasShort);
router.post('/semillas-shorts/delete/:id', isAuthenticated, adminController.deleteSemillasShort);

// Semillas Artículos / Resúmenes de Parashá con Imágenes (Infantil)
router.get('/semillas-articulos', isAuthenticated, adminController.semillasArticulosIndex);
router.post('/semillas-articulos/create', isAuthenticated, upload.any(), adminController.createSemillasArticulo);
router.get('/semillas-articulos/edit/:id', isAuthenticated, adminController.editSemillasArticuloPage);
router.post('/semillas-articulos/update', isAuthenticated, upload.any(), adminController.updateSemillasArticulo);
router.post('/semillas-articulos/toggle/:id', isAuthenticated, adminController.toggleSemillasArticulo);
router.post('/semillas-articulos/delete/:id', isAuthenticated, adminController.deleteSemillasArticulo);

// Noticias & Acontecimientos Mundiales - Admin y Editor
router.post('/noticias/create', isAuthenticated, upload.single('image_file'), adminController.createNoticia);
router.get('/noticias/edit/:id', isAuthenticated, adminController.editNoticiaPage);
router.post('/noticias/update', isAuthenticated, upload.single('image_file'), adminController.updateNoticia);
router.post('/noticias/delete/:id', isAuthenticated, adminController.deleteNoticia);

// Shorts de Noticias (Videos Rápidos)
router.post('/noticias-shorts/create', isAuthenticated, upload.any(), adminController.createNoticiaShort);
router.get('/noticias-shorts/edit/:id', isAuthenticated, adminController.editNoticiaShortPage);
router.post('/noticias-shorts/update', isAuthenticated, upload.any(), adminController.updateNoticiaShort);
router.post('/noticias-shorts/delete/:id', isAuthenticated, adminController.deleteNoticiaShort);

// Blog / Artículos - Admin y Editor
router.post('/blog/create', isAuthenticated, upload.single('image_file'), adminController.createBlogPost);
router.get('/blog/edit/:id', isAuthenticated, adminController.editBlogPostPage);
router.post('/blog/update', isAuthenticated, upload.single('image_file'), adminController.updateBlogPost);
router.post('/blog/delete/:id', isAuthenticated, adminController.deleteBlogPost);

// Equipo (Solo Admin)
router.post('/team/create', isAuthenticated, isAdmin, upload.single('image_file'), adminController.createTeamMember);
router.post('/team/update', isAuthenticated, isAdmin, upload.single('image_file'), adminController.updateTeamMember);
router.post('/team/toggle-status/:id', isAuthenticated, isAdmin, adminController.toggleTeamMemberStatus);
router.post('/team/delete/:id', isAuthenticated, isAdmin, adminController.deleteTeamMember);

// Testimonios (Solo Admin)
router.post('/testimonials/create', isAuthenticated, isAdmin, adminController.createTestimonial);
router.post('/testimonials/update', isAuthenticated, isAdmin, adminController.updateTestimonial);
router.post('/testimonials/delete/:id', isAuthenticated, isAdmin, adminController.deleteTestimonial);

// Pricing (Solo Admin)
router.post('/pricing/update', isAuthenticated, isAdmin, adminController.updatePricing);

// Secciones del Home (Hero, About, etc. - Solo Admin)
router.get('/sections', isAuthenticated, isAdmin, adminController.sectionsPage);
router.post('/sections/update', isAuthenticated, isAdmin, upload.single('image_file'), adminController.updateSection);

// Configuración del Sitio (Solo Admin)
router.get('/settings', isAuthenticated, isStrictAdmin, adminController.settingsPage);
router.post('/settings/update', isAuthenticated, isStrictAdmin, adminController.updateSettings);

// Gestión de Usuarios (Solo Admin)
router.get('/users', isAuthenticated, isStrictAdmin, adminController.usersPage);
router.post('/users/create', isAuthenticated, isStrictAdmin, adminController.createUser);
router.post('/users/edit/:id', isAuthenticated, isStrictAdmin, adminController.updateUser);
router.post('/users/update/:id', isAuthenticated, isStrictAdmin, adminController.updateUser);
router.post('/users/delete/:id', isAuthenticated, isStrictAdmin, adminController.deleteUser);

// Secciones Dinámicas (Solo Admin)
router.get('/dynamic-sections', isAuthenticated, isStrictAdmin, adminController.listDynamicSections);
router.get('/dynamic-sections/new', isAuthenticated, isStrictAdmin, adminController.createDynamicSectionPage);
router.post('/dynamic-sections/create', isAuthenticated, isStrictAdmin, adminController.createDynamicSection);
router.get('/dynamic-sections/edit/:id', isAuthenticated, isStrictAdmin, adminController.editDynamicSection);
router.post('/dynamic-sections/update', isAuthenticated, isStrictAdmin, adminController.updateDynamicSection);
router.post('/dynamic-sections/delete/:id', isAuthenticated, isStrictAdmin, adminController.deleteDynamicSection);
router.post('/dynamic-sections/toggle/:id', isAuthenticated, isStrictAdmin, adminController.toggleDynamicSection);

// Entidades Dinámicas (Solo Admin)
router.get('/entity/:table', isAuthenticated, isStrictAdmin, adminController.manageEntity);
router.post('/entity/:table/add', isAuthenticated, isStrictAdmin, upload.fields([
    { name: 'image_file', maxCount: 1 },
    { name: 'pdf_upload', maxCount: 1 }
]), adminController.addEntityData);
router.get('/entity/:table/edit/:id', isAuthenticated, isStrictAdmin, adminController.editEntityData);
router.post('/entity/:table/update/:id', isAuthenticated, isStrictAdmin, upload.fields([
    { name: 'image_file', maxCount: 1 },
    { name: 'pdf_upload', maxCount: 1 }
]), adminController.updateEntityData);
router.post('/entity/:table/delete/:id', isAuthenticated, isStrictAdmin, adminController.deleteEntityData);

// Suscriptores Boletín (Solo Admin)
router.post('/subscribers/create', isAuthenticated, isStrictAdmin, adminController.createSubscriber);
router.post('/subscribers/broadcast', isAuthenticated, isStrictAdmin, adminController.broadcastNewsletter);
router.post('/subscribers/delete/:id', isAuthenticated, isStrictAdmin, adminController.deleteSubscriber);

// Ciclos de Torá & Pasaje Histórico (Sucot) (Solo Admin)
router.get('/ciclos-tora', isAuthenticated, isStrictAdmin, adminController.ciclosToraPage);
router.post('/ciclos-tora/archive-reset', isAuthenticated, isStrictAdmin, adminController.archiveResetCycle);
router.post('/ciclos-tora/set-current/:id', isAuthenticated, isStrictAdmin, adminController.setCurrentTorahCycle);
router.post('/ciclos-tora/update-reader/:id', isAuthenticated, isStrictAdmin, adminController.updateTorahCycleReader);
router.post('/ciclos-tora/delete/:id', isAuthenticated, isStrictAdmin, adminController.deleteTorahCycle);

// Instalaciones de la aplicación offline (Solo Admin)
router.get('/pwa-installations', isAuthenticated, isStrictAdmin, adminController.pwaInstallationsPage);
router.post('/pwa-installations/trigger-update', isAuthenticated, isStrictAdmin, adminController.triggerPwaUpdateAlert);
router.post('/pwa-installations/stop-update', isAuthenticated, isStrictAdmin, adminController.stopPwaUpdateAlert);

// Descargas y Clics de Torah Viviente (Solo Admin)
router.get('/torah-viviente-descargas', isAuthenticated, isStrictAdmin, adminController.torahVivienteDownloadsPage);
router.post('/torah-viviente-descargas/delete/:id', isAuthenticated, isStrictAdmin, adminController.deleteTorahVivienteClick);
router.post('/torah-viviente-descargas/clear', isAuthenticated, isStrictAdmin, adminController.clearTorahVivienteClicks);

// Parashá Semanal Infantil (PDFs)
router.get('/parashot-infantiles', isAuthenticated, adminController.parashotInfantilesPage);
router.post('/parashot-infantiles/create', isAuthenticated, upload.any(), adminController.createParashaInfantil);
router.get('/parashot-infantiles/edit/:id', isAuthenticated, adminController.editParashaInfantilPage);
router.post('/parashot-infantiles/update', isAuthenticated, upload.any(), adminController.updateParashaInfantil);
router.post('/parashot-infantiles/delete/:id', isAuthenticated, adminController.deleteParashaInfantil);
router.post('/parashot-infantiles/toggle/:id', isAuthenticated, adminController.toggleParashaInfantil);

// Dibujos y Manualidades (Semillas de Torah)
router.get('/semillas-manualidades', isAuthenticated, adminController.semillasManualidadesPage);
router.post('/semillas-manualidades/create', isAuthenticated, upload.any(), adminController.createSemillasManualidad);
router.get('/semillas-manualidades/edit/:id', isAuthenticated, adminController.editSemillasManualidadPage);
router.post('/semillas-manualidades/update', isAuthenticated, upload.any(), adminController.updateSemillasManualidad);
router.post('/semillas-manualidades/delete/:id', isAuthenticated, adminController.deleteSemillasManualidad);
router.post('/semillas-manualidades/toggle/:id', isAuthenticated, adminController.toggleSemillasManualidad);

// Música & Alabanzas
router.get('/musica', isAuthenticated, adminController.musicaPage);
router.post('/musica/create', isAuthenticated, upload.any(), adminController.createMusicTrack);
router.get('/musica/edit/:id', isAuthenticated, adminController.editMusicTrackPage);
router.post('/musica/update', isAuthenticated, upload.any(), adminController.updateMusicTrack);
router.post('/musica/toggle/:id', isAuthenticated, adminController.toggleMusicTrack);
router.post('/musica/toggle-autoplay/:id', isAuthenticated, adminController.toggleMusicAutoPlaylist);
router.post('/musica/delete/:id', isAuthenticated, adminController.deleteMusicTrack);

// Videoclips
router.get('/videoclips', isAuthenticated, adminController.videoclipsPage);
router.post('/videoclips/create', isAuthenticated, upload.any(), adminController.createVideoclip);
router.get('/videoclips/edit/:id', isAuthenticated, adminController.editVideoclipPage);
router.post('/videoclips/update', isAuthenticated, upload.any(), adminController.updateVideoclip);
router.post('/videoclips/toggle/:id', isAuthenticated, adminController.toggleVideoclip);
router.post('/videoclips/toggle-featured/:id', isAuthenticated, adminController.toggleVideoclipFeatured);
router.post('/videoclips/delete/:id', isAuthenticated, adminController.deleteVideoclip);

// Reuniones de Shabat con Niños (Semillas de Torah)
router.get('/reuniones-shabat-ninos', isAuthenticated, adminController.reunionesShabatNinosPage);
router.post('/reuniones-shabat-ninos/create', isAuthenticated, upload.any(), adminController.createReunionShabatNinos);
router.get('/reuniones-shabat-ninos/edit/:id', isAuthenticated, adminController.editReunionShabatNinosPage);
router.post('/reuniones-shabat-ninos/update', isAuthenticated, upload.any(), adminController.updateReunionShabatNinos);
router.post('/reuniones-shabat-ninos/toggle/:id', isAuthenticated, adminController.toggleReunionShabatNinos);
router.post('/reuniones-shabat-ninos/delete/:id', isAuthenticated, adminController.deleteReunionShabatNinos);

// Portadas Programadas del Home (Parashot Semanales & Moedim)
router.get('/portadas', isAuthenticated, isAdmin, adminController.portadasPage);
router.get('/portadas/download/:id', isAuthenticated, isAdmin, adminController.downloadHeroCover);
router.post('/portadas/settings', isAuthenticated, isAdmin, adminController.updatePortadasSettings);
router.post('/portadas/save', isAuthenticated, isAdmin, upload.any(), adminController.saveHeroCover);
router.post('/portadas/toggle/:id', isAuthenticated, isAdmin, adminController.toggleHeroCover);
router.post('/portadas/delete/:id', isAuthenticated, isAdmin, adminController.deleteHeroCover);

module.exports = router;

