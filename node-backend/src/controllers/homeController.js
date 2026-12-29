const Parasha = require('../models/Parasha');
const Portfolio = require('../models/Portfolio');
const Ensenanza = require('../models/Ensenanza');
const Haftara = require('../models/Haftara');
const BlogPost = require('../models/BlogPost');
const Noticia = require('../models/Noticia');
const Team = require('../models/Team');
const Testimonial = require('../models/Testimonial');
const Pricing = require('../models/Pricing');
const DynamicSection = require('../models/DynamicSection');
const EntityModel = require('../models/EntityModel');
const SiteSettings = require('../models/SiteSettings');

// Normaliza el nombre de un ciclo a sus años (ej: "Ciclo 2026 - 2027" -> "2026-2027")
const cycleKey = (name) => {
    if (!name || typeof name !== 'string') return '';
    const years = name.match(/\d{4}/g);
    return years ? years.join('-') : name.trim().toLowerCase();
};
const sameCycle = (a, b) => {
    const ka = cycleKey(a);
    return ka !== '' && ka === cycleKey(b);
};
const SemillasShort = require('../models/SemillasShort');
const db = require('../config/db');

const homeController = {
    index: async (req, res, next) => {
        try {
            let allDynamicSections = [], latestParashot = [], portfolio = [], latestEnsenanzas = [], latestHaftarot = [], latestBlogPosts = [], latestNoticias = [], noticiasShorts = [], team = [], testimonials = [], pricingRaw = [], siteSettings = {}, eventCategories = [], semillasShorts = [];
            const sectionsObj = {};

            try {
                // 1. Cargar Secciones Base desde tablas individuales
                const sectionNames = ['hero', 'noticias', 'calendario', 'about', 'parashot', 'eventos', 'ensenanzas', 'blog', 'equipo', 'footer'];
                for (const name of sectionNames) {
                    try {
                        const tableName = `home_section_${name}`;
                        const [rows] = await db.query(`SELECT * FROM ${tableName} LIMIT 1`);
                        if (rows && rows.length > 0) {
                            // Mapeo explícito para asegurar que la primera letra sea mayúscula (hero -> Hero)
                            const key = name.charAt(0).toUpperCase() + name.slice(1);
                            sectionsObj[key] = rows[0];
                            console.log(`✅ Cargada sección base: ${key} desde ${tableName}`);
                        } else {
                            console.warn(`⚠️ La tabla ${tableName} está vacía.`);
                        }
                    } catch (e) {
                        // Tabla no crítica si aún no está creada
                    }
                }

                // 1b. Aplicar Portada Programada del Hero (Moedim / Santas Convocaciones y Parashá Semanal - Sáb 18:00 hs ART)
                try {
                    const { resolveActiveHeroCover } = require('../utils/heroCoverScheduler');
                    const heroSchedule = await resolveActiveHeroCover();
                    if (heroSchedule && heroSchedule.matchedCover && heroSchedule.matchedCover.image_url) {
                        if (!sectionsObj.Hero) sectionsObj.Hero = {};
                        sectionsObj.Hero = {
                            ...sectionsObj.Hero,
                            image_url: heroSchedule.matchedCover.image_url,
                            bg_position: heroSchedule.matchedCover.bg_position || 'center center',
                            title: heroSchedule.matchedCover.title_override || sectionsObj.Hero.title,
                            subtitle: heroSchedule.matchedCover.subtitle_override || sectionsObj.Hero.subtitle
                        };
                    }
                } catch (schedErr) {
                    console.warn('⚠️ Aviso resolver portada programada Hero:', schedErr.message);
                }

                // 2. Cargar otros datos dinámicos
                allDynamicSections = await DynamicSection.getAll();
                latestParashot = await Parasha.getLatest(8);
                portfolio = await Portfolio.getLatest(4);
                try { latestEnsenanzas = await Ensenanza.getLatest(4); } catch(e) { latestEnsenanzas = []; }
                try { latestHaftarot = await Haftara.getLatest(4); } catch(e) { latestHaftarot = []; }
                try { latestBlogPosts = await BlogPost.getLatest(3); } catch(e) { latestBlogPosts = []; }
                try { latestNoticias = await Noticia.getLatest(4); } catch(e) { latestNoticias = []; }
                try { noticiasShorts = await Noticia.getPublishedShorts(8); } catch(e) { noticiasShorts = []; }
                try { semillasShorts = await SemillasShort.getPublished(); } catch(e) { semillasShorts = []; }
                eventCategories = await Portfolio.getCategories();
                team = await Team.getActive();
                testimonials = await Testimonial.getAll();
                pricingRaw = await Pricing.getAll();
                siteSettings = await SiteSettings.getMap();
            } catch (dbErr) {
                console.warn('⚠️ No se pudieron cargar datos de la DB:', dbErr.message || dbErr);
            }

            // 3. Procesar secciones dinámicas y cargar sus datos
            const dynamicInline = [];
            const baseSlugs = ['hero', 'noticias', 'about', 'calendario', 'parashot', 'eventos', 'ensenanzas', 'blog', 'equipo', 'footer'];

            for (const ds of allDynamicSections) {
                if (ds.is_active) {
                    const slug = ds.slug.toLowerCase().trim();
                    const key = slug.charAt(0).toUpperCase() + slug.slice(1);
                    
                    // Cargar items si tiene tabla
                    let items = [];
                    if (ds.data_table) {
                        try {
                            items = await EntityModel.getAll(ds.data_table);
                        } catch (e) {
                            console.warn(`⚠️ Error cargando items de ${ds.data_table}:`, e.message);
                        }
                    }
                    
                    const sectionData = { ...ds, items };

                    // Solo agregamos a sectionsObj si NO es una sección base 
                    // o si la sección base no pudo cargarse previamente.
                    if (!baseSlugs.includes(slug) || !sectionsObj[key]) {
                        sectionsObj[key] = sectionData;
                    }

                    if (ds.section_type === 'inline') {
                        if (!baseSlugs.includes(slug)) {
                            dynamicInline.push(sectionData);
                        }
                    }
                }
            }

            // Transform pricing data
            const pricing = pricingRaw.map(p => ({
                ...p,
                features: p.features ? p.features.split(',').map(f => f.trim()) : [],
                na_features: p.na_features ? p.na_features.split(',').map(f => f.trim()) : []
            }));

            res.render('index', {
                sections: sectionsObj,
                services: latestParashot,
                portfolio: portfolio,
                ensenanzas: latestEnsenanzas,
                haftarot: latestHaftarot,
                blogPosts: latestBlogPosts,
                noticias: latestNoticias,
                noticiasShorts: noticiasShorts,
                semillasShorts: semillasShorts,
                eventCategories: eventCategories,
                team: team,
                testimonials: testimonials,
                pricing: pricing,
                dynamicInline: dynamicInline,
                siteSettings: siteSettings,
                title: 'Hablemos de YHWH',
                page: 'home',
                layout: false
            });
        } catch (error) {
            next(error);
        }
    },

    blog: async (req, res, next) => {
        try {
            const { category, q } = req.query;
            const posts = await BlogPost.getPublished({ category, search: q, limit: 12 });
            const categories = await BlogPost.getCategories();
            const totalCount = await BlogPost.countPublished({ category, search: q });
            const recentPosts = await BlogPost.getLatest(4);
            
            res.render('blog', {
                title: 'Blog & Reflexiones de Fe - Hablemos de YHWH',
                page: 'blog',
                posts,
                categories,
                totalCount,
                recentPosts,
                activeCategory: category || 'all',
                searchQuery: q || '',
                layout: false
            });
        } catch (error) {
            next(error);
        }
    },

    blogDetail: async (req, res, next) => {
        try {
            const post = await BlogPost.getById(req.params.id);
            if (!post) return next();
            
            try { 
                await BlogPost.incrementViews(post.id); 
                post.views = (post.views || 0) + 1;
            } catch(e) {}
            
            const relatedPosts = await BlogPost.getRelated(post.id, post.category, 3);
            const categories = await BlogPost.getCategories();

            res.render('blog_detail', {
                title: post.title + ' - Blog Hablemos de YHWH',
                page: 'blog',
                post,
                relatedPosts,
                categories,
                layout: false
            });
        } catch (error) {
            next(error);
        }
    },

    calendar: (req, res) => {
        res.render('calendar', { title: 'Calendario - Hablemos de YHWH', page: 'calendar', layout: false });
    },

    archivoHistorico: async (req, res) => {
        return res.redirect('/parashot');
    },

    parashot: async (req, res, next) => {
        try {
            const TorahCycle = require('../models/TorahCycle');
            const cycleId = req.query.cycle ? parseInt(req.query.cycle) : null;
            const cycles = await TorahCycle.getAllCycles();
            const currentCycle = await TorahCycle.getCurrentCycle();
            
            let allParashot = [];
            let selectedCycle = null;

            if (cycleId && (!currentCycle || cycleId !== currentCycle.id)) {
                selectedCycle = await TorahCycle.getCycleById(cycleId);
                if (selectedCycle) {
                    allParashot = await TorahCycle.getHistoricalParashot(cycleId);
                    // Si el ciclo anterior aún no fue archivado, mostrar las parashot activas marcadas con ese ciclo
                    if (!allParashot || allParashot.length === 0) {
                        const active = await Parasha.getAllAsc();
                        allParashot = active.filter(p => sameCycle(p.cycle_name, selectedCycle.name));
                    }
                }
            }

            if (!selectedCycle) {
                // Ciclo actual: solo lo cargado en el ciclo activo, nada de ciclos anteriores
                const active = await Parasha.getAllAsc();
                allParashot = currentCycle
                    ? active.filter(p => sameCycle(p.cycle_name, currentCycle.name))
                    : active;
            }

            let infantilesMap = {};
            try {
                const ParashaInfantil = require('../models/ParashaInfantil');
                const allInfantiles = await ParashaInfantil.getPublished();
                allInfantiles.forEach(pi => {
                    if (pi.parasha_id) infantilesMap[pi.parasha_id] = pi;
                    if (pi.parasha_number) infantilesMap['num_' + pi.parasha_number] = pi;
                });
            } catch(e) {}

            res.render('parashot', { 
                title: selectedCycle ? `Parashot - ${selectedCycle.name} - Hablemos de YHWH` : 'Parashot - Hablemos de YHWH', 
                page: 'parashot', 
                parashot: allParashot,
                infantilesMap,
                cycles,
                currentCycle,
                selectedCycle,
                layout: false 
            });
        } catch (error) {
            next(error);
        }
    },

    debug: async (req, res, next) => {
        try {
            const allParashot = await Parasha.getAll();
            const latest = await Parasha.getLatest(6);
            res.render('debug', { 
                parashot: allParashot,
                services: latest,
                layout: false 
            });
        } catch (error) {
            next(error);
        }
    },

    parashaDetail: async (req, res, next) => {
        try {
            const Aliyah = require('../models/Aliyah');
            const Haftara = require('../models/Haftara');
            const TorahCycle = require('../models/TorahCycle');
            const cycleId = req.query.cycle ? parseInt(req.query.cycle) : null;
            
            let parasha = null;
            let aliyot = [];
            let haftara = null;
            let selectedCycle = null;

            if (cycleId) {
                selectedCycle = await TorahCycle.getCycleById(cycleId);
                parasha = await TorahCycle.getHistoricalParashaById(req.params.id);
                if (parasha) {
                    aliyot = await TorahCycle.getHistoricalAliyot(cycleId, parasha.id);
                    const histHaftarot = await TorahCycle.getHistoricalHaftarot(cycleId);
                    haftara = histHaftarot.find(h => h.historical_parasha_id == parasha.id || (h.parasha_reference && h.parasha_reference.includes(parasha.title))) || null;
                }
            } else {
                parasha = await Parasha.getById(req.params.id);
                if (!parasha) {
                    // Fallback a parasha histórica si el ID corresponde a una archivada
                    parasha = await TorahCycle.getHistoricalParashaById(req.params.id);
                    if (parasha) {
                        selectedCycle = await TorahCycle.getCycleById(parasha.cycle_id);
                        aliyot = await TorahCycle.getHistoricalAliyot(parasha.cycle_id, parasha.id);
                    }
                } else {
                    await Parasha.incrementViews(parasha.id);
                    parasha.views = (parasha.views || 0) + 1;
                    aliyot = await Aliyah.getByParashaId(parasha.id);
                    
                    try {
                        haftara = await Haftara.getByParashaId(parasha.id);
                        if (!haftara) {
                            haftara = await Haftara.getByParashaTitle(parasha.title);
                        }
                    } catch(e) {
                        console.warn('Aviso cargando haftará vinculada:', e.message);
                    }
                }
            }

            if (!parasha) return next();

            let parashaInfantil = null;
            try {
                const ParashaInfantil = require('../models/ParashaInfantil');
                parashaInfantil = await ParashaInfantil.getByParashaId(parasha.id);
                if (!parashaInfantil && parasha.parasha_number) {
                    parashaInfantil = await ParashaInfantil.getByParashaNumber(parasha.parasha_number);
                }
            } catch(e) {
                console.warn('Aviso cargando parasha infantil vinculada:', e.message);
            }

            const activeDefaultReader = await TorahCycle.resolveDefaultReader(selectedCycle || null);

            res.render('parasha_detail', { 
                title: parasha.title + ' - Hablemos de YHWH', 
                page: 'parashot', 
                parasha, 
                aliyot,
                haftara,
                parashaInfantil,
                selectedCycle,
                activeDefaultReader,
                requestedAliyah: req.query.aliyah || null,
                layout: false 
            });
        } catch (error) {
            next(error);
        }
    },

    aliyotPage: async (req, res, next) => {
        try {
            const Aliyah = require('../models/Aliyah');
            const TorahCycle = require('../models/TorahCycle');
            const Team = require('../models/Team');
            const cycleId = req.query.cycle ? parseInt(req.query.cycle) : null;
            const cycles = await TorahCycle.getAllCycles();
            const currentCycle = await TorahCycle.getCurrentCycle();
            const team = await Team.getAll();

            let selectedCycle = null;
            let parashot = [];
            let selectedParasha = null;
            let aliyot = [];

            if (cycleId) {
                selectedCycle = await TorahCycle.getCycleById(cycleId);
                if (selectedCycle) {
                    parashot = await TorahCycle.getHistoricalParashot(cycleId);
                    const selectedParashaId = req.query.parasha || (parashot.length > 0 ? parashot[0].id : null);
                    if (selectedParashaId) {
                        selectedParasha = parashot.find(p => p.id == selectedParashaId) || parashot[0];
                        aliyot = await TorahCycle.getHistoricalAliyot(cycleId, selectedParasha ? selectedParasha.id : null);
                    }
                }
            }

            if (!selectedCycle) {
                parashot = await Parasha.getAllAsc();
                let selectedParashaId = req.query.parasha;
                if (!selectedParashaId) {
                    try {
                        const [latestWithAudio] = await db.query(`
                            SELECT a.parasha_id 
                            FROM aliyot a
                            LEFT JOIN parashot p ON a.parasha_id = p.id
                            WHERE a.audio_url IS NOT NULL AND a.audio_url != '' AND a.audio_url != '[]' 
                            ORDER BY 
                                (COALESCE(p.cycle_name, '') LIKE '%2026 - 2027%' OR COALESCE(p.cycle_name, '') LIKE '%2026%') DESC,
                                COALESCE(p.parasha_number, 0) DESC,
                                a.aliyah_number DESC,
                                a.id DESC 
                            LIMIT 1
                        `);
                        if (latestWithAudio && latestWithAudio.length > 0 && latestWithAudio[0].parasha_id) {
                            selectedParashaId = latestWithAudio[0].parasha_id;
                        }
                    } catch (e) {
                        console.warn('Aviso buscando parashá de aliyá reciente:', e.message);
                    }
                    if (!selectedParashaId && parashot.length > 0) {
                        selectedParashaId = parashot[0].id;
                    }
                }
                if (selectedParashaId) {
                    selectedParasha = await Parasha.getById(selectedParashaId);
                    aliyot = await Aliyah.getByParashaId(selectedParashaId);

                    if (selectedParasha && aliyot && aliyot.length > 0) {
                        const hasActiveCycleAudio = aliyot.some(a => a.audios && a.audios.some(aud => aud.cycle_name && (aud.cycle_name.includes('2026 - 2027') || !aud.cycle_name.includes('2025 - 2026'))));
                        if (hasActiveCycleAudio && (!selectedParasha.cycle_name || selectedParasha.cycle_name.includes('2025 - 2026'))) {
                            selectedParasha.cycle_name = (currentCycle && currentCycle.name) ? currentCycle.name : 'Ciclo 2026 - 2027';
                        }
                    }
                }
            }

            const activeDefaultReader = await TorahCycle.resolveDefaultReader(selectedCycle || currentCycle, team);

            res.render('aliyot', {
                title: selectedCycle ? `Aliyot - ${selectedCycle.name} - Hablemos de YHWH` : 'Aliyot - Lecturas Diarias de la Torá - Hablemos de YHWH',
                page: 'aliyot',
                parashot,
                selectedParasha,
                aliyot,
                cycles,
                currentCycle,
                selectedCycle,
                team,
                activeDefaultReader,
                requestedAliyah: req.query.aliyah || null,
                layout: false
            });
        } catch (error) {
            next(error);
        }
    },

    dynamicPage: async (req, res, next) => {
        try {
            const section = await DynamicSection.getBySlug(req.params.slug);
            if (!section) return next();

            let tableData = null;
            let tableColumns = null;
            if (section.data_table) {
                if (req.query.view_id) {
                    await EntityModel.incrementViews(section.data_table, req.query.view_id);
                }
                tableData = await EntityModel.getAll(section.data_table);
                tableColumns = await EntityModel.getColumns(section.data_table);
            }

            res.render('dynamic_page', {
                title: section.title + ' - Hablemos de YHWH',
                page: 'dynamic',
                section,
                tableData,
                tableColumns,
                layout: false
            });
        } catch (error) {
            next(error);
        }
    },

    eventDetail: async (req, res, next) => {
        try {
            const event = await Portfolio.getById(req.params.id);
            if (!event) return next();
            await Portfolio.incrementViews(event.id);
            event.views = (event.views || 0) + 1;
            res.render('evento_detail', { 
                title: event.title + ' - Hablemos de YHWH', 
                page: 'portfolio', 
                evento: event,
                layout: false 
            });
        } catch (error) {
            next(error);
        }
    },

    semillasDetail: async (req, res, next) => {
        try {
            const SemillasTorah = require('../models/SemillasTorah');
            const item = await SemillasTorah.getById(req.params.id);
            if (!item) return res.redirect('/semillas-de-torah');
            
            const relatedItems = await SemillasTorah.getLatest(4);
            const siteSettings = await SiteSettings.getMap();
            await SemillasTorah.incrementViews(item.id);
            
            res.render('semillas_detail', {
                title: item.title + ' - Semillas de Torah',
                page: 'semillas-torah',
                item,
                relatedItems: relatedItems.filter(r => r.id != item.id),
                siteSettings,
                layout: false
            });
        } catch (error) {
            next(error);
        }
    },

    eventosPage: async (req, res, next) => {
        try {
            const eventos = await Portfolio.getAll();
            res.render('eventos', {
                title: 'Eventos - Hablemos de YHWH',
                page: 'eventos',
                eventos,
                layout: false
            });
        } catch (error) {
            next(error);
        }
    },

    ensenanzasPage: async (req, res, next) => {
        try {
            const ensenanzas = await Ensenanza.getPublished();
            res.render('ensenanzas', {
                title: 'Enseñanzas - Hablemos de YHWH',
                page: 'ensenanzas',
                ensenanzas,
                layout: false
            });
        } catch (error) {
            next(error);
        }
    },

    ensenanzaDetail: async (req, res, next) => {
        try {
            const ensenanza = await Ensenanza.getById(req.params.id);
            if (!ensenanza) return next();
            await Ensenanza.incrementViews(ensenanza.id);
            ensenanza.views = (ensenanza.views || 0) + 1;
            res.render('ensenanza_detail', {
                title: ensenanza.title + ' - Hablemos de YHWH',
                page: 'ensenanzas',
                ensenanza,
                layout: false
            });
        } catch (error) {
            next(error);
        }
    },

    haftaraPage: async (req, res, next) => {
        try {
            const TorahCycle = require('../models/TorahCycle');
            const cycleId = req.query.cycle ? parseInt(req.query.cycle) : null;
            const cycles = await TorahCycle.getAllCycles();
            const currentCycle = await TorahCycle.getCurrentCycle();
            let selectedCycle = null;
            let haftarot = [];

            if (cycleId && (!currentCycle || cycleId !== currentCycle.id)) {
                selectedCycle = await TorahCycle.getCycleById(cycleId);
                if (selectedCycle) {
                    haftarot = await TorahCycle.getHistoricalHaftarot(cycleId);
                    // Si el ciclo anterior aún no fue archivado, mostrar las haftarot activas marcadas con ese ciclo
                    if (!haftarot || haftarot.length === 0) {
                        const active = await Haftara.getPublished();
                        haftarot = active.filter(h => sameCycle(h.cycle_name, selectedCycle.name));
                    }
                }
            }

            if (!selectedCycle) {
                // Ciclo actual: solo lo cargado en el ciclo activo, nada de ciclos anteriores
                const active = await Haftara.getPublished();
                haftarot = currentCycle
                    ? active.filter(h => sameCycle(h.cycle_name, currentCycle.name))
                    : active;
            }

            res.render('haftara', {
                title: selectedCycle ? `Haftará - ${selectedCycle.name} - Hablemos de YHWH` : 'Haftará - Lecturas Proféticas de la Torá - Hablemos de YHWH',
                page: 'haftara',
                haftarot,
                cycles,
                currentCycle,
                selectedCycle,
                layout: false
            });
        } catch (error) {
            next(error);
        }
    },

    haftaraDetail: async (req, res, next) => {
        try {
            const Parasha = require('../models/Parasha');
            const TorahCycle = require('../models/TorahCycle');
            const cycleId = req.query.cycle ? parseInt(req.query.cycle) : null;
            let haftara = null;
            let parasha = null;
            let selectedCycle = null;

            if (cycleId) {
                selectedCycle = await TorahCycle.getCycleById(cycleId);
                haftara = await TorahCycle.getHistoricalHaftaraById(req.params.id);
                if (haftara && haftara.historical_parasha_id) {
                    parasha = await TorahCycle.getHistoricalParashaById(haftara.historical_parasha_id);
                }
            } else {
                haftara = await Haftara.getById(req.params.id);
                if (!haftara) {
                    haftara = await TorahCycle.getHistoricalHaftaraById(req.params.id);
                    if (haftara) {
                        selectedCycle = await TorahCycle.getCycleById(haftara.cycle_id);
                        if (haftara.historical_parasha_id) {
                            parasha = await TorahCycle.getHistoricalParashaById(haftara.historical_parasha_id);
                        }
                    }
                } else {
                    await Haftara.incrementViews(haftara.id);
                    haftara.views = (haftara.views || 0) + 1;

                    // Buscar Parashá vinculada
                    try {
                        if (haftara.parasha_id) {
                            parasha = await Parasha.getById(haftara.parasha_id);
                        }
                        if (!parasha) {
                            parasha = await Parasha.getByTitleOrMatch(haftara.title, haftara.subtitle, haftara.parasha_reference);
                        }
                    } catch(e) {
                        console.warn('Aviso cargando parashá vinculada:', e.message);
                    }
                }
            }

            if (!haftara) return next();

            res.render('haftara_detail', {
                title: haftara.title + ' - Haftará - Hablemos de YHWH',
                page: 'haftara',
                haftara,
                parasha,
                selectedCycle,
                layout: false
            });
        } catch (error) {
            next(error);
        }
    },

    semillasTorah: async (req, res, next) => {
        try {
            const SemillasTorah = require('../models/SemillasTorah');
            const SemillasShort = require('../models/SemillasShort');
            const SemillasArticulo = require('../models/SemillasArticulo');
            const ParashaInfantil = require('../models/ParashaInfantil');
            const SemillasManualidad = require('../models/SemillasManualidad');
            const MusicTrack = require('../models/MusicTrack');
            const ReunionShabatNinos = require('../models/ReunionShabatNinos');
            const Videoclip = require('../models/Videoclip');
            
            let items = [];
            let shorts = [];
            let articulos = [];
            let parashotInfantiles = [];
            let manualidades = [];
            let dibujosSemanales = [];
            let manualidadesFiestas = [];
            let sugerenciasEncargadas = [];
            let cancionesInfantiles = [];
            let reunionesShabat = [];
            let videoclipsInfantiles = [];

            try { items = await SemillasTorah.getPublished(); } catch(e) { items = []; }
            try { shorts = await SemillasShort.getPublished(); } catch(e) { shorts = []; }
            try { articulos = await SemillasArticulo.getPublished(); } catch(e) { articulos = []; }
            try { parashotInfantiles = await ParashaInfantil.getPublished(); } catch(e) { parashotInfantiles = []; }
            try { manualidades = await SemillasManualidad.getApproved(); } catch(e) { manualidades = []; }
            try { dibujosSemanales = await SemillasManualidad.getWeeklyDrawings(); } catch(e) { dibujosSemanales = []; }
            try { manualidadesFiestas = await SemillasManualidad.getFeastCrafts(); } catch(e) { manualidadesFiestas = []; }
            try { sugerenciasEncargadas = await SemillasManualidad.getSuggestions(); } catch(e) { sugerenciasEncargadas = []; }
            try { cancionesInfantiles = await MusicTrack.getBySection('semillas'); } catch(e) { cancionesInfantiles = []; }
            try { reunionesShabat = await ReunionShabatNinos.getPublished(); } catch(e) { reunionesShabat = []; }
            try { videoclipsInfantiles = await Videoclip.getBySection('semillas'); } catch(e) { videoclipsInfantiles = []; }

            res.render('semillas_torah', {
                title: 'Semillas de Torah - Ministerio Infantil - Hablemos de YHWH',
                page: 'semillas',
                items,
                shorts,
                articulos,
                parashotInfantiles,
                manualidades,
                dibujosSemanales,
                manualidadesFiestas,
                sugerenciasEncargadas,
                cancionesInfantiles,
                reunionesShabat,
                videoclipsInfantiles,
                msg: req.query.msg || null,
                error: req.query.error || null,
                layout: false
            });
        } catch (error) {
            next(error);
        }
    },

    downloadParashaInfantil: async (req, res, next) => {
        try {
            const ParashaInfantil = require('../models/ParashaInfantil');
            const item = await ParashaInfantil.getById(req.params.id);
            if (!item || !item.pdf_file) return res.status(404).send('PDF de Parashá no encontrado');
            await ParashaInfantil.incrementDownloads(item.id);
            res.redirect(item.pdf_file);
        } catch (error) {
            next(error);
        }
    },

    downloadManualidad: async (req, res, next) => {
        try {
            const fs = require('fs');
            const path = require('path');
            const SemillasManualidad = require('../models/SemillasManualidad');
            const item = await SemillasManualidad.getById(req.params.id);
            if (!item || (!item.pdf_file && !item.image_url)) {
                return res.status(404).send('Material descargable no encontrado');
            }

            const resolveLocalAsset = (urlPath) => {
                if (!urlPath || typeof urlPath !== 'string') return null;
                if (/^https?:\/\//i.test(urlPath.trim())) return { externalUrl: urlPath.trim() };
                const cleanRel = urlPath.trim().replace(/^\/+/, '').replace(/\.\./g, '');
                const candidates = [
                    path.join(__dirname, '../../../public', cleanRel),
                    path.join(__dirname, '../../public', cleanRel)
                ];
                for (const candidate of candidates) {
                    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
                        return { diskPath: candidate };
                    }
                }
                return null;
            };

            let resolved = resolveLocalAsset(item.pdf_file);
            if (!resolved && item.image_url) {
                // Intentar primero la versión en blanco para colorear si existe en /assets/img/semillas/colorear/
                const imgBase = path.basename(item.image_url, path.extname(item.image_url)).replace(/_colorear$/, '');
                resolved = resolveLocalAsset(`/assets/img/semillas/colorear/${imgBase}_bn.svg`) || resolveLocalAsset(item.image_url);
            }

            if (!resolved) {
                return res.status(404).send('Archivo descargable no encontrado en el servidor');
            }

            await SemillasManualidad.incrementDownloads(item.id);

            if (resolved.externalUrl) {
                return res.redirect(resolved.externalUrl);
            }

            const ext = path.extname(resolved.diskPath) || '.svg';
            const slugTitle = String(item.title || 'lamina-para-colorear')
                .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-+|-+$/g, '')
                .slice(0, 60) || 'lamina-para-colorear';
            const downloadFilename = `${slugTitle}-para-colorear${ext}`;

            return res.download(resolved.diskPath, downloadFilename);
        } catch (error) {
            next(error);
        }
    },

    submitSugerenciaManualidad: async (req, res, next) => {
        try {
            const SemillasManualidad = require('../models/SemillasManualidad');
            let {
                title,
                category,
                parasha_name,
                moed_name,
                description,
                age_range,
                materials,
                instructions,
                author_name,
                author_role,
                author_phone
            } = req.body;

            let image_url = null;
            let pdf_file = null;

            if (req.files && req.files.length > 0) {
                const filesList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
                for (const f of filesList) {
                    if (f.mimetype === 'application/pdf' || f.originalname.toLowerCase().endsWith('.pdf') || f.fieldname === 'pdf_file') {
                        pdf_file = '/uploads/pdf/' + f.filename;
                    } else if (f.mimetype.startsWith('image/') || f.fieldname === 'image_file' || f.fieldname === 'image_url') {
                        image_url = '/uploads/semillas/' + f.filename;
                    }
                }
            }

            if (!title) {
                return res.redirect('/semillas-de-torah#manualidades?error=' + encodeURIComponent('El título de la actividad o manualidad es requerido.'));
            }

            await SemillasManualidad.create({
                title: title.trim(),
                category: category || 'Sugerencia de Encargadas',
                parasha_name: parasha_name || null,
                moed_name: moed_name || null,
                description: description || null,
                age_range: age_range || 'Todas las edades',
                materials: materials || null,
                instructions: instructions || null,
                image_url,
                pdf_file,
                author_name: author_name || 'Encargada / Maestra',
                author_role: author_role || 'Maestra de Niños',
                author_phone: author_phone || null,
                is_approved: true, // Visible para enriquecer a todas las maestras
                is_featured: false
            });

            res.redirect('/semillas-de-torah#manualidades?msg=' + encodeURIComponent('¡Muchas gracias! Tu sugerencia de manualidad ha sido recibida con éxito y bendecirá a los pequeños.'));
        } catch (error) {
            console.error('Error submitSugerenciaManualidad:', error);
            res.redirect('/semillas-de-torah#manualidades?error=' + encodeURIComponent('Ocurrió un error al enviar tu sugerencia: ' + error.message));
        }
    },

    semillasDetail: async (req, res, next) => {
        try {
            const SemillasTorah = require('../models/SemillasTorah');
            const item = await SemillasTorah.getById(req.params.id);
            if (!item) return next();
            await SemillasTorah.incrementViews(item.id);
            item.views = (item.views || 0) + 1;

            let otherItems = [];
            try {
                const all = await SemillasTorah.getPublished();
                otherItems = all.filter(x => x.id !== item.id).slice(0, 3);
            } catch(e) {}

            res.render('semillas_detail', {
                title: item.title + ' - Semillas de Torah - Hablemos de YHWH',
                page: 'semillas',
                item,
                otherItems,
                layout: false
            });
        } catch (error) {
            next(error);
        }
    },

    semillasArticuloDetail: async (req, res, next) => {
        try {
            const SemillasArticulo = require('../models/SemillasArticulo');
            const item = await SemillasArticulo.getById(req.params.id);
            if (!item) return next();
            await SemillasArticulo.incrementViews(item.id);
            item.views_count = (item.views_count || 0) + 1;

            let otherArticulos = [];
            try {
                const all = await SemillasArticulo.getPublished();
                otherArticulos = all.filter(x => x.id !== item.id).slice(0, 4);
            } catch(e) {}

            res.render('semillas_articulo_detail', {
                title: item.title + ' - Resumen de Parashá Infantil - Hablemos de YHWH',
                page: 'semillas',
                item,
                otherArticulos,
                layout: false
            });
        } catch (error) {
            next(error);
        }
    },

    noticias: async (req, res, next) => {
        try {
            const { category, q } = req.query;
            const newsList = await Noticia.getPublished({ category, search: q, limit: 12 });
            const categories = await Noticia.getCategories();
            const totalCount = await Noticia.countPublished({ category, search: q });
            const recentNews = await Noticia.getLatest(4);
            const shorts = await Noticia.getPublishedShorts(12);
            
            res.render('noticias', {
                title: 'Noticias & Acontecimientos Mundiales - Hablemos de YHWH',
                page: 'noticias',
                newsList,
                categories,
                totalCount,
                recentNews,
                shorts,
                activeCategory: category || 'all',
                searchQuery: q || '',
                layout: false
            });
        } catch (error) {
            next(error);
        }
    },

    noticiaDetail: async (req, res, next) => {
        try {
            const item = await Noticia.getById(req.params.id);
            if (!item) return next();
            
            try { 
                await Noticia.incrementViews(item.id); 
                item.views = (item.views || 0) + 1;
            } catch(e) {}
            
            const relatedNews = await Noticia.getRelated(item.id, item.category, 3);
            const categories = await Noticia.getCategories();
            const shorts = await Noticia.getPublishedShorts(6);

            res.render('noticia_detail', {
                title: item.title + ' - Noticias Hablemos de YHWH',
                page: 'noticias',
                item,
                relatedNews,
                categories,
                shorts,
                layout: false
            });
        } catch (error) {
            next(error);
        }
    },

    musicaPage: async (req, res, next) => {
        try {
            const MusicTrack = require('../models/MusicTrack');
            const tracks = await MusicTrack.getActive();
            const rawId = req.params.id || req.query.track || req.query.id;
            const requestedId = rawId ? parseInt(rawId, 10) : null;
            const selectedTrack = (requestedId && Array.isArray(tracks))
                ? tracks.find(t => Number(t.id) === requestedId) || null
                : null;

            res.render('musica', {
                title: selectedTrack
                    ? `${selectedTrack.title} · Música - Hablemos de YHWH`
                    : 'Música y Alabanzas - Hablemos de YHWH',
                page: 'musica',
                tracks,
                item: selectedTrack,
                initialTrackId: selectedTrack ? selectedTrack.id : null,
                layout: false
            });
        } catch (error) {
            console.error('Error en musicaPage:', error);
            next(error);
        }
    },

    downloadMusicTrack: async (req, res, next) => {
        try {
            const fs = require('fs');
            const path = require('path');
            const MusicTrack = require('../models/MusicTrack');
            const item = await MusicTrack.getById(req.params.id);
            if (!item || !item.audio_url) {
                return res.status(404).send('Canción no encontrada');
            }

            try {
                await MusicTrack.incrementDownload(item.id);
            } catch (e) {}

            const urlPath = String(item.audio_url).trim();
            if (/^https?:\/\//i.test(urlPath)) {
                return res.redirect(urlPath);
            }

            const cleanRel = urlPath.replace(/^\/+/, '').replace(/\.\./g, '');
            const candidates = [
                path.join(__dirname, '../../../public', cleanRel),
                path.join(__dirname, '../../public', cleanRel)
            ];

            let diskPath = null;
            for (const candidate of candidates) {
                if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
                    diskPath = candidate;
                    break;
                }
            }

            if (!diskPath) {
                return res.redirect(urlPath);
            }

            const ext = path.extname(diskPath) || '.mp3';
            const slugTitle = String(item.title || 'alabanza-yhwh')
                .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-+|-+$/g, '')
                .slice(0, 60) || 'alabanza-yhwh';
            const downloadFilename = `${slugTitle}-hablemos-de-yhwh${ext}`;

            return res.download(diskPath, downloadFilename);
        } catch (error) {
            console.error('Error en downloadMusicTrack:', error);
            next(error);
        }
    },

    tefilotPage: async (req, res, next) => {
        try {
            const Tefila = require('../models/Tefila');
            const selectedCategory = typeof req.query.category === 'string' ? req.query.category.trim() : '';
            const selectedStatus = typeof req.query.status === 'string' ? req.query.status.trim() : '';
            const forwarded = req.headers['x-forwarded-for'];
            const ip = forwarded ? forwarded.split(',')[0].trim() : (req.socket?.remoteAddress || req.ip || '');

            const [tefilot, stats] = await Promise.all([
                Tefila.getPublicList({ category: selectedCategory, status: selectedStatus, ip, limit: 100 }),
                Tefila.getPublicStats()
            ]);

            res.render('tefilot', {
                title: 'Tefilot · Lista de Oraciones - Hablemos de YHWH',
                page: 'tefilot',
                tefilot,
                stats,
                categories: Tefila.CATEGORIES,
                selectedCategory,
                selectedStatus,
                layout: false
            });
        } catch (error) {
            console.error('Error en tefilotPage:', error);
            next(error);
        }
    },

    videoclipsPage: async (req, res, next) => {
        try {
            const Videoclip = require('../models/Videoclip');
            const clips = await Videoclip.getPublished();
            const rawClipId = req.query.clip ? parseInt(req.query.clip, 10) : null;
            const foundClip = (rawClipId && Array.isArray(clips))
                ? clips.find(c => Number(c.id) === rawClipId) || null
                : null;
            let selectedClip = foundClip;
            if (selectedClip && !selectedClip.cover_image && selectedClip.youtube_url) {
                const ytId = Videoclip.extractYoutubeId(selectedClip.youtube_url);
                if (ytId) selectedClip = { ...selectedClip, thumbnail_url: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` };
            }

            res.render('videoclips', {
                title: selectedClip
                    ? `${selectedClip.title} · Videoclips - Hablemos de YHWH`
                    : 'Videoclips - Hablemos de YHWH',
                page: 'videoclips',
                clips,
                item: selectedClip,
                initialClipId: selectedClip ? selectedClip.id : null,
                layout: false
            });
        } catch (error) {
            console.error('Error en videoclipsPage:', error);
            next(error);
        }
    },

    videoclipDetail: async (req, res, next) => {
        try {
            const Videoclip = require('../models/Videoclip');
            const item = await Videoclip.getById(req.params.id);
            if (!item || !item.is_published) {
                return res.redirect('/videoclips');
            }
            try { await Videoclip.incrementViews(item.id); } catch (e) {}
            item.views_count = (Number(item.views_count) || 0) + 1;
            if (!item.cover_image && item.youtube_url) {
                const ytId = Videoclip.extractYoutubeId(item.youtube_url);
                if (ytId) item.thumbnail_url = `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
            }

            const allClips = await Videoclip.getPublished().catch(() => []);
            const relatedClips = allClips.filter(c => Number(c.id) !== Number(item.id)).slice(0, 6);

            res.render('videoclip_detail', {
                title: `${item.title} · Videoclip - Hablemos de YHWH`,
                page: 'videoclips',
                item,
                relatedClips,
                layout: false
            });
        } catch (error) {
            console.error('Error en videoclipDetail:', error);
            next(error);
        }
    }
};

module.exports = homeController;
