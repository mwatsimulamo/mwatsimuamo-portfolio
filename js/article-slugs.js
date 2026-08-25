/**
 * Slugs d’articles, URL de partage et fusion des sources de données.
 * Chargé avant script.js (pas de bundler).
 *
 * Priorité : Supabase (remote) > articles.json (seed) > localStorage (cache / brouillons locaux uniquement).
 */
function slugifyArticleTitle(text) {
    return String(text || '')
        .toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 80) || ('article-' + Date.now());
}

function normalizeArticleSlug(slug) {
    return slugifyArticleTitle(String(slug || '').trim());
}

function getArticleCanonicalSlug(article) {
    if (article && article.slug && String(article.slug).trim()) return normalizeArticleSlug(article.slug);
    if (article && article.title && String(article.title).trim()) return slugifyArticleTitle(article.title);
    return slugifyArticleTitle('');
}

function getShareBaseUrl() {
    const runtimeBase = `${window.location.origin}${window.location.pathname}`.replace(/\/+$/, '');
    const configured = window.PORTFOLIO_PUBLIC_URL ? String(window.PORTFOLIO_PUBLIC_URL).trim() : '';
    if (!configured) return runtimeBase;

    try {
        const parsed = new URL(configured, window.location.href);
        const currentHost = String(window.location.hostname || '').toLowerCase();
        const configuredHost = String(parsed.hostname || '').toLowerCase();
        const isCurrentLocal = currentHost === 'localhost' || currentHost === '127.0.0.1';
        const isConfiguredLocal = configuredHost === 'localhost' || configuredHost === '127.0.0.1';

        if (isCurrentLocal && isConfiguredLocal && parsed.port !== window.location.port) return runtimeBase;

        return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
    } catch (_err) {
        return runtimeBase;
    }
}

function getArticleShareUrl(article) {
    const slug = getArticleCanonicalSlug(article);
    const configured = window.PORTFOLIO_PUBLIC_URL ? String(window.PORTFOLIO_PUBLIC_URL).trim() : '';
    if (!configured) return `?article=${encodeURIComponent(slug)}`;
    return `${getShareBaseUrl()}?article=${encodeURIComponent(slug)}`;
}

/**
 * Normalise un lien externe pour la déduplication (ignore suffixes /6, /3, etc.).
 */
function normalizeArticleLinkKey(link) {
    const raw = String(link || '').trim();
    if (!raw || raw === '#') return '';
    try {
        const parsed = new URL(raw);
        let path = parsed.pathname.replace(/\/+$/, '');
        if (/\/\d+$/.test(path)) path = path.replace(/\/\d+$/, '');
        return (parsed.hostname + path).toLowerCase();
    } catch (_err) {
        return raw.toLowerCase().replace(/\/+$/, '').replace(/\/\d+$/, '');
    }
}

function getArticleDedupKey(article) {
    if (!article || typeof article !== 'object') return '';
    const linkKey = normalizeArticleLinkKey(article.link);
    if (linkKey) return 'link:' + linkKey;
    return 'slug:' + getArticleCanonicalSlug(article);
}

/**
 * Clé secondaire : même titre normalisé = même article (ex. forum vs eightblock).
 */
function getArticleTitleDedupKey(article) {
    const title = String(article && article.title || '').trim();
    if (!title) return '';
    return 'title:' + slugifyArticleTitle(title);
}

/**
 * Fusionne un doublon dans l'enregistrement conservé (le premier / remote prime).
 */
function preferArticleLink(primary, secondary) {
    const linkA = String(primary && primary.link || '').trim();
    const linkB = String(secondary && secondary.link || '').trim();
    if (!linkA) return linkB;
    if (!linkB) return linkA;
    const aIsForum = /forum\.cardano\.org/i.test(linkA);
    const bIsForum = /forum\.cardano\.org/i.test(linkB);
    if (aIsForum && !bIsForum) return linkB;
    if (!aIsForum && bIsForum) return linkA;
    return linkA;
}

function mergeArticleDuplicateRecords(primary, secondary) {
    const merged = Object.assign({}, secondary, primary);
    merged.link = preferArticleLink(primary, secondary) || merged.link;
    if (!primary.is_featured && secondary.is_featured) {
        merged.is_featured = true;
        merged.display_order = secondary.display_order;
    }
    if (primary.is_featured && secondary.is_featured && primary.display_order === undefined) {
        merged.display_order = secondary.display_order;
    }
    if (!primary.description && secondary.description) merged.description = secondary.description;
    if (!primary.author && secondary.author) merged.author = secondary.author;
    if (!primary.image && secondary.image) merged.image = secondary.image;
    return merged;
}

/**
 * @deprecated Utiliser mergeArticleListsPreferRemote — le local ne doit pas écraser Supabase.
 */
function mergeArticleListsPreferLocal(local, remote) {
    return mergeArticleListsPreferRemote(remote, local);
}

/**
 * Fusionne deux listes : remote (autoritaire) écrase local sur même clé.
 */
function mergeArticleListsPreferRemote(remote, local) {
    const map = new Map();
    (Array.isArray(local) ? local : []).forEach(function (a) {
        if (!a || typeof a !== 'object') return;
        map.set(getArticleDedupKey(a), Object.assign({}, a));
    });
    (Array.isArray(remote) ? remote : []).forEach(function (a) {
        if (!a || typeof a !== 'object') return;
        const k = getArticleDedupKey(a);
        const prev = map.get(k) || {};
        map.set(k, Object.assign({}, prev, a));
    });
    return Array.from(map.values());
}

/**
 * Applique is_featured / display_order du seed uniquement si absents sur l'article distant.
 */
function applyArticleSeedFeaturedDefaults(articles, seed) {
    if (!Array.isArray(articles) || !Array.isArray(seed) || !seed.length) return articles;
    const seedMap = new Map();
    seed.forEach(function (item) {
        if (!item || typeof item !== 'object') return;
        seedMap.set(getArticleDedupKey(item), item);
    });
    return articles.map(function (article) {
        let seedItem = seedMap.get(getArticleDedupKey(article));
        if (!seedItem) {
            const titleKey = getArticleTitleDedupKey(article);
            if (titleKey) {
                seed.forEach(function (item) {
                    if (!seedItem && getArticleTitleDedupKey(item) === titleKey) seedItem = item;
                });
            }
        }
        if (!seedItem) return article;
        const merged = Object.assign({}, article);
        if (merged.is_featured === undefined && seedItem.is_featured !== undefined) {
            merged.is_featured = seedItem.is_featured;
        }
        if (merged.is_featured && merged.display_order === undefined && seedItem.display_order !== undefined) {
            merged.display_order = seedItem.display_order;
        }
        return merged;
    });
}

function dedupeArticlesByKey(articles) {
    const list = Array.isArray(articles) ? articles : [];
    const seenTitleKeys = new Map();
    const result = [];

    list.forEach(function (a) {
        if (!a || typeof a !== 'object') return;
        const item = Object.assign({}, a);
        const titleKey = getArticleTitleDedupKey(item);
        const linkKey = getArticleDedupKey(item);

        if (titleKey && seenTitleKeys.has(titleKey)) {
            const idx = seenTitleKeys.get(titleKey);
            result[idx] = mergeArticleDuplicateRecords(result[idx], item);
            return;
        }

        const existingByLink = result.findIndex(function (r) {
            return getArticleDedupKey(r) === linkKey;
        });
        if (existingByLink >= 0) {
            result[existingByLink] = mergeArticleDuplicateRecords(result[existingByLink], item);
            if (titleKey) seenTitleKeys.set(titleKey, existingByLink);
            return;
        }

        const idx = result.length;
        result.push(item);
        if (titleKey) seenTitleKeys.set(titleKey, idx);
    });
    return result;
}

/**
 * Remplace ou insère un article ; si le lien/slug change, l'ancienne clé est retirée.
 */
function upsertArticleInList(articles, previousKey, article) {
    const oldKey = String(previousKey || '').trim();
    const item = Object.assign({}, article);
    const newKey = getArticleDedupKey(item);
    const titleKey = getArticleTitleDedupKey(item);
    const next = (Array.isArray(articles) ? articles : []).filter(function (a) {
        if (!a) return false;
        const key = getArticleDedupKey(a);
        if (oldKey && key === oldKey && newKey !== oldKey) return false;
        if (newKey && key === newKey) return false;
        if (titleKey && getArticleTitleDedupKey(a) === titleKey) return false;
        return true;
    });
    next.push(item);
    return dedupeArticlesByKey(next);
}

/**
 * Résout la liste d'articles à afficher / éditer.
 * @param {{ remote?: array|null, file?: array, local?: array }} options
 */
function resolveArticlesDataset(options) {
    const remote = options && options.remote;
    const file = Array.isArray(options && options.file) ? options.file : [];
    const local = Array.isArray(options && options.local) ? options.local : [];
    const hasRemote = Array.isArray(remote) && remote.length > 0;

    if (hasRemote) {
        let resolved = remote.map(function (a) { return Object.assign({}, a); });
        resolved = applyArticleSeedFeaturedDefaults(resolved, file);

        const keys = new Set(resolved.map(getArticleDedupKey));
        const titleKeys = new Set(
            resolved.map(getArticleTitleDedupKey).filter(function (k) { return !!k; })
        );
        file.forEach(function (a) {
            if (!a || typeof a !== 'object') return;
            const k = getArticleDedupKey(a);
            const tk = getArticleTitleDedupKey(a);
            if (!keys.has(k) && (!tk || !titleKeys.has(tk))) {
                resolved.push(Object.assign({}, a));
                keys.add(k);
                if (tk) titleKeys.add(tk);
            }
        });
        return dedupeArticlesByKey(resolved);
    }

    let resolved = mergeArticleListsPreferRemote(file, local);
    resolved = applyArticleSeedFeaturedDefaults(resolved, file);
    return dedupeArticlesByKey(resolved);
}
