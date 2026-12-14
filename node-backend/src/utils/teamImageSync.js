/**
 * Sincroniza y resuelve dinámicamente las fotos de los expositores/autores
 * desde la tabla `team` hacia Enseñanzas, Haftarot y Séder, evitando que
 * queden fotos antiguas congeladas cuando se actualiza un miembro en Equipo.
 */

const TITLE_PREFIX_RE = /^(?:(?:moreh|morah|roeh|mesharet|mesharetheth|maestr[oa]|herman[oa]|hn[oa]|pastor|rabino|rabi|rab|prof|sr|sra)\.?\s+)+/i;

function normalizePersonName(rawName) {
    if (!rawName || typeof rawName !== 'string') return '';
    let clean = rawName
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[.,]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    clean = clean.replace(TITLE_PREFIX_RE, '').trim();
    clean = clean.replace(/\bkaleb\b/g, 'kalev');
    return clean;
}

function buildTeamImageIndex(teamRows) {
    const byFullName = new Map();
    const firstWordCounts = new Map();
    const firstWordMembers = new Map();

    const ordered = [...(teamRows || [])].sort((a, b) => {
        const aAct = (a.is_active === 0 || a.is_active === false) ? 0 : 1;
        const bAct = (b.is_active === 0 || b.is_active === false) ? 0 : 1;
        return bAct - aAct;
    });

    for (const member of ordered) {
        if (!member || !member.name) continue;
        const img = typeof member.img === 'string' ? member.img.trim() : '';
        if (!img) continue;

        const key = normalizePersonName(member.name);
        if (!key) continue;

        if (!byFullName.has(key)) {
            byFullName.set(key, img);
        }

        const firstWord = key.split(' ')[0];
        if (firstWord) {
            firstWordCounts.set(firstWord, (firstWordCounts.get(firstWord) || 0) + 1);
            if (!firstWordMembers.has(firstWord)) {
                firstWordMembers.set(firstWord, img);
            }
        }
    }

    const byUniqueFirstName = new Map();
    for (const [firstWord, count] of firstWordCounts.entries()) {
        if (count === 1 && firstWordMembers.has(firstWord)) {
            byUniqueFirstName.set(firstWord, firstWordMembers.get(firstWord));
        }
    }

    return { byFullName, byUniqueFirstName };
}

function findTeamMemberImg(authorName, teamIndex) {
    if (!authorName || !teamIndex) return null;
    const key = normalizePersonName(authorName);
    if (!key) return null;
    if (teamIndex.byFullName.has(key)) {
        return teamIndex.byFullName.get(key);
    }
    if (!key.includes(' ') && teamIndex.byUniqueFirstName.has(key)) {
        return teamIndex.byUniqueFirstName.get(key);
    }
    return null;
}

function applyTeamImagesToNormalizedRow(row, teamIndex) {
    if (!row || !teamIndex) return row;

    if (Array.isArray(row.authors_list) && row.authors_list.length > 0) {
        row.authors_list = row.authors_list.map(auth => {
            const freshImg = findTeamMemberImg(auth.name, teamIndex);
            return freshImg ? { ...auth, img: freshImg } : auth;
        });
        const firstFresh = findTeamMemberImg(row.author || row.authors_list[0].name, teamIndex) || row.authors_list[0].img;
        if (firstFresh) {
            row.author_img = firstFresh;
        }
    } else if (row.author) {
        const freshImg = findTeamMemberImg(row.author, teamIndex);
        if (freshImg) {
            row.author_img = freshImg;
        }
    }

    return row;
}

function defaultTeamImg(teamRows, fallbackName = 'Kalev Aquerman') {
    const idx = buildTeamImageIndex(teamRows);
    return findTeamMemberImg(fallbackName, idx) || '/assets/img/team/kaleb.jpg';
}

async function syncTableAuthorImages(db, tableName, hasAuthorsJson, teamIndex) {
    try {
        const cols = hasAuthorsJson ? 'id, author, author_img, authors' : 'id, author, author_img';
        const [rows] = await db.query(`SELECT ${cols} FROM ${tableName}`);
        let updated = 0;

        for (const r of (rows || [])) {
            let changed = false;
            let nextAuthorImg = r.author_img || '';
            let nextAuthorsJson = r.authors || null;

            if (hasAuthorsJson && r.authors) {
                try {
                    const parsed = typeof r.authors === 'string' ? JSON.parse(r.authors) : r.authors;
                    if (Array.isArray(parsed) && parsed.length > 0) {
                        const updatedList = parsed.map(a => {
                            if (!a || !(a.name || a.nombre)) return a;
                            const fresh = findTeamMemberImg(a.name || a.nombre, teamIndex);
                            if (fresh && fresh !== (a.img || a.foto || a.image_url)) {
                                changed = true;
                                return { ...a, img: fresh };
                            }
                            return a;
                        });
                        if (changed) {
                            nextAuthorsJson = JSON.stringify(updatedList);
                        }
                        const firstName = updatedList[0] && (updatedList[0].name || updatedList[0].nombre);
                        const firstImg = findTeamMemberImg(firstName || r.author, teamIndex) || (updatedList[0] && updatedList[0].img);
                        if (firstImg && firstImg !== nextAuthorImg) {
                            nextAuthorImg = firstImg;
                            changed = true;
                        }
                    }
                } catch (e) {}
            }

            const directFresh = findTeamMemberImg(r.author, teamIndex);
            if (directFresh && directFresh !== nextAuthorImg) {
                nextAuthorImg = directFresh;
                changed = true;
            }

            if (changed) {
                if (hasAuthorsJson) {
                    await db.query(`UPDATE ${tableName} SET author_img = ?, authors = ? WHERE id = ?`, [nextAuthorImg, nextAuthorsJson, r.id]);
                } else {
                    await db.query(`UPDATE ${tableName} SET author_img = ? WHERE id = ?`, [nextAuthorImg, r.id]);
                }
                updated++;
            }
        }
        return updated;
    } catch (e) {
        const code = e && (e.code || e.errno);
        if (code === 'ER_NO_SUCH_TABLE' || code === 1146 || code === '42P01') return 0;
        console.warn(`⚠️ Aviso sincronizando fotos de equipo en ${tableName}:`, e.message);
        return 0;
    }
}

async function syncStoredTeamImages(db, teamRows = null) {
    let rows = teamRows;
    if (!rows) {
        try {
            const [res] = await db.query('SELECT id, name, img, is_active FROM team');
            rows = res || [];
        } catch (e) {
            return 0;
        }
    }
    const index = buildTeamImageIndex(rows);
    const eCount = await syncTableAuthorImages(db, 'ensenanzas', true, index);
    const hCount = await syncTableAuthorImages(db, 'haftarot', true, index);
    const sCount = await syncTableAuthorImages(db, 'seder', false, index);
    return eCount + hCount + sCount;
}

module.exports = {
    normalizePersonName,
    buildTeamImageIndex,
    findTeamMemberImg,
    applyTeamImagesToNormalizedRow,
    defaultTeamImg,
    syncStoredTeamImages
};
