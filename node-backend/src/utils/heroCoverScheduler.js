/**
 * Programador automático de Portadas del Home (Hero) basado en:
 * - Porciones Semanales (Parashot): cambian automáticamente al finalizar el Shabat
 *   (Sábado a las 18:00 hs hora Argentina, configurable).
 * - Moedim / Santas Convocaciones: toman prioridad sobre la Parashá durante la fiesta.
 *   El día bíblico comienza al atardecer (18:00 hs ART) del día gregoriano ANTERIOR:
 *     · Pésaj (14 de Abib): desde el 13 a las 18:00 hs hasta el 14 a las 18:00 hs.
 *     · Jag Hamatzot (15 al 21): desde el 14 a las 18:00 hs hasta el 21 a las 18:00 hs (7 días).
 *     · Sukkot (15 al 21 del Mes 7): desde el 14 a las 18:00 hs hasta el 21 a las 18:00 hs (7 días).
 *     · Sheminí Atzéret (día 22, octavo día): desde el 21 a las 18:00 hs hasta el 22 a las 18:00 hs.
 *     · Rosh Jódesh: desde las 18:00 hs del día de la conjunción hasta las 18:00 hs del día siguiente.
 * - Fechas especiales personalizadas (opcionales, máxima prioridad).
 *
 * Usa directamente el Calendario Lunisolar oficial del proyecto (Calendar/js/data/year*.js y parashotEngine.js).
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const HeroCoverSchedule = require('../models/HeroCoverSchedule');
const SiteSettings = require('../models/SiteSettings');

const ART_OFFSET_MS = -3 * 60 * 60 * 1000; // Argentina UTC-3 fijo (sin horario de verano)
const DAY_MS = 24 * 60 * 60 * 1000;

// Orden de prioridad cuando coinciden dos celebraciones el mismo día
const MOED_PRIORITY = [
    'bikurim',
    'pesaj',
    'yomKippur',
    'sheminiAtzeret',
    'yomTeruah',
    'roshHashana',
    'shavuot',
    'sukkot',
    'hamatzo',
    'roshJodesh'
];

const MOED_CATALOG = [
    { key: 'roshHashana', name: 'Rosh Hashaná Bíblico (1 de Abib)', icon: 'bi-sunrise-fill', color: '#f59e0b', desc: 'Inicio del año bíblico (Mes 1 - Abib, día 1).' },
    { key: 'pesaj', name: 'Pésaj (Pascua de YHWH)', icon: 'bi-fire', color: '#ef4444', desc: '14 de Abib — Desde el día 13 a las 18:00 hs hasta el día 14 a las 18:00 hs.' },
    { key: 'hamatzo', name: 'Jag Hamatzot (Panes sin Levadura)', icon: 'bi-stars', color: '#eab308', desc: 'Del 15 al 21 de Abib (7 días) — Comienza el día 14 a las 18:00 hs.' },
    { key: 'bikurim', name: 'Yom HaBikurim (Primicias)', icon: 'bi-flower1', color: '#22c55e', desc: 'Domingo siguiente al Shabat dentro de Panes sin Levadura.' },
    { key: 'shavuot', name: 'Shavuot (Fiesta de las Semanas)', icon: 'bi-book-half', color: '#3b82f6', desc: 'Día 50 después de Bikurim — Entrega de la Torá y Rúaj HaKódesh.' },
    { key: 'yomTeruah', name: 'Yom Teruáh (Día de Trompetas / Shofar)', icon: 'bi-megaphone-fill', color: '#f97316', desc: '1 del Mes 7 — Aclamación y toque de Shofar.' },
    { key: 'yomKippur', name: 'Yom Kipur (Día de la Expiación)', icon: 'bi-shield-check', color: '#a855f7', desc: '10 del Mes 7 — Shabat Shabatón y purificación.' },
    { key: 'sukkot', name: 'Sukkot (Fiesta de los Tabernáculos)', icon: 'bi-house-heart-fill', color: '#10b981', desc: 'Del 15 al 21 del Mes 7 (7 días) — Comienza el día 14 a las 18:00 hs.' },
    { key: 'sheminiAtzeret', name: 'Sheminí Atzéret / Simjat Torá', icon: 'bi-award-fill', color: '#ec4899', desc: '22 del Mes 7 — Octavo día: desde el 21 a las 18:00 hs hasta el 22 a las 18:00 hs.' },
    { key: 'roshJodesh', name: 'Rosh Jódesh (Principio de Mes Lunar)', icon: 'bi-moon-stars-fill', color: '#38bdf8', desc: 'Desde las 18:00 hs del día de la conjunción hasta las 18:00 hs del día siguiente.' }
];

let cachedCalendar = null;
let cachedResolution = null;
let cachedResolutionAt = 0;

function invalidateCache() {
    cachedResolution = null;
    cachedResolutionAt = 0;
}

function loadCalendarCore() {
    if (cachedCalendar) return cachedCalendar;

    const calRoot = path.resolve(__dirname, '../../../Calendar/js');
    const dataDir = path.join(calRoot, 'data');
    const yearsMap = {};

    for (const file of fs.readdirSync(dataDir).filter(f => /^year\d{4}\.js$/.test(f)).sort()) {
        const src = fs.readFileSync(path.join(dataDir, file), 'utf8');
        const ctx = { module: { exports: {} } };
        vm.runInNewContext(src.replace(/export\s+const\s+\w+\s*=/, 'module.exports ='), ctx, { timeout: 1000 });
        const data = ctx.module.exports;
        if (data && data.year) yearsMap[data.year] = data;
    }

    const pePath = path.join(calRoot, 'parashotEngine.js');
    let peSrc = fs.readFileSync(pePath, 'utf8');
    peSrc = peSrc
        .replace(/import\s+[\s\S]*?from\s+["'][^"']+["'];?/g, '')
        .replace(/export\s+const\s+ALL_YEARS_MAP\s*=\s*\{[\s\S]*?\};/, 'const ALL_YEARS_MAP = injectedYears;')
        .replace(/export\s+/g, '');

    const ctx = { injectedYears: yearsMap, console, Date, Map, Math, String, Number, Array };
    vm.runInNewContext(
        peSrc + '; this.__exported = { buildCompleteParashotSchedule, PARASHOT_CANONICAL, HOLIDAYS_CANONICAL };',
        ctx,
        { timeout: 2000 }
    );

    const { buildCompleteParashotSchedule, PARASHOT_CANONICAL, HOLIDAYS_CANONICAL } = ctx.__exported;
    const parashaSchedule = buildCompleteParashotSchedule();

    cachedCalendar = { yearsMap, parashaSchedule, PARASHOT_CANONICAL, HOLIDAYS_CANONICAL };
    return cachedCalendar;
}

function pad2(n) {
    return String(n).padStart(2, '0');
}

function dateKeyFromUTC(d) {
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function addDaysUTC(d, days) {
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + days));
}

function parseDateKeyUTC(dateKey) {
    const [y, m, d] = String(dateKey).split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
}

/**
 * Convierte un Date real (UTC) a partes de calendario en hora Argentina (UTC-3).
 */
function getArgentinaParts(now = new Date()) {
    const shifted = new Date(new Date(now).getTime() + ART_OFFSET_MS);
    const year = shifted.getUTCFullYear();
    const month = shifted.getUTCMonth() + 1;
    const day = shifted.getUTCDate();
    const dow = shifted.getUTCDay(); // 0=Dom .. 6=Sáb
    const hour = shifted.getUTCHours();
    const minute = shifted.getUTCMinutes();
    const second = shifted.getUTCSeconds();
    const dateKey = `${year}-${pad2(month)}-${pad2(day)}`;
    const isoLocal = `${dateKey} ${pad2(hour)}:${pad2(minute)}:${pad2(second)}`;
    return { year, month, day, dow, hour, minute, second, dateKey, isoLocal };
}

/**
 * Construye un Date real (UTC) a partir de una fecha (YYYY-MM-DD) y hora en Argentina (UTC-3).
 */
function artDateTimeToUtcMs(dateKey, hour = 18, minute = 0) {
    const [y, m, d] = String(dateKey).split('-').map(Number);
    // hora Argentina = UTC - 3 => UTC = hora Argentina + 3
    return Date.UTC(y, m - 1, d, Number(hour) + 3, Number(minute), 0, 0);
}

function formatArtHuman(dateKey, hour = 18, minute = 0) {
    const [y, m, d] = String(dateKey).split('-');
    return `${d}/${m}/${y} ${pad2(hour)}:${pad2(minute)} hs (ART)`;
}

function formatDateEs(dateKey) {
    if (!dateKey) return '';
    const [y, m, d] = String(dateKey).split('-');
    return `${d}/${m}/${y}`;
}

/**
 * Determina el Shabat (YYYY-MM-DD) de la porción semanal activa en este momento.
 * - Domingo a Viernes: el Shabat de esta semana.
 * - Sábado antes de switchHour:switchMinute (18:00 hs ART): el Shabat de hoy.
 * - Sábado a partir de switchHour:switchMinute (18:00 hs ART): avanza al PRÓXIMO Shabat (+7 días).
 */
function getActiveShabatDateKey(now = new Date(), switchHour = 18, switchMinute = 0) {
    const art = getArgentinaParts(now);
    const passedSwitch = art.hour > switchHour || (art.hour === switchHour && art.minute >= switchMinute);
    let daysToShabat;
    if (art.dow === 6) {
        daysToShabat = passedSwitch ? 7 : 0;
    } else {
        daysToShabat = 6 - art.dow;
    }
    const targetUtc = new Date(Date.UTC(art.year, art.month - 1, art.day + daysToShabat));
    return dateKeyFromUTC(targetUtc);
}

/**
 * Devuelve la fecha del próximo Sábado de cambio (YYYY-MM-DD) a las switchHour:switchMinute hs ART.
 */
function getNextSwitchShabatKey(now = new Date(), switchHour = 18, switchMinute = 0) {
    return getActiveShabatDateKey(now, switchHour, switchMinute);
}

function getMonthDaysUTC(monthObj) {
    const rj = new Date(monthObj.roshJodes);
    const nxt = new Date(monthObj.next);
    const start = new Date(Date.UTC(rj.getUTCFullYear(), rj.getUTCMonth(), rj.getUTCDate()));
    const end = new Date(Date.UTC(nxt.getUTCFullYear(), nxt.getUTCMonth(), nxt.getUTCDate()));
    const days = [];
    let cur = new Date(start);
    while (cur <= end) {
        days.push(new Date(cur));
        cur = addDaysUTC(cur, 1);
    }
    return days;
}

/**
 * Genera todas las ventanas de Moedim / Santas Convocaciones para un año lunisolar dado
 * usando las mismas reglas exactas que Calendar/js/main.js.
 */
function getMoedWindowsForYear(year, switchHour = 18, switchMinute = 0) {
    const { yearsMap } = loadCalendarCore();
    const yData = yearsMap[year];
    if (!yData || !Array.isArray(yData.months) || yData.months.length < 7) return [];

    // days[0] = fecha gregoriana de la conjunción (a las 18:00 hs de ese día comienza el día 1 del mes).
    // days[N] = fecha gregoriana (parte diurna) del día bíblico N del mes, igual que en el calendario.
    const abibDays = getMonthDaysUTC(yData.months[0]);
    const month7Days = getMonthDaysUTC(yData.months[6]);

    const windows = [];
    // Convocaciones ubicadas en días numerados (N >= 1) del calendario:
    // comienzan a las 18:00 hs ART de la víspera (startDateUTC - 1 día) y terminan a las 18:00 hs ART de endDateUTC.
    // Ej: Pésaj (día 14) → desde el día 13 a las 18:00 hs hasta el día 14 a las 18:00 hs.
    // Ej: Hamatzot / Sukkot (días 15 al 21, 7 días) → desde el día 14 a las 18:00 hs hasta el día 21 a las 18:00 hs.
    const pushWindow = (key, startDateUTC, endDateUTC) => {
        if (!startDateUTC || !endDateUTC) return;
        const startDateKey = dateKeyFromUTC(startDateUTC);
        const endDateKey = dateKeyFromUTC(endDateUTC);
        const openDateKey = dateKeyFromUTC(addDaysUTC(startDateUTC, -1));
        const closeDateKey = endDateKey;
        windows.push({
            key,
            year,
            startDateKey,
            endDateKey,
            openDateKey,
            closeDateKey,
            startMs: artDateTimeToUtcMs(openDateKey, switchHour, switchMinute),
            endMs: artDateTimeToUtcMs(closeDateKey, switchHour, switchMinute)
        });
    };

    // Inicio de mes / año ubicado en la celda de conjunción (days[0]):
    // comienza a las 18:00 hs ART de ese mismo día hasta las 18:00 hs ART del día siguiente.
    const pushConjunctionWindow = (key, conjunctionDateUTC) => {
        if (!conjunctionDateUTC) return;
        const dateKey = dateKeyFromUTC(conjunctionDateUTC);
        const closeDateKey = dateKeyFromUTC(addDaysUTC(conjunctionDateUTC, 1));
        windows.push({
            key,
            year,
            startDateKey: dateKey,
            endDateKey: dateKey,
            openDateKey: dateKey,
            closeDateKey,
            startMs: artDateTimeToUtcMs(dateKey, switchHour, switchMinute),
            endMs: artDateTimeToUtcMs(closeDateKey, switchHour, switchMinute)
        });
    };

    // Mes 1 (Abib)
    const rhDate = abibDays[0];
    const pesajDate = abibDays[14];
    const hamatzoStart = abibDays[15];
    const hamatzoEnd = addDaysUTC(hamatzoStart, 6); // 7 días: 15 al 21 de Abib

    let bikurimDate = null;
    for (let i = 1; i <= 7; i++) {
        const d = addDaysUTC(pesajDate, i);
        if (d.getUTCDay() === 0) {
            bikurimDate = d;
            break;
        }
    }
    const shavuotDate = bikurimDate ? addDaysUTC(bikurimDate, 49) : null;

    // Mes 7
    const yomTeruahDate = month7Days[0];
    const yomKippurDate = month7Days[10];
    const sukkotStart = month7Days[15];
    const sukkotEnd = addDaysUTC(sukkotStart, 6); // 7 días: 15 al 21 del Mes 7
    const sheminiAtzeretDate = addDaysUTC(sukkotStart, 7); // Día 22 del Mes 7 (8° día)

    pushConjunctionWindow('roshHashana', rhDate);
    pushWindow('pesaj', pesajDate, pesajDate);
    pushWindow('hamatzo', hamatzoStart, hamatzoEnd);
    pushWindow('bikurim', bikurimDate, bikurimDate);
    pushWindow('shavuot', shavuotDate, shavuotDate);
    pushConjunctionWindow('yomTeruah', yomTeruahDate);
    pushWindow('yomKippur', yomKippurDate, yomKippurDate);
    pushWindow('sukkot', sukkotStart, sukkotEnd);
    pushWindow('sheminiAtzeret', sheminiAtzeretDate, sheminiAtzeretDate);

    // Rosh Jódesh de cada mes lunar: desde las 18:00 hs de ese día hasta las 18:00 hs del día siguiente
    for (const m of yData.months) {
        const rj = new Date(m.roshJodes);
        const conjunctionDay = new Date(Date.UTC(rj.getUTCFullYear(), rj.getUTCMonth(), rj.getUTCDate()));
        pushConjunctionWindow('roshJodesh', conjunctionDay);
    }

    return windows;
}

function getActiveMoedimAt(now = new Date(), switchHour = 18, switchMinute = 0) {
    const nowMs = new Date(now).getTime();
    const art = getArgentinaParts(now);
    const yearsToCheck = [art.year - 1, art.year, art.year + 1];
    const active = [];

    for (const y of yearsToCheck) {
        for (const w of getMoedWindowsForYear(y, switchHour, switchMinute)) {
            if (nowMs >= w.startMs && nowMs < w.endMs) {
                active.push(w);
            }
        }
    }

    active.sort((a, b) => MOED_PRIORITY.indexOf(a.key) - MOED_PRIORITY.indexOf(b.key));
    return active;
}

/**
 * Para el panel admin: próxima fecha de cada Moed desde `now`.
 */
function getNextMoedDatesMap(now = new Date(), switchHour = 18, switchMinute = 0) {
    const nowMs = new Date(now).getTime();
    const art = getArgentinaParts(now);
    const all = [];
    for (const y of [art.year - 1, art.year, art.year + 1, art.year + 2]) {
        all.push(...getMoedWindowsForYear(y, switchHour, switchMinute));
    }
    all.sort((a, b) => a.startMs - b.startMs);

    const map = {};
    for (const m of MOED_CATALOG) {
        const currentOrNext = all.find(w => w.key === m.key && w.endMs > nowMs);
        if (currentOrNext) {
            const isNow = nowMs >= currentOrNext.startMs && nowMs < currentOrNext.endMs;
            const timeStr = `${pad2(switchHour)}:${pad2(switchMinute)} hs`;
            map[m.key] = {
                ...currentOrNext,
                isNow,
                startLabel: `${formatDateEs(currentOrNext.openDateKey || currentOrNext.startDateKey)} ${timeStr}`,
                endLabel: `${formatDateEs(currentOrNext.closeDateKey || currentOrNext.endDateKey)} ${timeStr}`,
                rangeLabel: currentOrNext.startDateKey === currentOrNext.endDateKey
                    ? formatDateEs(currentOrNext.startDateKey)
                    : `${formatDateEs(currentOrNext.startDateKey)} al ${formatDateEs(currentOrNext.endDateKey)}`
            };
        }
    }
    return map;
}

/**
 * Para el panel admin: próxima fecha de activación (Sábado 20:00 hs ART anterior al Shabat de lectura)
 * para cada una de las 54 Parashot.
 */
function getNextParashaDatesMap(now = new Date(), switchHour = 18, switchMinute = 0) {
    const { parashaSchedule } = loadCalendarCore();
    const activeShabatKey = getActiveShabatDateKey(now, switchHour, switchMinute);
    const map = {};

    const entries = Array.from(parashaSchedule.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    for (const [shabatDateKey, info] of entries) {
        if (shabatDateKey < activeShabatKey) continue;
        if (!info || !Array.isArray(info.numbers)) continue;
        const activateDate = addDaysUTC(parseDateKeyUTC(shabatDateKey), -7);
        const activateKey = dateKeyFromUTC(activateDate);

        for (const num of info.numbers) {
            if (!map[num]) {
                map[num] = {
                    shabatDateKey,
                    shabatLabel: formatDateEs(shabatDateKey),
                    activateDateKey: activateKey,
                    activateLabel: `Sáb ${formatDateEs(activateKey)} ${pad2(switchHour)}:${pad2(switchMinute)} hs`,
                    isCurrent: shabatDateKey === activeShabatKey,
                    isDouble: !!info.isDouble,
                    displayTitle: info.title
                };
            }
        }
    }
    return map;
}

function parseCustomArtDateTime(str) {
    if (!str || !String(str).trim()) return null;
    const s = String(str).trim().replace('T', ' ');
    const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (!m) return null;
    const h = m[2] !== undefined ? parseInt(m[2], 10) : 0;
    const min = m[3] !== undefined ? parseInt(m[3], 10) : 0;
    return artDateTimeToUtcMs(m[1], h, min);
}

async function getSchedulerSettings() {
    let settings = {};
    try {
        settings = await SiteSettings.getMap();
    } catch (e) {
        settings = {};
    }
    // Migración única: el cambio de portadas pasa a las 18:00 hs (inicio del día bíblico al atardecer)
    if (settings.hero_cover_switch_migrated_18 !== '1') {
        try {
            await SiteSettings.set('hero_cover_switch_hour_art', '18');
            await SiteSettings.set('hero_cover_switch_minute_art', '0');
            await SiteSettings.set('hero_cover_switch_migrated_18', '1');
            settings.hero_cover_switch_hour_art = '18';
            settings.hero_cover_switch_minute_art = '0';
        } catch (e) {
            console.warn('⚠️ Aviso migración horario portadas 18:00:', e.message);
        }
    }
    const enabled = settings.hero_auto_cover_enabled !== '0';
    const rawHour = parseInt(settings.hero_cover_switch_hour_art, 10);
    const rawMin = parseInt(settings.hero_cover_switch_minute_art, 10);
    const switchHour = Number.isFinite(rawHour) && rawHour >= 0 && rawHour <= 23 ? rawHour : 18;
    const switchMinute = Number.isFinite(rawMin) && rawMin >= 0 && rawMin <= 59 ? rawMin : 0;
    return { enabled, switchHour, switchMinute };
}

/**
 * Resuelve la portada programada que corresponde mostrar AHORA MISMO en el Hero del Home.
 */
async function resolveActiveHeroCover(now = new Date(), { bypassCache = false } = {}) {
    const nowMs = new Date(now).getTime();
    if (!bypassCache && cachedResolution && Math.abs(nowMs - cachedResolutionAt) < 30 * 1000) {
        return cachedResolution;
    }

    const { parashaSchedule } = loadCalendarCore();
    const { enabled, switchHour, switchMinute } = await getSchedulerSettings();
    const art = getArgentinaParts(now);

    const activeShabatKey = getActiveShabatDateKey(now, switchHour, switchMinute);
    const nextShabatKey = dateKeyFromUTC(addDaysUTC(parseDateKeyUTC(activeShabatKey), 7));
    const activeParasha = parashaSchedule.get(activeShabatKey) || null;
    const nextParasha = parashaSchedule.get(nextShabatKey) || null;
    const activeMoedim = getActiveMoedimAt(now, switchHour, switchMinute);

    let activeSchedules = [];
    try {
        activeSchedules = await HeroCoverSchedule.getActive();
    } catch (e) {
        activeSchedules = [];
    }

    let matchedCover = null;
    let matchReason = null;

    if (enabled && activeSchedules.length > 0) {
        // 1. Fechas personalizadas activas (máxima prioridad)
        const customMatches = activeSchedules
            .filter(s => s.trigger_type === 'custom' && s.image_url)
            .filter(s => {
                const st = parseCustomArtDateTime(s.start_at);
                const en = parseCustomArtDateTime(s.end_at);
                if (st === null || en === null) return false;
                return nowMs >= st && nowMs < en;
            });
        if (customMatches.length > 0) {
            matchedCover = customMatches[0];
            matchReason = `Fecha especial: ${matchedCover.label}`;
        }

        // 2. Moed / Santa Convocación activa (prioridad sobre Parashá semanal)
        if (!matchedCover && activeMoedim.length > 0) {
            const moedMap = new Map(
                activeSchedules.filter(s => s.trigger_type === 'moed' && s.image_url).map(s => [s.trigger_key, s])
            );
            for (const m of activeMoedim) {
                if (moedMap.has(m.key)) {
                    matchedCover = moedMap.get(m.key);
                    matchReason = `Santa Convocación (Moed): ${matchedCover.label}`;
                    break;
                }
            }
        }

        // 3. Porción Semanal (Parashá) activa (cambia Sábado 18:00 hs ART)
        if (!matchedCover && activeParasha && Array.isArray(activeParasha.numbers)) {
            const parashaMap = new Map(
                activeSchedules.filter(s => s.trigger_type === 'parasha' && s.image_url).map(s => [String(s.trigger_key), s])
            );
            for (const num of activeParasha.numbers) {
                if (parashaMap.has(String(num))) {
                    matchedCover = parashaMap.get(String(num));
                    matchReason = `Parashá Semanal #${num}: ${activeParasha.title}`;
                    break;
                }
            }
        }
    }

    const result = {
        enabled,
        switchHour,
        switchMinute,
        switchTimeLabel: `${pad2(switchHour)}:${pad2(switchMinute)} hs (Argentina)`,
        nowArt: art,
        activeShabatKey,
        activeParasha,
        nextShabatKey,
        nextParasha,
        nextSwitchLabel: `Sábado ${formatDateEs(activeShabatKey)} a las ${pad2(switchHour)}:${pad2(switchMinute)} hs (ART)`,
        activeMoedim,
        matchedCover,
        matchReason
    };

    if (!bypassCache) {
        cachedResolution = result;
        cachedResolutionAt = nowMs;
    }

    return result;
}

module.exports = {
    MOED_CATALOG,
    MOED_PRIORITY,
    loadCalendarCore,
    getArgentinaParts,
    getActiveShabatDateKey,
    getMoedWindowsForYear,
    getActiveMoedimAt,
    getNextMoedDatesMap,
    getNextParashaDatesMap,
    getSchedulerSettings,
    resolveActiveHeroCover,
    invalidateCache
};
