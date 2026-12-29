const path = require('path');
const DynamicSection = require('../models/DynamicSection');
const EntityModel = require('../models/EntityModel');
const SiteSettings = require('../models/SiteSettings');
const bcrypt = require('bcryptjs');
const db = require('../config/db');

async function syncParashaCycleWithAudios(parashaId, audiosList, defaultCycle) {
    if (!parashaId) return;
    try {
        let cycleToSet = null;
        if (audiosList && audiosList.length > 0) {
            const foundNew = audiosList.find(aud => aud.cycle_name && (aud.cycle_name.includes('2026 - 2027') || !aud.cycle_name.includes('2025 - 2026')));
            if (foundNew) {
                cycleToSet = foundNew.cycle_name;
            } else if (audiosList[audiosList.length - 1].cycle_name) {
                cycleToSet = audiosList[audiosList.length - 1].cycle_name;
            }
        }
        if (!cycleToSet) cycleToSet = defaultCycle;

        if (cycleToSet) {
            const [matchedCycle] = await db.query('SELECT id, name FROM torah_cycles WHERE name = ? LIMIT 1', [cycleToSet]);
            const cycleId = (matchedCycle && matchedCycle.length > 0) ? matchedCycle[0].id : null;
            await db.query('UPDATE parashot SET cycle_name = ?, cycle_id = COALESCE(?, cycle_id) WHERE id = ?', [cycleToSet, cycleId, parashaId]);
        }
    } catch (e) {
        console.warn('Aviso sincronizando ciclo de parasha:', e.message);
    }
}

const adminController = {
    loginPage: (req, res) => {
        if (req.session.userId) return res.redirect('/admin/dashboard');
        res.render('admin/login', { layout: false, error: null });
    },

    login: async (req, res) => {
        const { username, password } = req.body;
        if (typeof username !== 'string' || typeof password !== 'string' || username.length > 150 || password.length > 256) return res.status(400).render('admin/login', {error:'Usuario o contraseña incorrectos',layout:false});
        try {
            const [rows] = await db.query('SELECT * FROM users WHERE username = ?', [username]);


            const user = rows[0];
            const valid = await bcrypt.compare(password, user ? user.password : '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy');
            if (!user || !valid) return res.status(401).render('admin/login', { error: 'Usuario o contraseña incorrectos', layout: false });
            await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));

            req.session.userId = user.id;
            req.session.username = user.username;
            req.session.role = user.role;

            res.redirect('/admin/dashboard');
        } catch (error) {
            console.error('Error de login:', error);
            res.render('admin/login', { error: 'No se pudo iniciar sesión. Intenta nuevamente.', layout: false });
        }
    },

    dashboard: async (req, res, next) => {
        try {
            const Parasha = require('../models/Parasha');
            const Portfolio = require('../models/Portfolio');
            const Ensenanza = require('../models/Ensenanza');
            const BlogPost = require('../models/BlogPost');
            const Noticia = require('../models/Noticia');
            const Team = require('../models/Team');
            const Testimonial = require('../models/Testimonial');
            const Pricing = require('../models/Pricing');

            let parashot = [], portfolio = [], ensenanzas = [], haftarot = [], blogs = [], noticias = [], noticiasShorts = [], team = [], testimonials = [], pricing = [], sections = [], semillas = [], semillasShorts = [], semillasArticulos = [], subscribers = [];
            
            try {
                parashot = await Parasha.getAllAsc();
                portfolio = await Portfolio.getAll();
                try { ensenanzas = await Ensenanza.getAll(); } catch(e) { ensenanzas = []; }
                try { 
                    const Haftara = require('../models/Haftara');
                    haftarot = await Haftara.getAll(); 
                } catch(e) { haftarot = []; }
                try { blogs = await BlogPost.getAll(); } catch(e) { blogs = []; }
                try { noticias = await Noticia.getAll(); } catch(e) { noticias = []; }
                try { noticiasShorts = await Noticia.getAllShorts(); } catch(e) { noticiasShorts = []; }
                try { 
                    const SemillasTorah = require('../models/SemillasTorah');
                    semillas = await SemillasTorah.getAll(); 
                } catch(e) { semillas = []; }
                try {
                    const SemillasShort = require('../models/SemillasShort');
                    semillasShorts = await SemillasShort.getAll();
                } catch(e) { semillasShorts = []; }
                try {
                    const SemillasArticulo = require('../models/SemillasArticulo');
                    semillasArticulos = await SemillasArticulo.getAll();
                } catch(e) { semillasArticulos = []; }
                team = await Team.getAll();
                testimonials = await Testimonial.getAll();
                pricing = await Pricing.getAll();
                try {
                    const Subscriber = require('../models/Subscriber');
                    subscribers = await Subscriber.getAll();
                } catch(e) {
                    subscribers = [];
                }
                const sectionNames = ['hero', 'noticias', 'calendario', 'about', 'parashot', 'eventos', 'ensenanzas', 'blog', 'equipo', 'footer'];
                for (const name of sectionNames) {
                    try {
                        const [rows] = await db.query(`SELECT * FROM home_section_${name} LIMIT 1`);
                        if (rows.length > 0) {
                            sections.push({ ...rows[0], section_name: name });
                        }
                    } catch(e) {}
                }
            } catch (dbErr) {
                console.warn('⚠️ No se pudieron cargar datos del dashboard:', dbErr.message);
            }

            // Cargar secciones dinámicas y sus registros para las pestañas
            const DynamicSection = require('../models/DynamicSection');
            const EntityModel = require('../models/EntityModel');
            let dashboardDynamicSections = [];
            try {
                dashboardDynamicSections = await DynamicSection.getAll();
                for (let ds of dashboardDynamicSections) {
                    if (ds.data_table) {
                        try {
                            ds.records = await EntityModel.getAll(ds.data_table);
                        } catch (e) {
                            ds.records = [];
                        }
                    } else {
                        ds.records = [];
                    }
                }
            } catch(e) {
                console.warn('⚠️ No se pudieron cargar secciones dinámicas para dashboard:', e.message);
            }

            let eventCategories = [];
            try {
                eventCategories = await Portfolio.getCategories();
            } catch(e) {}

            let blogCategories = [];
            try {
                blogCategories = await BlogPost.getCategories();
            } catch(e) {}

            let noticiasCategories = [];
            try {
                noticiasCategories = await Noticia.getCategories();
            } catch(e) {}

            let semillasCategories = [];
            try {
                const SemillasTorah = require('../models/SemillasTorah');
                semillasCategories = await SemillasTorah.getCategories();
            } catch(e) {}

            let currentCycle = null;
            let allCycles = [];
            try {
                const TorahCycle = require('../models/TorahCycle');
                const ParashaModel = require('../models/Parasha');
                await ParashaModel.ensureColumns();
                currentCycle = await TorahCycle.getCurrentCycle();
                allCycles = await TorahCycle.getAllCycles();
            } catch(e) {
                console.warn('Aviso ciclos dashboard:', e.message);
            }

            let pwaDashboard = null;
            try {
                const PwaInstallation = require('../models/PwaInstallation');
                pwaDashboard = await PwaInstallation.getDashboard();
            } catch (e) {
                console.warn('Aviso pwaDashboard:', e.message);
            }

            let torahVivienteStats = null;
            try {
                const TorahVivienteDownload = require('../models/TorahVivienteDownload');
                torahVivienteStats = await TorahVivienteDownload.getStats();
            } catch (e) {
                console.warn('Aviso torahVivienteStats:', e.message);
            }

            let parashotInfantiles = [];
            try {
                const ParashaInfantil = require('../models/ParashaInfantil');
                parashotInfantiles = await ParashaInfantil.getAll();
            } catch (e) {
                console.warn('Aviso parashotInfantiles en dashboard:', e.message);
            }

            const defaultSemillasCover = '/assets/img/pagina/semillas_torah_banner.png';
            const storedSemillasCover = (res.locals.siteSettings && res.locals.siteSettings.semillas_home_cover)
                ? String(res.locals.siteSettings.semillas_home_cover).trim()
                : '';
            const semillasHomeCover = storedSemillasCover || defaultSemillasCover;
            const semillasHomeCoverIsCustom = Boolean(storedSemillasCover && storedSemillasCover !== defaultSemillasCover);

            res.render('admin/dashboard', {
                layout: 'admin/layout',
                parashot,
                parashotInfantiles,
                portfolio,
                ensenanzas,
                haftarot,
                blogs,
                noticias,
                noticiasShorts,
                semillas,
                semillasShorts: typeof semillasShorts !== 'undefined' ? semillasShorts : [],
                semillasArticulos: typeof semillasArticulos !== 'undefined' ? semillasArticulos : [],
                semillasHomeCover,
                semillasHomeCoverIsCustom,
                team,
                testimonials,
                pricing,
                sections,
                dashboardDynamicSections,
                eventCategories,
                blogCategories,
                noticiasCategories,
                semillasCategories,
                subscribers: typeof subscribers !== 'undefined' ? subscribers : [],
                currentCycle,
                allCycles,
                pwaDashboard,
                torahVivienteStats,
                msg: req.query.msg || null,
                error: req.query.error || null
            });
        } catch (error) {
            next(error);
        }
    },

    // ==================== PARASHOT ====================
    createParasha: async (req, res) => {
        try {
            let { parasha_number, title, description, subtitle, content, image_url, pdf_file, icon, link, youtube_link, cycle_id, cycle_name, new_cycle_name } = req.body;
            
            if (req.files) {
                if (req.files['image_file'] && req.files['image_file'][0]) {
                    image_url = '/assets/parashot/' + req.files['image_file'][0].filename;
                }
                if (req.files['pdf_upload'] && req.files['pdf_upload'][0]) {
                    pdf_file = '/uploads/pdf/' + req.files['pdf_upload'][0].filename;
                }
            }

            const TorahCycle = require('../models/TorahCycle');
            const Parasha = require('../models/Parasha');
            await Parasha.ensureColumns();

            if (cycle_id === '__new__' && new_cycle_name && new_cycle_name.trim()) {
                const createdCycle = await TorahCycle.createCycle({
                    name: new_cycle_name.trim(),
                    yearLabel: '',
                    notes: 'Creado al registrar nueva Parashá',
                    isCurrent: true
                });
                cycle_id = createdCycle.id;
                cycle_name = createdCycle.name;
            } else if (cycle_id && cycle_id !== '__new__') {
                const cycleObj = await TorahCycle.getCycleById(cycle_id);
                if (cycleObj) {
                    cycle_name = cycleObj.name;
                }
            } else {
                const currentCycle = await TorahCycle.getCurrentCycle();
                if (currentCycle) {
                    cycle_id = currentCycle.id;
                    cycle_name = currentCycle.name;
                }
            }

            console.log('--- Saving Parasha with cycle:', cycle_name, 'image_url:', image_url);
            await Parasha.create({ parasha_number, title, description, subtitle, content, image_url, pdf_file, icon, link, youtube_link, cycle_id, cycle_name });

            // Notificación automática a todos los suscriptores
            try {
                const NotificationService = require('../utils/notificationService');
                NotificationService.notifySubscribers({
                    type: 'parasha',
                    title: `${parasha_number ? '#' + parasha_number + ' ' : ''}${title}`,
                    subtitle: subtitle || '',
                    link: '/parashot',
                    description: description || '',
                    image_url: image_url || ''
                }).catch(e => console.warn('Aviso en notificación Parashá:', e.message));
            } catch(e) {}

            res.redirect('/admin/dashboard#pills-services');
        } catch (error) {
            console.error('Error createParasha:', error);
            res.redirect('/admin/dashboard#pills-services');
        }
    },

    editParashaPage: async (req, res) => {
        try {
            const Parasha = require('../models/Parasha');
            const TorahCycle = require('../models/TorahCycle');
            const ParashaInfantil = require('../models/ParashaInfantil');
            await Parasha.ensureColumns();
            const parasha = await Parasha.getById(req.params.id);
            if (!parasha) return res.redirect('/admin/dashboard');

            const currentCycle = await TorahCycle.getCurrentCycle();
            const allCycles = await TorahCycle.getAllCycles();

            let parashaInfantil = null;
            try {
                parashaInfantil = await ParashaInfantil.getByParashaId(parasha.id);
                if (!parashaInfantil && parasha.parasha_number) {
                    parashaInfantil = await ParashaInfantil.getByParashaNumber(parasha.parasha_number);
                }
            } catch (eInf) {}

            res.render('admin/edit_parasha', { 
                layout: 'admin/layout', 
                parasha, 
                parashaInfantil,
                currentCycle, 
                allCycles 
            });
        } catch (error) {
            res.redirect('/admin/dashboard');
        }
    },

    updateParasha: async (req, res) => {
        try {
            let { id, parasha_number, title, description, subtitle, content, image_url, pdf_file, icon, link, youtube_link, cycle_id, cycle_name, new_cycle_name } = req.body;
            
            if (req.files) {
                if (req.files['image_file'] && req.files['image_file'][0]) {
                    image_url = '/assets/parashot/' + req.files['image_file'][0].filename;
                }
                if (req.files['pdf_upload'] && req.files['pdf_upload'][0]) {
                    pdf_file = '/uploads/pdf/' + req.files['pdf_upload'][0].filename;
                }
            }

            const TorahCycle = require('../models/TorahCycle');
            const Parasha = require('../models/Parasha');
            await Parasha.ensureColumns();

            if (cycle_id === '__new__' && new_cycle_name && new_cycle_name.trim()) {
                const createdCycle = await TorahCycle.createCycle({
                    name: new_cycle_name.trim(),
                    yearLabel: '',
                    notes: 'Creado al actualizar Parashá',
                    isCurrent: true
                });
                cycle_id = createdCycle.id;
                cycle_name = createdCycle.name;
            } else if (cycle_id && cycle_id !== '__new__') {
                const cycleObj = await TorahCycle.getCycleById(cycle_id);
                if (cycleObj) {
                    cycle_name = cycleObj.name;
                }
            } else if (!cycle_id && cycle_name) {
                try {
                    const [matched] = await db.query('SELECT id, name FROM torah_cycles WHERE name = ? LIMIT 1', [cycle_name]);
                    if (matched && matched.length > 0) {
                        cycle_id = matched[0].id;
                    }
                } catch(e) {}
            }

            console.log('--- Updating Parasha ID:', id, 'with cycle:', cycle_name, 'cycle_id:', cycle_id, 'image_url:', image_url);
            await Parasha.update(id, { parasha_number, title, description, subtitle, content, image_url, pdf_file, icon, link, youtube_link, cycle_id, cycle_name });

            // Sincronizar ciclo con la Haftará vinculada a esta Parashá
            try {
                await db.query(
                    'UPDATE haftarot SET cycle_id = ?, cycle_name = ? WHERE parasha_id = ?',
                    [cycle_id || null, cycle_name || null, id]
                );
            } catch(e) {}

            // Notificación automática a suscriptores por actualización
            try {
                const NotificationService = require('../utils/notificationService');
                NotificationService.notifySubscribers({
                    type: 'parasha',
                    title: `${parasha_number ? '#' + parasha_number + ' ' : ''}${title} (Actualización)`,
                    subtitle: subtitle || '',
                    link: '/parashot',
                    description: description || '',
                    image_url: image_url || ''
                }).catch(e => console.warn('Aviso en notificación Parashá (update):', e.message));
            } catch(e) {}

            res.redirect('/admin/dashboard#pills-services');
        } catch (error) {
            console.error('Error updateParasha:', error);
            res.redirect('/admin/dashboard#pills-services');
        }
    },

    deleteParasha: async (req, res) => {
        const Parasha = require('../models/Parasha');
        await Parasha.delete(req.params.id);
        res.redirect('/admin/dashboard#pills-services');
    },

    // ==================== EVENTOS (PORTFOLIO) ====================
    createPortfolio: async (req, res) => {
        try {
            let { title, category, subtitle, description, event_date, content, image_url, seder_title, seder_content, seder_url } = req.body;
            let seder_pdf = '';
            let seder_image = '';
            let seder_file = (seder_url && seder_url.trim()) ? seder_url.trim() : null;

            const getUploadedFile = (fieldName) => {
                if (!req.files) return null;
                if (Array.isArray(req.files)) {
                    return req.files.find(f => f.fieldname === fieldName) || null;
                }
                return (req.files[fieldName] && req.files[fieldName][0]) ? req.files[fieldName][0] : null;
            };

            const imgF = getUploadedFile('image_file');
            if (imgF) image_url = '/uploads/portfolio/' + imgF.filename;
            else if (req.file) image_url = '/uploads/portfolio/' + req.file.filename;

            const pdfF = getUploadedFile('seder_pdf');
            if (pdfF) {
                seder_pdf = '/uploads/pdf/' + pdfF.filename;
                seder_file = seder_pdf;
            }

            const imgSederF = getUploadedFile('seder_image');
            if (imgSederF) {
                seder_image = '/uploads/seder/' + imgSederF.filename;
                if (!seder_file) seder_file = seder_image;
            }

            const fileF = getUploadedFile('seder_file');
            if (fileF) {
                const ext = path.extname(fileF.originalname).toLowerCase();
                if (fileF.mimetype === 'application/pdf' || ext === '.pdf') {
                    seder_file = '/uploads/pdf/' + fileF.filename;
                    if (!seder_pdf) seder_pdf = seder_file;
                } else {
                    seder_file = '/uploads/portfolio/' + fileF.filename;
                    if (!seder_image) seder_image = seder_file;
                }
            }
            
            const Portfolio = require('../models/Portfolio');
            await Portfolio.create({ 
                title, 
                subtitle, 
                category, 
                description, 
                content, 
                event_date: event_date || null, 
                image_url,
                seder_title: seder_title || '',
                seder_pdf,
                seder_image,
                seder_content: seder_content || '',
                seder_file
            });

            // Notificación automática a todos los suscriptores
            try {
                const NotificationService = require('../utils/notificationService');
                NotificationService.notifySubscribers({
                    type: 'evento',
                    title: title,
                    subtitle: subtitle || category || '',
                    link: '/eventos',
                    description: description || '',
                    image_url: image_url || ''
                }).catch(e => console.warn('Aviso en notificación Evento:', e.message));
            } catch(e) {}

            res.redirect('/admin/dashboard#pills-portfolio');
        } catch (error) {
            console.error('Error createPortfolio:', error);
            res.redirect('/admin/dashboard#pills-portfolio');
        }
    },

    editPortfolioPage: async (req, res) => {
        try {
            const Portfolio = require('../models/Portfolio');
            const evento = await Portfolio.getById(req.params.id);
            if (!evento) return res.redirect('/admin/dashboard#pills-portfolio');
            res.render('admin/edit_portfolio', { layout: 'admin/layout', evento });
        } catch (error) {
            res.redirect('/admin/dashboard#pills-portfolio');
        }
    },

    updatePortfolio: async (req, res) => {
        try {
            let { id, title, category, subtitle, description, event_date, content, image_url, seder_title, seder_content, seder_url, existing_seder_pdf, existing_seder_image, existing_seder_file, remove_seder_pdf, remove_seder_image, remove_seder } = req.body;
            let seder_pdf = remove_seder_pdf === '1' ? '' : (existing_seder_pdf || '');
            let seder_image = remove_seder_image === '1' ? '' : (existing_seder_image || '');
            let seder_file = (existing_seder_file && existing_seder_file.trim()) ? existing_seder_file.trim() : (seder_pdf || seder_image || null);

            if (remove_seder === '1' || remove_seder === 'true') {
                seder_file = null;
                seder_pdf = '';
                seder_image = '';
            } else if (seder_url && seder_url.trim()) {
                seder_file = seder_url.trim();
            }

            const getUploadedFile = (fieldName) => {
                if (!req.files) return null;
                if (Array.isArray(req.files)) {
                    return req.files.find(f => f.fieldname === fieldName) || null;
                }
                return (req.files[fieldName] && req.files[fieldName][0]) ? req.files[fieldName][0] : null;
            };

            const imgF = getUploadedFile('image_file');
            if (imgF) image_url = '/uploads/portfolio/' + imgF.filename;
            else if (req.file) image_url = '/uploads/portfolio/' + req.file.filename;

            const pdfF = getUploadedFile('seder_pdf');
            if (pdfF) {
                seder_pdf = '/uploads/pdf/' + pdfF.filename;
                seder_file = seder_pdf;
            }

            const imgSederF = getUploadedFile('seder_image');
            if (imgSederF) {
                seder_image = '/uploads/seder/' + imgSederF.filename;
                if (!seder_file) seder_file = seder_image;
            }

            const fileF = getUploadedFile('seder_file');
            if (fileF) {
                const ext = path.extname(fileF.originalname).toLowerCase();
                if (fileF.mimetype === 'application/pdf' || ext === '.pdf') {
                    seder_file = '/uploads/pdf/' + fileF.filename;
                    if (!seder_pdf) seder_pdf = seder_file;
                } else {
                    seder_file = '/uploads/portfolio/' + fileF.filename;
                    if (!seder_image) seder_image = seder_file;
                }
            }
            
            const formattedDate = event_date === '' ? null : event_date;

            const Portfolio = require('../models/Portfolio');
            await Portfolio.update(id, { 
                title, 
                subtitle, 
                category, 
                description, 
                content, 
                event_date: formattedDate, 
                image_url,
                seder_title: seder_title || '',
                seder_pdf,
                seder_image,
                seder_content: seder_content || '',
                seder_file
            });

            // Notificación automática a suscriptores por actualización
            try {
                const NotificationService = require('../utils/notificationService');
                NotificationService.notifySubscribers({
                    type: 'evento',
                    title: `${title} (Actualización)`,
                    subtitle: subtitle || category || '',
                    link: '/eventos',
                    description: description || '',
                    image_url: image_url || ''
                }).catch(e => console.warn('Aviso en notificación Evento (update):', e.message));
            } catch(e) {}

            res.redirect('/admin/dashboard#pills-portfolio');
        } catch (error) {
            console.error('Error updatePortfolio:', error);
            res.redirect('/admin/dashboard#pills-portfolio');
        }
    },

    deletePortfolio: async (req, res) => {
        try {
            const db = require('../config/db');
            await db.query('DELETE FROM portfolio WHERE id = ?', [req.params.id]);
            res.redirect('/admin/dashboard#pills-portfolio');
        } catch (error) {
            console.error('Error deletePortfolio:', error);
            res.redirect('/admin/dashboard#pills-portfolio');
        }
    },

    // ==================== ENSEÑANZAS ====================
    createEnsenanza: async (req, res) => {
        try {
            let { title, subtitle, teaching_date, description, content, youtube_link, image_url, author, author_role, author_img, authors, authors_json } = req.body;
            if (req.file) {
                image_url = '/uploads/ensenanzas/' + req.file.filename;
            }

            let finalAuthors = authors || authors_json;
            if (!finalAuthors && req.body.author_name) {
                const names = Array.isArray(req.body.author_name) ? req.body.author_name : [req.body.author_name];
                const roles = Array.isArray(req.body.author_role) ? req.body.author_role : [req.body.author_role];
                const imgs = Array.isArray(req.body.author_img) ? req.body.author_img : [req.body.author_img];
                finalAuthors = names.map((name, idx) => ({
                    name: (name || '').trim(),
                    role: (roles[idx] || 'Moréh').trim(),
                    img: (imgs[idx] || '/assets/img/team/kaleb.jpg').trim()
                })).filter(a => a.name);
            }
            
            const Ensenanza = require('../models/Ensenanza');
            await Ensenanza.create({
                title,
                subtitle: subtitle || '',
                teaching_date: teaching_date || new Date().toISOString().split('T')[0],
                description: description || '',
                content: content || '',
                youtube_link: youtube_link || '',
                image_url: image_url || '',
                author: author || 'Moréh Kaleb',
                author_role: author_role || 'Moréh',
                author_img: author_img || '/assets/img/team/kaleb.jpg',
                authors: finalAuthors
            });

            // Notificación automática a todos los suscriptores
            try {
                const NotificationService = require('../utils/notificationService');
                NotificationService.notifySubscribers({
                    type: 'ensenanza',
                    title: title,
                    subtitle: subtitle || '',
                    link: '/ensenanzas',
                    description: description || '',
                    image_url: image_url || '',
                    author: (finalAuthors && finalAuthors[0]) ? finalAuthors[0].name : (author || 'Moréh Kaleb')
                }).catch(e => console.warn('Aviso en notificación Enseñanza:', e.message));
            } catch(e) {}

            res.redirect('/admin/dashboard#pills-ensenanzas');
        } catch (error) {
            console.error('Error createEnsenanza:', error);
            res.redirect('/admin/dashboard#pills-ensenanzas');
        }
    },

    editEnsenanzaPage: async (req, res) => {
        try {
            const Ensenanza = require('../models/Ensenanza');
            const Team = require('../models/Team');
            const ensenanza = await Ensenanza.getById(req.params.id);
            if (!ensenanza) return res.redirect('/admin/dashboard#pills-ensenanzas');
            
            let team = [];
            try {
                team = await Team.getAll();
            } catch(e) {}

            res.render('admin/edit_ensenanza', { layout: 'admin/layout', ensenanza, team });
        } catch (error) {
            console.error('Error editEnsenanzaPage:', error);
            res.redirect('/admin/dashboard#pills-ensenanzas');
        }
    },

    updateEnsenanza: async (req, res) => {
        try {
            let { id, title, subtitle, teaching_date, description, content, youtube_link, image_url, author, author_role, author_img, authors, authors_json } = req.body;
            if (req.file) {
                image_url = '/uploads/ensenanzas/' + req.file.filename;
            }

            let finalAuthors = authors || authors_json;
            if (!finalAuthors && req.body.author_name) {
                const names = Array.isArray(req.body.author_name) ? req.body.author_name : [req.body.author_name];
                const roles = Array.isArray(req.body.author_role) ? req.body.author_role : [req.body.author_role];
                const imgs = Array.isArray(req.body.author_img) ? req.body.author_img : [req.body.author_img];
                finalAuthors = names.map((name, idx) => ({
                    name: (name || '').trim(),
                    role: (roles[idx] || 'Moréh').trim(),
                    img: (imgs[idx] || '/assets/img/team/kaleb.jpg').trim()
                })).filter(a => a.name);
            }
            
            const Ensenanza = require('../models/Ensenanza');
            await Ensenanza.update(id, {
                title,
                subtitle: subtitle || '',
                teaching_date: teaching_date || new Date().toISOString().split('T')[0],
                description: description || '',
                content: content || '',
                youtube_link: youtube_link || '',
                image_url: image_url || '',
                author: author || 'Moréh Kaleb',
                author_role: author_role || 'Moréh',
                author_img: author_img || '/assets/img/team/kaleb.jpg',
                authors: finalAuthors
            });

            // Notificación automática a suscriptores por actualización
            try {
                const NotificationService = require('../utils/notificationService');
                NotificationService.notifySubscribers({
                    type: 'ensenanza',
                    title: `${title} (Actualización)`,
                    subtitle: subtitle || '',
                    link: '/ensenanzas',
                    description: description || '',
                    image_url: image_url || '',
                    author: (finalAuthors && finalAuthors[0]) ? finalAuthors[0].name : (author || 'Moréh Kaleb')
                }).catch(e => console.warn('Aviso en notificación Enseñanza (update):', e.message));
            } catch(e) {}

            res.redirect('/admin/dashboard#pills-ensenanzas');
        } catch (error) {
            console.error('Error updateEnsenanza:', error);
            res.redirect('/admin/dashboard#pills-ensenanzas');
        }
    },

    deleteEnsenanza: async (req, res) => {
        try {
            const Ensenanza = require('../models/Ensenanza');
            await Ensenanza.delete(req.params.id);
            res.redirect('/admin/dashboard#pills-ensenanzas');
        } catch (error) {
            console.error('Error deleteEnsenanza:', error);
            res.redirect('/admin/dashboard#pills-ensenanzas');
        }
    },



    // ==================== HAFTARÁ ====================
    createHaftara: async (req, res) => {
        try {
            let { parasha_id, title, subtitle, parasha_reference, description, content, youtube_link, audio_url, image_url, pdf_url, author, author_role, author_img, authors, authors_json, gain_db } = req.body;
            if (req.files) {
                if (req.files['image_file'] && req.files['image_file'][0]) {
                    image_url = '/uploads/haftara/' + req.files['image_file'][0].filename;
                }
                if (req.files['audio_file'] && req.files['audio_file'][0]) {
                    audio_url = '/uploads/audios/' + req.files['audio_file'][0].filename;
                }
                if (req.files['pdf_file'] && req.files['pdf_file'][0]) {
                    pdf_url = '/uploads/pdf/' + req.files['pdf_file'][0].filename;
                }
                if (req.files['pdf_file'] && req.files['pdf_file'][0]) {
                    pdf_url = '/uploads/pdf/' + req.files['pdf_file'][0].filename;
                }
            } else if (req.file) {
                image_url = '/uploads/haftara/' + req.file.filename;
            }

            let finalAuthors = authors || authors_json;
            if (!finalAuthors && req.body.author_name) {
                const names = Array.isArray(req.body.author_name) ? req.body.author_name : [req.body.author_name];
                const roles = Array.isArray(req.body.author_role) ? req.body.author_role : [req.body.author_role];
                const imgs = Array.isArray(req.body.author_img) ? req.body.author_img : [req.body.author_img];
                finalAuthors = names.map((name, idx) => ({
                    name: (name || '').trim(),
                    role: (roles[idx] || 'Moréh').trim(),
                    img: (imgs[idx] || '/assets/img/team/kaleb.jpg').trim()
                })).filter(a => a.name);
            }
            
            const cleanGain = Math.max(0, Math.min(24, Number(gain_db) || 0));

            const Haftara = require('../models/Haftara');
            await Haftara.create({
                parasha_id: parasha_id ? parseInt(parasha_id) : null,
                title,
                subtitle: subtitle || '',
                parasha_reference: parasha_reference || '',
                description: description || '',
                content: content || '',
                youtube_link: youtube_link || '',
                audio_url: audio_url || '',
                pdf_url: pdf_url || null,
                gain_db: cleanGain,
                image_url: image_url || '',
                author: author || 'Moréh Kaleb',
                author_role: author_role || 'Moréh',
                author_img: author_img || '/assets/img/team/kaleb.jpg',
                authors: finalAuthors
            });

            // Notificación automática a todos los suscriptores
            try {
                const NotificationService = require('../utils/notificationService');
                NotificationService.notifySubscribers({
                    type: 'haftara',
                    title: title,
                    subtitle: subtitle || parasha_reference || '',
                    link: '/haftara',
                    description: description || '',
                    image_url: image_url || '',
                    author: (finalAuthors && finalAuthors[0]) ? finalAuthors[0].name : (author || 'Moréh Kaleb')
                }).catch(e => console.warn('Aviso en notificación Haftará:', e.message));
            } catch(e) {}

            res.redirect('/admin/dashboard?msg=' + encodeURIComponent('Haftará guardada exitosamente.') + '#pills-haftara');
        } catch (error) {
            console.error('Error createHaftara:', error);
            res.redirect('/admin/dashboard?error=' + encodeURIComponent('Error al guardar Haftará: ' + error.message) + '#pills-haftara');
        }
    },

    editHaftaraPage: async (req, res) => {
        try {
            const Haftara = require('../models/Haftara');
            const Parasha = require('../models/Parasha');
            const Team = require('../models/Team');
            const haftara = await Haftara.getById(req.params.id);
            if (!haftara) return res.redirect('/admin/dashboard#pills-haftara');
            
            let team = [];
            try {
                team = await Team.getAll();
            } catch(e) {}

            let parashot = [];
            try {
                parashot = await Parasha.getAll();
            } catch(e) {}

            res.render('admin/edit_haftara', { layout: 'admin/layout', haftara, team, parashot });
        } catch (error) {
            console.error('Error editHaftaraPage:', error);
            res.redirect('/admin/dashboard#pills-haftara');
        }
    },

    updateHaftara: async (req, res) => {
        try {
            let { id, parasha_id, title, subtitle, parasha_reference, description, content, youtube_link, audio_url, image_url, pdf_url, author, author_role, author_img, authors, authors_json, gain_db } = req.body;
            if (req.files) {
                if (req.files['image_file'] && req.files['image_file'][0]) {
                    image_url = '/uploads/haftara/' + req.files['image_file'][0].filename;
                }
                if (req.files['audio_file'] && req.files['audio_file'][0]) {
                    audio_url = '/uploads/audios/' + req.files['audio_file'][0].filename;
                }
                if (req.files['pdf_file'] && req.files['pdf_file'][0]) {
                    pdf_url = '/uploads/pdf/' + req.files['pdf_file'][0].filename;
                }
            } else if (req.file) {
                image_url = '/uploads/haftara/' + req.file.filename;
            }

            let finalAuthors = authors || authors_json;
            if (!finalAuthors && req.body.author_name) {
                const names = Array.isArray(req.body.author_name) ? req.body.author_name : [req.body.author_name];
                const roles = Array.isArray(req.body.author_role) ? req.body.author_role : [req.body.author_role];
                const imgs = Array.isArray(req.body.author_img) ? req.body.author_img : [req.body.author_img];
                finalAuthors = names.map((name, idx) => ({
                    name: (name || '').trim(),
                    role: (roles[idx] || 'Moréh').trim(),
                    img: (imgs[idx] || '/assets/img/team/kaleb.jpg').trim()
                })).filter(a => a.name);
            }
            
            const cleanGain = gain_db !== undefined ? Math.max(0, Math.min(24, Number(gain_db) || 0)) : 0;

            const Haftara = require('../models/Haftara');
            await Haftara.update(id, {
                parasha_id: parasha_id ? parseInt(parasha_id) : null,
                title,
                subtitle: subtitle || '',
                parasha_reference: parasha_reference || '',
                description: description || '',
                content: content || '',
                youtube_link: youtube_link || '',
                audio_url: audio_url || '',
                pdf_url: pdf_url || null,
                gain_db: cleanGain,
                image_url: image_url || '',
                author: author || 'Moréh Kaleb',
                author_role: author_role || 'Moréh',
                author_img: author_img || '/assets/img/team/kaleb.jpg',
                authors: finalAuthors
            });

            // Notificación automática a suscriptores por actualización
            try {
                const NotificationService = require('../utils/notificationService');
                NotificationService.notifySubscribers({
                    type: 'haftara',
                    title: `${title} (Actualización)`,
                    subtitle: subtitle || parasha_reference || '',
                    link: '/haftara',
                    description: description || '',
                    image_url: image_url || '',
                    author: (finalAuthors && finalAuthors[0]) ? finalAuthors[0].name : (author || 'Moréh Kaleb')
                }).catch(e => console.warn('Aviso en notificación Haftará (update):', e.message));
            } catch(e) {}

            res.redirect('/admin/dashboard?msg=' + encodeURIComponent('Haftará actualizada exitosamente.') + '#pills-haftara');
        } catch (error) {
            console.error('Error updateHaftara:', error);
            res.redirect('/admin/dashboard?error=' + encodeURIComponent('Error al actualizar Haftará: ' + error.message) + '#pills-haftara');
        }
    },

    deleteHaftara: async (req, res) => {
        try {
            const Haftara = require('../models/Haftara');
            await Haftara.delete(req.params.id);
            res.redirect('/admin/dashboard#pills-haftara');
        } catch (error) {
            console.error('Error deleteHaftara:', error);
            res.redirect('/admin/dashboard#pills-haftara');
        }
    },

    // ==================== SEMILLAS DE TORAH ====================
    createSemillas: async (req, res) => {
        try {
            let { title, subtitle, category, author, description, content, youtube_link, is_published, image_url, pdf_file, video_file } = req.body;
            
            if (req.files && req.files.length > 0) {
                const filesList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
                for (const f of filesList) {
                    if (f.fieldname === 'image_file') image_url = '/uploads/semillas/' + f.filename;
                    else if (f.fieldname === 'pdf_upload') pdf_file = '/uploads/pdf/' + f.filename;
                    else if (f.fieldname === 'video_upload') video_file = '/uploads/videos/' + f.filename;
                }
            } else if (req.file) {
                image_url = '/uploads/semillas/' + req.file.filename;
            }

            const SemillasTorah = require('../models/SemillasTorah');
            await SemillasTorah.create({
                title,
                subtitle: subtitle || '',
                category: category || 'Parashá Infantil',
                author: author || 'Elva Avila',
                description: description || '',
                content: content || '',
                youtube_link: youtube_link || '',
                video_file: video_file || '',
                image_url: image_url || '',
                pdf_file: pdf_file || '',
                is_published: is_published !== '0' && is_published !== false
            });

            // Notificación automática a todos los suscriptores
            try {
                const NotificationService = require('../utils/notificationService');
                NotificationService.notifySubscribers({
                    type: 'semillas',
                    title: title,
                    subtitle: subtitle || '',
                    link: '/semillas-de-torah',
                    description: description || '',
                    image_url: image_url || '',
                    author: author || 'Elva Avila'
                }).catch(e => console.warn('Aviso en notificación Semillas:', e.message));
            } catch(e) {}

            res.redirect('/admin/dashboard#pills-semillas');
        } catch (error) {
            console.error('Error createSemillas:', error);
            res.redirect('/admin/dashboard#pills-semillas');
        }
    },

    editSemillasPage: async (req, res) => {
        try {
            const SemillasTorah = require('../models/SemillasTorah');
            const item = await SemillasTorah.getById(req.params.id);
            if (!item) return res.redirect('/admin/dashboard#pills-semillas');
            res.render('admin/edit_semillas', { layout: 'admin/layout', item });
        } catch (error) {
            console.error('Error editSemillasPage:', error);
            res.redirect('/admin/dashboard#pills-semillas');
        }
    },

    updateSemillas: async (req, res) => {
        try {
            let { id, title, subtitle, category, author, description, content, youtube_link, is_published, image_url, pdf_file, video_file } = req.body;
            
            if (req.files && req.files.length > 0) {
                const filesList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
                for (const f of filesList) {
                    if (f.fieldname === 'image_file') image_url = '/uploads/semillas/' + f.filename;
                    else if (f.fieldname === 'pdf_upload') pdf_file = '/uploads/pdf/' + f.filename;
                    else if (f.fieldname === 'video_upload') video_file = '/uploads/videos/' + f.filename;
                }
            } else if (req.file) {
                image_url = '/uploads/semillas/' + req.file.filename;
            }

            const SemillasTorah = require('../models/SemillasTorah');
            await SemillasTorah.update(id, {
                title,
                subtitle: subtitle || '',
                category: category || 'Parashá Infantil',
                author: author || 'Elva Avila',
                description: description || '',
                content: content || '',
                youtube_link: youtube_link || '',
                video_file: video_file !== undefined ? video_file : '',
                image_url: image_url || '',
                pdf_file: pdf_file || '',
                is_published: is_published !== '0' && is_published !== false
            });

            // Notificación automática a suscriptores por actualización
            try {
                const NotificationService = require('../utils/notificationService');
                NotificationService.notifySubscribers({
                    type: 'semillas',
                    title: `${title} (Actualización)`,
                    subtitle: subtitle || '',
                    link: '/semillas-de-torah',
                    description: description || '',
                    image_url: image_url || '',
                    author: author || 'Elva Avila'
                }).catch(e => console.warn('Aviso en notificación Semillas (update):', e.message));
            } catch(e) {}

            res.redirect('/admin/dashboard#pills-semillas');
        } catch (error) {
            console.error('Error updateSemillas:', error);
            res.redirect('/admin/dashboard#pills-semillas');
        }
    },

    deleteSemillas: async (req, res) => {
        try {
            const SemillasTorah = require('../models/SemillasTorah');
            await SemillasTorah.delete(req.params.id);
            res.redirect('/admin/dashboard#pills-semillas');
        } catch (error) {
            console.error('Error deleteSemillas:', error);
            res.redirect('/admin/dashboard#pills-semillas');
        }
    },

    updateSemillasPortada: async (req, res) => {
        try {
            let newCoverUrl = '';
            if (req.file) {
                newCoverUrl = '/uploads/semillas/' + req.file.filename;
            } else if (req.body.cover_image_url && String(req.body.cover_image_url).trim()) {
                const candidate = String(req.body.cover_image_url).trim();
                if (/^(\/|https?:\/\/)/i.test(candidate)) {
                    newCoverUrl = candidate;
                } else {
                    return res.redirect('/admin/dashboard?error=' + encodeURIComponent('La URL de la imagen debe comenzar con https:// o /.') + '#admin-semillas-portada');
                }
            }

            if (!newCoverUrl) {
                return res.redirect('/admin/dashboard?error=' + encodeURIComponent('Por favor selecciona una imagen desde tu dispositivo o ingresa una URL válida.') + '#admin-semillas-portada');
            }

            const [existingRows] = await db.query('SELECT id FROM site_settings WHERE setting_key = ?', ['semillas_home_cover']);
            if (existingRows.length > 0) {
                await SiteSettings.set('semillas_home_cover', newCoverUrl);
            } else {
                await SiteSettings.create({
                    setting_key: 'semillas_home_cover',
                    setting_value: newCoverUrl,
                    setting_type: 'text',
                    setting_group: 'semillas',
                    label: 'Portada Semillas de Torah (Inicio)'
                });
            }

            res.redirect('/admin/dashboard?msg=' + encodeURIComponent('¡Portada de Semillas de Torah actualizada correctamente!') + '#admin-semillas-portada');
        } catch (error) {
            console.error('Error updateSemillasPortada:', error);
            res.redirect('/admin/dashboard?error=' + encodeURIComponent('No se pudo actualizar la portada: ' + error.message) + '#admin-semillas-portada');
        }
    },

    resetSemillasPortada: async (req, res) => {
        try {
            await SiteSettings.delete('semillas_home_cover');
            res.redirect('/admin/dashboard?msg=' + encodeURIComponent('Se restauró la portada original de Semillas de Torah.') + '#admin-semillas-portada');
        } catch (error) {
            console.error('Error resetSemillasPortada:', error);
            res.redirect('/admin/dashboard?error=' + encodeURIComponent('No se pudo restaurar la portada: ' + error.message) + '#admin-semillas-portada');
        }
    },

    // ==================== SEMILLAS SHORTS / ALIYOT CON NIÑOS ====================
    createSemillasShort: async (req, res) => {
        try {
            let { title, short_type, category, child_name, parasha_name, aliyah_number, reading_date, verses_reference, youtube_short_url, description, is_highlight, is_published, thumbnail_url, video_url } = req.body;
            
            if (req.files && req.files.length > 0) {
                const filesList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
                for (const f of filesList) {
                    if (f.fieldname === 'thumbnail_file') thumbnail_url = '/uploads/semillas/' + f.filename;
                    else if (f.fieldname === 'video_upload') video_url = '/uploads/videos/' + f.filename;
                }
            }

            const SemillasShort = require('../models/SemillasShort');
            await SemillasShort.create({
                title,
                short_type: short_type || 'aliya',
                category: category || (short_type === 'general' ? 'General / Temas Diversos' : 'Aliyot con Niños'),
                child_name: child_name || '',
                parasha_name: parasha_name || '',
                aliyah_number: aliyah_number || (short_type === 'general' ? null : 1),
                reading_date: reading_date || null,
                verses_reference: verses_reference || '',
                video_url: video_url || '',
                youtube_short_url: youtube_short_url || '',
                thumbnail_url: thumbnail_url || '',
                description: description || '',
                is_highlight: is_highlight === '1' || is_highlight === true || is_highlight === 'on',
                is_published: is_published !== '0' && is_published !== false
            });

            // Notificación automática a todos los suscriptores
            try {
                const NotificationService = require('../utils/notificationService');
                NotificationService.notifySubscribers({
                    type: 'semillas',
                    title: title,
                    subtitle: child_name ? `Aliyá con ${child_name} · ${parasha_name || ''}` : (parasha_name || category || ''),
                    link: '/semillas-de-torah',
                    description: description || '',
                    image_url: thumbnail_url || ''
                }).catch(e => console.warn('Aviso en notificación Short Infantil:', e.message));
            } catch(e) {}

            res.redirect('/admin/dashboard#admin-semillas-shorts');
        } catch (error) {
            console.error('Error createSemillasShort:', error);
            res.redirect('/admin/dashboard#admin-semillas-shorts');
        }
    },

    editSemillasShortPage: async (req, res) => {
        try {
            const SemillasShort = require('../models/SemillasShort');
            const Parasha = require('../models/Parasha');
            const item = await SemillasShort.getById(req.params.id);
            if (!item) return res.redirect('/admin/dashboard#admin-semillas-shorts');
            let parashot = [];
            try {
                parashot = await Parasha.getAll();
            } catch(e) {}
            res.render('admin/edit_semillas_short', { layout: 'admin/layout', item, parashot });
        } catch (error) {
            console.error('Error editSemillasShortPage:', error);
            res.redirect('/admin/dashboard#admin-semillas-shorts');
        }
    },

    updateSemillasShort: async (req, res) => {
        try {
            let { id, title, short_type, category, child_name, parasha_name, aliyah_number, reading_date, verses_reference, youtube_short_url, description, is_highlight, is_published, thumbnail_url, video_url, views_count } = req.body;
            
            if (req.files && req.files.length > 0) {
                const filesList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
                for (const f of filesList) {
                    if (f.fieldname === 'thumbnail_file') thumbnail_url = '/uploads/semillas/' + f.filename;
                    else if (f.fieldname === 'video_upload') video_url = '/uploads/videos/' + f.filename;
                }
            }

            const SemillasShort = require('../models/SemillasShort');
            await SemillasShort.update(id, {
                title,
                short_type: short_type || 'aliya',
                category: category || (short_type === 'general' ? 'General / Temas Diversos' : 'Aliyot con Niños'),
                child_name: child_name || '',
                parasha_name: parasha_name || '',
                aliyah_number: aliyah_number || (short_type === 'general' ? null : 1),
                reading_date: reading_date || null,
                verses_reference: verses_reference || '',
                video_url: video_url !== undefined ? video_url : '',
                youtube_short_url: youtube_short_url || '',
                thumbnail_url: thumbnail_url || '',
                description: description || '',
                is_highlight: is_highlight === '1' || is_highlight === true || is_highlight === 'on',
                is_published: is_published !== '0' && is_published !== false,
                views_count: views_count !== undefined ? views_count : null
            });

            // Notificación automática a suscriptores por actualización
            try {
                const NotificationService = require('../utils/notificationService');
                NotificationService.notifySubscribers({
                    type: 'semillas',
                    title: `${title} (Actualización)`,
                    subtitle: child_name ? `Aliyá con ${child_name} · ${parasha_name || ''}` : (parasha_name || category || ''),
                    link: '/semillas-de-torah',
                    description: description || '',
                    image_url: thumbnail_url || ''
                }).catch(e => console.warn('Aviso en notificación Short Infantil (update):', e.message));
            } catch(e) {}

            res.redirect('/admin/dashboard#admin-semillas-shorts');
        } catch (error) {
            console.error('Error updateSemillasShort:', error);
            res.redirect('/admin/dashboard#admin-semillas-shorts');
        }
    },

    deleteSemillasShort: async (req, res) => {
        try {
            const SemillasShort = require('../models/SemillasShort');
            await SemillasShort.delete(req.params.id);
            res.redirect('/admin/dashboard#admin-semillas-shorts');
        } catch (error) {
            console.error('Error deleteSemillasShort:', error);
            res.redirect('/admin/dashboard#admin-semillas-shorts');
        }
    },

    // ==================== SEMILLAS ARTÍCULOS & RESÚMENES DE PARASHÁ ====================
    semillasArticulosIndex: async (req, res, next) => {
        try {
            const SemillasArticulo = require('../models/SemillasArticulo');
            const items = await SemillasArticulo.getAll();
            const categories = await SemillasArticulo.getCategories();
            res.render('admin/semillas_articulos_index', {
                layout: 'admin/layout',
                items,
                categories,
                activePage: 'semillas-articulos'
            });
        } catch (error) {
            next(error);
        }
    },

    toggleSemillasArticulo: async (req, res) => {
        try {
            const SemillasArticulo = require('../models/SemillasArticulo');
            const item = await SemillasArticulo.getById(req.params.id);
            if (item) {
                await SemillasArticulo.update(item.id, {
                    ...item,
                    is_published: !item.is_published
                });
            }
            const referer = req.get('Referer') || '/admin/semillas-articulos';
            res.redirect(referer);
        } catch (error) {
            console.error('Error toggleSemillasArticulo:', error);
            res.redirect('/admin/semillas-articulos');
        }
    },

    createSemillasArticulo: async (req, res) => {
        try {
            let {
                title,
                parasha_name,
                category,
                biblical_reference,
                key_verse,
                summary,
                content,
                main_image,
                pdf_file,
                video_file,
                youtube_link,
                author,
                tags,
                is_published
            } = req.body;

            let galleryImages = [];

            if (req.files && req.files.length > 0) {
                const filesList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
                for (const f of filesList) {
                    if (f.fieldname === 'image_file') main_image = '/uploads/semillas/' + f.filename;
                    else if (f.fieldname === 'pdf_upload') pdf_file = '/uploads/pdf/' + f.filename;
                    else if (f.fieldname === 'video_upload') video_file = '/uploads/videos/' + f.filename;
                    else if (f.fieldname === 'gallery_images') galleryImages.push('/uploads/semillas/' + f.filename);
                }
            }

            const SemillasArticulo = require('../models/SemillasArticulo');
            await SemillasArticulo.create({
                title,
                parasha_name: parasha_name || '',
                category: category || 'Resumen Semanal de Parashá',
                biblical_reference: biblical_reference || '',
                key_verse: key_verse || '',
                summary: summary || '',
                content: content || '',
                main_image: main_image || '',
                gallery_images: galleryImages,
                pdf_file: pdf_file || '',
                video_file: video_file || '',
                youtube_link: youtube_link || '',
                author: author || 'Elva Avila',
                tags: tags || '',
                is_published: is_published !== '0' && is_published !== false
            });

            // Notificación automática a todos los suscriptores
            try {
                const NotificationService = require('../utils/notificationService');
                NotificationService.notifySubscribers({
                    type: 'semillas',
                    title: title,
                    subtitle: parasha_name ? ('Parashá ' + parasha_name) : (category || 'Resumen Infantil'),
                    link: '/semillas-de-torah',
                    description: summary || key_verse || '',
                    image_url: main_image || '',
                    author: author || 'Elva Avila'
                }).catch(e => console.warn('Aviso en notificación Semillas Articulo:', e.message));
            } catch(e) {}

            res.redirect('/admin/dashboard#admin-semillas-articulos');
        } catch (error) {
            console.error('Error createSemillasArticulo:', error);
            res.redirect('/admin/dashboard#admin-semillas-articulos');
        }
    },

    editSemillasArticuloPage: async (req, res) => {
        try {
            const SemillasArticulo = require('../models/SemillasArticulo');
            const Parasha = require('../models/Parasha');
            const item = await SemillasArticulo.getById(req.params.id);
            if (!item) return res.redirect('/admin/dashboard#admin-semillas-articulos');

            let parashot = [];
            try {
                parashot = await Parasha.getAll();
            } catch(e) {}

            res.render('admin/edit_semillas_articulo', { layout: 'admin/layout', item, parashot });
        } catch (error) {
            console.error('Error editSemillasArticuloPage:', error);
            res.redirect('/admin/dashboard#admin-semillas-articulos');
        }
    },

    updateSemillasArticulo: async (req, res) => {
        try {
            let {
                id,
                title,
                parasha_name,
                category,
                biblical_reference,
                key_verse,
                summary,
                content,
                main_image,
                existing_gallery_images,
                pdf_file,
                video_file,
                existing_video_file,
                remove_video,
                youtube_link,
                author,
                tags,
                is_published
            } = req.body;

            let finalGallery = [];
            if (existing_gallery_images) {
                if (Array.isArray(existing_gallery_images)) {
                    finalGallery = existing_gallery_images.filter(x => x && x.trim() !== '');
                } else if (typeof existing_gallery_images === 'string') {
                    try {
                        const parsed = JSON.parse(existing_gallery_images);
                        if (Array.isArray(parsed)) finalGallery = parsed;
                        else finalGallery = [existing_gallery_images];
                    } catch(e) {
                        finalGallery = [existing_gallery_images];
                    }
                }
            }

            if (!video_file && existing_video_file) {
                video_file = existing_video_file;
            }
            if (remove_video === '1') {
                video_file = '';
            }

            if (req.files && req.files.length > 0) {
                const filesList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
                for (const f of filesList) {
                    if (f.fieldname === 'image_file') main_image = '/uploads/semillas/' + f.filename;
                    else if (f.fieldname === 'pdf_upload') pdf_file = '/uploads/pdf/' + f.filename;
                    else if (f.fieldname === 'video_upload') video_file = '/uploads/videos/' + f.filename;
                    else if (f.fieldname === 'gallery_images') finalGallery.push('/uploads/semillas/' + f.filename);
                }
            }

            const SemillasArticulo = require('../models/SemillasArticulo');
            await SemillasArticulo.update(id, {
                title,
                parasha_name: parasha_name || '',
                category: category || 'Resumen Semanal de Parashá',
                biblical_reference: biblical_reference || '',
                key_verse: key_verse || '',
                summary: summary || '',
                content: content || '',
                main_image: main_image || '',
                gallery_images: finalGallery,
                pdf_file: pdf_file || '',
                video_file: video_file || '',
                youtube_link: youtube_link || '',
                author: author || 'Elva Avila',
                tags: tags || '',
                is_published: is_published !== '0' && is_published !== false
            });

            // Notificación automática a suscriptores por actualización
            try {
                const NotificationService = require('../utils/notificationService');
                NotificationService.notifySubscribers({
                    type: 'semillas',
                    title: `${title} (Actualización)`,
                    subtitle: parasha_name ? ('Parashá ' + parasha_name) : (category || 'Resumen Infantil'),
                    link: '/semillas-de-torah',
                    description: summary || key_verse || '',
                    image_url: main_image || '',
                    author: author || 'Elva Avila'
                }).catch(e => console.warn('Aviso en notificación Semillas Articulo (update):', e.message));
            } catch(e) {}

            res.redirect('/admin/dashboard#admin-semillas-articulos');
        } catch (error) {
            console.error('Error updateSemillasArticulo:', error);
            res.redirect('/admin/dashboard#admin-semillas-articulos');
        }
    },

    deleteSemillasArticulo: async (req, res) => {
        try {
            const SemillasArticulo = require('../models/SemillasArticulo');
            await SemillasArticulo.delete(req.params.id);
            res.redirect('/admin/dashboard#admin-semillas-articulos');
        } catch (error) {
            console.error('Error deleteSemillasArticulo:', error);
            res.redirect('/admin/dashboard#admin-semillas-articulos');
        }
    },

    // ==================== BLOG / ARTÍCULOS ====================
    createBlogPost: async (req, res) => {
        try {
            let { title, subtitle, category, author, summary, content, tags, is_published, image_url } = req.body;
            if (req.file) {
                image_url = '/uploads/blog/' + req.file.filename;
            }
            
            const BlogPost = require('../models/BlogPost');
            await BlogPost.create({
                title,
                subtitle: subtitle || '',
                category: category || 'Reflexiones',
                author: author || 'Hablemos de YHWH',
                summary: summary || '',
                content: content || '',
                tags: tags || '',
                is_published: is_published !== '0' && is_published !== false,
                image_url: image_url || ''
            });

            // Notificación automática a todos los suscriptores
            try {
                const NotificationService = require('../utils/notificationService');
                NotificationService.notifySubscribers({
                    type: 'blog',
                    title: title,
                    subtitle: subtitle || '',
                    link: '/blog',
                    description: summary || '',
                    image_url: image_url || '',
                    author: author || 'Hablemos de YHWH'
                }).catch(e => console.warn('Aviso en notificación Blog:', e.message));
            } catch(e) {}

            res.redirect('/admin/dashboard#pills-blog');
        } catch (error) {
            console.error('Error createBlogPost:', error);
            res.redirect('/admin/dashboard#pills-blog');
        }
    },

    editBlogPostPage: async (req, res) => {
        try {
            const BlogPost = require('../models/BlogPost');
            const post = await BlogPost.getById(req.params.id);
            if (!post) return res.redirect('/admin/dashboard#pills-blog');
            
            let blogCategories = [];
            try {
                blogCategories = await BlogPost.getCategories();
            } catch(e) {}

            res.render('admin/edit_blog', { layout: 'admin/layout', post, blogCategories });
        } catch (error) {
            console.error('Error editBlogPostPage:', error);
            res.redirect('/admin/dashboard#pills-blog');
        }
    },

    updateBlogPost: async (req, res) => {
        try {
            let { id, title, subtitle, category, author, summary, content, tags, is_published, image_url } = req.body;
            if (req.file) {
                image_url = '/uploads/blog/' + req.file.filename;
            }
            
            const BlogPost = require('../models/BlogPost');
            await BlogPost.update(id, {
                title,
                subtitle: subtitle || '',
                category: category || 'Reflexiones',
                author: author || 'Hablemos de YHWH',
                summary: summary || '',
                content: content || '',
                tags: tags || '',
                is_published: is_published !== '0' && is_published !== false,
                image_url: image_url || ''
            });

            // Notificación automática a suscriptores por actualización
            try {
                const NotificationService = require('../utils/notificationService');
                NotificationService.notifySubscribers({
                    type: 'blog',
                    title: `${title} (Actualización)`,
                    subtitle: subtitle || '',
                    link: '/blog',
                    description: summary || '',
                    image_url: image_url || '',
                    author: author || 'Hablemos de YHWH'
                }).catch(e => console.warn('Aviso en notificación Blog (update):', e.message));
            } catch(e) {}

            res.redirect('/admin/dashboard#pills-blog');
        } catch (error) {
            console.error('Error updateBlogPost:', error);
            res.redirect('/admin/dashboard#pills-blog');
        }
    },

    deleteBlogPost: async (req, res) => {
        try {
            const BlogPost = require('../models/BlogPost');
            await BlogPost.delete(req.params.id);
            res.redirect('/admin/dashboard#pills-blog');
        } catch (error) {
            console.error('Error deleteBlogPost:', error);
            res.redirect('/admin/dashboard#pills-blog');
        }
    },

    // ==================== NOTICIAS MUNDIALES & ACONTECIMIENTOS ====================
    createNoticia: async (req, res) => {
        try {
            let { title, subtitle, category, author, summary, content, source_url, tags, is_breaking, is_published, image_url } = req.body;
            if (req.file) {
                image_url = '/uploads/noticias/' + req.file.filename;
            }
            
            const isPublishedBool = is_published === '1' || is_published === 'true' || is_published === true || is_published === 'on';
            const isBreakingBool = is_breaking === '1' || is_breaking === 'true' || is_breaking === true || is_breaking === 'on';

            const Noticia = require('../models/Noticia');
            await Noticia.create({
                title: title ? title.trim() : 'Sin título',
                subtitle: subtitle ? subtitle.trim() : '',
                category: category ? category.trim() : 'Mundial',
                author: author ? author.trim() : 'Redacción YHWH',
                summary: summary ? summary.trim() : '',
                content: content || '',
                source_url: source_url ? source_url.trim() : '',
                tags: tags ? tags.trim() : '',
                is_breaking: isBreakingBool,
                is_published: isPublishedBool,
                image_url: image_url || ''
            });

            // Notificación a suscriptores (solo si está publicada)
            if (isPublishedBool) {
                try {
                    const NotificationService = require('../utils/notificationService');
                    NotificationService.notifySubscribers({
                        type: 'general',
                        title: `[NOTICIA] ${title}`,
                        subtitle: subtitle || '',
                        link: '/noticias',
                        description: summary || '',
                        image_url: image_url || '',
                        author: author || 'Redacción YHWH'
                    }).catch(e => console.warn('Aviso en notificación Noticia:', e.message));
                } catch(e) {}
            }

            res.redirect('/admin/dashboard#pills-noticias');
        } catch (error) {
            console.error('Error createNoticia:', error);
            res.redirect('/admin/dashboard#pills-noticias');
        }
    },

    editNoticiaPage: async (req, res) => {
        try {
            const Noticia = require('../models/Noticia');
            const item = await Noticia.getById(req.params.id);
            if (!item) return res.redirect('/admin/dashboard#pills-noticias');
            
            let noticiasCategories = [];
            try {
                noticiasCategories = await Noticia.getCategories();
            } catch(e) {}

            res.render('admin/edit_noticia', { layout: 'admin/layout', item, noticiasCategories });
        } catch (error) {
            console.error('Error editNoticiaPage:', error);
            res.redirect('/admin/dashboard#pills-noticias');
        }
    },

    updateNoticia: async (req, res) => {
        try {
            let { id, title, subtitle, category, author, summary, content, source_url, tags, is_breaking, is_published, image_url } = req.body;
            if (req.file) {
                image_url = '/uploads/noticias/' + req.file.filename;
            }
            
            const isPublishedBool = is_published === '1' || is_published === 'true' || is_published === true || is_published === 'on';
            const isBreakingBool = is_breaking === '1' || is_breaking === 'true' || is_breaking === true || is_breaking === 'on';

            const Noticia = require('../models/Noticia');
            await Noticia.update(id, {
                title: title ? title.trim() : 'Sin título',
                subtitle: subtitle ? subtitle.trim() : '',
                category: category ? category.trim() : 'Mundial',
                author: author ? author.trim() : 'Redacción YHWH',
                summary: summary ? summary.trim() : '',
                content: content || '',
                source_url: source_url ? source_url.trim() : '',
                tags: tags ? tags.trim() : '',
                is_breaking: isBreakingBool,
                is_published: isPublishedBool,
                image_url: image_url || ''
            });

            res.redirect('/admin/dashboard#pills-noticias');
        } catch (error) {
            console.error('Error updateNoticia:', error);
            res.redirect('/admin/dashboard#pills-noticias');
        }
    },

    deleteNoticia: async (req, res) => {
        try {
            const Noticia = require('../models/Noticia');
            await Noticia.delete(req.params.id);
            res.redirect('/admin/dashboard#pills-noticias');
        } catch (error) {
            console.error('Error deleteNoticia:', error);
            res.redirect('/admin/dashboard#pills-noticias');
        }
    },

    // ==================== SHORTS DE NOTICIAS ====================
    createNoticiaShort: async (req, res) => {
        try {
            let { title, category, video_url, youtube_short_url, youtube_url, thumbnail_url, description, source_name, is_highlight, is_published, views_count } = req.body;
            
            if (req.files && req.files.length > 0) {
                for (const f of req.files) {
                    if (f.fieldname === 'thumbnail_file') {
                        thumbnail_url = '/uploads/noticias/' + f.filename;
                    } else if (f.fieldname === 'video_file') {
                        video_url = '/uploads/videos/' + f.filename;
                    }
                }
            }

            const isPublishedBool = is_published === '1' || is_published === 'true' || is_published === true || is_published === 'on';
            const isHighlightBool = is_highlight === '1' || is_highlight === 'true' || is_highlight === true || is_highlight === 'on';

            const Noticia = require('../models/Noticia');
            await Noticia.createShort({
                title: title ? title.trim() : 'Sin título',
                category: category || 'Actualidad',
                video_url: video_url || null,
                youtube_short_url: youtube_short_url || null,
                youtube_url: youtube_url || null,
                thumbnail_url: thumbnail_url || null,
                description: description || null,
                source_name: source_name || 'Hablemos de YHWH',
                is_highlight: isHighlightBool,
                is_published: isPublishedBool,
                views_count: parseInt(views_count) || 0
            });

            res.redirect('/admin/dashboard#pills-noticias-shorts');
        } catch (error) {
            console.error('Error createNoticiaShort:', error);
            res.redirect('/admin/dashboard#pills-noticias-shorts');
        }
    },

    editNoticiaShortPage: async (req, res) => {
        try {
            const Noticia = require('../models/Noticia');
            const item = await Noticia.getShortById(req.params.id);
            if (!item) return res.redirect('/admin/dashboard#pills-noticias-shorts');

            res.render('admin/edit_noticia_short', { layout: 'admin/layout', item });
        } catch (error) {
            console.error('Error editNoticiaShortPage:', error);
            res.redirect('/admin/dashboard#pills-noticias-shorts');
        }
    },

    updateNoticiaShort: async (req, res) => {
        try {
            let { id, title, category, video_url, youtube_short_url, youtube_url, thumbnail_url, description, source_name, is_highlight, is_published, views_count } = req.body;
            
            if (req.files && req.files.length > 0) {
                for (const f of req.files) {
                    if (f.fieldname === 'thumbnail_file') {
                        thumbnail_url = '/uploads/noticias/' + f.filename;
                    } else if (f.fieldname === 'video_file') {
                        video_url = '/uploads/videos/' + f.filename;
                    }
                }
            }

            const isPublishedBool = is_published === '1' || is_published === 'true' || is_published === true || is_published === 'on';
            const isHighlightBool = is_highlight === '1' || is_highlight === 'true' || is_highlight === true || is_highlight === 'on';

            const Noticia = require('../models/Noticia');
            await Noticia.updateShort(id, {
                title: title ? title.trim() : 'Sin título',
                category: category || 'Actualidad',
                video_url: video_url || null,
                youtube_short_url: youtube_short_url || null,
                youtube_url: youtube_url || null,
                thumbnail_url: thumbnail_url || null,
                description: description || null,
                source_name: source_name || 'Hablemos de YHWH',
                is_highlight: isHighlightBool,
                is_published: isPublishedBool,
                views_count: views_count !== undefined && views_count !== '' ? parseInt(views_count) : undefined
            });

            res.redirect('/admin/dashboard#pills-noticias-shorts');
        } catch (error) {
            console.error('Error updateNoticiaShort:', error);
            res.redirect('/admin/dashboard#pills-noticias-shorts');
        }
    },

    deleteNoticiaShort: async (req, res) => {
        try {
            const Noticia = require('../models/Noticia');
            await Noticia.deleteShort(req.params.id);
            res.redirect('/admin/dashboard#pills-noticias-shorts');
        } catch (error) {
            console.error('Error deleteNoticiaShort:', error);
            res.redirect('/admin/dashboard#pills-noticias-shorts');
        }
    },

    // ==================== EQUIPO ====================
    createTeamMember: async (req, res) => {
        try {
            const Team = require('../models/Team');
            let { name, role, description, img, is_active } = req.body;
            if (req.file) {
                img = '/uploads/team/' + req.file.filename;
            }
            await Team.create({ name, role, description, img, is_active });
            res.redirect('/admin/dashboard#pills-team');
        } catch (error) {
            console.error('Error createTeamMember:', error);
            res.redirect('/admin/dashboard#pills-team');
        }
    },

    updateTeamMember: async (req, res) => {
        try {
            const Team = require('../models/Team');
            let { id, name, role, description, img, is_active } = req.body;
            if (req.file) {
                img = '/uploads/team/' + req.file.filename;
            }
            await Team.update(id, { name, role, description, img, is_active });
            res.redirect('/admin/dashboard#pills-team');
        } catch (error) {
            console.error('Error updateTeamMember:', error);
            res.redirect('/admin/dashboard#pills-team');
        }
    },

    toggleTeamMemberStatus: async (req, res) => {
        try {
            const Team = require('../models/Team');
            await Team.toggleStatus(req.params.id);
            res.redirect('/admin/dashboard#pills-team');
        } catch (error) {
            console.error('Error toggleTeamMemberStatus:', error);
            res.redirect('/admin/dashboard#pills-team');
        }
    },

    deleteTeamMember: async (req, res) => {
        try {
            const Team = require('../models/Team');
            await Team.delete(req.params.id);
            res.redirect('/admin/dashboard#pills-team');
        } catch (error) {
            console.error('Error deleteTeamMember:', error);
            res.redirect('/admin/dashboard#pills-team');
        }
    },

    // ==================== TESTIMONIOS ====================
    createTestimonial: async (req, res) => {
        try {
            const { name, role, text, img } = req.body;
            await db.query('INSERT INTO testimonials (name, role, text, img) VALUES (?, ?, ?, ?)', [name, role, text, img || '']);
            res.redirect('/admin/dashboard#pills-testimonials');
        } catch (error) {
            console.error('Error createTestimonial:', error);
            res.redirect('/admin/dashboard#pills-testimonials');
        }
    },

    updateTestimonial: async (req, res) => {
        try {
            const { id, name, role, text, img } = req.body;
            await db.query('UPDATE testimonials SET name = ?, role = ?, text = ?, img = ? WHERE id = ?', [name, role, text, img, id]);
            res.redirect('/admin/dashboard#pills-testimonials');
        } catch (error) {
            console.error('Error updateTestimonial:', error);
            res.redirect('/admin/dashboard#pills-testimonials');
        }
    },

    deleteTestimonial: async (req, res) => {
        try {
            await db.query('DELETE FROM testimonials WHERE id = ?', [req.params.id]);
            res.redirect('/admin/dashboard#pills-testimonials');
        } catch (error) {
            console.error('Error deleteTestimonial:', error);
            res.redirect('/admin/dashboard#pills-testimonials');
        }
    },

    // ==================== PRICING ====================
    updatePricing: async (req, res) => {
        const { id, name, price, features } = req.body;
        await db.query('UPDATE pricing SET name = ?, price = ?, features = ? WHERE id = ?', [name, price, features, id]);
        res.redirect('/admin/dashboard#pricing');
    },

    // ==================== SECCIONES DEL HOME (Hero, About, etc.) ====================
    sectionsPage: async (req, res) => {
        try {
            const sectionNames = ['hero', 'calendario', 'about', 'parashot', 'eventos', 'ensenanzas', 'blog', 'equipo', 'footer'];
            const sections = [];
            for (const name of sectionNames) {
                try {
                    const [rows] = await db.query(`SELECT * FROM home_section_${name} LIMIT 1`);
                    if (rows.length > 0) {
                        sections.push({
                            ...rows[0],
                            section_name: name,
                            tableName: `home_section_${name}`
                        });
                    }
                } catch(e) {}
            }
            res.render('admin/sections', { layout: 'admin/layout', sections });
        } catch (error) {
            console.error('Error sectionsPage:', error);
            res.redirect('/admin/dashboard');
        }
    },

    updateSection: async (req, res) => {
        try {
            const { id, tableName, title, subtitle, content, image_url } = req.body;
            let finalImageUrl = image_url;
            if (req.file) {
                finalImageUrl = '/uploads/general/' + req.file.filename;
            }
            
            if (!tableName) throw new Error('Nombre de tabla no especificado');

            await db.query(
                `UPDATE ${tableName} SET title = ?, subtitle = ?, content = ?, image_url = ? WHERE id = ?`,
                [title, subtitle, content, finalImageUrl, id]
            );
            res.redirect('/admin/sections');
        } catch (error) {
            console.error('Error updateSection:', error);
            res.redirect('/admin/sections');
        }
    },

    // ==================== CONFIGURACIÓN DEL SITIO ====================
    settingsPage: async (req, res) => {
        try {
            const settingsGrouped = await SiteSettings.getAllGrouped();
            res.render('admin/settings', { layout: 'admin/layout', settingsGrouped });
        } catch (error) {
            console.error('Error settingsPage:', error);
            res.redirect('/admin/dashboard');
        }
    },

    updateSettings: async (req, res) => {
        try {
            const data = req.body;
            // data viene como { setting_key: value, ... }
            await SiteSettings.setMultiple(data);
            res.redirect('/admin/settings');
        } catch (error) {
            console.error('Error updateSettings:', error);
            res.redirect('/admin/settings');
        }
    },

    // ==================== SESIÓN ====================
    logout: (req, res) => {
        req.session.destroy();
        res.redirect('/admin/login');
    },

    // ==================== USUARIOS (Solo Admins) ====================
    usersPage: async (req, res) => {
        try {
            const [users] = await db.query('SELECT id, username, email, role FROM users');
            res.render('admin/users', { layout: 'admin/layout', users });
        } catch (error) {
            console.error('Error usersPage:', error);
            res.redirect('/admin/dashboard');
        }
    },

    createUser: async (req, res) => {
        try {
            const { username, password, role, email } = req.body;
            const hashedP = await bcrypt.hash(password, 10);
            await db.query('INSERT INTO users (username, password, role, email) VALUES (?, ?, ?, ?)', [username, hashedP, role, email]);
            res.redirect('/admin/users');
        } catch (error) {
            console.error('Error createUser:', error);
            res.redirect('/admin/users');
        }
    },

    updateUser: async (req, res) => {
        try {
            const { username, password, role, email } = req.body;
            const userId = req.params.id;

            if (password && password.trim() !== '') {
                const hashedP = await bcrypt.hash(password, 10);
                await db.query(
                    'UPDATE users SET username = ?, password = ?, role = ?, email = ? WHERE id = ?',
                    [username, hashedP, role, email || null, userId]
                );
            } else {
                await db.query(
                    'UPDATE users SET username = ?, role = ?, email = ? WHERE id = ?',
                    [username, role, email || null, userId]
                );
            }

            // Si el usuario actualizó su propia sesión
            if (req.session.userId == userId) {
                req.session.username = username;
                req.session.role = role;
            }

            res.redirect('/admin/users');
        } catch (error) {
            console.error('Error updateUser:', error);
            res.redirect('/admin/users');
        }
    },

    deleteUser: async (req, res) => {
        try {
            await db.query('DELETE FROM users WHERE id = ?', [req.params.id]);
            res.redirect('/admin/users');
        } catch (error) {
            console.error('Error deleteUser:', error);
            res.redirect('/admin/users');
        }
    },

    // ==================== SECCIONES DINÁMICAS ====================
    listDynamicSections: async (req, res, next) => {
        try {
            let dynamicSections = [];
            try {
                if (req.session.role === 'admin') {
                    dynamicSections = await DynamicSection.getAll();
                } else {
                    dynamicSections = await DynamicSection.getAllByUserId(req.session.userId);
                }
            } catch (dbErr) {
                 console.warn('⚠️ No se pudieron cargar secciones dinámicas (DB desconectada)');
            }

            res.render('admin/dynamic_sections', {
                layout: 'admin/layout',
                dynamicSections
            });
        } catch (error) {
            next(error);
        }
    },

    createDynamicSectionPage: async (req, res) => {
        try {
            const [editors] = await db.query("SELECT id, username FROM users WHERE role = 'editor'");
            res.render('admin/create_dynamic_section', { layout: 'admin/layout', editors });
        } catch (error) {
            console.error('Error createDynamicSectionPage:', error);
            res.redirect('/admin/dynamic-sections');
        }
    },


    createDynamicSection: async (req, res) => {
        try {
            const { title, section_type, summary, content, icon, image_url, nav_order, show_in_navbar, allowed_editors, has_table, field_names, field_types } = req.body;
            const slug = DynamicSection.generateSlug(title);

            // Forzamos la creación de una tabla para cada nueva sección
            let data_table = null;
            const fields = [];
            
            if (field_names) {
                const names = Array.isArray(field_names) ? field_names : [field_names];
                const types = Array.isArray(field_types) ? field_types : [field_types];

                names.forEach((name, i) => {
                    if (name.trim()) {
                        fields.push({ name: name.trim(), type: types[i] });
                    }
                });
            }

            // Si no hay campos definidos, agregamos unos por defecto para que la sección sea funcional de inmediato
            if (fields.length === 0) {
                fields.push({ name: 'parasha_number', type: 'string' });
                fields.push({ name: 'title', type: 'string' });
                fields.push({ name: 'subtitle', type: 'string' });
                fields.push({ name: 'description', type: 'text' });
                fields.push({ name: 'content', type: 'text' });
                fields.push({ name: 'youtube_link', type: 'string' });
                fields.push({ name: 'pdf_file', type: 'string' });
                fields.push({ name: 'icon', type: 'string' });
                fields.push({ name: 'link', type: 'string' });
                fields.push({ name: 'image_url', type: 'string' });
            }

            // Crear la tabla siempre
            data_table = await EntityModel.createDynamicTable(slug, fields);

            const result = await DynamicSection.create({
                title,
                slug,
                section_type: section_type || 'inline',
                summary,
                content,
                icon: icon || 'bi-file-text',
                image_url,
                nav_order: parseInt(nav_order) || 0,
                is_active: true,
                show_in_navbar: show_in_navbar === 'on',
                data_table
            });

            if (req.session.role === 'admin' && result.insertId) {
                let editorIds = [];
                if (Array.isArray(allowed_editors)) editorIds = allowed_editors;
                else if (allowed_editors) editorIds = [allowed_editors];

                await DynamicSection.setPermissions(result.insertId, editorIds);
            }


            res.redirect('/admin/dynamic-sections');
        } catch (error) {
            console.error('Error creating dynamic section:', error);
            res.redirect('/admin/dynamic-sections');
        }
    },

    editDynamicSection: async (req, res) => {
        try {
            const sectionId = req.params.id;
            if (req.session.role !== 'admin') {
                const hasPerm = await DynamicSection.hasPermission(sectionId, req.session.userId);
                if (!hasPerm) return res.status(403).send('No tienes permiso.');
            }

            const section = await DynamicSection.getById(sectionId);
            if (!section) return res.redirect('/admin/dynamic-sections');

            const [editors] = await db.query("SELECT id, username FROM users WHERE role = 'editor'");

            const sectionEditors = await DynamicSection.getPermissions(sectionId);

            res.render('admin/edit_dynamic_section', {
                layout: 'admin/layout',
                section,
                editors,
                sectionEditors
            });
        } catch (error) {
            res.redirect('/admin/dynamic-sections');
        }
    },

    updateDynamicSection: async (req, res) => {
        try {
            const { id, title, section_type, summary, content, icon, image_url, nav_order, is_active, show_in_navbar, allowed_editors, data_table } = req.body;
            if (req.session.role !== 'admin') {
                const hasPerm = await DynamicSection.hasPermission(id, req.session.userId);
                if (!hasPerm) return res.status(403).send('No tienes permiso.');
            }

            const existing = await DynamicSection.getById(id);
            const slug = DynamicSection.generateSlug(title);
            const resolvedDataTable = data_table !== undefined && data_table !== '' ? data_table : (existing ? existing.data_table : null);

            await DynamicSection.update(id, {
                title,
                slug,
                section_type,
                summary,
                content,
                icon: icon || 'bi-file-text',
                image_url,
                nav_order: parseInt(nav_order) || 0,
                is_active: is_active === 'on',
                show_in_navbar: show_in_navbar === 'on',
                data_table: resolvedDataTable
            });

            if (req.session.role === 'admin') {
                let editorIds = [];
                if (Array.isArray(allowed_editors)) editorIds = allowed_editors;
                else if (allowed_editors) editorIds = [allowed_editors];
                await DynamicSection.setPermissions(id, editorIds);
            }

            res.redirect('/admin/dynamic-sections');
        } catch (error) {
            console.error('Error updating dynamic section:', error);
            res.redirect('/admin/dynamic-sections');
        }
    },

    deleteDynamicSection: async (req, res) => {
        if (req.session.role !== 'admin') return res.status(403).send('Restringido.');
        await DynamicSection.delete(req.params.id);
        res.redirect('/admin/dynamic-sections');
    },

    toggleDynamicSection: async (req, res) => {
        const sectionId = req.params.id;
        if (req.session.role !== 'admin') {
            const hasPerm = await DynamicSection.hasPermission(sectionId, req.session.userId);
            if (!hasPerm) return res.status(403).send('Restringido.');
        }

        const section = await DynamicSection.getById(sectionId);
        if (section) {
            await DynamicSection.update(section.id, {
                ...section,
                is_active: !section.is_active,
                show_in_navbar: section.show_in_navbar === 1 || section.show_in_navbar === true
            });
        }
        res.redirect('/admin/dynamic-sections');
    },

    manageEntity: async (req, res) => {
        try {
            const tableName = req.params.table;
            const columns = await EntityModel.getColumns(tableName);
            const data = await EntityModel.getAll(tableName);
            const [rows] = await db.query('SELECT title FROM dynamic_sections WHERE data_table = ?', [tableName]);

            res.render('admin/manage_entity', {
                layout: 'admin/layout',
                tableName,
                columns,
                data,
                title: rows[0] ? rows[0].title : tableName
            });
        } catch (error) {
            console.error(error);
            res.redirect('/admin/dynamic-sections');
        }
    },

    addEntityData: async (req, res) => {
        try {
            const tableName = req.params.table;
            const data = { ...req.body };
            
            if (req.files || req.file) {
                const columns = await EntityModel.getColumns(tableName);
                const imgCol = columns.find(c => (c.Field.includes('imagen') || c.Field.includes('image') || c.Field.includes('img') || c.Field.includes('url')) && !c.Field.includes('youtube'));
                if (imgCol) {
                    if (req.files && req.files['image_file'] && req.files['image_file'][0]) {
                        data[imgCol.Field] = '/uploads/entity/' + req.files['image_file'][0].filename;
                    } else if (req.file) {
                        data[imgCol.Field] = '/uploads/entity/' + req.file.filename;
                    }
                }
                const pdfCol = columns.find(c => c.Field.includes('pdf'));
                if (req.files && req.files['pdf_upload'] && req.files['pdf_upload'][0] && pdfCol) {
                    data[pdfCol.Field] = '/uploads/pdf/' + req.files['pdf_upload'][0].filename;
                }
            }
            
            // Clean up empty fields to prevent errors with INT columns like parasha_number
            Object.keys(data).forEach(key => {
                if (data[key] === '') data[key] = null;
            });

            await EntityModel.insert(tableName, data);
            res.redirect(`/admin/dashboard#pills-ds-${tableName}`);
        } catch (error) {
            console.error('Error addEntityData:', error);
            res.redirect(`/admin/dashboard#pills-ds-${req.params.table}`);
        }
    },

    editEntityData: async (req, res) => {
        try {
            const { table, id } = req.params;
            const columns = await EntityModel.getColumns(table);
            const data = await EntityModel.getById(table, id);
            const [rows] = await db.query('SELECT title FROM dynamic_sections WHERE data_table = ?', [table]);

            if (!data) return res.redirect(`/admin/dashboard#pills-ds-${table}`);

            res.render('admin/edit_entity', {
                layout: 'admin/layout',
                tableName: table,
                columns,
                data,
                title: rows[0] ? rows[0].title : table
            });
        } catch (error) {
            console.error('Error editEntityData:', error);
            res.redirect(`/admin/dashboard`);
        }
    },

    updateEntityData: async (req, res) => {
        try {
            const { table, id } = req.params;
            const data = { ...req.body };
            
            if (req.files || req.file) {
                const columns = await EntityModel.getColumns(table);
                const imgCol = columns.find(c => (c.Field.includes('imagen') || c.Field.includes('image') || c.Field.includes('img') || c.Field.includes('url')) && !c.Field.includes('youtube'));
                if (imgCol) {
                    if (req.files && req.files['image_file'] && req.files['image_file'][0]) {
                        data[imgCol.Field] = '/uploads/entity/' + req.files['image_file'][0].filename;
                    } else if (req.file) {
                        data[imgCol.Field] = '/uploads/entity/' + req.file.filename;
                    }
                }
                const pdfCol = columns.find(c => c.Field.includes('pdf'));
                if (req.files && req.files['pdf_upload'] && req.files['pdf_upload'][0] && pdfCol) {
                    data[pdfCol.Field] = '/uploads/pdf/' + req.files['pdf_upload'][0].filename;
                }
            }
            
            // Clean up empty fields to prevent errors with INT columns like parasha_number
            Object.keys(data).forEach(key => {
                if (data[key] === '') data[key] = null;
            });

            await EntityModel.update(table, id, data);
            res.redirect(`/admin/dashboard#pills-ds-${table}`);
        } catch (error) {
            console.error('Error updateEntityData:', error);
            res.redirect(`/admin/dashboard#pills-ds-${req.params.table}`);
        }
    },

    deleteEntityData: async (req, res) => {
        const { table, id } = req.params;
        await EntityModel.delete(table, id);
        res.redirect(`/admin/dashboard#pills-ds-${table}`);
    },

    createSubscriber: async (req, res) => {
        try {
            const Subscriber = require('../models/Subscriber');
            const { email } = req.body;
            await Subscriber.create({ email, ip_address: 'admin_panel' });
            res.redirect('/admin/dashboard#pills-subscribers');
        } catch (error) {
            console.error('Error createSubscriber:', error);
            res.redirect('/admin/dashboard#pills-subscribers');
        }
    },

    broadcastNewsletter: async (req, res) => {
        try {
            const NotificationService = require('../utils/notificationService');
            const { subject, message, actionUrl, actionText } = req.body;
            await NotificationService.sendCustomBroadcast({ subject, message, actionUrl, actionText });
            res.redirect('/admin/dashboard#pills-subscribers');
        } catch (error) {
            console.error('Error broadcastNewsletter:', error);
            res.redirect('/admin/dashboard#pills-subscribers');
        }
    },

    deleteSubscriber: async (req, res) => {
        try {
            const Subscriber = require('../models/Subscriber');
            await Subscriber.delete(req.params.id);
            res.redirect('/admin/dashboard#pills-subscribers');
        } catch (error) {
            console.error('Error deleteSubscriber:', error);
            res.redirect('/admin/dashboard#pills-subscribers');
        }
    },

    // --- GESTIÓN DE ALIYOT (Lecturas Diarias de la Torá) ---
    aliyotIndex: async (req, res) => {
        try {
            const Parasha = require('../models/Parasha');
            const Aliyah = require('../models/Aliyah');
            const TorahCycle = require('../models/TorahCycle');
            const Team = require('../models/Team');
            const parashot = await Parasha.getAllAsc();
            const parashotOverview = await Aliyah.getParashotOverview();
            const allAliyot = await Aliyah.getAllWithParasha();
            const allCycles = await TorahCycle.getAllCycles();
            const currentCycle = await TorahCycle.getCurrentCycle();
            const team = await Team.getAll();
            const activeDefaultReader = await TorahCycle.resolveDefaultReader(currentCycle, team);

            res.render('admin/aliyot', {
                layout: 'admin/layout',
                title: 'Gestión de Aliyot (Lecturas Diarias)',
                activePage: 'aliyot',
                parashot,
                parashotOverview,
                allAliyot,
                allCycles,
                currentCycle,
                team,
                activeDefaultReader,
                created: req.query.created || null,
                updated: req.query.updated || null,
                deleted: req.query.deleted || null
            });
        } catch (error) {
            console.error('Error aliyotIndex:', error);
            res.status(500).send('Error al cargar Aliyot: ' + error.message);
        }
    },

    createAliyahSingle: async (req, res) => {
        try {
            const Aliyah = require('../models/Aliyah');
            const TorahCycle = require('../models/TorahCycle');
            const { parasha_id, aliyah_number, title, verses_reference, content, content_hebrew, content_phonetic, reading_date, is_published } = req.body;

            const currentCycle = await TorahCycle.getCurrentCycle();
            const defaultCycle = (currentCycle && currentCycle.name) ? currentCycle.name : 'Ciclo Activo';
            const defaultReader = await TorahCycle.resolveDefaultReader(currentCycle);

            let audiosList = [];
            if (req.files) {
                const newFiles = (req.files['audio_files'] || []).concat(req.files['audio_file'] || []);
                const rawTitles = req.body.audio_titles || [];
                const titles = Array.isArray(rawTitles) ? rawTitles : (rawTitles ? [rawTitles] : []);
                const rawCycles = req.body.audio_cycles || [];
                const cycles = Array.isArray(rawCycles) ? rawCycles : (rawCycles ? [rawCycles] : []);
                const rawReaders = req.body.audio_readers || [];
                const readers = Array.isArray(rawReaders) ? rawReaders : (rawReaders ? [rawReaders] : []);
                const rawGains = req.body.audio_gains || [];
                const gains = Array.isArray(rawGains) ? rawGains : (rawGains !== undefined ? [rawGains] : []);

                newFiles.forEach((file, idx) => {
                    const rawTitle = titles[idx];
                    const cleanTitle = (rawTitle && rawTitle.trim() !== '') 
                        ? rawTitle.trim() 
                        : (file.originalname ? file.originalname.replace(/\.[^/.]+$/, '') : `Audio ${audiosList.length + 1}`);
                    const cleanCycle = (cycles[idx] && cycles[idx].trim() !== '' && cycles[idx] !== '__custom__')
                        ? cycles[idx].trim()
                        : defaultCycle;
                    const cleanReader = (readers[idx] && readers[idx].trim() !== '' && readers[idx] !== '__custom__')
                        ? readers[idx].trim()
                        : defaultReader;
                    const cleanGain = Math.max(0, Math.min(24, Number(gains[idx]) || 0));

                    audiosList.push({
                        title: cleanTitle,
                        url: '/uploads/audios/' + file.filename,
                        cycle_name: cleanCycle,
                        reader: cleanReader,
                        gain_db: cleanGain
                    });
                });
            }

            if (req.body.custom_audio_url && req.body.custom_audio_url.trim() !== '') {
                const extCycle = (req.body.custom_audio_cycle && req.body.custom_audio_cycle.trim() !== '' && req.body.custom_audio_cycle !== '__custom__')
                    ? req.body.custom_audio_cycle.trim()
                    : defaultCycle;
                const extReader = (req.body.custom_audio_reader && req.body.custom_audio_reader.trim() !== '' && req.body.custom_audio_reader !== '__custom__')
                    ? req.body.custom_audio_reader.trim()
                    : defaultReader;

                audiosList.push({
                    title: req.body.custom_audio_title || `Audio ${audiosList.length + 1}`,
                    url: req.body.custom_audio_url.trim(),
                    cycle_name: extCycle,
                    reader: extReader
                });
            }

            const audio_url = Aliyah.serializeAudios(audiosList);
            const pub = (is_published === '1' || is_published === 1 || is_published === true || is_published === 'on');

            let resolvedAliyahNumber = Number(aliyah_number) || 1;
            if (resolvedAliyahNumber === 1 && title) {
                const matchNum = String(title).match(/(?:aliy[aá]\s*([1-7])|([1-7])[°ªºa]?\s*aliy[aá])/i);
                const detected = Number(matchNum && (matchNum[1] || matchNum[2]));
                if (detected >= 1 && detected <= 7) {
                    resolvedAliyahNumber = detected;
                }
            }

            await Aliyah.create({
                parasha_id: parasha_id || null,
                aliyah_number: resolvedAliyahNumber,
                title: title || `Aliyá ${resolvedAliyahNumber}`,
                verses_reference: verses_reference || '',
                content: content || '',
                content_hebrew: content_hebrew || '',
                content_phonetic: content_phonetic || '',
                audio_url: audio_url,
                reading_date: reading_date || null,
                is_published: pub
            });

            await syncParashaCycleWithAudios(parasha_id, audiosList, defaultCycle);

            res.redirect('/admin/aliyot?created=1');
        } catch (error) {
            console.error('Error createAliyahSingle:', error);
            res.redirect('/admin/aliyot?error=' + encodeURIComponent(error.message));
        }
    },

    editAliyahSinglePage: async (req, res) => {
        try {
            const Parasha = require('../models/Parasha');
            const Aliyah = require('../models/Aliyah');
            const TorahCycle = require('../models/TorahCycle');
            const Team = require('../models/Team');

            const { id } = req.params;
            const aliyah = await Aliyah.getById(id);
            if (!aliyah) return res.redirect('/admin/aliyot');
            const parashot = await Parasha.getAllAsc();
            const allCycles = await TorahCycle.getAllCycles();
            const currentCycle = await TorahCycle.getCurrentCycle();
            const team = await Team.getAll();
            const activeDefaultReader = await TorahCycle.resolveDefaultReader(currentCycle, team);

            res.render('admin/edit_aliyah_single', {
                layout: 'admin/layout',
                title: `Editar Aliyá - ${aliyah.title}`,
                activePage: 'aliyot',
                aliyah,
                parashot,
                allCycles,
                currentCycle,
                team,
                activeDefaultReader
            });
        } catch (error) {
            console.error('Error editAliyahSinglePage:', error);
            res.redirect('/admin/aliyot');
        }
    },

    updateAliyahSingle: async (req, res) => {
        try {
            const Aliyah = require('../models/Aliyah');
            const TorahCycle = require('../models/TorahCycle');
            const { id, parasha_id, aliyah_number, title, verses_reference, content, content_hebrew, content_phonetic, existing_audios_json, remove_audio_idx, reading_date, is_published } = req.body;

            const currentCycle = await TorahCycle.getCurrentCycle();
            const defaultCycle = (currentCycle && currentCycle.name) ? currentCycle.name : 'Ciclo Activo';
            const defaultReader = await TorahCycle.resolveDefaultReader(currentCycle);

            let audiosList = [];

            // 1. Reconstruir audios existentes con sus ciclos y lectores editados
            const existingUrls = Array.isArray(req.body.existing_audio_urls)
                ? req.body.existing_audio_urls
                : (req.body.existing_audio_urls ? [req.body.existing_audio_urls] : []);
            const existingTitles = Array.isArray(req.body.existing_audio_titles)
                ? req.body.existing_audio_titles
                : (req.body.existing_audio_titles ? [req.body.existing_audio_titles] : []);
            const existingCycles = Array.isArray(req.body.existing_audio_cycles)
                ? req.body.existing_audio_cycles
                : (req.body.existing_audio_cycles ? [req.body.existing_audio_cycles] : []);
            const existingReaders = Array.isArray(req.body.existing_audio_readers)
                ? req.body.existing_audio_readers
                : (req.body.existing_audio_readers ? [req.body.existing_audio_readers] : []);
            const existingGains = Array.isArray(req.body.existing_audio_gains)
                ? req.body.existing_audio_gains
                : (req.body.existing_audio_gains !== undefined ? [req.body.existing_audio_gains] : []);

            if (existingUrls.length > 0) {
                existingUrls.forEach((url, i) => {
                    if (url && url.trim() !== '') {
                        audiosList.push({
                            title: (existingTitles[i] && existingTitles[i].trim()) || `Audio ${i + 1}`,
                            url: url.trim(),
                            cycle_name: (existingCycles[i] && existingCycles[i].trim() !== '' && existingCycles[i] !== '__custom__')
                                ? existingCycles[i].trim()
                                : defaultCycle,
                            reader: (existingReaders[i] && existingReaders[i].trim() !== '' && existingReaders[i] !== '__custom__')
                                ? existingReaders[i].trim()
                                : defaultReader,
                            gain_db: Math.max(0, Math.min(24, Number(existingGains[i]) || 0))
                        });
                    }
                });
            } else if (existing_audios_json) {
                try {
                    const parsed = JSON.parse(existing_audios_json);
                    if (Array.isArray(parsed)) audiosList = parsed;
                } catch(e) {}
            }

            // Eliminar audio específico si se solicitó
            if (remove_audio_idx !== undefined && remove_audio_idx !== '') {
                const idxToRemove = Number(remove_audio_idx);
                if (!isNaN(idxToRemove) && idxToRemove >= 0 && idxToRemove < audiosList.length) {
                    audiosList.splice(idxToRemove, 1);
                }
            }

            // 2. Agregar archivos subidos recientemente
            if (req.files) {
                const newFiles = (req.files['audio_files'] || []).concat(req.files['audio_file'] || []);
                const rawTitles = req.body.audio_titles || [];
                const titles = Array.isArray(rawTitles) ? rawTitles : (rawTitles ? [rawTitles] : []);
                const rawCycles = req.body.audio_cycles || [];
                const cycles = Array.isArray(rawCycles) ? rawCycles : (rawCycles ? [rawCycles] : []);
                const rawReaders = req.body.audio_readers || [];
                const readers = Array.isArray(rawReaders) ? rawReaders : (rawReaders ? [rawReaders] : []);
                const rawGains = req.body.audio_gains || [];
                const gains = Array.isArray(rawGains) ? rawGains : (rawGains !== undefined ? [rawGains] : []);

                newFiles.forEach((file, idx) => {
                    const rawTitle = titles[idx];
                    const cleanTitle = (rawTitle && rawTitle.trim() !== '') 
                        ? rawTitle.trim() 
                        : (file.originalname ? file.originalname.replace(/\.[^/.]+$/, '') : `Audio ${audiosList.length + 1}`);
                    const cleanCycle = (cycles[idx] && cycles[idx].trim() !== '' && cycles[idx] !== '__custom__')
                        ? cycles[idx].trim()
                        : defaultCycle;
                    const cleanReader = (readers[idx] && readers[idx].trim() !== '' && readers[idx] !== '__custom__')
                        ? readers[idx].trim()
                        : defaultReader;
                    const cleanGain = Math.max(0, Math.min(24, Number(gains[idx]) || 0));

                    audiosList.push({
                        title: cleanTitle,
                        url: '/uploads/audios/' + file.filename,
                        cycle_name: cleanCycle,
                        reader: cleanReader,
                        gain_db: cleanGain
                    });
                });
            }

            // 3. Agregar audio externo si se especificó
            if (req.body.custom_audio_url && req.body.custom_audio_url.trim() !== '') {
                const extCycle = (req.body.custom_audio_cycle && req.body.custom_audio_cycle.trim() !== '' && req.body.custom_audio_cycle !== '__custom__')
                    ? req.body.custom_audio_cycle.trim()
                    : defaultCycle;
                const extReader = (req.body.custom_audio_reader && req.body.custom_audio_reader.trim() !== '' && req.body.custom_audio_reader !== '__custom__')
                    ? req.body.custom_audio_reader.trim()
                    : defaultReader;

                audiosList.push({
                    title: req.body.custom_audio_title || `Audio ${audiosList.length + 1}`,
                    url: req.body.custom_audio_url.trim(),
                    cycle_name: extCycle,
                    reader: extReader
                });
            }

            const audio_url = Aliyah.serializeAudios(audiosList);
            const pub = (is_published === '1' || is_published === 1 || is_published === true || is_published === 'on');

            await Aliyah.update(id, {
                parasha_id: parasha_id || null,
                aliyah_number: Number(aliyah_number),
                title: title || `Aliyá ${aliyah_number}`,
                verses_reference: verses_reference || '',
                content: content || '',
                content_hebrew: content_hebrew || '',
                content_phonetic: content_phonetic || '',
                audio_url: audio_url,
                reading_date: reading_date || null,
                is_published: pub
            });

            await syncParashaCycleWithAudios(parasha_id, audiosList, defaultCycle);

            res.redirect('/admin/aliyot?updated=1');
        } catch (error) {
            console.error('Error updateAliyahSingle:', error);
            res.redirect('/admin/aliyot?error=' + encodeURIComponent(error.message));
        }
    },

    deleteAliyahSingle: async (req, res) => {
        try {
            const Aliyah = require('../models/Aliyah');
            const { id } = req.params;
            await Aliyah.delete(id);
            res.redirect('/admin/aliyot?deleted=1');
        } catch (error) {
            console.error('Error deleteAliyahSingle:', error);
            res.redirect('/admin/aliyot');
        }
    },

    linkAliyahToParasha: async (req, res) => {
        try {
            const Aliyah = require('../models/Aliyah');
            const { aliyah_id, parasha_id } = req.body;
            await Aliyah.linkToParasha(aliyah_id, parasha_id);
            res.redirect('/admin/aliyot?linked=1');
        } catch (error) {
            console.error('Error linkAliyahToParasha:', error);
            res.redirect('/admin/aliyot?error=' + encodeURIComponent(error.message));
        }
    },

    reorderAliyot: async (req, res) => {
        try {
            const Aliyah = require('../models/Aliyah');
            const { order } = req.body;
            if (!order || !Array.isArray(order)) {
                return res.status(400).json({ success: false, message: 'Lista de IDs no válida.' });
            }
            await Aliyah.updateSortOrder(order);
            res.json({ success: true, message: 'Orden actualizado correctamente.' });
        } catch (error) {
            console.error('Error reorderAliyot:', error);
            res.status(500).json({ success: false, message: error.message });
        }
    },

    moveAliyahSingle: async (req, res) => {
        try {
            const Aliyah = require('../models/Aliyah');
            const { id, direction } = req.body;
            if (!id || !['up', 'down'].includes(direction)) {
                return res.status(400).json({ success: false, message: 'Parámetros inválidos.' });
            }
            const ok = await Aliyah.moveSingle(id, direction);
            if (req.headers.accept && req.headers.accept.includes('application/json')) {
                return res.json({ success: ok, message: ok ? 'Movido correctamente.' : 'No se pudo mover.' });
            }
            res.redirect('/admin/aliyot');
        } catch (error) {
            console.error('Error moveAliyahSingle:', error);
            if (req.headers.accept && req.headers.accept.includes('application/json')) {
                return res.status(500).json({ success: false, message: error.message });
            }
            res.redirect('/admin/aliyot');
        }
    },

    moveAliyahToPosition: async (req, res) => {
        try {
            const Aliyah = require('../models/Aliyah');
            const { id, position } = req.body;
            const targetPos = parseInt(position, 10);
            if (!id || isNaN(targetPos) || targetPos < 1) {
                return res.status(400).json({ success: false, message: 'Posición inválida.' });
            }
            const ok = await Aliyah.moveToPosition(id, targetPos);
            res.json({ success: ok, message: ok ? `Movido a la posición #${targetPos}.` : 'Error al mover.' });
        } catch (error) {
            console.error('Error moveAliyahToPosition:', error);
            res.status(500).json({ success: false, message: error.message });
        }
    },

    autoOrganizeAliyot: async (req, res) => {
        try {
            const Aliyah = require('../models/Aliyah');
            await Aliyah.autoOrganizeByParasha();
            if (req.headers.accept && req.headers.accept.includes('application/json')) {
                return res.json({ success: true, message: 'Aliyot organizadas por Parashá y Día correctamente.' });
            }
            res.redirect('/admin/aliyot?organized=1');
        } catch (error) {
            console.error('Error autoOrganizeAliyot:', error);
            if (req.headers.accept && req.headers.accept.includes('application/json')) {
                return res.status(500).json({ success: false, message: error.message });
            }
            res.redirect('/admin/aliyot');
        }
    },

    resetAliyotToUploadOrder: async (req, res) => {
        try {
            const Aliyah = require('../models/Aliyah');
            await Aliyah.resetToUploadOrder();
            if (req.headers.accept && req.headers.accept.includes('application/json')) {
                return res.json({ success: true, message: 'Orden restablecido al orden original de subida.' });
            }
            res.redirect('/admin/aliyot?reset=1');
        } catch (error) {
            console.error('Error resetAliyotToUploadOrder:', error);
            if (req.headers.accept && req.headers.accept.includes('application/json')) {
                return res.status(500).json({ success: false, message: error.message });
            }
            res.redirect('/admin/aliyot');
        }
    },

    editAliyotPage: async (req, res) => {
        try {
            const Parasha = require('../models/Parasha');
            const Aliyah = require('../models/Aliyah');
            const TorahCycle = require('../models/TorahCycle');
            const Team = require('../models/Team');

            const parashaId = req.params.parashaId;
            const parasha = await Parasha.getById(parashaId);
            if (!parasha) {
                return res.redirect('/admin/aliyot');
            }

            const aliyotRows = await Aliyah.getByParashaId(parashaId);
            const allCycles = await TorahCycle.getAllCycles();
            const currentCycle = await TorahCycle.getCurrentCycle();
            const team = await Team.getAll();
            const activeDefaultReader = await TorahCycle.resolveDefaultReader(currentCycle, team);
            
            const dayNames = [
                '1ª Aliyá (Domingo - Día 1)',
                '2ª Aliyá (Lunes - Día 2)',
                '3ª Aliyá (Martes - Día 3)',
                '4ª Aliyá (Miércoles - Día 4)',
                '5ª Aliyá (Jueves - Día 5)',
                '6ª Aliyá (Viernes - Día 6)',
                '7ª Aliyá (Shabat - Día 7)'
            ];

            const aliyotMap = {};
            for (let i = 1; i <= 7; i++) {
                const found = aliyotRows.find(a => Number(a.aliyah_number) === i);
                aliyotMap[i] = found || {
                    id: null,
                    parasha_id: parasha.id,
                    aliyah_number: i,
                    title: dayNames[i - 1],
                    verses_reference: '',
                    content: '',
                    content_hebrew: '',
                    content_phonetic: '',
                    audio_url: '',
                    audios: [],
                    reading_date: null,
                    is_published: true
                };
            }

            res.render('admin/edit_aliyot', {
                layout: 'admin/layout',
                title: `Editar Aliyot: ${parasha.title}`,
                activePage: 'aliyot',
                parasha,
                aliyotMap,
                dayNames,
                allCycles,
                currentCycle,
                team,
                activeDefaultReader,
                savedDay: req.query.saved || '1'
            });
        } catch (error) {
            console.error('Error editAliyotPage:', error);
            res.status(500).send('Error al cargar editor de Aliyot: ' + error.message);
        }
    },

    saveAliyah: async (req, res) => {
        try {
            const Aliyah = require('../models/Aliyah');
            const TorahCycle = require('../models/TorahCycle');
            const { parasha_id, aliyah_number, title, verses_reference, content, content_hebrew, content_phonetic, existing_audios_json, reading_date, is_published } = req.body;

            const currentCycle = await TorahCycle.getCurrentCycle();
            const defaultCycle = (currentCycle && currentCycle.name) ? currentCycle.name : 'Ciclo Activo';
            const defaultReader = await TorahCycle.resolveDefaultReader(currentCycle);

            let audiosList = [];

            // 1. Existing audios
            const existingUrls = Array.isArray(req.body.existing_audio_urls)
                ? req.body.existing_audio_urls
                : (req.body.existing_audio_urls ? [req.body.existing_audio_urls] : []);
            const existingTitles = Array.isArray(req.body.existing_audio_titles)
                ? req.body.existing_audio_titles
                : (req.body.existing_audio_titles ? [req.body.existing_audio_titles] : []);
            const existingCycles = Array.isArray(req.body.existing_audio_cycles)
                ? req.body.existing_audio_cycles
                : (req.body.existing_audio_cycles ? [req.body.existing_audio_cycles] : []);
            const existingReaders = Array.isArray(req.body.existing_audio_readers)
                ? req.body.existing_audio_readers
                : (req.body.existing_audio_readers ? [req.body.existing_audio_readers] : []);
            const existingGains = Array.isArray(req.body.existing_audio_gains)
                ? req.body.existing_audio_gains
                : (req.body.existing_audio_gains !== undefined ? [req.body.existing_audio_gains] : []);

            if (existingUrls.length > 0) {
                existingUrls.forEach((url, i) => {
                    if (url && url.trim() !== '') {
                        audiosList.push({
                            title: (existingTitles[i] && existingTitles[i].trim()) || `Audio ${i + 1}`,
                            url: url.trim(),
                            cycle_name: (existingCycles[i] && existingCycles[i].trim() !== '' && existingCycles[i] !== '__custom__')
                                ? existingCycles[i].trim()
                                : defaultCycle,
                            reader: (existingReaders[i] && existingReaders[i].trim() !== '' && existingReaders[i] !== '__custom__')
                                ? existingReaders[i].trim()
                                : defaultReader,
                            gain_db: Math.max(0, Math.min(24, Number(existingGains[i]) || 0))
                        });
                    }
                });
            } else if (existing_audios_json) {
                try {
                    const parsed = JSON.parse(existing_audios_json);
                    if (Array.isArray(parsed)) audiosList = parsed;
                } catch(e) {}
            } else if (req.body.existing_audio_url && req.body.existing_audio_url.trim() !== '') {
                audiosList = Aliyah.parseAudios(req.body.existing_audio_url);
            }

            if (req.body.remove_audio === '1') {
                audiosList = [];
            }

            // 2. Newly uploaded files
            if (req.files) {
                const newFiles = (req.files['audio_files'] || []).concat(req.files['audio_file'] || []);
                const rawTitles = req.body.audio_titles || [];
                const titles = Array.isArray(rawTitles) ? rawTitles : (rawTitles ? [rawTitles] : []);
                const rawCycles = req.body.audio_cycles || [];
                const cycles = Array.isArray(rawCycles) ? rawCycles : (rawCycles ? [rawCycles] : []);
                const rawReaders = req.body.audio_readers || [];
                const readers = Array.isArray(rawReaders) ? rawReaders : (rawReaders ? [rawReaders] : []);
                const rawGains = req.body.audio_gains || [];
                const gains = Array.isArray(rawGains) ? rawGains : (rawGains !== undefined ? [rawGains] : []);

                newFiles.forEach((file, idx) => {
                    const rawTitle = titles[idx];
                    const cleanTitle = (rawTitle && rawTitle.trim() !== '') 
                        ? rawTitle.trim() 
                        : (file.originalname ? file.originalname.replace(/\.[^/.]+$/, '') : `Audio ${audiosList.length + 1}`);
                    const cleanCycle = (cycles[idx] && cycles[idx].trim() !== '' && cycles[idx] !== '__custom__')
                        ? cycles[idx].trim()
                        : defaultCycle;
                    const cleanReader = (readers[idx] && readers[idx].trim() !== '' && readers[idx] !== '__custom__')
                        ? readers[idx].trim()
                        : defaultReader;
                    const cleanGain = Math.max(0, Math.min(24, Number(gains[idx]) || 0));

                    audiosList.push({
                        title: cleanTitle,
                        url: '/uploads/audios/' + file.filename,
                        cycle_name: cleanCycle,
                        reader: cleanReader,
                        gain_db: cleanGain
                    });
                });
            }

            // 3. Custom external audio
            if (req.body.custom_audio_url && req.body.custom_audio_url.trim() !== '') {
                const extCycle = (req.body.custom_audio_cycle && req.body.custom_audio_cycle.trim() !== '' && req.body.custom_audio_cycle !== '__custom__')
                    ? req.body.custom_audio_cycle.trim()
                    : defaultCycle;
                const extReader = (req.body.custom_audio_reader && req.body.custom_audio_reader.trim() !== '' && req.body.custom_audio_reader !== '__custom__')
                    ? req.body.custom_audio_reader.trim()
                    : defaultReader;

                audiosList.push({
                    title: req.body.custom_audio_title || `Audio ${audiosList.length + 1}`,
                    url: req.body.custom_audio_url.trim(),
                    cycle_name: extCycle,
                    reader: extReader
                });
            }

            const audio_url = Aliyah.serializeAudios(audiosList);
            const pub = (is_published === '1' || is_published === 1 || is_published === true || is_published === 'on');

            await Aliyah.upsert({
                parasha_id: parasha_id || null,
                aliyah_number: Number(aliyah_number),
                title: title || `Aliyá ${aliyah_number}`,
                verses_reference: verses_reference || '',
                content: content || '',
                content_hebrew: content_hebrew || '',
                content_phonetic: content_phonetic || '',
                audio_url: audio_url,
                reading_date: reading_date || null,
                is_published: pub
            });

            await syncParashaCycleWithAudios(parasha_id, audiosList, defaultCycle);

            res.redirect(`/admin/aliyot/edit/${parasha_id}?saved=${aliyah_number}`);
        } catch (error) {
            console.error('Error saveAliyah:', error);
            res.redirect(`/admin/aliyot/edit/${req.body.parasha_id}?error=1`);
        }
    },

    deleteAliyahAudio: async (req, res) => {
        try {
            const Aliyah = require('../models/Aliyah');
            const { id, parashaId, aliyahNumber } = req.params;
            if (id && id !== 'null') {
                await Aliyah.removeAudio(id);
            }
            res.redirect(`/admin/aliyot/edit/${parashaId}?saved=${aliyahNumber}`);
        } catch (error) {
            console.error('Error deleteAliyahAudio:', error);
            res.redirect('/admin/aliyot');
        }
    },

    apiTransliterateHebrew: async (req, res) => {
        try {
            const { transliterateHebrewToSpanish } = require('../utils/hebrewHelper');
            const { text } = req.body;
            const phonetic = transliterateHebrewToSpanish(text || '');
            res.json({ success: true, phonetic });
        } catch (e) {
            console.error('Error apiTransliterateHebrew:', e);
            res.status(500).json({ success: false, error: e.message });
        }
    },

    apiFetchVerses: async (req, res) => {
        try {
            const { fetchVersesFromSefaria } = require('../utils/hebrewHelper');
            const { ref } = req.body;
            const result = await fetchVersesFromSefaria(ref);
            if (result) {
                res.json({ success: true, ...result });
            } else {
                res.json({ success: false, message: 'No se encontraron versículos automáticos para la cita indicada.' });
            }
        } catch (e) {
            console.error('Error apiFetchVerses:', e);
            res.status(500).json({ success: false, error: e.message });
        }
    },

    apiTranslateSpanishToHebrew: async (req, res) => {
        try {
            const { translateSpanishToHebrewAndPhonetics } = require('../utils/hebrewHelper');
            const { text, ref } = req.body;
            const result = await translateSpanishToHebrewAndPhonetics(text || '', ref || '');
            res.json({ success: true, ...result });
        } catch (e) {
            console.error('Error apiTranslateSpanishToHebrew:', e);
            res.status(500).json({ success: false, error: e.message });
        }
    },

    // ==================== MODERACIÓN Y GESTIÓN DE COMENTARIOS ====================
    commentsPage: async (req, res) => {
        try {
            const Interaction = require('../models/Interaction');
            const filter = req.query.filter || 'pending';
            const entity_type = req.query.entity_type || 'all';
            const search = req.query.search || '';

            const stats = await Interaction.getStats();
            const comments = await Interaction.getAllComments({
                filter,
                entity_type,
                search,
                limit: 200
            });

            res.render('admin/comments', {
                layout: 'admin/layout',
                comments,
                stats,
                currentFilter: filter,
                currentEntity: entity_type,
                search,
                activePage: 'comentarios',
                username: req.session.username,
                role: req.session.role,
                pendingCommentsCount: stats.pending,
                msg: req.query.msg || null,
                error: req.query.error || null
            });
        } catch (error) {
            console.error('Error commentsPage:', error);
            res.redirect('/admin/dashboard');
        }
    },

    approveComment: async (req, res) => {
        try {
            const Interaction = require('../models/Interaction');
            const id = parseInt(req.params.id);
            await Interaction.approveComment(id);

            if (req.xhr || req.headers.accept?.includes('application/json')) {
                return res.json({ success: true, message: 'Comentario aprobado exitosamente.' });
            }
            res.redirect('/admin/comentarios?msg=approved');
        } catch (error) {
            console.error('Error approveComment:', error);
            if (req.xhr || req.headers.accept?.includes('application/json')) {
                return res.status(500).json({ success: false, error: error.message });
            }
            res.redirect('/admin/comentarios?error=' + encodeURIComponent(error.message));
        }
    },

    unapproveComment: async (req, res) => {
        try {
            const Interaction = require('../models/Interaction');
            const id = parseInt(req.params.id);
            await Interaction.unapproveComment(id);

            if (req.xhr || req.headers.accept?.includes('application/json')) {
                return res.json({ success: true, message: 'Comentario pausado / desaprobado.' });
            }
            res.redirect('/admin/comentarios?msg=unapproved');
        } catch (error) {
            console.error('Error unapproveComment:', error);
            if (req.xhr || req.headers.accept?.includes('application/json')) {
                return res.status(500).json({ success: false, error: error.message });
            }
            res.redirect('/admin/comentarios?error=' + encodeURIComponent(error.message));
        }
    },

    replyComment: async (req, res) => {
        try {
            const Interaction = require('../models/Interaction');
            const id = parseInt(req.params.id);
            const { admin_reply } = req.body;
            const adminName = req.session.username || 'Administración';

            if (!admin_reply || !admin_reply.trim()) {
                throw new Error('La respuesta no puede estar vacía.');
            }

            await Interaction.replyComment(id, admin_reply.trim(), adminName);

            if (req.xhr || req.headers.accept?.includes('application/json')) {
                return res.json({ success: true, message: 'Respuesta guardada y publicada exitosamente.' });
            }
            res.redirect('/admin/comentarios?msg=replied');
        } catch (error) {
            console.error('Error replyComment:', error);
            if (req.xhr || req.headers.accept?.includes('application/json')) {
                return res.status(500).json({ success: false, error: error.message });
            }
            res.redirect('/admin/comentarios?error=' + encodeURIComponent(error.message));
        }
    },

    deleteReply: async (req, res) => {
        try {
            const Interaction = require('../models/Interaction');
            const id = parseInt(req.params.id);
            await Interaction.deleteReply(id);

            if (req.xhr || req.headers.accept?.includes('application/json')) {
                return res.json({ success: true, message: 'Respuesta eliminada.' });
            }
            res.redirect('/admin/comentarios?msg=reply_deleted');
        } catch (error) {
            console.error('Error deleteReply:', error);
            if (req.xhr || req.headers.accept?.includes('application/json')) {
                return res.status(500).json({ success: false, error: error.message });
            }
            res.redirect('/admin/comentarios?error=' + encodeURIComponent(error.message));
        }
    },

    deleteComment: async (req, res) => {
        try {
            const Interaction = require('../models/Interaction');
            const id = parseInt(req.params.id);
            await Interaction.deleteComment(id);

            if (req.xhr || req.headers.accept?.includes('application/json')) {
                return res.json({ success: true, message: 'Comentario eliminado permanentemente.' });
            }
            res.redirect('/admin/comentarios?msg=deleted');
        } catch (error) {
            console.error('Error deleteComment:', error);
            if (req.xhr || req.headers.accept?.includes('application/json')) {
                return res.status(500).json({ success: false, error: error.message });
            }
            res.redirect('/admin/comentarios?error=' + encodeURIComponent(error.message));
        }
    },

    // ==================== CICLOS DE TORÁ & PASAJE HISTÓRICO (SUCOT) ====================
    ciclosToraPage: async (req, res) => {
        try {
            const TorahCycle = require('../models/TorahCycle');
            const Team = require('../models/Team');
            const cycles = await TorahCycle.getAllCycles();
            const team = await Team.getAll();
            const currentCycle = await TorahCycle.getCurrentCycle();
            const activeDefaultReader = await TorahCycle.resolveDefaultReader(currentCycle, team);

            // Estadísticas del ciclo activo actual
            const [pTotal] = await db.query('SELECT COUNT(*) as c FROM parashot');
            const [pVid] = await db.query("SELECT COUNT(*) as c FROM parashot WHERE youtube_link IS NOT NULL AND youtube_link != ''");
            const [aTotal] = await db.query('SELECT COUNT(*) as c FROM aliyot');
            const [aAud] = await db.query("SELECT COUNT(*) as c FROM aliyot WHERE audio_url IS NOT NULL AND audio_url != ''");
            const [hTotal] = await db.query('SELECT COUNT(*) as c FROM haftarot');
            const [hVid] = await db.query("SELECT COUNT(*) as c FROM haftarot WHERE (youtube_link IS NOT NULL AND youtube_link != '') OR (audio_url IS NOT NULL AND audio_url != '')");

            const currentStats = {
                parashotCount: pTotal[0]?.c || 0,
                parashotWithVideos: pVid[0]?.c || 0,
                aliyotCount: aTotal[0]?.c || 0,
                aliyotWithAudios: aAud[0]?.c || 0,
                haftarotCount: hTotal[0]?.c || 0,
                haftarotWithVideos: hVid[0]?.c || 0
            };

            res.render('admin/ciclos_tora', {
                layout: 'admin/layout',
                activePage: 'ciclos-tora',
                cycles,
                team,
                currentCycle,
                activeDefaultReader,
                currentStats,
                successMsg: req.query.msg || null,
                errorMsg: req.query.error || null
            });
        } catch (error) {
            console.error('Error ciclosToraPage:', error);
            res.redirect('/admin/dashboard');
        }
    },

    archiveResetCycle: async (req, res) => {
        try {
            const TorahCycle = require('../models/TorahCycle');
            const { cycleName, yearLabel, notes, startDate, newCycleName } = req.body;

            const archiveResult = await TorahCycle.archiveCurrentCycleAndReset({
                cycleName,
                yearLabel,
                notes,
                startDate,
                newCycleName
            });

            const msg = `Se archivaron con éxito ${archiveResult.parashotCount} Parashot, ${archiveResult.aliyotCount} Aliyot y ${archiveResult.haftarotCount} Haftarot en '${archiveResult.cycleName}'. La base de datos activa se ha reseteado para el nuevo ciclo de lecturas.`;
            res.redirect('/admin/ciclos-tora?msg=' + encodeURIComponent(msg));
        } catch (error) {
            console.error('Error archiveResetCycle:', error);
            res.redirect('/admin/ciclos-tora?error=' + encodeURIComponent(error.message));
        }
    },

    deleteTorahCycle: async (req, res) => {
        try {
            const TorahCycle = require('../models/TorahCycle');
            const id = parseInt(req.params.id);
            await TorahCycle.deleteCycle(id);
            res.redirect('/admin/ciclos-tora?msg=' + encodeURIComponent('Ciclo histórico eliminado correctamente.'));
        } catch (error) {
            console.error('Error deleteTorahCycle:', error);
            res.redirect('/admin/ciclos-tora?error=' + encodeURIComponent(error.message));
        }
    },

    setCurrentTorahCycle: async (req, res) => {
        try {
            const TorahCycle = require('../models/TorahCycle');
            const id = parseInt(req.params.id);
            await TorahCycle.setCurrentCycle(id);
            res.redirect('/admin/ciclos-tora?msg=' + encodeURIComponent('Ciclo activo actualizado correctamente.'));
        } catch (error) {
            console.error('Error setCurrentTorahCycle:', error);
            res.redirect('/admin/ciclos-tora?error=' + encodeURIComponent(error.message));
        }
    },

    updateTorahCycleReader: async (req, res) => {
        try {
            const TorahCycle = require('../models/TorahCycle');
            const id = parseInt(req.params.id);
            const reader = (req.body.default_reader || '').trim();
            await TorahCycle.updateDefaultReader(id, reader);
            res.redirect('/admin/ciclos-tora?msg=' + encodeURIComponent(`Lector oficial del ciclo actualizado a "${reader || 'Automático'}".`));
        } catch (error) {
            console.error('Error updateTorahCycleReader:', error);
            res.redirect('/admin/ciclos-tora?error=' + encodeURIComponent(error.message));
        }
    },

    pwaInstallationsPage: async (req, res) => {
        try {
            const PwaInstallation = require('../models/PwaInstallation');
            const dashboard = await PwaInstallation.getDashboard();
            res.render('admin/pwa_installations', {
                layout: 'admin/layout',
                activePage: 'pwa-installations',
                dashboard,
                msg: req.query.msg || null,
                error: req.query.error || null
            });
        } catch (error) {
            console.error('Error pwaInstallationsPage:', error);
            res.redirect('/admin/dashboard');
        }
    },

    triggerPwaUpdateAlert: async (req, res) => {
        const returnBase = req.body.returnTo === 'dashboard' ? '/admin/dashboard' : '/admin/pwa-installations';
        try {
            const PwaInstallation = require('../models/PwaInstallation');
            const customMessage = req.body.alertMessage || '';
            const cfg = await PwaInstallation.publishManualUpdate(customMessage);
            const msg = `Alerta de actualización activada manualmente (${cfg.version}). Se mostrará únicamente a los dispositivos que tienen el Calendario instalado.`;
            res.redirect(returnBase + '?msg=' + encodeURIComponent(msg));
        } catch (error) {
            console.error('Error triggerPwaUpdateAlert:', error);
            res.redirect(returnBase + '?error=' + encodeURIComponent(error.message));
        }
    },

    stopPwaUpdateAlert: async (req, res) => {
        const returnBase = req.body.returnTo === 'dashboard' ? '/admin/dashboard' : '/admin/pwa-installations';
        try {
            const PwaInstallation = require('../models/PwaInstallation');
            await PwaInstallation.deactivateAlert();
            const msg = 'Alerta de actualización desactivada. Ningún dispositivo recibirá el aviso hasta que lo vuelvas a activar.';
            res.redirect(returnBase + '?msg=' + encodeURIComponent(msg));
        } catch (error) {
            console.error('Error stopPwaUpdateAlert:', error);
            res.redirect(returnBase + '?error=' + encodeURIComponent(error.message));
        }
    },

    // --- GESTIÓN Y MONITOREO DE CLICS TORAH VIVIENTE ---
    torahVivienteDownloadsPage: async (req, res) => {
        try {
            const TorahVivienteDownload = require('../models/TorahVivienteDownload');
            const stats = await TorahVivienteDownload.getStats();
            res.render('admin/torah_viviente_downloads', {
                layout: 'admin/layout',
                activePage: 'torah-viviente-descargas',
                stats,
                msg: req.query.msg || null,
                error: req.query.error || null
            });
        } catch (error) {
            console.error('Error torahVivienteDownloadsPage:', error);
            res.redirect('/admin/dashboard');
        }
    },

    deleteTorahVivienteClick: async (req, res) => {
        try {
            const TorahVivienteDownload = require('../models/TorahVivienteDownload');
            await TorahVivienteDownload.deleteClick(req.params.id);
            res.redirect('/admin/torah-viviente-descargas?msg=' + encodeURIComponent('Registro eliminado correctamente.'));
        } catch (error) {
            console.error('Error deleteTorahVivienteClick:', error);
            res.redirect('/admin/torah-viviente-descargas?error=' + encodeURIComponent(error.message));
        }
    },

    clearTorahVivienteClicks: async (req, res) => {
        try {
            const TorahVivienteDownload = require('../models/TorahVivienteDownload');
            await TorahVivienteDownload.clearAll();
            res.redirect('/admin/torah-viviente-descargas?msg=' + encodeURIComponent('Historial de clics vaciado con éxito.'));
        } catch (error) {
            console.error('Error clearTorahVivienteClicks:', error);
            res.redirect('/admin/torah-viviente-descargas?error=' + encodeURIComponent(error.message));
        }
    },

    // --- GESTIÓN DE PARASHÁ SEMANAL INFANTIL (PDFs) ---
    parashotInfantilesPage: async (req, res) => {
        try {
            const Parasha = require('../models/Parasha');
            const ParashaInfantil = require('../models/ParashaInfantil');
            const items = await ParashaInfantil.getAll();
            const parashot = await Parasha.getAllAsc();
            res.render('admin/parashot_infantiles', {
                layout: 'admin/layout',
                activePage: 'parashot-infantiles',
                items,
                parashot,
                msg: req.query.msg || null,
                error: req.query.error || null
            });
        } catch (error) {
            console.error('Error parashotInfantilesPage:', error);
            res.redirect('/admin/dashboard');
        }
    },

    createParashaInfantil: async (req, res) => {
        try {
            let {
                parasha_id,
                title,
                parasha_name,
                parasha_number,
                book,
                biblical_reference,
                key_verse,
                summary,
                cover_image,
                pdf_file,
                cycle_name,
                is_published
            } = req.body;

            if (req.files && req.files.length > 0) {
                const filesList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
                for (const f of filesList) {
                    if (f.fieldname === 'cover_image_file' || f.fieldname === 'cover_image') {
                        cover_image = '/uploads/semillas/' + f.filename;
                    } else if (f.fieldname === 'pdf_upload' || f.fieldname === 'pdf_file') {
                        pdf_file = '/uploads/pdf/' + f.filename;
                    }
                }
            }

            if (!pdf_file) {
                return res.redirect('/admin/parashot-infantiles?error=' + encodeURIComponent('El archivo PDF de la Parashá es obligatorio para que los niños puedan estudiarla.'));
            }

            const Parasha = require('../models/Parasha');
            if (parasha_id) {
                const parentParasha = await Parasha.getById(parasha_id);
                if (parentParasha) {
                    if (!parasha_name) parasha_name = parentParasha.title;
                    if (!parasha_number) parasha_number = parentParasha.parasha_number;
                    if (!biblical_reference && parentParasha.subtitle) biblical_reference = parentParasha.subtitle;
                    if (!title) title = `Parashá #${parentParasha.parasha_number || ''} ${parentParasha.title} Infantil`;
                }
            }

            const ParashaInfantil = require('../models/ParashaInfantil');
            await ParashaInfantil.create({
                parasha_id: parasha_id ? parseInt(parasha_id, 10) : null,
                title: title || (parasha_name ? `Parashá ${parasha_name}` : 'Parashá Semanal Infantil'),
                parasha_name,
                parasha_number,
                book,
                biblical_reference,
                key_verse,
                summary,
                cover_image,
                pdf_file,
                cycle_name: cycle_name || 'Ciclo 2025 - 2026',
                is_published: is_published !== '0' && is_published !== false
            });

            res.redirect('/admin/parashot-infantiles?msg=' + encodeURIComponent('Parashá Infantil en PDF subida con éxito y vinculada a la Parashá.'));
        } catch (error) {
            console.error('Error createParashaInfantil:', error);
            res.redirect('/admin/parashot-infantiles?error=' + encodeURIComponent(error.message));
        }
    },

    editParashaInfantilPage: async (req, res) => {
        try {
            const Parasha = require('../models/Parasha');
            const ParashaInfantil = require('../models/ParashaInfantil');
            const item = await ParashaInfantil.getById(req.params.id);
            if (!item) return res.redirect('/admin/parashot-infantiles');

            const parashot = await Parasha.getAllAsc();

            res.render('admin/edit_parasha_infantil', {
                layout: 'admin/layout',
                activePage: 'parashot-infantiles',
                item,
                parashot,
                msg: req.query.msg || null,
                error: req.query.error || null
            });
        } catch (error) {
            console.error('Error editParashaInfantilPage:', error);
            res.redirect('/admin/parashot-infantiles');
        }
    },

    updateParashaInfantil: async (req, res) => {
        try {
            let {
                id,
                parasha_id,
                title,
                parasha_name,
                parasha_number,
                book,
                biblical_reference,
                key_verse,
                summary,
                cover_image,
                pdf_file,
                cycle_name,
                is_published
            } = req.body;

            if (req.files && req.files.length > 0) {
                const filesList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
                for (const f of filesList) {
                    if (f.fieldname === 'cover_image_file' || f.fieldname === 'cover_image') {
                        cover_image = '/uploads/semillas/' + f.filename;
                    } else if (f.fieldname === 'pdf_upload' || f.fieldname === 'pdf_file') {
                        pdf_file = '/uploads/pdf/' + f.filename;
                    }
                }
            }

            const Parasha = require('../models/Parasha');
            if (parasha_id) {
                const parentParasha = await Parasha.getById(parasha_id);
                if (parentParasha) {
                    if (!parasha_name) parasha_name = parentParasha.title;
                    if (!parasha_number) parasha_number = parentParasha.parasha_number;
                    if (!biblical_reference && parentParasha.subtitle) biblical_reference = parentParasha.subtitle;
                }
            }

            const ParashaInfantil = require('../models/ParashaInfantil');
            await ParashaInfantil.update(id, {
                parasha_id: parasha_id ? parseInt(parasha_id, 10) : null,
                title: title || (parasha_name ? `Parashá ${parasha_name}` : 'Parashá Semanal Infantil'),
                parasha_name,
                parasha_number,
                book,
                biblical_reference,
                key_verse,
                summary,
                cover_image,
                pdf_file,
                cycle_name: cycle_name || 'Ciclo 2025 - 2026',
                is_published: is_published !== '0' && is_published !== false
            });

            res.redirect('/admin/parashot-infantiles?msg=' + encodeURIComponent('Parashá Infantil actualizada correctamente.'));
        } catch (error) {
            console.error('Error updateParashaInfantil:', error);
            res.redirect('/admin/parashot-infantiles?error=' + encodeURIComponent(error.message));
        }
    },

    deleteParashaInfantil: async (req, res) => {
        try {
            const ParashaInfantil = require('../models/ParashaInfantil');
            await ParashaInfantil.delete(req.params.id);
            res.redirect('/admin/parashot-infantiles?msg=' + encodeURIComponent('Parashá eliminada correctamente.'));
        } catch (error) {
            console.error('Error deleteParashaInfantil:', error);
            res.redirect('/admin/parashot-infantiles?error=' + encodeURIComponent(error.message));
        }
    },

    toggleParashaInfantil: async (req, res) => {
        try {
            const ParashaInfantil = require('../models/ParashaInfantil');
            await ParashaInfantil.togglePublished(req.params.id);
            res.redirect('/admin/parashot-infantiles?msg=' + encodeURIComponent('Estado de publicación modificado.'));
        } catch (error) {
            console.error('Error toggleParashaInfantil:', error);
            res.redirect('/admin/parashot-infantiles?error=' + encodeURIComponent(error.message));
        }
    },

    semillasManualidadesPage: async (req, res) => {
        try {
            const SemillasManualidad = require('../models/SemillasManualidad');
            const Parasha = require('../models/Parasha');
            const items = await SemillasManualidad.getAll();
            const parashot = await Parasha.getAllAsc();

            res.render('admin/semillas_manualidades', {
                layout: 'admin/layout',
                activePage: 'semillas-manualidades',
                items,
                parashot,
                msg: req.query.msg || null,
                error: req.query.error || null
            });
        } catch (error) {
            console.error('Error semillasManualidadesPage:', error);
            res.status(500).send('Error interno cargando Dibujos y Manualidades: ' + error.message);
        }
    },

    createSemillasManualidad: async (req, res) => {
        try {
            let {
                title,
                category,
                parasha_id,
                parasha_name,
                parasha_number,
                moed_name,
                description,
                age_range,
                materials,
                instructions,
                image_url,
                pdf_file,
                author_name,
                author_role,
                author_phone,
                is_approved,
                is_featured
            } = req.body;

            if (req.files && req.files.length > 0) {
                const filesList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
                for (const f of filesList) {
                    if (f.mimetype === 'application/pdf' || f.originalname.toLowerCase().endsWith('.pdf') || f.fieldname === 'pdf_file' || f.fieldname === 'pdf_upload') {
                        pdf_file = '/uploads/pdf/' + f.filename;
                    } else if (f.mimetype.startsWith('image/') || f.fieldname === 'image_file' || f.fieldname === 'image_url') {
                        image_url = '/uploads/semillas/' + f.filename;
                    }
                }
            }

            if (parasha_id) {
                const Parasha = require('../models/Parasha');
                const p = await Parasha.getById(parasha_id);
                if (p) {
                    if (!parasha_name) parasha_name = p.title;
                    if (!parasha_number) parasha_number = p.parasha_number;
                }
            }

            const SemillasManualidad = require('../models/SemillasManualidad');
            await SemillasManualidad.create({
                title: title ? title.trim() : 'Dibujo / Manualidad Infantil',
                category: category || 'Porción Semanal',
                parasha_id: parasha_id ? parseInt(parasha_id, 10) : null,
                parasha_number: parasha_number ? parseInt(parasha_number, 10) : null,
                parasha_name,
                moed_name: moed_name || null,
                description,
                age_range: age_range || '3 a 12 años',
                materials,
                instructions,
                image_url,
                pdf_file,
                author_name: author_name || 'Ministerio Semillas de Toráh',
                author_role: author_role || 'Maestra de Niños',
                author_phone: author_phone || null,
                is_approved: is_approved !== '0' && is_approved !== false,
                is_featured: is_featured === '1' || is_featured === true || is_featured === 'on'
            });

            res.redirect('/admin/semillas-manualidades?msg=' + encodeURIComponent('Dibujo o manualidad agregada con éxito.'));
        } catch (error) {
            console.error('Error createSemillasManualidad:', error);
            res.redirect('/admin/semillas-manualidades?error=' + encodeURIComponent(error.message));
        }
    },

    editSemillasManualidadPage: async (req, res) => {
        try {
            const SemillasManualidad = require('../models/SemillasManualidad');
            const Parasha = require('../models/Parasha');
            const item = await SemillasManualidad.getById(req.params.id);
            if (!item) return res.redirect('/admin/semillas-manualidades');

            const parashot = await Parasha.getAllAsc();

            res.render('admin/edit_semillas_manualidad', {
                layout: 'admin/layout',
                activePage: 'semillas-manualidades',
                item,
                parashot,
                msg: req.query.msg || null,
                error: req.query.error || null
            });
        } catch (error) {
            console.error('Error editSemillasManualidadPage:', error);
            res.redirect('/admin/semillas-manualidades');
        }
    },

    updateSemillasManualidad: async (req, res) => {
        try {
            let {
                id,
                title,
                category,
                parasha_id,
                parasha_name,
                parasha_number,
                moed_name,
                description,
                age_range,
                materials,
                instructions,
                image_url,
                pdf_file,
                author_name,
                author_role,
                author_phone,
                is_approved,
                is_featured
            } = req.body;

            if (req.files && req.files.length > 0) {
                const filesList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
                for (const f of filesList) {
                    if (f.mimetype === 'application/pdf' || f.originalname.toLowerCase().endsWith('.pdf') || f.fieldname === 'pdf_file' || f.fieldname === 'pdf_upload') {
                        pdf_file = '/uploads/pdf/' + f.filename;
                    } else if (f.mimetype.startsWith('image/') || f.fieldname === 'image_file' || f.fieldname === 'image_url') {
                        image_url = '/uploads/semillas/' + f.filename;
                    }
                }
            }

            if (parasha_id) {
                const Parasha = require('../models/Parasha');
                const p = await Parasha.getById(parasha_id);
                if (p) {
                    if (!parasha_name) parasha_name = p.title;
                    if (!parasha_number) parasha_number = p.parasha_number;
                }
            }

            const SemillasManualidad = require('../models/SemillasManualidad');
            await SemillasManualidad.update(id, {
                title: title ? title.trim() : 'Dibujo / Manualidad',
                category: category || 'Porción Semanal',
                parasha_id: parasha_id ? parseInt(parasha_id, 10) : null,
                parasha_number: parasha_number ? parseInt(parasha_number, 10) : null,
                parasha_name,
                moed_name: moed_name || null,
                description,
                age_range: age_range || '3 a 12 años',
                materials,
                instructions,
                image_url,
                pdf_file,
                author_name,
                author_role,
                author_phone,
                is_approved: is_approved !== '0' && is_approved !== false,
                is_featured: is_featured === '1' || is_featured === true || is_featured === 'on'
            });

            res.redirect('/admin/semillas-manualidades?msg=' + encodeURIComponent('Dibujo / manualidad actualizada correctamente.'));
        } catch (error) {
            console.error('Error updateSemillasManualidad:', error);
            res.redirect('/admin/semillas-manualidades?error=' + encodeURIComponent(error.message));
        }
    },

    deleteSemillasManualidad: async (req, res) => {
        try {
            const SemillasManualidad = require('../models/SemillasManualidad');
            await SemillasManualidad.delete(req.params.id);
            res.redirect('/admin/semillas-manualidades?msg=' + encodeURIComponent('Elemento eliminado correctamente.'));
        } catch (error) {
            console.error('Error deleteSemillasManualidad:', error);
            res.redirect('/admin/semillas-manualidades?error=' + encodeURIComponent(error.message));
        }
    },

    toggleSemillasManualidad: async (req, res) => {
        try {
            const SemillasManualidad = require('../models/SemillasManualidad');
            await SemillasManualidad.toggleApproved(req.params.id);
            res.redirect('/admin/semillas-manualidades?msg=' + encodeURIComponent('Estado de visibilidad / aprobación actualizado.'));
        } catch (error) {
            console.error('Error toggleSemillasManualidad:', error);
            res.redirect('/admin/semillas-manualidades?error=' + encodeURIComponent(error.message));
        }
    },

    musicaPage: async (req, res) => {
        try {
            const MusicTrack = require('../models/MusicTrack');
            const tracks = await MusicTrack.getAll();

            res.render('admin/musica', {
                layout: 'admin/layout',
                activePage: 'musica',
                tracks,
                msg: req.query.msg || null,
                error: req.query.error || null
            });
        } catch (error) {
            console.error('Error musicaPage:', error);
            res.status(500).send('Error interno cargando Música: ' + error.message);
        }
    },

    createMusicTrack: async (req, res) => {
        try {
            let {
                title,
                artist,
                category,
                target_section,
                in_auto_playlist,
                description,
                lyrics,
                audio_url,
                cover_image,
                duration_label,
                sort_order,
                is_active,
                gain_db
            } = req.body;

            let uploadedAudioFile = null;
            let uploadedCoverFile = null;

            if (req.files && req.files.length > 0) {
                const filesList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
                for (const f of filesList) {
                    if (f.fieldname === 'audio_file' || (f.mimetype && f.mimetype.startsWith('audio/')) || /\.(mp3|mpeg|m4a|wav|ogg|aac|flac)$/i.test(f.originalname || '')) {
                        audio_url = '/uploads/audios/' + f.filename;
                        uploadedAudioFile = f;
                    } else if (f.fieldname === 'cover_image_file' || (f.mimetype && f.mimetype.startsWith('image/'))) {
                        cover_image = '/uploads/general/' + f.filename;
                        uploadedCoverFile = f;
                    }
                }
            }

            if (!audio_url || !String(audio_url).trim()) {
                return res.redirect('/admin/musica?error=' + encodeURIComponent('Debes subir un archivo de audio MP3 o ingresar la URL del audio.'));
            }

            const { extractAndSaveCoverFromAudio, embedCoverIntoMp3 } = require('../utils/audioCover');
            const cleanTitle = title ? title.trim() : 'Alabanza sin título';
            const cleanArtist = artist ? artist.trim() : 'Hablemos de YHWH';

            // 1. Si el audio ya trae carátula incrustada y no se subió portada manual, extraerla automáticamente
            if (uploadedAudioFile && !uploadedCoverFile && (!cover_image || !String(cover_image).trim())) {
                const generalDir = path.join(__dirname, '../../public/uploads/general');
                const extracted = await extractAndSaveCoverFromAudio(uploadedAudioFile.path, generalDir);
                if (extracted) {
                    cover_image = '/uploads/general/' + extracted.filename;
                }
            }

            // 2. Si se subió una portada manual y un MP3, incrustar la carátula dentro del MP3 (ID3v2.3 APIC)
            if (uploadedAudioFile && uploadedCoverFile) {
                await embedCoverIntoMp3(uploadedAudioFile.path, uploadedCoverFile.path, {
                    title: cleanTitle,
                    artist: cleanArtist,
                    lyrics: lyrics ? lyrics.trim() : ''
                });
            }

            const cleanGain = Math.max(0, Math.min(24, Number(gain_db) || 0));

            const MusicTrack = require('../models/MusicTrack');
            await MusicTrack.create({
                title: cleanTitle,
                artist: cleanArtist,
                category: category || 'Alabanza',
                target_section: target_section || 'general',
                in_auto_playlist: in_auto_playlist === '1' || in_auto_playlist === true || in_auto_playlist === 'on',
                description: description ? description.trim() : null,
                lyrics: lyrics ? lyrics.trim() : null,
                audio_url: String(audio_url).trim(),
                cover_image: cover_image ? String(cover_image).trim() : null,
                duration_label: duration_label ? duration_label.trim() : null,
                gain_db: cleanGain,
                sort_order: sort_order ? parseInt(sort_order, 10) : 0,
                is_active: is_active === '1' || is_active === true || is_active === 'on'
            });

            res.redirect('/admin/musica?msg=' + encodeURIComponent('Canción agregada correctamente.'));
        } catch (error) {
            console.error('Error createMusicTrack:', error);
            res.redirect('/admin/musica?error=' + encodeURIComponent(error.message));
        }
    },

    editMusicTrackPage: async (req, res) => {
        try {
            const MusicTrack = require('../models/MusicTrack');
            const item = await MusicTrack.getById(req.params.id);
            if (!item) return res.redirect('/admin/musica?error=' + encodeURIComponent('Canción no encontrada.'));

            res.render('admin/edit_musica', {
                layout: 'admin/layout',
                activePage: 'musica',
                item,
                msg: req.query.msg || null,
                error: req.query.error || null
            });
        } catch (error) {
            console.error('Error editMusicTrackPage:', error);
            res.redirect('/admin/musica?error=' + encodeURIComponent(error.message));
        }
    },

    updateMusicTrack: async (req, res) => {
        try {
            const {
                id,
                title,
                artist,
                category,
                target_section,
                in_auto_playlist,
                description,
                lyrics,
                existing_cover_image,
                duration_label,
                sort_order,
                is_active,
                gain_db
            } = req.body;

            const MusicTrack = require('../models/MusicTrack');
            const existing = await MusicTrack.getById(id);
            if (!existing) {
                return res.redirect('/admin/musica?error=' + encodeURIComponent('Canción no encontrada.'));
            }

            let audio_url = req.body.audio_url && req.body.audio_url.trim() ? req.body.audio_url.trim() : existing.audio_url;
            let cover_image = existing_cover_image || existing.cover_image || null;

            let uploadedAudioFile = null;
            let uploadedCoverFile = null;

            if (req.files && req.files.length > 0) {
                const filesList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
                for (const f of filesList) {
                    if (f.fieldname === 'audio_file' || (f.mimetype && f.mimetype.startsWith('audio/')) || /\.(mp3|mpeg|m4a|wav|ogg|aac|flac)$/i.test(f.originalname || '')) {
                        audio_url = '/uploads/audios/' + f.filename;
                        uploadedAudioFile = f;
                    } else if (f.fieldname === 'cover_image_file' || (f.mimetype && f.mimetype.startsWith('image/'))) {
                        cover_image = '/uploads/general/' + f.filename;
                        uploadedCoverFile = f;
                    }
                }
            }

            const { extractAndSaveCoverFromAudio, embedCoverIntoMp3 } = require('../utils/audioCover');
            const cleanTitle = title ? title.trim() : existing.title;
            const cleanArtist = artist ? artist.trim() : 'Hablemos de YHWH';

            // 1. Si se subió un audio nuevo con carátula incrustada y no se eligió nueva imagen manual (y no tenía portada o reemplazó audio)
            if (uploadedAudioFile && !uploadedCoverFile && !cover_image) {
                const generalDir = path.join(__dirname, '../../public/uploads/general');
                const extracted = await extractAndSaveCoverFromAudio(uploadedAudioFile.path, generalDir);
                if (extracted) {
                    cover_image = '/uploads/general/' + extracted.filename;
                }
            }

            // 2. Si se subió una nueva portada (o audio nuevo con portada existente), incrustar la carátula dentro del MP3 en disco
            if (uploadedCoverFile || (uploadedAudioFile && cover_image)) {
                const fs = require('fs');
                const resolvePublicDisk = (relUrl) => {
                    if (!relUrl || /^https?:\/\//i.test(relUrl)) return null;
                    const cleanRel = String(relUrl).trim().replace(/^\/+/, '').replace(/\.\./g, '');
                    const candidates = [
                        path.join(__dirname, '../../public', cleanRel),
                        path.join(__dirname, '../../../public', cleanRel)
                    ];
                    return candidates.find(c => fs.existsSync(c) && fs.statSync(c).isFile()) || null;
                };
                const mp3DiskPath = uploadedAudioFile ? uploadedAudioFile.path : resolvePublicDisk(audio_url);
                const coverDiskPath = uploadedCoverFile ? uploadedCoverFile.path : resolvePublicDisk(cover_image);
                if (mp3DiskPath && coverDiskPath) {
                    await embedCoverIntoMp3(mp3DiskPath, coverDiskPath, {
                        title: cleanTitle,
                        artist: cleanArtist,
                        lyrics: lyrics ? lyrics.trim() : ''
                    });
                }
            }

            const cleanGain = gain_db !== undefined ? Math.max(0, Math.min(24, Number(gain_db) || 0)) : (existing.gain_db || 0);

            await MusicTrack.update(id, {
                title: cleanTitle,
                artist: cleanArtist,
                category: category || 'Alabanza',
                target_section: target_section || 'general',
                in_auto_playlist: in_auto_playlist === '1' || in_auto_playlist === true || in_auto_playlist === 'on',
                description: description ? description.trim() : null,
                lyrics: lyrics ? lyrics.trim() : null,
                audio_url,
                cover_image,
                duration_label: duration_label ? duration_label.trim() : null,
                gain_db: cleanGain,
                sort_order: sort_order !== undefined && sort_order !== '' ? parseInt(sort_order, 10) : 0,
                is_active: is_active === '1' || is_active === true || is_active === 'on'
            });

            res.redirect('/admin/musica?msg=' + encodeURIComponent('Canción actualizada correctamente.'));
        } catch (error) {
            console.error('Error updateMusicTrack:', error);
            res.redirect('/admin/musica?error=' + encodeURIComponent(error.message));
        }
    },

    toggleMusicTrack: async (req, res) => {
        try {
            const MusicTrack = require('../models/MusicTrack');
            await MusicTrack.toggleActive(req.params.id);
            res.redirect('/admin/musica?msg=' + encodeURIComponent('Estado de visibilidad de la canción actualizado.'));
        } catch (error) {
            console.error('Error toggleMusicTrack:', error);
            res.redirect('/admin/musica?error=' + encodeURIComponent(error.message));
        }
    },

    toggleMusicAutoPlaylist: async (req, res) => {
        try {
            const MusicTrack = require('../models/MusicTrack');
            await MusicTrack.toggleAutoPlaylist(req.params.id);
            res.redirect('/admin/musica?msg=' + encodeURIComponent('Lista de reproducción automática actualizada.'));
        } catch (error) {
            console.error('Error toggleMusicAutoPlaylist:', error);
            res.redirect('/admin/musica?error=' + encodeURIComponent(error.message));
        }
    },

    deleteMusicTrack: async (req, res) => {
        try {
            const MusicTrack = require('../models/MusicTrack');
            await MusicTrack.delete(req.params.id);
            res.redirect('/admin/musica?msg=' + encodeURIComponent('Canción eliminada correctamente.'));
        } catch (error) {
            console.error('Error deleteMusicTrack:', error);
            res.redirect('/admin/musica?error=' + encodeURIComponent(error.message));
        }
    },

    // ==================== VIDEOCLIPS ====================
    videoclipsPage: async (req, res) => {
        try {
            const Videoclip = require('../models/Videoclip');
            const clips = await Videoclip.getAll();
            res.render('admin/videoclips', {
                layout: 'admin/layout',
                activePage: 'videoclips',
                clips,
                msg: req.query.msg || null,
                error: req.query.error || null
            });
        } catch (error) {
            console.error('Error videoclipsPage:', error);
            res.status(500).send('Error interno cargando Videoclips: ' + error.message);
        }
    },

    createVideoclip: async (req, res) => {
        try {
            const Videoclip = require('../models/Videoclip');
            let {
                title, artist, category, target_section, youtube_url, facebook_url,
                video_file, cover_image, duration_label, release_date,
                description, lyrics, sort_order, is_featured, is_published
            } = req.body;

            if (req.files && req.files.length > 0) {
                const filesList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
                for (const f of filesList) {
                    if (f.fieldname === 'video_file' || (f.mimetype && f.mimetype.startsWith('video/'))) {
                        video_file = '/uploads/videos/' + f.filename;
                    } else if (f.fieldname === 'cover_image_file' || (f.mimetype && f.mimetype.startsWith('image/'))) {
                        cover_image = '/uploads/videoclips/' + f.filename;
                    }
                }
            }

            if (!title || !title.trim()) {
                return res.redirect('/admin/videoclips?error=' + encodeURIComponent('El título del videoclip es obligatorio.'));
            }

            let cleanYt = youtube_url ? youtube_url.trim() : null;
            let cleanFb = facebook_url ? facebook_url.trim() : null;
            if (!cleanFb && cleanYt && /facebook\.com|fb\.watch/i.test(cleanYt)) {
                cleanFb = cleanYt;
                cleanYt = null;
            } else if (!cleanYt && cleanFb && /youtube\.com|youtu\.be/i.test(cleanFb)) {
                cleanYt = cleanFb;
                cleanFb = null;
            }

            if (!cleanYt && !cleanFb && (!video_file || !String(video_file).trim())) {
                return res.redirect('/admin/videoclips?error=' + encodeURIComponent('Debes ingresar un enlace de YouTube, Facebook o subir un archivo de video.'));
            }

            await Videoclip.create({
                title: title.trim(),
                artist: artist ? artist.trim() : 'Hablemos de YHWH',
                category: category || 'Alabanza',
                target_section: target_section || 'general',
                youtube_url: cleanYt,
                facebook_url: cleanFb,
                video_file: video_file ? String(video_file).trim() : null,
                cover_image: cover_image ? String(cover_image).trim() : null,
                duration_label: duration_label ? duration_label.trim() : null,
                release_date: release_date || null,
                description: description ? description.trim() : null,
                lyrics: lyrics ? lyrics.trim() : null,
                sort_order: sort_order !== undefined && sort_order !== '' ? parseInt(sort_order, 10) : 0,
                is_featured: is_featured === '1' || is_featured === true || is_featured === 'on',
                is_published: is_published === '1' || is_published === true || is_published === 'on'
            });

            res.redirect('/admin/videoclips?msg=' + encodeURIComponent('Videoclip guardado y publicado exitosamente.'));
        } catch (error) {
            console.error('Error createVideoclip:', error);
            res.redirect('/admin/videoclips?error=' + encodeURIComponent('Error al guardar el videoclip: ' + error.message));
        }
    },

    editVideoclipPage: async (req, res) => {
        try {
            const Videoclip = require('../models/Videoclip');
            const item = await Videoclip.getById(req.params.id);
            if (!item) {
                return res.redirect('/admin/videoclips?error=' + encodeURIComponent('Videoclip no encontrado.'));
            }
            res.render('admin/edit_videoclip', {
                layout: 'admin/layout',
                activePage: 'videoclips',
                item,
                msg: req.query.msg || null,
                error: req.query.error || null
            });
        } catch (error) {
            console.error('Error editVideoclipPage:', error);
            res.redirect('/admin/videoclips?error=' + encodeURIComponent(error.message));
        }
    },

    updateVideoclip: async (req, res) => {
        try {
            const Videoclip = require('../models/Videoclip');
            let {
                id, title, artist, category, target_section, youtube_url, facebook_url,
                video_file, cover_image, duration_label, release_date,
                description, lyrics, sort_order, is_featured, is_published
            } = req.body;

            const existing = await Videoclip.getById(id);
            if (!existing) {
                return res.redirect('/admin/videoclips?error=' + encodeURIComponent('Videoclip no encontrado.'));
            }

            if (req.files && req.files.length > 0) {
                const filesList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
                for (const f of filesList) {
                    if (f.fieldname === 'video_file' || (f.mimetype && f.mimetype.startsWith('video/'))) {
                        video_file = '/uploads/videos/' + f.filename;
                    } else if (f.fieldname === 'cover_image_file' || (f.mimetype && f.mimetype.startsWith('image/'))) {
                        cover_image = '/uploads/videoclips/' + f.filename;
                    }
                }
            }

            if ((!video_file || !String(video_file).trim()) && existing.video_file) {
                video_file = existing.video_file;
            }
            if ((!cover_image || !String(cover_image).trim()) && existing.cover_image && req.body.clear_cover !== '1') {
                cover_image = existing.cover_image;
            } else if (req.body.clear_cover === '1') {
                cover_image = null;
            }

            let cleanYt = youtube_url ? youtube_url.trim() : null;
            let cleanFb = facebook_url ? facebook_url.trim() : null;
            if (!cleanFb && cleanYt && /facebook\.com|fb\.watch/i.test(cleanYt)) {
                cleanFb = cleanYt;
                cleanYt = null;
            } else if (!cleanYt && cleanFb && /youtube\.com|youtu\.be/i.test(cleanFb)) {
                cleanYt = cleanFb;
                cleanFb = null;
            }

            await Videoclip.update(id, {
                title: title ? title.trim() : existing.title,
                artist: artist ? artist.trim() : 'Hablemos de YHWH',
                category: category || 'Alabanza',
                target_section: target_section || 'general',
                youtube_url: cleanYt,
                facebook_url: cleanFb,
                video_file: video_file ? String(video_file).trim() : null,
                cover_image: cover_image ? String(cover_image).trim() : null,
                duration_label: duration_label ? duration_label.trim() : null,
                release_date: release_date || null,
                description: description ? description.trim() : null,
                lyrics: lyrics ? lyrics.trim() : null,
                sort_order: sort_order !== undefined && sort_order !== '' ? parseInt(sort_order, 10) : 0,
                is_featured: is_featured === '1' || is_featured === true || is_featured === 'on',
                is_published: is_published === '1' || is_published === true || is_published === 'on'
            });

            res.redirect('/admin/videoclips?msg=' + encodeURIComponent('Videoclip actualizado correctamente.'));
        } catch (error) {
            console.error('Error updateVideoclip:', error);
            res.redirect('/admin/videoclips?error=' + encodeURIComponent(error.message));
        }
    },

    toggleVideoclip: async (req, res) => {
        try {
            const Videoclip = require('../models/Videoclip');
            await Videoclip.togglePublished(req.params.id);
            res.redirect('/admin/videoclips?msg=' + encodeURIComponent('Estado de publicación actualizado.'));
        } catch (error) {
            console.error('Error toggleVideoclip:', error);
            res.redirect('/admin/videoclips?error=' + encodeURIComponent(error.message));
        }
    },

    toggleVideoclipFeatured: async (req, res) => {
        try {
            const Videoclip = require('../models/Videoclip');
            await Videoclip.toggleFeatured(req.params.id);
            res.redirect('/admin/videoclips?msg=' + encodeURIComponent('Estado de destacado actualizado.'));
        } catch (error) {
            console.error('Error toggleVideoclipFeatured:', error);
            res.redirect('/admin/videoclips?error=' + encodeURIComponent(error.message));
        }
    },

    deleteVideoclip: async (req, res) => {
        try {
            const Videoclip = require('../models/Videoclip');
            await Videoclip.delete(req.params.id);
            res.redirect('/admin/videoclips?msg=' + encodeURIComponent('Videoclip eliminado correctamente.'));
        } catch (error) {
            console.error('Error deleteVideoclip:', error);
            res.redirect('/admin/videoclips?error=' + encodeURIComponent(error.message));
        }
    },

    reunionesShabatNinosPage: async (req, res) => {
        try {
            const ReunionShabatNinos = require('../models/ReunionShabatNinos');
            const Parasha = require('../models/Parasha');
            const ParashaInfantil = require('../models/ParashaInfantil');

            const items = await ReunionShabatNinos.getAll();
            const parashot = await Parasha.getAllAsc();
            const parashotInfantiles = await ParashaInfantil.getAll();

            res.render('admin/reuniones_shabat_ninos', {
                layout: 'admin/layout',
                activePage: 'reuniones-shabat-ninos',
                items,
                parashot,
                parashotInfantiles,
                msg: req.query.msg || null,
                error: req.query.error || null
            });
        } catch (error) {
            console.error('Error reunionesShabatNinosPage:', error);
            res.status(500).send('Error interno cargando Reuniones de Shabat: ' + error.message);
        }
    },

    createReunionShabatNinos: async (req, res) => {
        try {
            let {
                parasha_id,
                parasha_infantil_id,
                title,
                meeting_date,
                cycle_name,
                facebook_link,
                youtube_link,
                video_file,
                pdf_file,
                cover_image,
                teachers,
                description,
                keywords,
                is_published
            } = req.body;

            if (req.files && req.files.length > 0) {
                const filesList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
                for (const f of filesList) {
                    if (f.fieldname === 'video_file' || (f.mimetype && f.mimetype.startsWith('video/'))) {
                        video_file = '/uploads/videos/' + f.filename;
                    } else if (f.fieldname === 'pdf_file' || f.fieldname === 'pdf_upload' || f.mimetype === 'application/pdf' || /\.pdf$/i.test(f.originalname || '')) {
                        pdf_file = '/uploads/pdf/' + f.filename;
                    } else if (f.fieldname === 'cover_image_file' || (f.mimetype && f.mimetype.startsWith('image/'))) {
                        cover_image = '/uploads/semillas/' + f.filename;
                    }
                }
            }

            if (!title || !title.trim()) {
                return res.redirect('/admin/reuniones-shabat-ninos?error=' + encodeURIComponent('El título de la reunión es obligatorio.'));
            }

            let cleanFb = facebook_link ? facebook_link.trim() : null;
            let cleanYt = youtube_link ? youtube_link.trim() : null;
            if (!cleanFb && cleanYt && /facebook\.com|fb\.watch/i.test(cleanYt)) {
                cleanFb = cleanYt;
                cleanYt = null;
            } else if (!cleanYt && cleanFb && /youtube\.com|youtu\.be/i.test(cleanFb)) {
                cleanYt = cleanFb;
                cleanFb = null;
            }

            const ReunionShabatNinos = require('../models/ReunionShabatNinos');
            await ReunionShabatNinos.create({
                parasha_id: parasha_id ? parseInt(parasha_id, 10) : null,
                parasha_infantil_id: parasha_infantil_id ? parseInt(parasha_infantil_id, 10) : null,
                title: title.trim(),
                meeting_date: meeting_date || null,
                cycle_name: cycle_name || 'Ciclo 2026 - 2027',
                facebook_link: cleanFb,
                youtube_link: cleanYt,
                video_file: video_file || null,
                pdf_file: pdf_file || null,
                cover_image: cover_image || null,
                teachers: teachers ? teachers.trim() : null,
                description: description ? description.trim() : null,
                keywords: keywords ? keywords.trim() : null,
                is_published: is_published === '1' || is_published === true || is_published === 'on'
            });

            res.redirect('/admin/reuniones-shabat-ninos?msg=' + encodeURIComponent('Reunión de Shabat para niños cargada exitosamente.'));
        } catch (error) {
            console.error('Error createReunionShabatNinos:', error);
            res.redirect('/admin/reuniones-shabat-ninos?error=' + encodeURIComponent(error.message));
        }
    },

    editReunionShabatNinosPage: async (req, res) => {
        try {
            const ReunionShabatNinos = require('../models/ReunionShabatNinos');
            const Parasha = require('../models/Parasha');
            const ParashaInfantil = require('../models/ParashaInfantil');

            const item = await ReunionShabatNinos.getById(req.params.id);
            if (!item) return res.redirect('/admin/reuniones-shabat-ninos');

            const parashot = await Parasha.getAllAsc();
            const parashotInfantiles = await ParashaInfantil.getAll();

            res.render('admin/edit_reunion_shabat_ninos', {
                layout: 'admin/layout',
                activePage: 'reuniones-shabat-ninos',
                item,
                parashot,
                parashotInfantiles,
                msg: req.query.msg || null,
                error: req.query.error || null
            });
        } catch (error) {
            console.error('Error editReunionShabatNinosPage:', error);
            res.redirect('/admin/reuniones-shabat-ninos');
        }
    },

    updateReunionShabatNinos: async (req, res) => {
        try {
            let {
                id,
                parasha_id,
                parasha_infantil_id,
                title,
                meeting_date,
                cycle_name,
                facebook_link,
                youtube_link,
                video_file,
                pdf_file,
                cover_image,
                teachers,
                description,
                keywords,
                is_published
            } = req.body;

            if (req.files && req.files.length > 0) {
                const filesList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
                for (const f of filesList) {
                    if (f.fieldname === 'video_file' || (f.mimetype && f.mimetype.startsWith('video/'))) {
                        video_file = '/uploads/videos/' + f.filename;
                    } else if (f.fieldname === 'pdf_file' || f.fieldname === 'pdf_upload' || f.mimetype === 'application/pdf' || /\.pdf$/i.test(f.originalname || '')) {
                        pdf_file = '/uploads/pdf/' + f.filename;
                    } else if (f.fieldname === 'cover_image_file' || (f.mimetype && f.mimetype.startsWith('image/'))) {
                        cover_image = '/uploads/semillas/' + f.filename;
                    }
                }
            }

            const ReunionShabatNinos = require('../models/ReunionShabatNinos');
            const current = await ReunionShabatNinos.getById(id);
            if ((!cover_image || !cover_image.trim()) && current && current.cover_image) {
                cover_image = current.cover_image;
            }
            if ((!video_file || !video_file.trim()) && current && current.video_file) {
                video_file = current.video_file;
            }
            if ((!pdf_file || !pdf_file.trim()) && current && current.pdf_file) {
                pdf_file = current.pdf_file;
            }

            let cleanFb = facebook_link ? facebook_link.trim() : null;
            let cleanYt = youtube_link ? youtube_link.trim() : null;
            if (!cleanFb && cleanYt && /facebook\.com|fb\.watch/i.test(cleanYt)) {
                cleanFb = cleanYt;
                cleanYt = null;
            } else if (!cleanYt && cleanFb && /youtube\.com|youtu\.be/i.test(cleanFb)) {
                cleanYt = cleanFb;
                cleanFb = null;
            }

            await ReunionShabatNinos.update(id, {
                parasha_id: parasha_id ? parseInt(parasha_id, 10) : null,
                parasha_infantil_id: parasha_infantil_id ? parseInt(parasha_infantil_id, 10) : null,
                title: title.trim(),
                meeting_date: meeting_date || null,
                cycle_name: cycle_name || 'Ciclo 2026 - 2027',
                facebook_link: cleanFb,
                youtube_link: cleanYt,
                video_file: video_file || null,
                pdf_file: pdf_file || null,
                cover_image: cover_image || null,
                teachers: teachers ? teachers.trim() : null,
                description: description ? description.trim() : null,
                keywords: keywords ? keywords.trim() : null,
                is_published: is_published === '1' || is_published === true || is_published === 'on'
            });

            res.redirect('/admin/reuniones-shabat-ninos?msg=' + encodeURIComponent('Reunión de Shabat actualizada exitosamente.'));
        } catch (error) {
            console.error('Error updateReunionShabatNinos:', error);
            res.redirect('/admin/reuniones-shabat-ninos?error=' + encodeURIComponent(error.message));
        }
    },

    toggleReunionShabatNinos: async (req, res) => {
        try {
            const ReunionShabatNinos = require('../models/ReunionShabatNinos');
            await ReunionShabatNinos.togglePublish(req.params.id);
            res.redirect('/admin/reuniones-shabat-ninos?msg=' + encodeURIComponent('Estado de publicación actualizado.'));
        } catch (error) {
            console.error('Error toggleReunionShabatNinos:', error);
            res.redirect('/admin/reuniones-shabat-ninos?error=' + encodeURIComponent(error.message));
        }
    },

    deleteReunionShabatNinos: async (req, res) => {
        try {
            const ReunionShabatNinos = require('../models/ReunionShabatNinos');
            await ReunionShabatNinos.delete(req.params.id);
            res.redirect('/admin/reuniones-shabat-ninos?msg=' + encodeURIComponent('Reunión eliminada correctamente.'));
        } catch (error) {
            console.error('Error deleteReunionShabatNinos:', error);
            res.redirect('/admin/reuniones-shabat-ninos?error=' + encodeURIComponent(error.message));
        }
    },

    // =========================================================================
    // PORTADAS PROGRAMADAS DEL HOME (Parashot Semanales & Moedim)
    // =========================================================================
    portadasPage: async (req, res) => {
        try {
            const HeroCoverSchedule = require('../models/HeroCoverSchedule');
            const Parasha = require('../models/Parasha');
            const {
                MOED_CATALOG,
                loadCalendarCore,
                getNextMoedDatesMap,
                getNextParashaDatesMap,
                resolveActiveHeroCover
            } = require('../utils/heroCoverScheduler');

            const status = await resolveActiveHeroCover(new Date(), { bypassCache: true });
            const allSchedules = await HeroCoverSchedule.getAll();
            const { PARASHOT_CANONICAL } = loadCalendarCore();
            const moedDatesMap = getNextMoedDatesMap(new Date(), status.switchHour, status.switchMinute);
            const parashaDatesMap = getNextParashaDatesMap(new Date(), status.switchHour, status.switchMinute);

            // Cargar imágenes existentes de parashot para ofrecer botón "Usar imagen de la Parashá"
            let dbParashotImages = {};
            try {
                const dbParashot = await Parasha.getAllAsc();
                dbParashot.forEach(p => {
                    if (p.parasha_number && p.image_url) {
                        dbParashotImages[String(p.parasha_number)] = p.image_url;
                    }
                });
            } catch (e) {}

            // Portada actual por defecto del Hero en home_section_hero
            let defaultHeroImage = '/assets/img/hero-bg.png';
            try {
                const [heroRows] = await db.query('SELECT image_url FROM home_section_hero LIMIT 1');
                if (heroRows && heroRows[0] && heroRows[0].image_url) {
                    defaultHeroImage = heroRows[0].image_url;
                }
            } catch (e) {}

            const schedulesByKey = {};
            const customSchedules = [];
            allSchedules.forEach(s => {
                if (s.trigger_type === 'custom') {
                    customSchedules.push(s);
                } else {
                    schedulesByKey[`${s.trigger_type}:${s.trigger_key}`] = s;
                }
            });

            res.render('admin/portadas', {
                layout: 'admin/layout',
                activePage: 'portadas',
                status,
                moedCatalog: MOED_CATALOG,
                moedDatesMap,
                parashotCanonical: PARASHOT_CANONICAL,
                parashaDatesMap,
                dbParashotImages,
                schedulesByKey,
                customSchedules,
                defaultHeroImage,
                activeTab: req.query.tab || 'parashot',
                msg: req.query.msg || null,
                error: req.query.error || null
            });
        } catch (error) {
            console.error('Error portadasPage:', error);
            res.status(500).send('Error cargando Portadas Programadas: ' + error.message);
        }
    },

    updatePortadasSettings: async (req, res) => {
        try {
            const { enabled, switch_hour, switch_minute } = req.body;
            const parsedHour = parseInt(switch_hour, 10);
            const hour = Math.max(0, Math.min(23, Number.isFinite(parsedHour) ? parsedHour : 18));
            const minute = Math.max(0, Math.min(59, parseInt(switch_minute, 10) || 0));
            const isEnabled = enabled === '1' || enabled === 'on' || enabled === true;

            await SiteSettings.set('hero_auto_cover_enabled', isEnabled ? '1' : '0');
            await SiteSettings.set('hero_cover_switch_hour_art', String(hour));
            await SiteSettings.set('hero_cover_switch_minute_art', String(minute));

            const { invalidateCache } = require('../utils/heroCoverScheduler');
            invalidateCache();

            res.redirect('/admin/portadas?msg=' + encodeURIComponent(`Configuración guardada: cambio automático ${isEnabled ? 'ACTIVO' : 'PAUSADO'} a las ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} hs (Argentina).`));
        } catch (error) {
            console.error('Error updatePortadasSettings:', error);
            res.redirect('/admin/portadas?error=' + encodeURIComponent(error.message));
        }
    },

    saveHeroCover: async (req, res) => {
        try {
            const HeroCoverSchedule = require('../models/HeroCoverSchedule');
            const { invalidateCache } = require('../utils/heroCoverScheduler');

            let {
                trigger_type,
                trigger_key,
                label,
                image_url,
                existing_image_url,
                title_override,
                subtitle_override,
                bg_position,
                start_at,
                end_at,
                priority,
                is_active,
                return_tab
            } = req.body;

            const allowedTypes = ['parasha', 'moed', 'custom'];
            if (!allowedTypes.includes(trigger_type)) {
                return res.redirect('/admin/portadas?error=' + encodeURIComponent('Tipo de programación no válido.'));
            }

            if (req.files && req.files.length > 0) {
                const filesList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
                for (const f of filesList) {
                    if (f.fieldname === 'cover_image_file' || (f.mimetype && f.mimetype.startsWith('image/'))) {
                        image_url = '/uploads/general/' + f.filename;
                        break;
                    }
                }
            }

            const finalImage = (image_url && image_url.trim()) ? image_url.trim() : (existing_image_url && existing_image_url.trim() ? existing_image_url.trim() : '');
            if (!finalImage) {
                return res.redirect('/admin/portadas?tab=' + encodeURIComponent(return_tab || 'parashot') + '&error=' + encodeURIComponent('Debes subir una imagen de portada o indicar una ruta de imagen.'));
            }

            if (trigger_type === 'custom') {
                if (!trigger_key || !trigger_key.trim()) {
                    trigger_key = 'custom-' + Date.now();
                }
                if (!start_at || !end_at) {
                    return res.redirect('/admin/portadas?tab=especiales&error=' + encodeURIComponent('Debes indicar fecha/hora de inicio y fin para una portada especial.'));
                }
            }

            await HeroCoverSchedule.upsert({
                trigger_type,
                trigger_key: String(trigger_key).trim(),
                label: (label && label.trim()) ? label.trim() : `${trigger_type} ${trigger_key}`,
                image_url: finalImage,
                title_override: title_override ? title_override.trim() : null,
                subtitle_override: subtitle_override ? subtitle_override.trim() : null,
                bg_position: ['center top', 'center 15%', 'center 25%', 'center center', 'center 75%', 'center bottom'].includes(bg_position) ? bg_position : 'center center',
                start_at: trigger_type === 'custom' ? String(start_at).trim() : null,
                end_at: trigger_type === 'custom' ? String(end_at).trim() : null,
                priority: priority !== undefined && priority !== '' ? parseInt(priority, 10) : (trigger_type === 'custom' ? 10 : 0),
                is_active: is_active === '1' || is_active === true || is_active === 'on'
            });

            invalidateCache();

            const tabTarget = return_tab || (trigger_type === 'moed' ? 'moedim' : (trigger_type === 'custom' ? 'especiales' : 'parashot'));
            res.redirect('/admin/portadas?tab=' + encodeURIComponent(tabTarget) + '&msg=' + encodeURIComponent(`Portada guardada para "${label || trigger_key}".`));
        } catch (error) {
            console.error('Error saveHeroCover:', error);
            res.redirect('/admin/portadas?error=' + encodeURIComponent(error.message));
        }
    },

    toggleHeroCover: async (req, res) => {
        try {
            const HeroCoverSchedule = require('../models/HeroCoverSchedule');
            const { invalidateCache } = require('../utils/heroCoverScheduler');
            await HeroCoverSchedule.toggleActive(req.params.id);
            invalidateCache();
            const tab = req.body.return_tab || req.query.tab || 'parashot';
            res.redirect('/admin/portadas?tab=' + encodeURIComponent(tab) + '&msg=' + encodeURIComponent('Estado de la portada actualizado.'));
        } catch (error) {
            console.error('Error toggleHeroCover:', error);
            res.redirect('/admin/portadas?error=' + encodeURIComponent(error.message));
        }
    },

    deleteHeroCover: async (req, res) => {
        try {
            const HeroCoverSchedule = require('../models/HeroCoverSchedule');
            const { invalidateCache } = require('../utils/heroCoverScheduler');
            await HeroCoverSchedule.delete(req.params.id);
            invalidateCache();
            const tab = req.body.return_tab || req.query.tab || 'parashot';
            res.redirect('/admin/portadas?tab=' + encodeURIComponent(tab) + '&msg=' + encodeURIComponent('Portada programada eliminada.'));
        } catch (error) {
            console.error('Error deleteHeroCover:', error);
            res.redirect('/admin/portadas?error=' + encodeURIComponent(error.message));
        }
    },

    downloadHeroCover: async (req, res) => {
        try {
            const fs = require('fs');
            const HeroCoverSchedule = require('../models/HeroCoverSchedule');
            const { resolveWithin } = require('../utils/safeUploads');
            const item = await HeroCoverSchedule.getById(req.params.id);
            if (!item || !item.image_url) {
                return res.status(404).send('Imagen de portada no encontrada.');
            }

            const rawUrl = String(item.image_url).trim();
            if (/^https?:\/\//i.test(rawUrl)) {
                return res.redirect(rawUrl);
            }

            const relPath = rawUrl.startsWith('/') ? rawUrl : '/' + rawUrl;
            const roots = [
                path.join(__dirname, '../../public'),
                path.join(__dirname, '../../../public')
            ];

            let diskPath = null;
            for (const root of roots) {
                if (!fs.existsSync(root)) continue;
                const found = resolveWithin(root, relPath);
                if (found) {
                    diskPath = found;
                    break;
                }
            }

            if (!diskPath) {
                return res.redirect(rawUrl);
            }

            const ext = path.extname(diskPath) || '.jpg';
            const cleanSlug = String(item.label || `portada-${item.trigger_key || item.id}`)
                .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-+|-+$/g, '')
                .slice(0, 70) || 'portada';
            return res.download(diskPath, `${cleanSlug}${ext}`);
        } catch (error) {
            console.error('Error downloadHeroCover:', error);
            res.redirect('/admin/portadas?error=' + encodeURIComponent('No se pudo descargar la imagen de portada.'));
        }
    },

    // ============================================================
    // GESTIÓN DE TEFILOT (PETICIONES DE ORACIÓN)
    // ============================================================
    tefilotPage: async (req, res) => {
        try {
            const Tefila = require('../models/Tefila');
            const filter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
            const [items, stats] = await Promise.all([
                Tefila.getAllAdmin(filter),
                Tefila.getAdminStats()
            ]);

            res.render('admin/tefilot', {
                layout: 'admin/layout',
                activePage: 'tefilot',
                title: 'Tefilot · Lista de Oraciones',
                items,
                stats,
                currentFilter: filter,
                msg: req.query.msg || null,
                error: req.query.error || null
            });
        } catch (error) {
            console.error('Error tefilotPage:', error);
            res.redirect('/admin/dashboard?error=' + encodeURIComponent('No se pudo cargar la sección Tefilot.'));
        }
    },

    toggleTefilaApproval: async (req, res) => {
        const filter = req.body.filter || 'all';
        try {
            const Tefila = require('../models/Tefila');
            const item = await Tefila.getById(req.params.id);
            if (!item) return res.redirect(`/admin/tefilot?filter=${encodeURIComponent(filter)}&error=No+encontrada`);
            const nextVal = !Boolean(item.is_approved);
            await Tefila.setApproved(item.id, nextVal);
            res.redirect(`/admin/tefilot?filter=${encodeURIComponent(filter)}&msg=${nextVal ? 'approved' : 'paused'}`);
        } catch (error) {
            console.error('Error toggleTefilaApproval:', error);
            res.redirect(`/admin/tefilot?filter=${encodeURIComponent(filter)}&error=Error+actualizando+visibilidad`);
        }
    },

    toggleTefilaAnswered: async (req, res) => {
        const filter = req.body.filter || 'all';
        try {
            const Tefila = require('../models/Tefila');
            const item = await Tefila.getById(req.params.id);
            if (!item) return res.redirect(`/admin/tefilot?filter=${encodeURIComponent(filter)}&error=No+encontrada`);
            const nextVal = !Boolean(item.is_answered);
            await Tefila.setAnswered(item.id, nextVal);
            res.redirect(`/admin/tefilot?filter=${encodeURIComponent(filter)}&msg=${nextVal ? 'answered' : 'praying'}`);
        } catch (error) {
            console.error('Error toggleTefilaAnswered:', error);
            res.redirect(`/admin/tefilot?filter=${encodeURIComponent(filter)}&error=Error+actualizando+estado`);
        }
    },

    replyTefila: async (req, res) => {
        const filter = req.body.filter || 'all';
        try {
            const Tefila = require('../models/Tefila');
            const note = String(req.body.pastoral_note || '').replace(/<[^>]*>/g, '').trim();
            const author = req.session?.username || 'Equipo Pastoral';
            await Tefila.savePastoralNote(req.params.id, note, author);
            res.redirect(`/admin/tefilot?filter=${encodeURIComponent(filter)}&msg=replied`);
        } catch (error) {
            console.error('Error replyTefila:', error);
            res.redirect(`/admin/tefilot?filter=${encodeURIComponent(filter)}&error=Error+guardando+nota`);
        }
    },

    deleteTefila: async (req, res) => {
        const filter = req.body.filter || 'all';
        try {
            const Tefila = require('../models/Tefila');
            await Tefila.delete(req.params.id);
            res.redirect(`/admin/tefilot?filter=${encodeURIComponent(filter)}&msg=deleted`);
        } catch (error) {
            console.error('Error deleteTefila:', error);
            res.redirect(`/admin/tefilot?filter=${encodeURIComponent(filter)}&error=Error+eliminando+tefila`);
        }
    }
};

module.exports = adminController;
