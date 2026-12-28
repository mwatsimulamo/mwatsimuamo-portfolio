/**
 * ============================================
 * SCRIPT PRINCIPAL DU PORTFOLIO
 * ============================================
 * Ce fichier gère :
 * - La navigation et le scroll
 * - Le chargement dynamique des projets depuis projects.json
 * - Le chargement dynamique des articles depuis articles.json
 * - Le formulaire de contact
 * - L'affichage du CV
 *
 * Dépendances (chargées avant ce script) : js/article-slugs.js, js/markdown-portfolio.js (markdown + images inline).
 * ============================================
 */

// ============================================
// VARIABLES GLOBALES
// ============================================
let translations = {};
let currentLang = localStorage.getItem('portfolio-lang')
    || (/^fr\b/i.test(navigator.language || 'fr') ? 'fr' : 'en');
/** Traductions des contenus Supabase : { fr: { texte source: traduction }, en: {…} } */
let contentTranslations = {};
/** Machine à écrire sous le nom (hero), chaîne de setTimeout */
let heroTypewriterTimerId = null;
/** Pause entre deux phrases (rotation continue sous le nom) */
let heroRotateDelayId = null;
/** Durée d’affichage d’une phrase terminée avant la suivante (ms) */
const HERO_ROTATE_PAUSE_MS = 2800;

const THEME_STORAGE_KEY = 'portfolio-theme';

/** Email de réception des messages du formulaire de contact */
const CONTACT_EMAIL = 'mwatsimulamoolivier@gmail.com';
/** Formspree : collez uniquement l'ID du formulaire (ex: mjgearjz) ou l'URL complète. */
const FORMSPREE_FORM_ID = 'mjgearjz';

/** Nombre d'articles et d'expériences affichés par page (pagination). */
const ARTICLES_PER_PAGE = window.matchMedia('(max-width: 768px)').matches ? 4 : 8;
const MAX_FEATURED_ARTICLES = 5;
const EXPERIENCES_PER_PAGE = 8;
const ARTICLE_CATEGORIES = [
    'Web3',
    'Cardano Blockchain',
    'Crypto',
    'Actualites',
    'Tutoriels',
    'Education',
    'IA',
    'Developpement',
    'Communaute'
];
const SKILLS_STORAGE_KEY = 'portfolio-skills';
const SKILL_CATEGORIES = ['frontend', 'backend', 'blockchain', 'tools', 'certifications'];
const SKILL_CATEGORY_META = {
    frontend: { icon: 'fas fa-paint-brush', labelKey: 'frontend' },
    backend: { icon: 'fas fa-server', labelKey: 'backend' },
    blockchain: { icon: 'fas fa-coins', labelKey: 'blockchain', cardano: true },
    tools: { icon: 'fas fa-tools', labelKey: 'tools' },
    certifications: { icon: 'fas fa-award', labelKey: 'certifications', certifications: true }
};
let activeSkillsCategory = null;
let currentSkillsData = {
    frontend: [],
    backend: [],
    blockchain: [],
    tools: [],
    certifications: []
};
let currentProjectsData = [];
let currentArticlesData = [];
let currentExperiencesData = [];
let currentImpactData = [];
const articleFilterState = { query: '', category: '' };
let articleSearchDebounceTimer = null;
let articlesLoadInflight = null;
let supabaseAdminAuthenticated = false;
let articleReaderReturnFocus = null;
let currentReaderArticleSlug = null;
const ARTICLE_ENGAGEMENT_STORAGE_KEY = 'portfolio-article-engagement';
const articleEngagementCache = {};

function isAdminPage() {
    return !!(document.body && document.body.dataset.page === 'admin');
}

function hasActiveAdminSession() {
    return !!(supabaseAdminAuthenticated || window.__portfolioSupabaseSession);
}

function isSupabaseConfigured() {
    return !!(window.PORTFOLIO_SUPABASE_URL && window.PORTFOLIO_SUPABASE_ANON_KEY);
}

/** Ferme un panneau admin modal (index) ; sur /admin le tableau de bord reste visible. */
function finishAdminOverlaySubmit(panel, sectionId) {
    if (isAdminPage()) return;
    if (panel) panel.style.display = 'none';
    if (sectionId) scrollToSection(sectionId);
}

// ============================================
// TOAST NOTIFICATIONS
// ============================================

/**
 * Affiche un toast (notification éphémère)
 * @param {string} message - Message à afficher
 * @param {string} type - 'success' | 'info'
 * @param {number} duration - Durée en ms avant disparition (défaut: 4000)
 * @param {{label: string, onClick: Function}} [action] - Bouton facultatif (ex. Annuler)
 */
function showToast(message, type = 'success', duration = 2500, action) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast toast--${type}`;
    toast.style.setProperty('--toast-duration', (duration / 1000) + 's');
    const icon = type === 'success' ? 'fa-check-circle' : 'fa-info-circle';
    toast.innerHTML = `
        <i class="fas ${icon} toast-icon" aria-hidden="true"></i>
        <span class="toast-message"></span>
    `;
    toast.querySelector('.toast-message').textContent = message;
    if (action) {
        const actionBtn = document.createElement('button');
        actionBtn.type = 'button';
        actionBtn.className = 'toast-action';
        actionBtn.textContent = action.label;
        actionBtn.addEventListener('click', action.onClick);
        toast.appendChild(actionBtn);
    }
    container.appendChild(toast);
    const removeToast = () => {
        toast.classList.add('toast--out');
        setTimeout(() => toast.remove(), 300);
    };
    const timer = setTimeout(removeToast, duration);
    toast.addEventListener('click', () => {
        clearTimeout(timer);
        removeToast();
    });
}

function showAdminFormStatus(message, type) {
    const el = document.getElementById('articleSubmitStatus');
    if (!el) return;
    el.textContent = message || '';
    el.className = 'admin-submit-status' + (type ? (' admin-submit-status--' + type) : '');
}

function notifyUser(message, type, duration) {
    showToast(message, type, duration);
    if (isAdminPage()) showAdminFormStatus(message, type);
}

/**
 * Insère du texte autour de la sélection dans un textarea (pour la barre de formatage).
 */
function wrapSelectionInTextarea(textarea, before, after) {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = textarea.value;
    const selected = text.slice(start, end);
    const placeholder = selected.length > 0 ? selected : 'texte';
    const newText = text.slice(0, start) + before + placeholder + after + text.slice(end);
    textarea.value = newText;
    if (selected.length > 0) {
        textarea.selectionStart = start + before.length;
        textarea.selectionEnd = end + before.length;
    } else {
        textarea.selectionStart = start + before.length;
        textarea.selectionEnd = textarea.selectionStart + placeholder.length;
    }
    textarea.focus();
}

/**
 * Insère un préfixe au début de la ligne courante (pour listes à puces).
 */
function insertPrefixAtLineStart(textarea, prefix) {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = textarea.value;
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    let lineEnd = text.indexOf('\n', end);
    if (lineEnd < 0) lineEnd = text.length;
    const block = text.slice(lineStart, lineEnd);
    const lines = block.split('\n');
    const pref = String(prefix || '');
    const updated = lines.map(function (line) {
        if (!line.trim()) return line;
        return pref + line;
    }).join('\n');
    textarea.value = text.slice(0, lineStart) + updated + text.slice(lineEnd);
    textarea.selectionStart = lineStart;
    textarea.selectionEnd = lineStart + updated.length;
    textarea.focus();
}

function applyHeadingAtLineStart(textarea, level) {
    const safeLevel = Math.max(1, Math.min(6, Number(level) || 1));
    const headingPrefix = '#'.repeat(safeLevel) + ' ';
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = textarea.value;
    const blockStart = text.lastIndexOf('\n', start - 1) + 1;
    let blockEnd = text.indexOf('\n', end);
    if (blockEnd < 0) blockEnd = text.length;
    const block = text.slice(blockStart, blockEnd);
    const updated = block.split('\n').map(function (line) {
        const clean = line.replace(/^#{1,6}\s+/, '');
        if (!clean.trim()) return line;
        return headingPrefix + clean;
    }).join('\n');
    textarea.value = text.slice(0, blockStart) + updated + text.slice(blockEnd);
    textarea.selectionStart = blockStart;
    textarea.selectionEnd = blockStart + updated.length;
    textarea.focus();
}

function insertTextAtCursor(textarea, textToInsert) {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = textarea.value;
    const insert = String(textToInsert || '');
    textarea.value = text.slice(0, start) + insert + text.slice(end);
    const caret = start + insert.length;
    textarea.selectionStart = textarea.selectionEnd = caret;
    textarea.focus();
}

function continueListOnEnter(textarea, event) {
    if (!textarea || !event || event.key !== 'Enter' || event.shiftKey) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = textarea.value || '';
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    let lineEnd = text.indexOf('\n', start);
    if (lineEnd < 0) lineEnd = text.length;
    const line = text.slice(lineStart, lineEnd);
    const beforeCaret = line.slice(0, Math.max(0, start - lineStart));
    const afterCaret = line.slice(Math.max(0, start - lineStart));

    const bulletMatch = line.match(/^(\s*)([-*+•◦▪→✓.])\s+(.*)$/);
    const orderedMatch = line.match(/^(\s*)((?:\d+|[a-zA-Z]|[ivxlcdmIVXLCDM]+)[.)])\s+(.*)$/);
    if (!bulletMatch && !orderedMatch) return;
    if (start !== end) return;

    event.preventDefault();

    if (bulletMatch) {
        const indent = bulletMatch[1] || '';
        const marker = bulletMatch[2] || '-';
        const content = (bulletMatch[3] || '').trim();
        // Si la ligne de liste est vide, second Enter retire la puce.
        if (!content) {
            const cleanedLine = '';
            textarea.value = text.slice(0, lineStart) + cleanedLine + text.slice(lineEnd);
            textarea.selectionStart = textarea.selectionEnd = lineStart;
            return;
        }
        const insert = '\n' + indent + marker + ' ';
        textarea.value = text.slice(0, start) + insert + text.slice(end);
        const pos = start + insert.length;
        textarea.selectionStart = textarea.selectionEnd = pos;
        return;
    }

    const indent = orderedMatch[1] || '';
    const marker = orderedMatch[2] || '1.';
    const content = (orderedMatch[3] || '').trim();
    if (!content) {
        textarea.value = text.slice(0, lineStart) + '' + text.slice(lineEnd);
        textarea.selectionStart = textarea.selectionEnd = lineStart;
        return;
    }

    let nextMarker = marker;
    const numMatch = marker.match(/^(\d+)([.)])$/);
    const alphaMatch = marker.match(/^([a-zA-Z])([.)])$/);
    const romanMatch = marker.match(/^([ivxlcdmIVXLCDM]+)([.)])$/);
    if (numMatch) {
        nextMarker = String(Number(numMatch[1]) + 1) + numMatch[2];
    } else if (alphaMatch) {
        const code = alphaMatch[1].charCodeAt(0);
        const isLower = code >= 97 && code <= 122;
        const isUpper = code >= 65 && code <= 90;
        if (isLower || isUpper) {
            const base = isLower ? 97 : 65;
            const next = ((code - base + 1) % 26) + base;
            nextMarker = String.fromCharCode(next) + alphaMatch[2];
        }
    } else if (romanMatch) {
        // Pour la liste romaine, on garde le même préfixe (simple et prévisible).
        nextMarker = marker;
    }

    const insert = '\n' + indent + nextMarker + ' ';
    textarea.value = text.slice(0, start) + insert + text.slice(end);
    const pos = start + insert.length;
    textarea.selectionStart = textarea.selectionEnd = pos;
}

function escapeRegExp(value) {
    return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function wrapSelectionAsBlock(textarea, kind) {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = textarea.value;
    const selected = text.slice(start, end) || 'votre texte';
    const marker = String(kind || 'left').toLowerCase();
    const wrapped = `[${marker}]\n${selected}\n[/${marker}]`;
    textarea.value = text.slice(0, start) + wrapped + text.slice(end);
    textarea.selectionStart = start + wrapped.length;
    textarea.selectionEnd = textarea.selectionStart;
    textarea.focus();
}

/**
 * Initialise les barres d'outils de formatage (gras, italique, souligné, liste) au-dessus des textareas description.
 */
function initDescriptionToolbars() {
    document.querySelectorAll('.description-toolbar').forEach(toolbar => {
        const targetId = toolbar.getAttribute('data-target');
        const textarea = document.getElementById(targetId);
        if (!textarea) return;
        toolbar.querySelectorAll('.toolbar-btn[data-wrap]').forEach(btn => {
            btn.addEventListener('click', function(e) {
                e.preventDefault();
                const wrap = this.getAttribute('data-wrap');
                wrapSelectionInTextarea(textarea, wrap, wrap);
            });
        });
        toolbar.querySelectorAll('[data-prefix]').forEach(btn => {
            btn.addEventListener('click', function(e) {
                e.preventDefault();
                const prefix = this.getAttribute('data-prefix');
                insertPrefixAtLineStart(textarea, prefix);
                if (typeof refreshArticleEditorPreview === 'function') refreshArticleEditorPreview();
                toolbar.querySelectorAll('[data-bullet-dropdown]').forEach(function (dd) {
                    dd.classList.remove('toolbar-dropdown--open');
                });
            });
        });
        toolbar.querySelectorAll('[data-bullet-menu-toggle]').forEach(btn => {
            btn.addEventListener('click', function (e) {
                e.preventDefault();
                e.stopPropagation();
                const dropdown = this.closest('[data-bullet-dropdown]');
                if (!dropdown) return;
                const shouldOpen = !dropdown.classList.contains('toolbar-dropdown--open');
                toolbar.querySelectorAll('[data-bullet-dropdown]').forEach(function (dd) {
                    dd.classList.remove('toolbar-dropdown--open');
                });
                if (shouldOpen) dropdown.classList.add('toolbar-dropdown--open');
            });
        });
        toolbar.querySelectorAll('.toolbar-btn[data-heading]').forEach(btn => {
            btn.addEventListener('click', function (e) {
                e.preventDefault();
                const level = this.getAttribute('data-heading');
                applyHeadingAtLineStart(textarea, level);
                if (typeof refreshArticleEditorPreview === 'function') refreshArticleEditorPreview();
            });
        });
        toolbar.querySelectorAll('.toolbar-btn[data-insert]').forEach(btn => {
            btn.addEventListener('click', function(e) {
                e.preventDefault();
                const insertText = this.getAttribute('data-insert');
                insertTextAtCursor(textarea, insertText);
                if (typeof refreshArticleEditorPreview === 'function') refreshArticleEditorPreview();
            });
        });
        toolbar.querySelectorAll('.toolbar-btn[data-block]').forEach(btn => {
            btn.addEventListener('click', function(e) {
                e.preventDefault();
                const blockType = String(this.getAttribute('data-block') || '').toLowerCase();
                const selected = textarea.value.slice(textarea.selectionStart, textarea.selectionEnd);
                const wrappedRe = new RegExp('^\\[\\s*' + escapeRegExp(blockType) + '\\s*\\]\\n([\\s\\S]*?)\\n\\[\\s*\\/\\s*' + escapeRegExp(blockType) + '\\s*\\]$');
                if (selected && wrappedRe.test(selected)) {
                    insertTextAtCursor(textarea, selected.replace(wrappedRe, '$1'));
                } else {
                    wrapSelectionAsBlock(textarea, blockType);
                }
                if (typeof refreshArticleEditorPreview === 'function') refreshArticleEditorPreview();
            });
        });
        toolbar.querySelectorAll('.toolbar-btn[data-image-local]').forEach(btn => {
            btn.addEventListener('click', function(e) {
                e.preventDefault();
                const picker = document.createElement('input');
                picker.type = 'file';
                picker.accept = 'image/*';
                picker.addEventListener('change', function () {
                    const f = picker.files && picker.files[0];
                    if (f) insertMarkdownImageFileAtCursor(textarea, f);
                });
                picker.click();
            });
        });
        textarea.addEventListener('paste', function (e) {
            const items = e.clipboardData && e.clipboardData.items;
            if (!items || !items.length) return;
            for (let i = 0; i < items.length; i++) {
                const it = items[i];
                if (it.kind === 'file' && it.type.startsWith('image/')) {
                    e.preventDefault();
                    const file = it.getAsFile();
                    if (file) insertMarkdownImageFileAtCursor(textarea, file);
                    break;
                }
            }
        });
        textarea.addEventListener('keydown', function (e) {
            continueListOnEnter(textarea, e);
            if (typeof refreshArticleEditorPreview === 'function') {
                window.requestAnimationFrame(function () {
                    refreshArticleEditorPreview();
                });
            }
        });
    });
    document.addEventListener('click', function () {
        document.querySelectorAll('[data-bullet-dropdown]').forEach(function (dd) {
            dd.classList.remove('toolbar-dropdown--open');
        });
    });
}

function scrollToSection(sectionId) {
    navigateToSection(sectionId);
}

// ============================================
// NAVIGATION — état et scroll fiables
// ============================================

const navigationState = {
    intendedSectionId: null,
    scrollToken: 0,
    scrollLockUntil: 0,
    userScrollCommitted: false
};

const contentLoadGeneration = {
    projects: 0,
    articles: 0,
    experiences: 0,
    skills: 0,
    impact: 0
};

function setActiveNavLinkForSection(sectionId) {
    const id = String(sectionId || '').replace(/^#/, '');
    document.querySelectorAll('.nav-link').forEach(function (link) {
        link.classList.toggle('active', link.getAttribute('href') === '#' + id);
    });
    const brandHome = document.querySelector('.nav-brand a[href="#accueil"]');
    if (brandHome) brandHome.classList.toggle('active', id === 'accueil');
}

function markUserScrollCommitted() {
    navigationState.userScrollCommitted = true;
}

function initNavigationScrollGuard() {
    if (window.__portfolioNavScrollGuardBound) return;
    window.__portfolioNavScrollGuardBound = true;
    var lastY = window.scrollY || 0;
    window.addEventListener('scroll', function () {
        var y = window.scrollY || 0;
        if (Math.abs(y - lastY) > 2) {
            markUserScrollCommitted();
        }
        lastY = y;
    }, { passive: true });
    window.addEventListener('wheel', markUserScrollCommitted, { passive: true });
    window.addEventListener('touchmove', markUserScrollCommitted, { passive: true });
}

function closeMobileNavMenu() {
    const hamburger = document.getElementById('hamburger');
    const navMenu = document.getElementById('navMenu');
    if (hamburger) {
        hamburger.classList.remove('active');
        hamburger.setAttribute('aria-expanded', 'false');
    }
    if (navMenu) navMenu.classList.remove('active');
}

/**
 * Navigation explicite : scroll uniquement sur action utilisateur (clic nav/ancre).
 * Aucun repositionnement programmatique après chargement async.
 */
function navigateToSection(sectionId, options) {
    const opts = options || {};
    const id = String(sectionId || '').replace(/^#/, '');
    if (!id) return;
    const section = document.getElementById(id);
    if (!section) return;

    navigationState.intendedSectionId = id;
    navigationState.scrollToken += 1;
    navigationState.scrollLockUntil = Date.now() + 900;
    navigationState.userScrollCommitted = false;

    setActiveNavLinkForSection(id);
    closeMobileNavMenu();

    section.scrollIntoView({
        behavior: opts.instant ? 'auto' : 'smooth',
        block: 'start'
    });
}

/** Les chargements async ne doivent jamais déplacer le scroll du visiteur. */
function notifySectionContentLoaded() {
    /* no-op — scroll stable après interaction utilisateur */
}

// ============================================
// PROTECTION ACCÈS ADMIN
// ============================================

/**
 * Affiche la modal de connexion admin Supabase et renvoie
 * { email, password } ou null si annulé.
 */
function showAdminSupabaseModal() {
    const overlay = document.getElementById('adminModalOverlay');
    const form = document.getElementById('adminModalForm');
    const emailInput = document.getElementById('adminModalEmail');
    const input = document.getElementById('adminModalPassword');
    const toggleBtn = document.getElementById('adminModalTogglePassword');
    const cancelBtn = document.getElementById('adminModalCancel');
    if (!overlay || !form || !input || !emailInput) return Promise.resolve(null);

    return new Promise(function(resolve) {
        var settled = false;
        function setPasswordVisibility(show) {
            input.type = show ? 'text' : 'password';
            if (toggleBtn) {
                toggleBtn.innerHTML = show
                    ? '<i class="fas fa-eye-slash" aria-hidden="true"></i>'
                    : '<i class="fas fa-eye" aria-hidden="true"></i>';
                toggleBtn.setAttribute('aria-label', show ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
                toggleBtn.setAttribute('title', show ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
            }
        }
        function closeModal() {
            overlay.classList.remove('admin-modal--open');
            overlay.setAttribute('aria-hidden', 'true');
            document.body.style.overflow = '';
            emailInput.value = '';
            input.value = '';
            setPasswordVisibility(false);
        }
        function done(value) {
            if (settled) return;
            settled = true;
            closeModal();
            form.removeEventListener('submit', onSubmit);
            cancelBtn.removeEventListener('click', onCancel);
            overlay.removeEventListener('click', onOverlayClick);
            document.removeEventListener('keydown', onEscape);
            if (toggleBtn) toggleBtn.removeEventListener('click', onTogglePassword);
            resolve(value);
        }

        function onSubmit(e) {
            e.preventDefault();
            done({
                email: String(emailInput.value || '').trim(),
                password: String(input.value || '')
            });
        }
        function onCancel() { done(null); }
        function onOverlayClick(e) {
            if (e.target === overlay) done(null);
        }
        function onEscape(e) {
            if (e.key === 'Escape') done(null);
        }
        function onTogglePassword() {
            setPasswordVisibility(input.type === 'password');
        }

        form.addEventListener('submit', onSubmit);
        cancelBtn.addEventListener('click', onCancel);
        overlay.addEventListener('click', onOverlayClick);
        document.addEventListener('keydown', onEscape);
        if (toggleBtn) toggleBtn.addEventListener('click', onTogglePassword);

        setPasswordVisibility(false);
        overlay.classList.add('admin-modal--open');
        overlay.setAttribute('aria-hidden', 'false');
        emailInput.focus();
    });
}

function getAdminGateText(key, fallback) {
    const gate = translations[currentLang] && translations[currentLang].adminGate;
    if (gate && typeof gate[key] === 'string' && gate[key].trim()) return gate[key];
    return fallback;
}

/**
 * Modal de confirmation avant déconnexion admin.
 * @returns {Promise<boolean>}
 */
function showAdminLogoutConfirm() {
    const overlay = document.getElementById('adminLogoutModalOverlay');
    const titleEl = document.getElementById('adminLogoutModalTitle');
    const msgEl = document.getElementById('adminLogoutModalMessage');
    const cancelBtn = document.getElementById('adminLogoutModalCancel');
    const confirmBtn = document.getElementById('adminLogoutModalConfirm');
    if (!overlay || !titleEl || !msgEl || !cancelBtn || !confirmBtn) return Promise.resolve(false);

    titleEl.textContent = getAdminGateText('logoutTitle', 'Quitter le mode administration ?');
    msgEl.textContent = getAdminGateText('logoutMessage', '');
    cancelBtn.textContent = getAdminGateText('logoutCancel', 'Annuler');
    confirmBtn.innerHTML = '<i class="fas fa-sign-out-alt" aria-hidden="true"></i> ' + escapeHtml(getAdminGateText('logoutConfirm', 'Se déconnecter'));

    return new Promise(function (resolve) {
        var settled = false;
        function closeModal() {
            overlay.classList.remove('admin-modal--open');
            overlay.setAttribute('aria-hidden', 'true');
            document.body.style.overflow = '';
        }
        function done(confirmed) {
            if (settled) return;
            settled = true;
            closeModal();
            cancelBtn.removeEventListener('click', onCancel);
            confirmBtn.removeEventListener('click', onConfirm);
            overlay.removeEventListener('click', onOverlayClick);
            document.removeEventListener('keydown', onEscape);
            resolve(!!confirmed);
        }
        function onCancel() { done(false); }
        function onConfirm() { done(true); }
        function onOverlayClick(e) {
            if (e.target === overlay) done(false);
        }
        function onEscape(e) {
            if (e.key === 'Escape') done(false);
        }

        cancelBtn.addEventListener('click', onCancel);
        confirmBtn.addEventListener('click', onConfirm);
        overlay.addEventListener('click', onOverlayClick);
        document.addEventListener('keydown', onEscape);

        overlay.classList.add('admin-modal--open');
        overlay.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';
        cancelBtn.focus();
    });
}

/**
 * Affiche ou masque l'interface d'administration selon la session
 */
function setAdminUIVisibility(isAdmin) {
    if (!isAdminPage()) return;
    const adminOnly = document.querySelectorAll('.admin-only');
    adminOnly.forEach(el => {
        el.style.display = isAdmin ? '' : 'none';
    });
}

function openAdminUnlockFlow() {
    if (hasActiveAdminSession()) {
        if (window.__portfolioSupabaseSession) {
            setAdminFromSupabaseSession(window.__portfolioSupabaseSession);
        }
        if (isAdminPage() && typeof window.showAdminDashboard === 'function') {
            window.showAdminDashboard();
        } else {
            showToast('Mode admin déjà actif.', 'info');
        }
        return;
    }
    if (isAdminPage()) {
        if (typeof window.hideAdminDashboard === 'function') {
            window.hideAdminDashboard();
        }
        var emailEl = document.getElementById('adminInlineEmail');
        if (emailEl) emailEl.focus();
        return;
    }
    showAdminSupabaseModal().then(async function (credentials) {
        if (!credentials) return;
        if (!credentials.email || !credentials.password) {
            showToast('Email et mot de passe requis.', 'info');
            return;
        }
        if (typeof window.portfolioSbSignInWithPassword !== 'function') {
            showToast('Supabase non configuré.', 'info');
            return;
        }
        const out = await window.portfolioSbSignInWithPassword(credentials.email, credentials.password);
        if (!out || !out.ok) {
            showToast((out && out.reason) ? out.reason : 'Connexion impossible.', 'info');
            return;
        }
        if (out.session) {
            setAdminFromSupabaseSession(out.session);
        }
        showToast('Mode admin activé.', 'success');
    });
}

function logoutAdminSession() {
    supabaseAdminAuthenticated = false;
    setAdminUIVisibility(false);
    setSupabaseStripVisibility(false);
    const adminPanel = document.getElementById('adminPanel');
    const adminProjectPanel = document.getElementById('adminProjectPanel');
    const adminExperiencePanel = document.getElementById('adminExperiencePanel');
    const adminSkillsPanel = document.getElementById('adminSkillsPanel');
    if (adminPanel && !isAdminPage()) adminPanel.style.display = 'none';
    if (adminProjectPanel && !isAdminPage()) adminProjectPanel.style.display = 'none';
    if (adminExperiencePanel && !isAdminPage()) adminExperiencePanel.style.display = 'none';
    if (adminSkillsPanel && !isAdminPage()) adminSkillsPanel.style.display = 'none';
    if (typeof window.hideAdminDashboard === 'function') {
        window.hideAdminDashboard();
    }
    if (typeof window.portfolioSbSignOutAll === 'function') {
        window.portfolioSbSignOutAll();
    }
    showToast('Mode admin désactivé.', 'info');
}

function initAdminSecretAccess() {
    const mark = document.getElementById('adminSecretMark');
    let tapCount = 0;
    let tapTimer = null;
    const tapWindowMs = 2600;
    const tapsRequired = 2;

    function resetTaps() {
        tapCount = 0;
        if (tapTimer) {
            clearTimeout(tapTimer);
            tapTimer = null;
        }
    }

    function registerSecretTap() {
        tapCount += 1;
        if (tapTimer) clearTimeout(tapTimer);
        tapTimer = setTimeout(resetTaps, tapWindowMs);
        if (tapCount < tapsRequired) return;
        resetTaps();
        if (supabaseAdminAuthenticated) {
            showAdminLogoutConfirm().then(function (confirmed) {
                if (confirmed) logoutAdminSession();
            });
            return;
        }
        openAdminUnlockFlow();
    }

    if (mark) {
        mark.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            registerSecretTap();
        });
    }

    document.addEventListener('keydown', function (e) {
        if (!e.ctrlKey || !e.shiftKey || e.altKey || e.metaKey) return;
        if (e.key !== 'M' && e.key !== 'm') return;
        const tag = (e.target && e.target.tagName) ? String(e.target.tagName).toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
        e.preventDefault();
        if (supabaseAdminAuthenticated) {
            showAdminLogoutConfirm().then(function (confirmed) {
                if (confirmed) logoutAdminSession();
            });
        } else {
            openAdminUnlockFlow();
        }
    });
}

function initBackToTop() {
    const btn = document.getElementById('backToTopBtn');
    if (!btn) return;

    const revealOffset = 420;

    function updateBackToTopLabel() {
        const label = (translations[currentLang] && translations[currentLang].footer && translations[currentLang].footer.backToTop)
            ? translations[currentLang].footer.backToTop
            : (currentLang === 'en' ? 'Back to top' : 'Retour en haut');
        btn.setAttribute('aria-label', label);
        btn.setAttribute('title', label);
    }

    function onScroll() {
        const show = window.scrollY > revealOffset;
        btn.hidden = !show;
        btn.classList.toggle('back-to-top--visible', show);
    }

    btn.addEventListener('click', function () {
        window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    window.addEventListener('scroll', onScroll, { passive: true });
    updateBackToTopLabel();
    onScroll();
    window.__updateBackToTopLabel = updateBackToTopLabel;
}

function refreshAdminOnlyVisibility() {
    if (!isAdminPage()) return;
    setAdminUIVisibility(!!supabaseAdminAuthenticated);
}

function setSupabaseStripVisibility(visible) {
    if (!isAdminPage()) return;
    const strip = document.getElementById('supabaseAdminStrip');
    if (!strip) return;
    strip.style.display = 'none';
}

function setAdminFromSupabaseSession(session) {
    supabaseAdminAuthenticated = !!session;
    refreshAdminOnlyVisibility();
    refreshAdminSessionStatus(session);
    if (isAdminPage()) {
        if (session && typeof window.showAdminDashboard === 'function') {
            window.showAdminDashboard();
        } else if (!session && typeof window.hideAdminDashboard === 'function') {
            window.hideAdminDashboard();
        }
    }
}

function refreshAdminSessionStatus(session) {
    const el = document.getElementById('adminSessionStatus');
    if (!el || !isAdminPage()) return;
    const active = !!(session || window.__portfolioSupabaseSession);
    if (active) {
        const email = session && session.user && session.user.email
            ? String(session.user.email)
            : (window.__portfolioSupabaseSession && window.__portfolioSupabaseSession.user && window.__portfolioSupabaseSession.user.email
                ? String(window.__portfolioSupabaseSession.user.email)
                : 'Supabase');
        el.textContent = email;
        el.className = 'admin-session-status admin-session-status--ok';
    } else if (!isSupabaseConfigured()) {
        el.textContent = 'Supabase non configuré (supabase-config.js)';
        el.className = 'admin-session-status admin-session-status--warn';
    } else {
        el.textContent = 'Connecte-toi pour publier';
        el.className = 'admin-session-status admin-session-status--warn';
    }
}

async function ensureAdminSessionForPersist() {
    if (!isAdminPage()) return false;
    if (hasActiveAdminSession()) return true;
    if (!window.__portfolioSupabaseAuthReady) {
        await new Promise(function (resolve) {
            if (window.__portfolioSupabaseAuthReady) {
                resolve();
                return;
            }
            var timer = setTimeout(resolve, 2500);
            window.addEventListener('portfolio-supabase-auth-ready', function onReady() {
                clearTimeout(timer);
                window.removeEventListener('portfolio-supabase-auth-ready', onReady);
                resolve();
            });
        });
    }
    if (hasActiveAdminSession()) return true;
    if (typeof window.portfolioSbEnsureSession === 'function') {
        const out = await window.portfolioSbEnsureSession();
        if (out && out.ok && out.session) {
            setAdminFromSupabaseSession(out.session);
            return true;
        }
    }
    return hasActiveAdminSession();
}

/**
 * Initialise la protection admin (page /admin uniquement)
 */
function initAdminGate() {
    if (!isAdminPage()) return;
    setAdminUIVisibility(!!supabaseAdminAuthenticated);
    setSupabaseStripVisibility(false);
    refreshAdminSessionStatus(window.__portfolioSupabaseSession || null);

    if (window.__portfolioSupabaseSession) {
        setAdminFromSupabaseSession(window.__portfolioSupabaseSession);
    }

    window.addEventListener('portfolio-supabase-auth-changed', function (ev) {
        const session = ev && ev.detail ? ev.detail.session : null;
        setAdminFromSupabaseSession(session);
    });

    window.addEventListener('portfolio-supabase-auth-ready', function (ev) {
        const session = ev && ev.detail ? ev.detail.session : null;
        if (session) setAdminFromSupabaseSession(session);
        else refreshAdminSessionStatus(null);
    });
}

/**
 * Applique le thème (light | dark) et met à jour le bouton
 */
function applyTheme(theme) {
    const safeTheme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', safeTheme);
    document.body.setAttribute('data-theme', safeTheme);
    localStorage.setItem(THEME_STORAGE_KEY, safeTheme);

    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) {
        themeColorMeta.setAttribute('content', safeTheme === 'dark' ? '#121416' : '#ffffff');
    }

    const icon = document.getElementById('themeToggleIcon');
    const btn = document.getElementById('themeToggleBtn');
    if (icon) {
        icon.className = safeTheme === 'dark' ? 'fas fa-sun' : 'fas fa-moon';
    }
    if (btn) {
        const fr = currentLang === 'fr';
        const toDark = fr ? 'Activer le mode sombre' : 'Enable dark mode';
        const toLight = fr ? 'Activer le mode clair' : 'Enable light mode';
        const label = safeTheme === 'dark' ? toLight : toDark;
        btn.title = label;
        btn.setAttribute('aria-label', label);
    }
}

/**
 * Initialise le bouton de thème (clair/sombre)
 */
function initThemeToggle() {
    const btn = document.getElementById('themeToggleBtn');
    const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
    const initialTheme = savedTheme === 'dark' ? 'dark' : 'light';

    applyTheme(initialTheme);

    if (btn) {
        btn.addEventListener('click', function() {
            const isDark = document.body.getAttribute('data-theme') === 'dark';
            applyTheme(isDark ? 'light' : 'dark');
        });
    }
}

// ============================================
// INITIALISATION
// ============================================
document.addEventListener('DOMContentLoaded', function() {
    if (isAdminPage()) {
        if (typeof window.initSupabasePortfolioAuth === 'function') {
            window.initSupabasePortfolioAuth();
        } else if (typeof window.initSupabasePortfolioBar === 'function') {
            window.initSupabasePortfolioBar();
        }
        initAdminGate();
        initArticleAdmin();
        initProjectAdmin();
        initExperienceAdmin();
        initSkillsAdmin();
        initImpactAdmin();
        initInlineAdminQuickEdit();
        initArticleImageTools();
        initProjectImageTools();
        initDescriptionToolbars();
        loadProjects();
        loadExperiences();
        loadArticles();
        loadSkills();
        loadImpact();
        if (typeof window.initAdminPage === 'function') {
            window.initAdminPage();
        }
        return;
    }

    initThemeToggle();
    initBackToTop();
    initProjectDescriptionModal();
    initArticleReaderModal();
    initArticleListClickDelegation();
    initTranslations();
    initNavigation();
    initArticleFilters();
    loadProjects();
    loadExperiences();
    loadArticles();
    loadSkills();
    loadImpact();
    initSkillsHub();
    initContactForm();
    initNewsletterForm();
    initCVPreview();
    checkProfileImage();
    initScrollAnimations();
    initPortfolioBackground();
    initLanguageSelector();

    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(function() {
            syncHeroRoleLineToNameWidthSoon();
        });
    }
    window.addEventListener('popstate', function () {
        const slug = new URL(window.location.href).searchParams.get('article');
        if (!slug) closeArticleReaderModal(false);
        else tryOpenArticleFromUrl();
    });
});

// ============================================
// NAVIGATION
// ============================================

/**
 * Synchronise la hauteur de l’en-tête fixe (CSS var --header-stack-height) pour le padding du hero et le scroll.
 */
function syncHeaderStackHeight() {
    const header = document.getElementById('siteHeader');
    if (!header) return;
    const h = Math.ceil(header.getBoundingClientRect().height);
    document.documentElement.style.setProperty('--header-stack-height', `${Math.max(h, 72)}px`);
}

function getScrollMarginTop() {
    const raw = getComputedStyle(document.documentElement).getPropertyValue('--header-stack-height').trim();
    const n = parseInt(raw, 10);
    return Number.isFinite(n) ? n : 100;
}

/**
 * Aligne la fin du bloc sous-titres avec la fin du nom : .hero-identity prend la même largeur
 * que le h1 (kicker + nom), pas toute la colonne — le texte du sous-titre se termine donc au même niveau.
 */
function syncHeroRoleLineToNameWidth() {
    const title = document.querySelector('.hero-title');
    const name = document.querySelector('.hero-title-name');
    const identity = document.querySelector('.hero-identity');
    if (!title || !identity) return;
    /* Mobile : la colonne centrée utilise toute la largeur utile, pas de calage sur le h1 */
    if (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 960px)').matches) {
        identity.style.width = '';
        identity.style.maxWidth = '';
        return;
    }
    const titleRectW = Math.ceil(title.getBoundingClientRect().width);
    const titleScrollW = Math.ceil(title.scrollWidth || 0);
    const nameRectW = name ? Math.ceil(name.getBoundingClientRect().width) : 0;
    const titleW = Math.max(titleRectW, titleScrollW, nameRectW, 0);
    const parent = identity.parentElement;
    const capW = parent ? Math.ceil(parent.getBoundingClientRect().width) : titleW;
    const safeCap = Math.max(capW, 0);
    const w = Math.min(Math.max(titleW, 1), safeCap || titleW);

    // Garde-fou: si la mesure est incohérente (ex: 1px), revenir en auto.
    if (!Number.isFinite(w) || w < 120) {
        identity.style.width = '';
        identity.style.maxWidth = '';
        return;
    }
    identity.style.width = w + 'px';
    identity.style.maxWidth = w + 'px';
}

/** Recalcul après reflow (police, justify, taille du sous-titre). */
function syncHeroRoleLineToNameWidthSoon() {
    syncHeroRoleLineToNameWidth();
    requestAnimationFrame(function() {
        syncHeroRoleLineToNameWidth();
    });
}

/** Fin de frappe : texte seul (sans curseur inline) pour un justify fiable sur toutes les lignes. */
function finalizeHeroTypewriterPlainText(el, full) {
    el.textContent = full;
    el.classList.add('hero-typewriter--final');
}

/**
 * Initialise la navigation (menu hamburger, scroll, active links)
 */
function initNavigation() {
    initNavigationScrollGuard();
    const navbar = document.getElementById('navbar');
    const hamburger = document.getElementById('hamburger');
    const navMenu = document.getElementById('navMenu');
    const navLinks = document.querySelectorAll('.nav-link');

    syncHeaderStackHeight();
    syncHeroRoleLineToNameWidthSoon();
    window.addEventListener('resize', function() {
        syncHeaderStackHeight();
        syncHeroRoleLineToNameWidthSoon();
    });
    window.addEventListener('load', function() {
        if ((window.scrollY || 0) < 24) {
            syncHeaderStackHeight();
            syncHeroRoleLineToNameWidthSoon();
        } else {
            syncHeaderStackHeight();
        }
    });

    // Menu hamburger pour mobile
    if (hamburger) {
        hamburger.addEventListener('click', function() {
            hamburger.classList.toggle('active');
            const open = navMenu.classList.toggle('active');
            hamburger.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
    }

    // Fermer le menu mobile quand on clique sur un lien
    navLinks.forEach(link => {
        link.addEventListener('click', function(e) {
            const href = link.getAttribute('href') || '';
            if (href.startsWith('#') && href.length > 1) {
                e.preventDefault();
                navigateToSection(href.slice(1));
            }
        });
    });

    const brandHomeLink = document.querySelector('.nav-brand a[href="#accueil"]');
    if (brandHomeLink) {
        brandHomeLink.addEventListener('click', function(e) {
            e.preventDefault();
            navigateToSection('accueil');
        });
    }

    // Ajouter la classe 'scrolled' à la navbar au scroll
    window.addEventListener('scroll', function() {
        if (window.scrollY > 50) {
            navbar.classList.add('scrolled');
        } else {
            navbar.classList.remove('scrolled');
        }
    });

    // Mettre à jour le lien actif au scroll
    window.addEventListener('scroll', updateActiveNavLink);

    // Smooth scroll pour les ancres (hors nav-link déjà gérés)
    document.querySelectorAll('a[href^="#"]').forEach(anchor => {
        anchor.addEventListener('click', function(e) {
            if (anchor.classList.contains('nav-link')) return;
            const href = this.getAttribute('href');
            if (href !== '#' && href.length > 1) {
                e.preventDefault();
                navigateToSection(href.slice(1));
            }
        });
    });

    updateActiveNavLink();
}

/**
 * Met à jour le lien de navigation actif selon la section visible
 */
function updateActiveNavLink() {
    if (!navigationState.userScrollCommitted
        && navigationState.intendedSectionId
        && Date.now() < navigationState.scrollLockUntil) {
        setActiveNavLinkForSection(navigationState.intendedSectionId);
        return;
    }

    const sections = document.querySelectorAll('.section, .hero');
    const margin = getScrollMarginTop() + 12;
    let current = '';
    let bestScore = -Infinity;

    sections.forEach(function (section) {
        const rect = section.getBoundingClientRect();
        const visibleHeight = Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, margin);
        if (visibleHeight <= 0) return;
        const score = visibleHeight - Math.abs(rect.top - margin) * 0.35;
        if (score > bestScore) {
            bestScore = score;
            current = section.getAttribute('id') || '';
        }
    });

    if (current) {
        navigationState.intendedSectionId = current;
        setActiveNavLinkForSection(current);
    }
}

// ============================================
// CHARGEMENT DES PROJETS
// ============================================

async function mergeProjectsFromSources() {
    let fromFile = [];
    try {
        const response = await fetch('projects.json');
        if (response.ok) fromFile = await response.json();
    } catch (e) {
        /* ignore */
    }
    return mergeProjectsListsPreferLocal(getLocalProjects(), fromFile);
}

function normalizeProjectKeyPart(str) {
    return String(str || '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ');
}

function getProjectDedupKey(project) {
    if (!project || typeof project !== 'object') return '';
    if (project.titleKey && String(project.titleKey).trim()) {
        return 'project-key:' + String(project.titleKey).trim();
    }
    const demo = String(project.demo || '').trim().toLowerCase();
    if (demo && demo !== '#') return 'demo:' + demo;
    const github = String(project.github || '').trim().toLowerCase();
    if (github && github !== '#') return 'github:' + github;
    return 'project:' + normalizeProjectKeyPart(project.title || '');
}

function mergeProjectsListsPreferLocal(local, remote) {
    const map = new Map();
    (Array.isArray(remote) ? remote : []).forEach(function (p) {
        if (!p || typeof p !== 'object') return;
        map.set(getProjectDedupKey(p), Object.assign({}, p));
    });
    (Array.isArray(local) ? local : []).forEach(function (p) {
        if (!p || typeof p !== 'object') return;
        const k = getProjectDedupKey(p);
        const prev = map.get(k);
        map.set(k, prev ? Object.assign({}, prev, p) : Object.assign({}, p));
    });
    return Array.from(map.values());
}

async function fetchArticlesSeedFile() {
    try {
        const response = await fetch('articles.json');
        if (response.ok) return await response.json();
    } catch (e) {
        /* ignore */
    }
    return [];
}

async function resolveArticlesFromAllSources() {
    const remotePromise = (typeof window.fetchPortfolioBody === 'function')
        ? window.fetchPortfolioBody('articles').catch(function (e) {
            console.warn('Lecture Supabase articles:', e);
            return null;
        })
        : Promise.resolve(null);
    const [remote, file] = await Promise.all([remotePromise, fetchArticlesSeedFile()]);
    return resolveArticlesDataset({
        remote: remote,
        file: Array.isArray(file) ? file : [],
        local: getLocalArticles()
    });
}

async function mergeArticlesFromSources() {
    return resolveArticlesFromAllSources();
}

async function mergeExperiencesFromSources() {
    let fromFile = [];
    try {
        const response = await fetch('experiences.json');
        if (response.ok) fromFile = await response.json();
    } catch (e) {
        /* ignore */
    }
    return mergeExperiencesListsPreferLocal(getLocalExperiences(), fromFile);
}

async function mergeSkillsFromSources() {
    const local = getLocalSkills();
    if (hasAnySkills(local)) return cloneSkillsData(local);
    let fromFile = createEmptySkillsData();
    try {
        const response = await fetch('skills.json');
        if (response.ok) fromFile = normalizeSkillsData(await response.json());
    } catch (e) {
        /* ignore */
    }
    return cloneSkillsData(fromFile);
}

async function getPortfolioBodyForPersist(contentKey) {
    if (contentKey === 'articles' && Array.isArray(currentArticlesData)) {
        return currentArticlesData.map(function (a) { return Object.assign({}, a); });
    }
    if (contentKey === 'projects' && Array.isArray(currentProjectsData)) {
        return currentProjectsData.map(function (p) { return Object.assign({}, p); });
    }
    if (contentKey === 'experiences' && Array.isArray(currentExperiencesData)) {
        return currentExperiencesData.map(function (e) { return Object.assign({}, e); });
    }
    if (contentKey === 'skills' && currentSkillsData) {
        return cloneSkillsData(currentSkillsData);
    }
    if (contentKey === 'impact' && Array.isArray(currentImpactData)) {
        return currentImpactData.map(function (m) { return Object.assign({}, m); });
    }
    if (contentKey === 'projects') return mergeProjectsFromSources();
    if (contentKey === 'articles') return mergeArticlesFromSources();
    if (contentKey === 'experiences') return mergeExperiencesFromSources();
    if (contentKey === 'skills') return mergeSkillsFromSources();
    if (contentKey === 'impact') return mergeImpactFromSources();
    return null;
}

function syncArticlesLocalFromCurrent() {
    return setLocalArticles(currentArticlesData);
}

function syncProjectsLocalFromCurrent() {
    localStorage.setItem('portfolio-projects', JSON.stringify(currentProjectsData));
}

function syncExperiencesLocalFromCurrent() {
    localStorage.setItem('portfolio-experiences', JSON.stringify(currentExperiencesData));
}

function ensureProjectsEditableSnapshot() {
    if (!Array.isArray(currentProjectsData) || currentProjectsData.length === 0) return;
    syncProjectsLocalFromCurrent();
}

function ensureExperiencesEditableSnapshot() {
    if (!Array.isArray(currentExperiencesData) || currentExperiencesData.length === 0) return;
    syncExperiencesLocalFromCurrent();
}

function normalizeArticleRecord(article) {
    const clone = Object.assign({}, article);
    clone.slug = getArticleCanonicalSlug(clone);
    const bodyText = getArticleInternalBody(clone);
    if (!clone.content && bodyText) clone.content = bodyText;
    if (!clone.type) clone.type = bodyText ? 'direct' : 'external';
    clone.category = normalizeArticleCategory(clone.category);
    clone.is_featured = !!clone.is_featured;
    if (clone.is_featured && Number.isFinite(Number(clone.display_order))) {
        clone.display_order = Number(clone.display_order);
    } else if (!clone.is_featured) {
        delete clone.display_order;
    }
    return clone;
}

function countFeaturedArticles(articles) {
    return (Array.isArray(articles) ? articles : []).filter(function (a) {
        return a && a.is_featured;
    }).length;
}

function getFeaturedArticlesSorted(articles) {
    return (Array.isArray(articles) ? articles : [])
        .filter(function (a) { return a && a.is_featured; })
        .sort(function (a, b) {
            const ao = Number(a.display_order) || 999;
            const bo = Number(b.display_order) || 999;
            if (ao !== bo) return ao - bo;
            return sortArticlesByPublicationDateDesc(a, b);
        });
}

function normalizeFeaturedDisplayOrders(articles) {
    getFeaturedArticlesSorted(articles).forEach(function (article, index) {
        article.display_order = index + 1;
    });
}

function sortArticlesForDisplay(a, b) {
    return sortArticlesByPublicationDateDesc(a, b);
}

function toggleArticleFeaturedAtIndex(articles, index) {
    const next = (Array.isArray(articles) ? articles : []).slice();
    const article = next[index];
    if (!article) return { articles: next, blocked: false };
    if (!article.is_featured && countFeaturedArticles(next) >= MAX_FEATURED_ARTICLES) {
        return { articles: next, blocked: true };
    }
    article.is_featured = !article.is_featured;
    if (article.is_featured) {
        const maxOrder = getFeaturedArticlesSorted(next).reduce(function (max, item) {
            return Math.max(max, Number(item.display_order) || 0);
        }, 0);
        article.display_order = maxOrder + 1;
    } else {
        delete article.display_order;
        normalizeFeaturedDisplayOrders(next);
    }
    return { articles: next, blocked: false };
}

function moveFeaturedArticleAtIndex(articles, index, direction) {
    const next = (Array.isArray(articles) ? articles : []).slice();
    const article = next[index];
    if (!article || !article.is_featured) return next;
    const featured = getFeaturedArticlesSorted(next);
    const articleKey = getArticleDedupKey(article);
    const pos = featured.findIndex(function (a) {
        return getArticleDedupKey(a) === articleKey;
    });
    if (pos < 0) return next;
    const swapPos = direction === 'up' ? pos - 1 : pos + 1;
    if (swapPos < 0 || swapPos >= featured.length) return next;
    const orderA = Number(featured[pos].display_order) || (pos + 1);
    const orderB = Number(featured[swapPos].display_order) || (swapPos + 1);
    const keyA = getArticleDedupKey(featured[pos]);
    const keyB = getArticleDedupKey(featured[swapPos]);
    next.forEach(function (item) {
        const key = getArticleDedupKey(item);
        if (key === keyA) item.display_order = orderB;
        if (key === keyB) item.display_order = orderA;
    });
    return next;
}

function setCurrentArticlesDataset(articles, options) {
    const opts = options || {};
    const deduped = dedupeArticlesByKey(Array.isArray(articles) ? articles : []);
    const normalized = deduped.map(normalizeArticleRecord);
    currentArticlesData = normalized.sort(sortArticlesForDisplay);
    if (opts.syncCache !== false) {
        return syncArticlesLocalFromCurrent();
    }
    return { ok: true, skipped: true };
}

/** Enregistre une modification admin et annule les chargements articles obsolètes en cours. */
function commitArticlesDataset(articles) {
    if (isAdminPage()) {
        contentLoadGeneration.articles++;
    }
    return setCurrentArticlesDataset(articles);
}

function setCurrentProjectsDataset(projects) {
    currentProjectsData = (Array.isArray(projects) ? projects : []).map(function (p) {
        return Object.assign({}, p);
    });
    syncProjectsLocalFromCurrent();
}

function setCurrentExperiencesDataset(experiences) {
    currentExperiencesData = (Array.isArray(experiences) ? experiences : []).map(function (e) {
        return Object.assign({}, e);
    });
    syncExperiencesLocalFromCurrent();
}

/**
 * Pousse le contenu affiché (current*Data) vers Supabase si l’admin est connecté.
 * @param {'projects'|'articles'|'experiences'|'skills'} contentKey
 * @returns {Promise<{ok:boolean, reason?:string}>}
 */
async function notifySupabasePortfolioPersist(contentKey) {
    if (!isAdminPage()) return pushPortfolioContent(contentKey);
    // L'un après l'autre : une annulation ne peut pas être doublée par la suppression qu'elle annule.
    adminPersistQueue = adminPersistQueue.then(async function () {
        announceAdminPersist(contentKey, 'saving');
        const res = await pushPortfolioContent(contentKey).catch(function (err) {
            return { ok: false, reason: (err && err.message) || 'erreur' };
        });
        announceAdminPersist(contentKey, res && res.ok ? 'saved' : 'failed');
        return res;
    });
    return adminPersistQueue;
}
let adminPersistQueue = Promise.resolve();

function announceAdminPersist(contentKey, state) {
    window.dispatchEvent(new CustomEvent('admin-persist', { detail: { key: contentKey, state: state } }));
}

async function pushPortfolioContent(contentKey) {
    function persistMsg(message, type, duration) {
        if (isAdminPage()) notifyUser(message, type, duration);
        else showToast(message, type, duration);
    }
    if (typeof window.persistPortfolioContentToSupabase !== 'function') {
        persistMsg('Supabase non disponible (script manquant).', 'info', 5000);
        return { ok: false, reason: 'no_client_fn' };
    }
    if (!isSupabaseConfigured()) {
        persistMsg('Supabase non configuré. Remplissez supabase-config.js pour publier sur le site.', 'info', 6000);
        return { ok: false, reason: 'no_client' };
    }
    const sessionOk = await ensureAdminSessionForPersist();
    if (!sessionOk) {
        persistMsg('Connecte-toi pour publier sur le site.', 'info', 6000);
        return { ok: false, reason: 'no_admin' };
    }
    // Le contenu en ligne n'a pas pu être lu : publier écraserait la base avec une copie peut-être ancienne.
    if (isAdminPage() && typeof window.isAdminContentUnread === 'function' && window.isAdminContentUnread(contentKey)
        && !confirm('Le contenu en ligne n’a pas pu être lu au chargement. Publier maintenant peut remplacer la version du site par une copie plus ancienne.\n\nPublier quand même ?')) {
        persistMsg('Non publié. Rechargez la page, puis recommencez.', 'info', 7000);
        return { ok: false, reason: 'unread' };
    }
    try {
        const body = await getPortfolioBodyForPersist(contentKey);
        if (!body) {
            persistMsg('Rien à enregistrer pour ' + contentKey + '.', 'info');
            return { ok: false, reason: 'no_body' };
        }
        const res = await window.persistPortfolioContentToSupabase(contentKey, body);
        if (!res) {
            persistMsg('Supabase : aucune réponse.', 'info');
            return { ok: false, reason: 'no_response' };
        }
        if (res.ok) {
            if (typeof window.invalidatePortfolioBodyCache === 'function') {
                window.invalidatePortfolioBodyCache(contentKey);
            }
            // Sur /admin, le voyant en haut de page l'indique déjà
            if (!isAdminPage()) showToast('Publié sur le site.', 'success', 3000);
        } else if (res.reason === 'no_session') {
            persistMsg('Session expirée. Reconnecte-toi pour publier.', 'info', 6000);
        } else if (res.reason === 'no_client') {
            persistMsg('Supabase non configuré. Remplissez supabase-config.js.', 'info', 6000);
        } else {
            persistMsg('Non publié : ' + res.reason, 'info', 6000);
        }
        return res;
    } catch (err) {
        console.warn('Supabase persist', err);
        const msg = (err && err.message) ? err.message : 'échec de synchronisation';
        persistMsg('Erreur réseau Supabase : ' + msg, 'info', 6000);
        return { ok: false, reason: msg };
    }
}

/**
 * Charge les projets depuis projects.json et localStorage, puis les affiche
 */
/** Projets et liens qui complètent la base, sans jamais remplacer ce qui est saisi dans l'admin. */
async function addCuratedProjects(projects) {
    if (isAdminPage()) return projects;
    let extra;
    try {
        const response = await fetch('projects-more.json');
        if (!response.ok) return projects;
        extra = await response.json();
    } catch (e) {
        return projects;
    }
    const cleanUrl = function (url) { return String(url || '').trim().toLowerCase().replace(/\/+$/, ''); };
    // Clé = lien de démo encore enregistré dans la base : le corriger dans l'admin désactive la mise à jour.
    const updates = extra.updates || {};
    const list = projects.map(function (p) {
        return Object.assign({}, p, updates[cleanUrl(p.demo)]);
    });
    (extra.projects || []).forEach(function (p) {
        const known = projects.some(function (q) {
            return normalizeProjectKeyPart(q.title) === normalizeProjectKeyPart(p.title) || cleanUrl(q.github) === cleanUrl(p.github);
        });
        if (!known) list.splice(Math.min(p.position, list.length), 0, p);
    });
    return list;
}

async function loadProjects() {
    const projectsGrid = document.getElementById('projectsGrid');
    const loadGen = ++contentLoadGeneration.projects;

    try {
        let allProjects = [];
        let usedSupabase = false;
        if (typeof window.fetchPortfolioBody === 'function') {
            try {
                const remote = await window.fetchPortfolioBody('projects');
                if (Array.isArray(remote) && remote.length > 0) {
                    allProjects = mergeProjectsListsPreferLocal(getLocalProjects(), remote);
                    usedSupabase = true;
                }
            } catch (e) {
                console.warn('Lecture Supabase projects:', e);
            }
        }
        if (!usedSupabase) {
            let projectsFromFile = [];
            try {
                const response = await fetch('projects.json');
                if (response.ok) {
                    projectsFromFile = await response.json();
                }
            } catch (e) {
                console.warn('Fichier projects.json non disponible, utilisation des projets locaux uniquement.');
            }
            const localProjects = getLocalProjects();
            allProjects = mergeProjectsListsPreferLocal(localProjects, projectsFromFile);
        }
        
        if (allProjects.length === 0) {
            currentProjectsData = [];
            if (projectsGrid) {
                const noProjectsText = (translations[currentLang] && translations[currentLang].projects && translations[currentLang].projects.noProjects)
                    ? translations[currentLang].projects.noProjects
                    : 'Aucun projet disponible pour le moment.';
                projectsGrid.innerHTML = `<p class="loading">${noProjectsText}</p>`;
            }
            if (isAdminPage() && typeof updateLocalProjectsList === 'function') {
                updateLocalProjectsList();
            }
            if (loadGen === contentLoadGeneration.projects) notifySectionContentLoaded();
            return;
        }

        const deduped = await addCuratedProjects(mergeProjectsListsPreferLocal([], allProjects));
        if (loadGen !== contentLoadGeneration.projects) return;

        currentProjectsData = deduped.map(function (p) { return { ...p }; });
        if (projectsGrid) {
            projectsGrid.innerHTML = '';
            deduped.forEach(function(project, index) {
                const projectCard = createProjectCard(project, index);
                projectsGrid.appendChild(projectCard);
            });
            refreshAdminOnlyVisibility();
        }
        if (isAdminPage() && typeof updateLocalProjectsList === 'function') {
            updateLocalProjectsList();
        }
        notifySectionContentLoaded();
        
    } catch (error) {
        console.error('Erreur lors du chargement des projets:', error);
        if (projectsGrid) {
            projectsGrid.innerHTML = `
                <p class="loading" style="color: #ef4444;">
                    Erreur lors du chargement des projets. 
                    Vérifiez que le fichier projects.json existe et est valide.
                </p>
            `;
        }
    }
}

/**
 * Récupère les projets stockés dans localStorage
 */
function getLocalProjects() {
    try {
        const stored = localStorage.getItem('portfolio-projects');
        return stored ? JSON.parse(stored) : [];
    } catch (error) {
        console.error('Erreur lors de la lecture des projets locaux:', error);
        return [];
    }
}

/**
 * Sauvegarde un projet dans localStorage
 */
function saveLocalProject(project) {
    const projects = getLocalProjects();
    projects.push(project);
    localStorage.setItem('portfolio-projects', JSON.stringify(projects));
}

/**
 * Supprime tous les projets locaux
 */
function clearLocalProjects() {
    localStorage.removeItem('portfolio-projects');
}

/**
 * Exporte tous les projets (JSON + localStorage) en fichier JSON
 */
function exportProjects() {
    const localProjects = getLocalProjects();
    fetch('projects.json')
        .then(response => response.ok ? response.json() : [])
        .then(projectsFromFile => {
            const allProjects = [...localProjects, ...projectsFromFile];
            const dataStr = JSON.stringify(allProjects, null, 2);
            const blob = new Blob([dataStr], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'projects.json';
            a.click();
            URL.revokeObjectURL(url);
        })
        .catch(() => {
            const dataStr = JSON.stringify(localProjects, null, 2);
            const blob = new Blob([dataStr], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'projects.json';
            a.click();
            URL.revokeObjectURL(url);
        });
}

/**
 * Traduit un contenu saisi dans l'admin s'il a une entrée dans content-translations.json.
 * La clé est le texte source : si le texte change dans l'admin, c'est le nouveau texte qui s'affiche.
 */
function localizeContent(text) {
    if (!text || isAdminPage()) return text;
    const pack = contentTranslations[currentLang] || {};
    return pack[String(text).replace(/\s+/g, ' ').trim()] || text;
}

/**
 * Crée une carte de projet à partir des données JSON
 * @param {Object} project - Données du projet
 * @returns {HTMLElement} - Élément HTML de la carte projet
 */
function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function escapeAttr(str) {
    if (str == null) return '';
    return String(str).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

/**
 * Lit une chaîne dans translations[currentLang] via un chemin « a.b.c ».
 * @param {string} path
 * @returns {string|null}
 */
function getTranslationStringByPath(path, langOverride) {
    if (!path || typeof path !== 'string') return null;
    const keys = path.split('.').filter(Boolean);
    let node = translations[langOverride || currentLang];
    for (let i = 0; i < keys.length; i++) {
        if (!node || typeof node !== 'object' || node[keys[i]] === undefined) {
            return null;
        }
        node = node[keys[i]];
    }
    return typeof node === 'string' ? node : null;
}

/**
 * Texte projet : clé i18n (titleKey / contributionsKey / descriptionKey) ou champ brut.
 * @param {Object} project
 * @param {'title'|'contributions'|'description'} fieldName
 * @returns {string}
 */
function resolveProjectTextField(project, fieldName) {
    const keyPath = project[fieldName + 'Key'];
    if (keyPath && typeof keyPath === 'string') {
        const fromPack = getTranslationStringByPath(keyPath.trim());
        if (fromPack) return fromPack.trim();
    }
    const value = project[fieldName];
    const raw = value && typeof value === 'object' ? (value[currentLang] || value.fr) : value;
    if (raw != null && String(raw).trim()) return String(raw).trim();
    return '';
}

function resolveProjectTitle(project) {
    return resolveProjectTextField(project, 'title') || 'Projet';
}

let projectDescModalReturnFocus = null;

function projectDescModalOnKeydown(e) {
    if (e.key === 'Escape') {
        e.preventDefault();
        closeProjectDescriptionModal();
    }
}

function initProjectDescriptionModal() {
    const overlay = document.getElementById('projectDescModalOverlay');
    if (!overlay) return;
    overlay.addEventListener('click', function (e) {
        if (e.target === overlay) {
            closeProjectDescriptionModal();
        }
    });
    const closeBtn = document.getElementById('projectDescModalClose');
    if (closeBtn) {
        closeBtn.addEventListener('click', function (e) {
            e.preventDefault();
            closeProjectDescriptionModal();
        });
    }
}

function openProjectDescriptionModal(projectTitle, contributionsHtml, descriptionHtml, contributionsHeadingOverride) {
    const overlay = document.getElementById('projectDescModalOverlay');
    const titleEl = document.getElementById('projectDescModalTitle');
    const bodyEl = document.getElementById('projectDescModalBody');
    const closeBtn = document.getElementById('projectDescModalClose');
    if (!overlay || !titleEl || !bodyEl) return;

    const alreadyOpen = overlay.classList.contains('project-desc-modal--open');
    if (alreadyOpen) {
        document.removeEventListener('keydown', projectDescModalOnKeydown);
    } else {
        projectDescModalReturnFocus = document.activeElement;
    }

    const tProj = translations[currentLang] && translations[currentLang].projects;
    titleEl.textContent = projectTitle || '';

    const contributionsHeading = (contributionsHeadingOverride && String(contributionsHeadingOverride).trim())
        ? String(contributionsHeadingOverride).trim()
        : ((tProj && tProj.contributionsTitle) ? tProj.contributionsTitle : 'Mes contributions');
    const descriptionHeading = (tProj && tProj.descriptionSectionTitle) ? tProj.descriptionSectionTitle : 'Description';

    const sections = [];
    if (descriptionHtml) {
        sections.push(`<div class="project-desc-modal-section"><h4 class="project-desc-modal-block-title">${escapeHtml(descriptionHeading)}</h4><div class="project-desc-modal-block description-block">${descriptionHtml}</div></div>`);
    }
    if (contributionsHtml) {
        sections.push(`<div class="project-desc-modal-section"><h4 class="project-desc-modal-block-title">${escapeHtml(contributionsHeading)}</h4><div class="project-desc-modal-block description-block">${contributionsHtml}</div></div>`);
    }
    bodyEl.innerHTML = sections.join('');

    if (closeBtn) {
        closeBtn.setAttribute('aria-label', (tProj && tProj.closeDescription) ? tProj.closeDescription : 'Fermer');
    }

    overlay.classList.add('project-desc-modal--open');
    overlay.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', projectDescModalOnKeydown);
    if (closeBtn) {
        closeBtn.focus();
    }
}

function closeProjectDescriptionModal() {
    const overlay = document.getElementById('projectDescModalOverlay');
    if (!overlay || !overlay.classList.contains('project-desc-modal--open')) {
        return;
    }
    overlay.classList.remove('project-desc-modal--open');
    overlay.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    const bodyEl = document.getElementById('projectDescModalBody');
    if (bodyEl) {
        bodyEl.innerHTML = '';
    }
    const titleEl = document.getElementById('projectDescModalTitle');
    if (titleEl) {
        titleEl.textContent = '';
    }
    document.removeEventListener('keydown', projectDescModalOnKeydown);
    const ref = projectDescModalReturnFocus;
    projectDescModalReturnFocus = null;
    if (ref && typeof ref.focus === 'function') {
        try {
            ref.focus();
        } catch (err) {
            /* ignore */
        }
    }
}

function getArticleEngagementStore() {
    try {
        const raw = localStorage.getItem(ARTICLE_ENGAGEMENT_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_err) {
        return {};
    }
}

function setArticleEngagementStore(store) {
    try {
        localStorage.setItem(ARTICLE_ENGAGEMENT_STORAGE_KEY, JSON.stringify(store || {}));
    } catch (_err) {
        // ignore
    }
}

function getArticleEngagement(slug) {
    const all = getArticleEngagementStore();
    const key = String(slug || '').trim();
    const fallback = { likes: 0, reactions: {}, comments: [] };
    if (!key || !all[key]) return fallback;
    return Object.assign({}, fallback, all[key]);
}

function isAdminUnlocked() {
    return isAdminPage() && hasActiveAdminSession();
}

async function fetchArticleEngagement(slug) {
    const key = String(slug || '').trim();
    if (!key) return { likes: 0, reactions: {}, comments: [] };
    if (articleEngagementCache[key]) return articleEngagementCache[key];
    if (typeof window.fetchArticleEngagementFromSupabase === 'function') {
        const remote = await window.fetchArticleEngagementFromSupabase(key);
        if (remote && remote.ok && remote.data) {
            const state = normalizeArticleEngagement(remote.data);
            articleEngagementCache[key] = state;
            return state;
        }
    }
    const local = getArticleEngagement(key);
    articleEngagementCache[key] = local;
    return local;
}

function normalizeArticleEngagement(data) {
    return {
        likes: Number(data.likes) || 0,
        reactions: (data.reactions && typeof data.reactions === 'object') ? data.reactions : {},
        comments: Array.isArray(data.comments) ? data.comments : []
    };
}

/**
 * Enregistre une action (like, reaction, comment, deleteComment) puis rafraîchit l'article.
 * Sans Supabase configuré (site en local), applique `localUpdater` dans le navigateur.
 * @returns {Promise<boolean>} true si l'action est enregistrée
 */
async function sendArticleEngagement(slug, action, params, localUpdater) {
    const key = String(slug || '').trim();
    if (!key) return false;
    let out = { ok: false, reason: 'no_client' };
    if (typeof window.sendArticleEngagementToSupabase === 'function') {
        try {
            out = await window.sendArticleEngagementToSupabase(action, Object.assign({ p_slug: key }, params));
        } catch (err) {
            out = { ok: false, reason: (err && err.message) || 'network' };
        }
    }
    if (out.ok && out.data) {
        articleEngagementCache[key] = normalizeArticleEngagement(out.data);
    } else if (out.reason === 'no_client') {
        const next = localUpdater(await fetchArticleEngagement(key));
        articleEngagementCache[key] = next;
        const all = getArticleEngagementStore();
        all[key] = next;
        setArticleEngagementStore(all);
    } else {
        console.warn('[Engagement]', out.reason);
        showToast(/too_fast/.test(out.reason || '')
            ? 'Trop de commentaires en peu de temps. Réessayez dans une minute.'
            : 'Action non enregistrée. Réessayez plus tard.', 'error');
        return false;
    }
    if (currentReaderArticleSlug === key) renderReaderEngagement(key);
    return true;
}

function renderArticleComments(comments) {
    const listEl = document.getElementById('articleCommentsList');
    if (!listEl) return;
    const arr = Array.isArray(comments) ? comments : [];
    if (!arr.length) {
        listEl.innerHTML = '<p class="description-para">Aucun commentaire pour le moment.</p>';
        return;
    }
    const canModerate = isAdminUnlocked();
    listEl.innerHTML = arr.map(function (c, idx) {
        const cid = c && c.id ? String(c.id) : `legacy-${idx}`;
        const deleteBtn = canModerate
            ? `<button type="button" class="article-comment-delete" data-comment-id="${escapeAttr(cid)}" title="Supprimer ce commentaire"><i class="fas fa-trash"></i></button>`
            : '';
        return `
            <div class="article-comment-item">
                <div class="article-comment-head">
                    <strong>${escapeHtml(c.name || 'Lecteur')}</strong>
                    <span>${escapeHtml(c.date || '')}</span>
                    ${deleteBtn}
                </div>
                <div>${escapeHtml(c.text || '')}</div>
            </div>
        `;
    }).join('');
}

async function renderReaderEngagement(slug) {
    const likeCountEl = document.getElementById('articleLikeCount');
    const reactionsWrap = document.getElementById('articleReactions');
    const data = await fetchArticleEngagement(slug);
    if (likeCountEl) likeCountEl.textContent = String(data.likes || 0);
    if (reactionsWrap) {
        reactionsWrap.querySelectorAll('.reaction-btn[data-emoji]').forEach(function (btn) {
            const emoji = btn.getAttribute('data-emoji');
            const count = data.reactions && data.reactions[emoji] ? data.reactions[emoji] : 0;
            btn.setAttribute('title', count > 0 ? `${emoji} ${count}` : emoji);
        });
    }
    renderArticleComments(data.comments || []);
}

/**
 * Contenu markdown principal (admin / JSON : souvent `content`, parfois `body` selon la source).
 */
function getArticleInternalBody(article) {
    if (!article || typeof article !== 'object') return '';
    const c = article.content;
    if (c != null && String(c).trim()) return String(c).trim();
    const b = article.body;
    if (b != null && String(b).trim()) return String(b).trim();
    return '';
}

function articleContentHtml(article) {
    const full = getArticleInternalBody(article);
    if (full) return markdownToHtml(full);
    const legacy = article && article.description && String(article.description).trim() ? String(article.description).trim() : '';
    if (legacy) return markdownToHtml(legacy);
    return '<p class="description-para article-empty-state">Le contenu de cet article n’est pas encore disponible.</p>';
}

function setArticleReaderPageOpen(isOpen) {
    const page = document.getElementById('articlePageSection');
    if (!page) return;
    if (isOpen) {
        const header = document.getElementById('siteHeader');
        if (header && header.parentNode && header.nextElementSibling !== page) {
            header.insertAdjacentElement('afterend', page);
        }
    }
    page.style.display = isOpen ? '' : 'none';
    document.body.classList.toggle('article-page-open', !!isOpen);
    if (isOpen) window.scrollTo({ top: 0, behavior: 'auto' });
}

function initArticleReaderModal() {
    const page = document.getElementById('articlePageSection');
    if (!page) return;
    const closeBtn = document.getElementById('articleReaderClose');
    if (closeBtn) {
        closeBtn.addEventListener('click', function (e) {
            e.preventDefault();
            closeArticleReaderModal(true);
        });
    }
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') closeArticleReaderModal(true);
    });
    const shareBtn = document.getElementById('articleReaderShareBtn');
    const shareLinkEl = document.getElementById('articleReaderShareLink');
    const likeBtn = document.getElementById('articleLikeBtn');
    const reactionsWrap = document.getElementById('articleReactions');
    const commentForm = document.getElementById('articleCommentForm');
    const commentInput = document.getElementById('articleCommentInput');
    const commentName = document.getElementById('articleCommentName');
    const commentsList = document.getElementById('articleCommentsList');
    if (shareBtn) {
        shareBtn.addEventListener('click', async function () {
            const url = shareBtn.getAttribute('data-share-url') || window.location.href;
            try {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    await navigator.clipboard.writeText(url);
                    showToast('Lien copié !', 'success');
                }
            } catch (err) {
                showToast('Impossible de copier automatiquement.', 'info');
            }
        });
    }
    if (shareLinkEl) {
        shareLinkEl.addEventListener('click', function () {
            shareLinkEl.select();
        });
    }
    if (likeBtn) {
        likeBtn.addEventListener('click', function () {
            if (!currentReaderArticleSlug) return;
            sendArticleEngagement(currentReaderArticleSlug, 'like', {}, function (state) {
                return Object.assign({}, state, { likes: (state.likes || 0) + 1 });
            });
        });
    }
    if (reactionsWrap) {
        reactionsWrap.addEventListener('click', function (e) {
            const btn = e.target.closest('.reaction-btn[data-emoji]');
            if (!btn || !currentReaderArticleSlug) return;
            const emoji = btn.getAttribute('data-emoji');
            sendArticleEngagement(currentReaderArticleSlug, 'reaction', { p_emoji: emoji }, function (state) {
                const reactions = Object.assign({}, state.reactions || {});
                reactions[emoji] = (reactions[emoji] || 0) + 1;
                return Object.assign({}, state, { reactions: reactions });
            });
        });
    }
    if (commentForm) {
        commentForm.addEventListener('submit', function (e) {
            e.preventDefault();
            if (!currentReaderArticleSlug) return;
            const txt = commentInput ? commentInput.value.trim() : '';
            if (!txt) return;
            const name = commentName && commentName.value.trim() ? commentName.value.trim() : 'Lecteur';
            sendArticleEngagement(currentReaderArticleSlug, 'comment', { p_name: name, p_text: txt }, function (state) {
                const comment = {
                    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
                    name: name,
                    text: txt,
                    date: new Date().toLocaleString()
                };
                return Object.assign({}, state, { comments: [comment].concat(state.comments || []) });
            }).then(function (saved) {
                if (!saved) return;
                if (commentInput) commentInput.value = '';
                showToast('Commentaire publié.', 'success');
            });
        });
    }
    if (commentsList) {
        commentsList.addEventListener('click', function (e) {
            const btn = e.target.closest('.article-comment-delete[data-comment-id]');
            if (!btn || !currentReaderArticleSlug) return;
            if (!isAdminUnlocked()) {
                showToast('Mode admin requis pour modérer.', 'info');
                return;
            }
            const commentId = btn.getAttribute('data-comment-id');
            sendArticleEngagement(currentReaderArticleSlug, 'deleteComment', { p_comment_id: commentId }, function (state) {
                const next = (state.comments || []).filter(function (c, idx) {
                    const cid = c && c.id ? String(c.id) : `legacy-${idx}`;
                    return cid !== commentId;
                });
                return Object.assign({}, state, { comments: next });
            }).then(function (saved) {
                if (saved) showToast('Commentaire supprimé.', 'success');
            });
        });
    }
}

/**
 * Ouverture du lecteur au clic (délégation : évite les soucis de sélecteur CSS / slug et les re-rendus).
 */
function initArticleListClickDelegation() {
    const list = document.getElementById('articlesList');
    if (!list || list.dataset.articleDelegationBound === '1') return;
    list.dataset.articleDelegationBound = '1';
    list.addEventListener('click', function (e) {
        const a = e.target.closest('a.article-link-internal[data-article-slug]');
        if (!a || !list.contains(a)) return;
        e.preventDefault();
        const slugAttr = a.getAttribute('data-article-slug');
        if (!slugAttr || !Array.isArray(currentArticlesData)) return;
        const normalized = normalizeArticleSlug(slugAttr);
        const article = currentArticlesData.find(function (art) {
            return getArticleCanonicalSlug(art) === normalized;
        });
        if (!article || !getArticleInternalBody(article)) return;
        openArticleReaderModal(article, true);
    });
}

function openArticleReaderModal(article, pushHistory) {
    const page = document.getElementById('articlePageSection');
    const titleEl = document.getElementById('articleReaderTitle');
    const dateEl = document.getElementById('articleReaderDate');
    const bodyEl = document.getElementById('articleReaderBody');
    const shareBtn = document.getElementById('articleReaderShareBtn');
    const shareLinkEl = document.getElementById('articleReaderShareLink');
    const closeBtn = document.getElementById('articleReaderClose');
    if (!page || !titleEl || !bodyEl) return;
    articleReaderReturnFocus = document.activeElement;
    titleEl.textContent = article.title || '';
    const dateText = article.date ? formatArticleDisplayDate(article) : '';
    const relativeText = article.date ? formatArticleRelativeDate(article) : '';
    const authorPrefix = currentLang === 'en' ? 'By' : 'Par';
    const authorText = article.author ? (authorPrefix + ' ' + article.author) : '';
    const dateLine = [relativeText, dateText].filter(Boolean).join(' · ');
    dateEl.textContent = [dateLine, authorText].filter(Boolean).join(' — ');
    const img = article.image
        ? `<img src="${escapeAttr(article.image)}" alt="${escapeAttr(article.title || 'Article')}" class="article-cover-image" decoding="async" fetchpriority="high">`
        : '';
    bodyEl.innerHTML = `${img}${articleContentHtml(article)}`;
    const shareUrl = getArticleShareUrl(article);
    if (shareBtn) shareBtn.setAttribute('data-share-url', shareUrl);
    if (shareLinkEl) shareLinkEl.value = shareUrl;
    currentReaderArticleSlug = getArticleCanonicalSlug(article);
    renderReaderEngagement(currentReaderArticleSlug);
    setArticleReaderPageOpen(true);
    if (pushHistory) {
        history.pushState({ articleSlug: getArticleCanonicalSlug(article) }, '', shareUrl);
    }
    if (closeBtn) closeBtn.focus();
}

function closeArticleReaderModal(popHistory) {
    const page = document.getElementById('articlePageSection');
    if (!page || page.style.display === 'none') return;
    setArticleReaderPageOpen(false);
    const bodyEl = document.getElementById('articleReaderBody');
    if (bodyEl) bodyEl.innerHTML = '';
    currentReaderArticleSlug = null;
    if (popHistory) {
        const url = new URL(window.location.href);
        if (url.searchParams.has('article')) {
            url.searchParams.delete('article');
            history.pushState({}, '', url.pathname + (url.search ? '?' + url.searchParams.toString() : '') + url.hash);
        }
    }
    const ref = articleReaderReturnFocus;
    articleReaderReturnFocus = null;
    if (ref && typeof ref.focus === 'function') {
        try { ref.focus(); } catch (e) { /* ignore */ }
    }
}

function tryOpenArticleFromUrl() {
    const raw = new URL(window.location.href).searchParams.get('article');
    if (!raw || !Array.isArray(currentArticlesData) || currentArticlesData.length === 0) return;
    const normalized = normalizeArticleSlug(raw);
    let match = currentArticlesData.find(function (a) {
        return getArticleCanonicalSlug(a) === normalized;
    });
    if (!match) {
        match = currentArticlesData.find(function (a) {
            return slugifyArticleTitle(a.title || '') === normalized;
        });
    }
    if (match && getArticleInternalBody(match)) {
        openArticleReaderModal(match, false);
    } else {
        setArticleReaderPageOpen(false);
    }
}

function sanitizeTechLabel(tech) {
    return String(tech || '')
        .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u200d]/gu, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function getProjectImageFromForm() {
    if (window.__projectImageDataUrl && String(window.__projectImageDataUrl).trim()) {
        return String(window.__projectImageDataUrl).trim();
    }
    const urlEl = document.getElementById('projectImageUrl');
    if (urlEl && urlEl.value.trim()) {
        return urlEl.value.trim();
    }
    return null;
}

function setProjectImagePreview(src, statusMsg) {
    const wrap = document.getElementById('projectImagePreviewWrap');
    const img = document.getElementById('projectImagePreview');
    const statusEl = document.getElementById('projectImageStatus');
    if (statusEl && statusMsg) {
        statusEl.textContent = statusMsg;
    }
    if (!wrap || !img) return;
    if (src && String(src).trim()) {
        img.src = src;
        wrap.hidden = false;
    } else {
        img.removeAttribute('src');
        wrap.hidden = true;
    }
}

function resetProjectImageFormState() {
    window.__projectImageDataUrl = '';
    const fileInput = document.getElementById('projectImageFile');
    const urlEl = document.getElementById('projectImageUrl');
    const statusEl = document.getElementById('projectImageStatus');
    if (fileInput) fileInput.value = '';
    if (urlEl) urlEl.value = '';
    if (statusEl) {
        statusEl.textContent = 'Importe une image ou colle son adresse ci-dessous.';
    }
    setProjectImagePreview('');
}

function initProjectImageTools() {
    const fileInput = document.getElementById('projectImageFile');
    const urlEl = document.getElementById('projectImageUrl');
    if (!fileInput) return;
    window.__projectImageDataUrl = '';

    fileInput.addEventListener('change', function () {
        const file = fileInput.files && fileInput.files[0];
        if (!file) {
            window.__projectImageDataUrl = '';
            setProjectImagePreview(getProjectImageFromForm() || '', 'Aucun fichier sélectionné.');
            return;
        }
        if (!file.type || !file.type.startsWith('image/')) {
            window.__projectImageDataUrl = '';
            setProjectImagePreview('', 'Le fichier sélectionné n’est pas une image.');
            return;
        }
        const reader = new FileReader();
        reader.onload = function () {
            window.__projectImageDataUrl = String(reader.result || '');
            if (urlEl) urlEl.value = '';
            setProjectImagePreview(window.__projectImageDataUrl, 'Image importée — prête pour enregistrement.');
        };
        reader.onerror = function () {
            setProjectImagePreview('', 'Erreur lors de l’import de l’image.');
        };
        reader.readAsDataURL(file);
    });

    if (urlEl) {
        urlEl.addEventListener('input', function () {
            if (urlEl.value.trim()) {
                window.__projectImageDataUrl = '';
                if (fileInput) fileInput.value = '';
                setProjectImagePreview(urlEl.value.trim(), 'Aperçu depuis l’URL.');
            } else {
                setProjectImagePreview('');
            }
        });
    }
}

function loadProjectImageIntoForm(imageValue) {
    const urlEl = document.getElementById('projectImageUrl');
    const fileInput = document.getElementById('projectImageFile');
    const img = imageValue != null ? String(imageValue).trim() : '';
    window.__projectImageDataUrl = '';
    if (fileInput) fileInput.value = '';
    if (!img) {
        if (urlEl) urlEl.value = '';
        setProjectImagePreview('', 'Importe une image ou colle son adresse ci-dessous.');
        return;
    }
    if (img.indexOf('data:image/') === 0) {
        window.__projectImageDataUrl = img;
        if (urlEl) urlEl.value = '';
        setProjectImagePreview(img, 'Image déjà enregistrée pour ce projet.');
        return;
    }
    if (urlEl) urlEl.value = img;
    setProjectImagePreview(img, 'Image actuelle du projet.');
}

function createProjectCard(project, projectIndex) {
    const card = document.createElement('div');
    card.className = 'project-card' + (project.cardano ? ' project-card--cardano' : '');

    const titleSafe = escapeHtml(resolveProjectTitle(project));
    const imgSrc = project.image ? escapeAttr(project.image) : '';

    let imageHTML = '<div class="project-image-wrap">';
    if (project.image) {
        imageHTML += `<img src="${imgSrc}" alt="${titleSafe}" class="project-image" loading="lazy" decoding="async" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">`;
    }
    imageHTML += `
        <div class="project-image-placeholder" style="display: ${project.image ? 'none' : 'flex'};">
            <i class="fas fa-layer-group" aria-hidden="true"></i>
        </div>
    `;
    imageHTML += '</div>';

    const techItems = (Array.isArray(project.technologies) ? project.technologies : [])
        .map(sanitizeTechLabel).filter(Boolean).slice(0, 5)
        .map(function (tech) { return `<li>${escapeHtml(tech)}</li>`; }).join('');
    const techRowHTML = techItems ? `<ul class="project-tech">${techItems}</ul>` : '';

    const t = translations[currentLang] && translations[currentLang].projects ? translations[currentLang].projects : {};
    const codeText = t.viewCode || 'Code';
    const visitText = t.visit || t.viewDemo || 'Visiter';
    const descriptionBtnText = t.descriptionBtn || 'Résumé';

    const hasDemo = !!(project.demo && String(project.demo).trim());
    const hasGh = !!(project.github && String(project.github).trim());
    const hasAbout = !!(project.about && String(project.about).trim());

    const rawContrib = localizeContent(resolveProjectTextField(project, 'contributions'));
    const contribBodyHtml = rawContrib ? formatDescriptionAsParagraphs(rawContrib) : '';
    const rawDesc = localizeContent(resolveProjectTextField(project, 'description'));
    const descBodyHtml = rawDesc ? formatDescriptionAsParagraphs(rawDesc) : '';
    const hasOverviewContent = !!(rawContrib || rawDesc);
    const roleSummary = String(rawContrib || '').replace(/\s*✓\s*/g, ' ').trim();

    const externalLink = function (url, label) {
        return `<a href="${escapeAttr(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`;
    };
    const linksHTML = [
        hasDemo ? externalLink(project.demo, visitText) : '',
        hasGh ? externalLink(project.github, codeText) : '',
        hasAbout ? externalLink(String(project.about).trim(), t.viewPresentation || 'Présentation') : '',
        hasOverviewContent ? `<button type="button" class="project-desc-toggle" aria-haspopup="dialog">${escapeHtml(descriptionBtnText)}</button>` : ''
    ].join('');
    const footerHTML = linksHTML ? `<div class="project-links">${linksHTML}</div>` : '';

    card.innerHTML = `
        ${imageHTML}
        <div class="project-content">
            <h3 class="project-title">${titleSafe}</h3>
            ${rawDesc ? `<p class="project-summary">${escapeHtml(rawDesc)}</p>` : ''}
            ${roleSummary ? `<p class="project-role"><strong>${escapeHtml(t.roleLabel || 'Mon rôle')}</strong> ${escapeHtml(roleSummary)}</p>` : ''}
            ${techRowHTML}
            ${footerHTML}
        </div>
    `;
    if (Number.isFinite(projectIndex) && isAdminPage()) {
        card.insertAdjacentHTML('beforeend', `
            <button type="button" class="inline-edit-btn admin-only" data-entity="project" data-index="${projectIndex}" style="display:none;" title="Modifier">
                <i class="fas fa-pen"></i>
            </button>
            <button type="button" class="inline-edit-btn inline-delete-btn admin-only" data-entity="project-delete" data-index="${projectIndex}" style="display:none;" title="Supprimer">
                <i class="fas fa-trash"></i>
            </button>
        `);
    }

    // Un logo (image presque carrée) est affiché en entier au lieu d'être rogné.
    const cardImage = card.querySelector('.project-image');
    if (cardImage) {
        cardImage.addEventListener('load', function () {
            cardImage.classList.toggle('project-image--logo', cardImage.naturalWidth < cardImage.naturalHeight * 1.25);
        });
    }

    const descToggle = card.querySelector('.project-desc-toggle');
    if (descToggle && hasOverviewContent) {
        descToggle.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            openProjectDescriptionModal(resolveProjectTitle(project), contribBodyHtml, descBodyHtml, project.contributionsTitle);
        });
    }

    return card;
}

// ============================================
// CHARGEMENT DES EXPÉRIENCES
// ============================================

/**
 * Affiche une page d'expériences et met à jour la pagination
 */
function renderExperiencesPage(page) {
    const listEl = document.getElementById('experiencesList');
    if (!listEl || !listEl._allData) return;
    const all = listEl._allData;
    const totalPages = Math.max(1, Math.ceil(all.length / EXPERIENCES_PER_PAGE));
    const currentPage = Math.min(Math.max(1, page), totalPages);
    const start = (currentPage - 1) * EXPERIENCES_PER_PAGE;
    const slice = all.slice(start, start + EXPERIENCES_PER_PAGE);

    listEl.innerHTML = '';
    slice.forEach((exp, i) => listEl.appendChild(createExperienceItem(exp, start + i)));
    listEl.dataset.currentPage = String(currentPage);
    refreshAdminOnlyVisibility();

    const container = listEl.parentNode;
    let paginationWrap = document.getElementById('experiencesPagination');
    if (paginationWrap && paginationWrap.parentNode) paginationWrap.parentNode.removeChild(paginationWrap);

    if (totalPages <= 1) return;

    const prevText = (translations[currentLang] && translations[currentLang].experiences && translations[currentLang].experiences.previous) ? translations[currentLang].experiences.previous : 'Précédent';
    const nextText = (translations[currentLang] && translations[currentLang].experiences && translations[currentLang].experiences.next) ? translations[currentLang].experiences.next : 'Suivant';

    paginationWrap = document.createElement('div');
    paginationWrap.className = 'pagination-wrap';
    paginationWrap.id = 'experiencesPagination';
    const nav = document.createElement('nav');
    nav.className = 'pagination';
    nav.setAttribute('aria-label', 'Pagination expériences');

    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'pagination-btn pagination-prev';
    prevBtn.innerHTML = '<i class="fas fa-chevron-left"></i> ' + prevText;
    prevBtn.disabled = currentPage === 1;
    prevBtn.addEventListener('click', () => { renderExperiencesPage(currentPage - 1); scrollToSection('experiences'); });

    const pagesContainer = document.createElement('span');
    pagesContainer.className = 'pagination-pages';
    for (let p = 1; p <= totalPages; p++) {
        const bp = document.createElement('button');
        bp.type = 'button';
        bp.className = 'pagination-btn pagination-page' + (p === currentPage ? ' active' : '');
        bp.textContent = p;
        bp.addEventListener('click', () => { renderExperiencesPage(p); scrollToSection('experiences'); });
        pagesContainer.appendChild(bp);
    }

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'pagination-btn pagination-next';
    nextBtn.innerHTML = nextText + ' <i class="fas fa-chevron-right"></i>';
    nextBtn.disabled = currentPage === totalPages;
    nextBtn.addEventListener('click', () => { renderExperiencesPage(currentPage + 1); scrollToSection('experiences'); });

    nav.appendChild(prevBtn);
    nav.appendChild(pagesContainer);
    nav.appendChild(nextBtn);
    paginationWrap.appendChild(nav);
    container.appendChild(paginationWrap);
}

/**
 * Un rôle déjà présenté en haut de page (même lien) n'est pas répété dans les expériences :
 * son texte s'ouvre depuis sa carte. Safrochain passe en fin de liste.
 */
function moveCurrentRolesToLedger(experiences) {
    const cards = Array.from(document.querySelectorAll('.ledger li'));
    if (!cards.length) return experiences;

    const normalize = function (url) { return String(url || '').trim().replace(/\/+$/, '').toLowerCase(); };
    const roles = new Map(cards.map(function (card) {
        const old = card.querySelector('button');
        if (old) old.remove();
        return [normalize(card.querySelector('a').getAttribute('href')), card];
    }));

    const others = experiences.filter(function (exp) {
        const card = roles.get(normalize(exp.link));
        if (!card) return true;
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = getTranslationStringByPath('projects.descriptionBtn') || 'Détails';
        button.addEventListener('click', function () {
            openProjectDescriptionModal(
                sanitizeDisplayDashes(localizeContent(exp.title)),
                '',
                formatDescriptionAsParagraphs(sanitizeDisplayDashes(localizeContent(exp.description)))
            );
        });
        card.querySelector('.ledger-links').appendChild(button);
        return false;
    });
    const isSafrochain = function (exp) { return /safrochain/i.test(exp.organization || ''); };
    return others.filter(function (exp) { return !isSafrochain(exp); }).concat(others.filter(isSafrochain));
}

/**
 * Charge les expériences depuis experiences.json et localStorage, puis affiche la page 1
 */
async function loadExperiences() {
    const listEl = document.getElementById('experiencesList');
    const loadGen = ++contentLoadGeneration.experiences;
    try {
        let all = [];
        let usedSupabase = false;
        if (typeof window.fetchPortfolioBody === 'function') {
            try {
                const remote = await window.fetchPortfolioBody('experiences');
                if (Array.isArray(remote) && remote.length > 0) {
                    all = mergeExperiencesListsPreferLocal(getLocalExperiences(), remote);
                    usedSupabase = true;
                }
            } catch (e) {
                console.warn('Lecture Supabase experiences:', e);
            }
        }
        if (!usedSupabase) {
            let fromFile = [];
            try {
                const response = await fetch('experiences.json');
                if (response.ok) fromFile = await response.json();
            } catch (e) {
                console.warn('experiences.json non disponible.');
            }
            const local = getLocalExperiences();
            all = mergeExperiencesListsPreferLocal(local, fromFile);
        }
        if (all.length === 0) {
            currentExperiencesData = [];
            if (listEl) {
                const msg = (translations[currentLang] && translations[currentLang].experiences && translations[currentLang].experiences.noExperiences)
                    ? translations[currentLang].experiences.noExperiences
                    : 'Aucune expérience renseignée pour le moment.';
                listEl.innerHTML = `<p class="loading">${msg}</p>`;
                listEl._allData = null;
            }
            if (isAdminPage() && typeof updateLocalExperiencesList === 'function') {
                updateLocalExperiencesList();
            }
            if (loadGen === contentLoadGeneration.experiences) notifySectionContentLoaded();
            return;
        }
        if (loadGen !== contentLoadGeneration.experiences) return;
        const deduped = mergeExperiencesListsPreferLocal([], all);
        currentExperiencesData = deduped.map(function (e) { return { ...e }; });
        if (listEl) {
            listEl._allData = moveCurrentRolesToLedger(deduped);
            renderExperiencesPage(1);
            refreshAdminOnlyVisibility();
        }
        if (isAdminPage() && typeof updateLocalExperiencesList === 'function') {
            updateLocalExperiencesList();
        }
        notifySectionContentLoaded();
    } catch (err) {
        console.error('Erreur chargement expériences:', err);
        if (listEl) listEl.innerHTML = '<p class="loading">Erreur lors du chargement des expériences.</p>';
    }
}

function getLocalExperiences() {
    try {
        const s = localStorage.getItem('portfolio-experiences');
        return s ? JSON.parse(s) : [];
    } catch (e) {
        return [];
    }
}

function saveLocalExperience(experience) {
    const list = getLocalExperiences();
    list.push(experience);
    localStorage.setItem('portfolio-experiences', JSON.stringify(list));
}

function clearLocalExperiences() {
    localStorage.removeItem('portfolio-experiences');
}

function exportExperiences() {
    const local = getLocalExperiences();
    fetch('experiences.json')
        .then(r => r.ok ? r.json() : [])
        .then(fromFile => {
            const all = mergeExperiencesListsPreferLocal(local, fromFile);
            const blob = new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'experiences.json';
            a.click();
            URL.revokeObjectURL(url);
        })
        .catch(() => {
            const blob = new Blob([JSON.stringify(local, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'experiences.json';
            a.click();
            URL.revokeObjectURL(url);
        });
}

/**
 * Fusionne expériences distantes et locales sans doublons (clé lien ou titre+org).
 */
function normalizeExperienceKeyPart(str) {
    return String(str || '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ');
}

function getExperienceDedupKey(exp) {
    if (!exp || typeof exp !== 'object') return '';
    const link = String(exp.link || '').trim().toLowerCase();
    if (link && link !== '#') return 'link:' + link;
    const title = normalizeExperienceKeyPart(exp.title);
    const org = normalizeExperienceKeyPart(exp.organization);
    if (title && org) return 'exp:' + title + '|' + org;
    if (title) return 'exp-title:' + title;
    return 'exp-unknown';
}

function mergeExperiencesListsPreferLocal(local, remote) {
    const map = new Map();
    (Array.isArray(remote) ? remote : []).forEach(function (e) {
        if (!e || typeof e !== 'object') return;
        map.set(getExperienceDedupKey(e), Object.assign({}, e));
    });
    (Array.isArray(local) ? local : []).forEach(function (e) {
        if (!e || typeof e !== 'object') return;
        const k = getExperienceDedupKey(e);
        const prev = map.get(k);
        map.set(k, prev ? Object.assign({}, prev, e) : Object.assign({}, e));
    });
    return Array.from(map.values());
}

/**
 * Icône Font Awesome selon le type d'expérience (heuristique sur titre + org).
 * @param {Object} exp
 * @returns {string}
 */
function getExperienceIconClass(exp) {
    const hay = ((exp.title || '') + ' ' + (exp.organization || '')).toLowerCase();
    if (/stake ?pool|validator|validateur/.test(hay)) return 'fas fa-server';
    if (/ambassad/.test(hay)) return 'fas fa-bullhorn';
    if (/open source/.test(hay)) return 'fas fa-code-branch';
    if (/review|reviewer|milestone|audit/.test(hay)) return 'fas fa-clipboard-check';
    if (/train|formateur|speaker|hub|education/.test(hay)) return 'fas fa-chalkboard-teacher';
    if (/moderat|community|communaut/.test(hay)) return 'fas fa-users';
    if (/cardano|catalyst|blockchain|web3|chain/.test(hay)) return 'fas fa-coins';
    if (/design|ui|ux|front/.test(hay)) return 'fas fa-palette';
    return 'fas fa-briefcase';
}

/**
 * Bascule l'affichage de la description d'une carte expérience.
 * @param {HTMLButtonElement} toggleBtn
 */
function toggleExperienceDescription(toggleBtn) {
    const card = toggleBtn.closest('.experience-card');
    const wrap = card && card.querySelector('.experience-desc-wrap');
    if (!wrap) return;

    const expanded = wrap.classList.toggle('is-expanded');
    toggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');

    const label = toggleBtn.querySelector('.experience-toggle-label');
    if (label) {
        label.textContent = expanded
            ? (getTranslationStringByPath('experiences.readLess') || 'Réduire')
            : (getTranslationStringByPath('experiences.readMore') || 'En savoir plus');
    }
}

/**
 * Crée un élément DOM pour une expérience
 */
function createExperienceItem(exp, expIndex) {
    const item = document.createElement('article');
    item.className = 'experience-card';
    item.setAttribute('role', 'listitem');

    const descId = 'experience-desc-' + expIndex;
    const descriptionHtml = formatDescriptionAsParagraphs(sanitizeDisplayDashes(localizeContent(exp.description)));
    const hasDescription = Boolean(exp.description && String(exp.description).trim());
    const readMoreText = getTranslationStringByPath('experiences.readMore') || 'En savoir plus';
    const visitText = getTranslationStringByPath('experiences.visitLink') || 'Visiter';
    // Tout est en cours aujourd'hui : seule une période datée apporte une information.
    const isCurrent = /^current(ly)?$|^en cours$/i.test(String(exp.period || '').trim());

    const orgHtml = exp.organization
        ? `<span class="experience-org">${escapeHtml(sanitizeDisplayDashes(localizeContent(exp.organization)))}</span>`
        : '';
    const periodHtml = exp.period && !isCurrent
        ? `<p class="experience-period"><span>${escapeHtml(sanitizeDisplayDashes(localizeContent(exp.period)))}</span></p>`
        : '';
    const descHtml = hasDescription
        ? `<div class="experience-desc-wrap" data-collapsed="true">
                <div class="experience-desc-inner">
                    <div class="experience-description description-block" id="${descId}">${descriptionHtml}</div>
                </div>
           </div>
           <button type="button" class="experience-toggle" aria-expanded="false" aria-controls="${descId}">
                <span class="experience-toggle-label">${escapeHtml(readMoreText)}</span>
                <i class="fas fa-plus experience-toggle-icon" aria-hidden="true"></i>
           </button>`
        : '';
    const linkHtml = exp.link
        ? `<a href="${escapeAttr(exp.link)}" target="_blank" rel="noopener" class="experience-link">
                <span>${escapeHtml(visitText)}</span>
                <i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i>
           </a>`
        : '';

    item.innerHTML = `
        <div class="experience-card-top">
            <span class="card-icon" aria-hidden="true"><i class="${getExperienceIconClass(exp)}"></i></span>
            <div class="experience-card-heading">
                <h3 class="experience-title">${escapeHtml(sanitizeDisplayDashes(localizeContent(exp.title)))}</h3>
                ${orgHtml}
            </div>
        </div>
        ${periodHtml}
        ${descHtml}
        <div class="experience-card-footer">${linkHtml}</div>
    `;

    const toggle = item.querySelector('.experience-toggle');
    if (toggle) {
        toggle.addEventListener('click', function () {
            toggleExperienceDescription(toggle);
        });
    }

    if (Number.isFinite(expIndex) && isAdminPage()) {
        item.insertAdjacentHTML('beforeend', `
            <button type="button" class="inline-edit-btn admin-only" data-entity="experience" data-index="${expIndex}" style="display:none;" title="Modifier">
                <i class="fas fa-pen"></i>
            </button>
            <button type="button" class="inline-edit-btn inline-delete-btn admin-only" data-entity="experience-delete" data-index="${expIndex}" style="display:none;" title="Supprimer">
                <i class="fas fa-trash"></i>
            </button>
        `);
    }
    return item;
}

// ============================================
// CHARGEMENT DES ARTICLES
// ============================================

/**
 * Affiche une page d'articles et met à jour la pagination
 */
function renderArticlesPage(page) {
    const listEl = document.getElementById('articlesList');
    if (!listEl || !listEl._allData) return;
    const all = listEl._filteredData || listEl._allData;
    const totalPages = Math.max(1, Math.ceil(all.length / ARTICLES_PER_PAGE));
    const currentPage = Math.min(Math.max(1, page), totalPages);
    const start = (currentPage - 1) * ARTICLES_PER_PAGE;
    const slice = all.slice(start, start + ARTICLES_PER_PAGE);

    listEl.innerHTML = '';
    slice.forEach((article) => {
        const dataIndex = getArticleDataIndex(article, listEl._allData);
        listEl.appendChild(createArticleItem(article, dataIndex));
    });
    listEl.dataset.currentPage = String(currentPage);
    refreshAdminOnlyVisibility();

    const container = listEl.parentNode;
    let paginationWrap = document.getElementById('articlesPagination');
    if (paginationWrap && paginationWrap.parentNode) paginationWrap.parentNode.removeChild(paginationWrap);

    if (totalPages <= 1) return;

    const prevText = (translations[currentLang] && translations[currentLang].articles && translations[currentLang].articles.previous) ? translations[currentLang].articles.previous : 'Précédent';
    const nextText = (translations[currentLang] && translations[currentLang].articles && translations[currentLang].articles.next) ? translations[currentLang].articles.next : 'Suivant';

    paginationWrap = document.createElement('div');
    paginationWrap.className = 'pagination-wrap';
    paginationWrap.id = 'articlesPagination';
    const nav = document.createElement('nav');
    nav.className = 'pagination';
    nav.setAttribute('aria-label', 'Pagination articles');

    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'pagination-btn pagination-prev';
    prevBtn.innerHTML = '<i class="fas fa-chevron-left"></i> ' + prevText;
    prevBtn.disabled = currentPage === 1;
    prevBtn.addEventListener('click', () => { renderArticlesPage(currentPage - 1); scrollToSection('articles'); });

    const pagesContainer = document.createElement('span');
    pagesContainer.className = 'pagination-pages';
    for (let p = 1; p <= totalPages; p++) {
        const bp = document.createElement('button');
        bp.type = 'button';
        bp.className = 'pagination-btn pagination-page' + (p === currentPage ? ' active' : '');
        bp.textContent = p;
        bp.addEventListener('click', () => { renderArticlesPage(p); scrollToSection('articles'); });
        pagesContainer.appendChild(bp);
    }

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'pagination-btn pagination-next';
    nextBtn.innerHTML = nextText + ' <i class="fas fa-chevron-right"></i>';
    nextBtn.disabled = currentPage === totalPages;
    nextBtn.addEventListener('click', () => { renderArticlesPage(currentPage + 1); scrollToSection('articles'); });

    nav.appendChild(prevBtn);
    nav.appendChild(pagesContainer);
    nav.appendChild(nextBtn);
    paginationWrap.appendChild(nav);
    container.appendChild(paginationWrap);
}

/**
 * Affiche les articles déjà en mémoire (sans requête réseau).
 */
function refreshArticlesUiFromCurrentData() {
    const articlesList = document.getElementById('articlesList');
    if (articlesList && Array.isArray(currentArticlesData)) {
        articlesList._allData = currentArticlesData;
        buildArticleCategoryFilter(currentArticlesData, true);
        const page = parseInt(articlesList.dataset.currentPage, 10) || 1;
        applyArticleFiltersAndRender(page);
        refreshAdminOnlyVisibility();
    }
    if (isAdminPage() && typeof updateLocalArticlesList === 'function') {
        updateLocalArticlesList();
    }
}

function getArticlesRenderSignature(articles) {
    return (Array.isArray(articles) ? articles : []).map(function (a) {
        return getArticleDedupKey(a);
    }).join('|');
}

function shouldSkipArticlesListRerender(listEl, nextArticles) {
    if (!listEl || !listEl._allData) return false;
    const prevSig = listEl.dataset.renderSig || '';
    const nextSig = getArticlesRenderSignature(nextArticles);
    return prevSig === nextSig && prevSig !== '';
}

/**
 * Affiche le cache local immédiatement (stale-while-revalidate), sans écraser Supabase ensuite.
 */
function paintArticlesFromLocalCache() {
    const articlesList = document.getElementById('articlesList');
    if (!articlesList || articlesList.dataset.cachePainted === '1') return false;
    const cached = getLocalArticles();
    if (!Array.isArray(cached) || cached.length === 0) return false;
    setCurrentArticlesDataset(cached, { syncCache: false });
    articlesList._allData = currentArticlesData;
    articlesList.dataset.cachePainted = '1';
    buildArticleCategoryFilter(currentArticlesData, true);
    applyArticleFiltersAndRender(1);
    articlesList.dataset.renderSig = getArticlesRenderSignature(currentArticlesData);
    refreshAdminOnlyVisibility();
    if (isAdminPage() && typeof updateLocalArticlesList === 'function') {
        updateLocalArticlesList();
    }
    return true;
}

/**
 * Charge les articles (Supabase > seed JSON > cache local) puis affiche la page 1
 */
async function loadArticles(options) {
    if (articlesLoadInflight && !(options && options.force)) {
        return articlesLoadInflight;
    }
    articlesLoadInflight = loadArticlesInternal(options).finally(function () {
        articlesLoadInflight = null;
    });
    return articlesLoadInflight;
}

async function loadArticlesInternal(options) {
    const opts = options || {};
    const articlesList = document.getElementById('articlesList');
    const onAdmin = isAdminPage();
    const loadGen = ++contentLoadGeneration.articles;

    if (!opts.skipCachePaint) {
        paintArticlesFromLocalCache();
    }

    try {
        let allArticles = await resolveArticlesFromAllSources();
        if (loadGen !== contentLoadGeneration.articles) return;

        if (onAdmin && Array.isArray(currentArticlesData) && currentArticlesData.length > 0) {
            allArticles = dedupeArticlesByKey(
                mergeArticleListsPreferRemote(currentArticlesData, allArticles)
            );
        }

        if (allArticles.length === 0) {
            currentArticlesData = [];
            if (articlesList) {
                const noArticlesText = (translations[currentLang] && translations[currentLang].articles && translations[currentLang].articles.noArticles)
                    ? translations[currentLang].articles.noArticles
                    : 'Aucun article disponible pour le moment.';
                articlesList.innerHTML = `<p class="loading">${noArticlesText}</p>`;
                articlesList._allData = null;
                articlesList._filteredData = null;
                delete articlesList.dataset.cachePainted;
            }
            if (onAdmin && typeof updateLocalArticlesList === 'function') {
                updateLocalArticlesList();
            }
            notifySectionContentLoaded();
            return;
        }
        setCurrentArticlesDataset(allArticles, { syncCache: true });
        if (articlesList) {
            articlesList._allData = currentArticlesData;
            articlesList.dataset.cachePainted = '1';
            const skipRender = shouldSkipArticlesListRerender(articlesList, currentArticlesData);
            if (!skipRender) {
                buildArticleCategoryFilter(currentArticlesData, true);
                applyArticleFiltersAndRender(1);
                articlesList.dataset.renderSig = getArticlesRenderSignature(currentArticlesData);
            }
            refreshAdminOnlyVisibility();
            tryOpenArticleFromUrl();
        }
        if (onAdmin && typeof updateLocalArticlesList === 'function') {
            updateLocalArticlesList();
        }
        notifySectionContentLoaded();
    } catch (error) {
        console.error('Erreur lors du chargement des articles:', error);
        if (articlesList && !articlesList._allData) {
            articlesList.innerHTML = `
                <p class="loading" style="color: #ef4444;">
                    Erreur lors du chargement des articles. 
                    Vérifiez que le fichier articles.json existe et est valide.
                </p>
            `;
        }
    }
}

function isDataImageUrl(value) {
    return typeof value === 'string' && value.indexOf('data:image/') === 0;
}

function stripDataUrlsFromArticleText(text) {
    if (!text || typeof text !== 'string') return text;
    return text
        .replace(/!\[[^\]]*\]\(data:image\/[^)]+\)/gi, '![image]()')
        .replace(/data:image\/[a-zA-Z0-9+/.=-]+/gi, '');
}

function stripArticleForLocalStorage(article) {
    if (!article || typeof article !== 'object') return article;
    const clone = Object.assign({}, article);
    if (isDataImageUrl(clone.image)) delete clone.image;
    if (clone.content) clone.content = stripDataUrlsFromArticleText(clone.content);
    return clone;
}

function prepareArticlesForLocalStorage(articles) {
    return (Array.isArray(articles) ? articles : []).map(stripArticleForLocalStorage);
}

function isStorageQuotaError(error) {
    if (!error) return false;
    if (error.name === 'QuotaExceededError') return true;
    return /quota|exceeded/i.test(String(error.message || ''));
}

/**
 * Récupère les articles stockés dans localStorage
 */
function getLocalArticles() {
    try {
        const stored = localStorage.getItem('portfolio-articles');
        return stored ? JSON.parse(stored) : [];
    } catch (error) {
        console.error('Erreur lors de la lecture des articles locaux:', error);
        return [];
    }
}

function setLocalArticles(articles) {
    const list = Array.isArray(articles) ? articles : [];
    try {
        localStorage.setItem('portfolio-articles', JSON.stringify(list));
        return { ok: true };
    } catch (error) {
        if (!isStorageQuotaError(error)) {
            console.warn('portfolio-articles localStorage:', error);
            return { ok: false, reason: 'storage_error' };
        }
        try {
            localStorage.setItem('portfolio-articles', JSON.stringify(prepareArticlesForLocalStorage(list)));
            return { ok: true, stripped: true };
        } catch (error2) {
            try {
                localStorage.removeItem('portfolio-articles');
                localStorage.setItem('portfolio-articles', JSON.stringify(prepareArticlesForLocalStorage(list)));
                return { ok: true, stripped: true, cleared: true };
            } catch (error3) {
                console.warn('portfolio-articles localStorage quota:', error3);
                return { ok: false, reason: 'quota_exceeded' };
            }
        }
    }
}

async function dataUrlToImageFile(dataUrl, filenamePrefix) {
    const res = await fetch(String(dataUrl));
    const blob = await res.blob();
    const ext = ((blob.type || '').split('/')[1] || 'jpg').replace(/[^a-z0-9]/gi, '') || 'jpg';
    const name = (filenamePrefix || 'cover') + '-' + Date.now() + '.' + ext;
    return new File([blob], name, { type: blob.type || 'image/jpeg' });
}

async function uploadArticleCoverImage(dataUrl) {
    if (!isDataImageUrl(dataUrl)) return dataUrl;
    if (typeof window.uploadPortfolioInlineImage !== 'function') return dataUrl;
    const sessionOk = await ensureAdminSessionForPersist();
    if (!sessionOk) return dataUrl;
    try {
        const file = await dataUrlToImageFile(dataUrl, 'article-cover');
        const up = await window.uploadPortfolioInlineImage(file, { pathPrefix: 'covers' });
        if (up && up.ok && up.url) return up.url;
    } catch (err) {
        console.warn('Upload couverture article:', err);
    }
    return dataUrl;
}

function ensureArticlesEditableSnapshot() {
    if (!Array.isArray(currentArticlesData) || currentArticlesData.length === 0) return;
    syncArticlesLocalFromCurrent();
}

function normalizeArticleCategory(category) {
    return String(category || '').trim();
}

function getArticleCategoryDatalist() {
    return document.getElementById('articleCategoryOptions');
}

function collectArticleCategorySuggestions() {
    const fromArticles = (currentArticlesData || [])
        .map(function (article) { return normalizeArticleCategory(article.category); })
        .filter(Boolean);
    const combined = ARTICLE_CATEGORIES.concat(fromArticles);
    const seen = new Set();
    return combined.filter(function (cat) {
        const key = cat.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    }).sort(function (a, b) {
        return a.localeCompare(b, currentLang === 'en' ? 'en' : 'fr');
    });
}

function ensureArticleCategoryOption(value) {
    const datalist = getArticleCategoryDatalist();
    const normalized = normalizeArticleCategory(value);
    if (!datalist || !normalized) return;
    const exists = Array.from(datalist.options).some(function (opt) {
        return normalizeArticleCategory(opt.value).toLowerCase() === normalized.toLowerCase();
    });
    if (!exists) {
        const option = document.createElement('option');
        option.value = normalized;
        datalist.appendChild(option);
    }
}

function setupArticleCategorySelect(selectedValue) {
    const input = document.getElementById('articleCategory');
    const datalist = getArticleCategoryDatalist();
    if (!input) return;
    const current = normalizeArticleCategory(selectedValue);
    if (datalist) {
        datalist.innerHTML = collectArticleCategorySuggestions().map(function (cat) {
            return '<option value="' + escapeAttr(cat) + '"></option>';
        }).join('');
    }
    if (current) {
        ensureArticleCategoryOption(current);
        input.value = current;
    } else if (selectedValue === '' || selectedValue === undefined || selectedValue === null) {
        input.value = '';
    }
}

function sortArticlesByPublicationDateDesc(a, b) {
    const metaA = getArticlePublicationMeta(a);
    const metaB = getArticlePublicationMeta(b);
    const tsA = metaA ? metaA.instant.getTime() : 0;
    const tsB = metaB ? metaB.instant.getTime() : 0;
    if (tsB !== tsA) return tsB - tsA;
    return String((b && b.title) || '').localeCompare(String((a && a.title) || ''), currentLang === 'en' ? 'en' : 'fr');
}

function initArticleFilters() {
    const searchInput = document.getElementById('articleSearchInput');
    const categorySelect = document.getElementById('articleCategoryFilter');
    if (searchInput) {
        searchInput.addEventListener('input', function () {
            articleFilterState.query = String(searchInput.value || '').trim().toLowerCase();
            if (articleSearchDebounceTimer) clearTimeout(articleSearchDebounceTimer);
            articleSearchDebounceTimer = setTimeout(function () {
                applyArticleFiltersAndRender(1);
            }, 200);
        });
    }
    if (categorySelect) {
        categorySelect.addEventListener('change', function () {
            articleFilterState.category = String(categorySelect.value || '').trim().toLowerCase();
            applyArticleFiltersAndRender(1);
        });
    }
}

function applyArticleFiltersAndRender(page) {
    const listEl = document.getElementById('articlesList');
    if (!listEl || !Array.isArray(listEl._allData)) return;
    const query = articleFilterState.query;
    const selectedCategory = articleFilterState.category;
    const filtered = listEl._allData.filter(function (article) {
        const category = normalizeArticleCategory(article.category).toLowerCase();
        if (selectedCategory && category !== selectedCategory) return false;
        if (!query) return true;
        const metaText = [
            article.title,
            article.author,
            article.category,
            article.description
        ].map(function (v) { return String(v || '').toLowerCase(); }).join(' ');
        if (metaText.indexOf(query) !== -1) return true;
        if (query.length < 3) return false;
        return String(getArticleInternalBody(article) || '').toLowerCase().indexOf(query) !== -1;
    });
    listEl._filteredData = filtered;
    buildArticleCategoryFilter(listEl._allData);
    if (filtered.length === 0) {
        const noArticlesText = (translations[currentLang] && translations[currentLang].articles && translations[currentLang].articles.noArticles)
            ? translations[currentLang].articles.noArticles
            : 'Aucun article disponible pour le moment.';
        listEl.innerHTML = `<p class="loading">${noArticlesText}</p>`;
        const paginationWrap = document.getElementById('articlesPagination');
        if (paginationWrap && paginationWrap.parentNode) paginationWrap.parentNode.removeChild(paginationWrap);
        return;
    }
    renderArticlesPage(page || 1);
}

function buildArticleCategoryFilter(allArticles, forceRebuild) {
    const select = document.getElementById('articleCategoryFilter');
    if (!select) return;
    const categories = Array.from(new Set((allArticles || [])
        .map(function (a) { return normalizeArticleCategory(a.category); })
        .filter(Boolean)))
        .sort(function (a, b) { return a.localeCompare(b, 'fr'); });
    const signature = categories.join('\u0001');
    if (!forceRebuild && select.dataset.categoriesSig === signature) return;
    select.dataset.categoriesSig = signature;
    const current = articleFilterState.category;
    const allCatLabel = (translations[currentLang] && translations[currentLang].articles && translations[currentLang].articles.allCategories)
        ? translations[currentLang].articles.allCategories
        : 'Toutes les catégories';
    const options = [`<option value="">${escapeHtml(allCatLabel)}</option>`]
        .concat(categories.map(function (cat) {
            const value = escapeAttr(cat.toLowerCase());
            const label = escapeHtml(cat);
            const selected = current && current === cat.toLowerCase() ? ' selected' : '';
            return `<option value="${value}"${selected}>${label}</option>`;
        }));
    select.innerHTML = options.join('');
}

function getArticleDataIndex(article, allArticles) {
    if (!Array.isArray(allArticles) || !article) return -1;
    const targetSlug = getArticleCanonicalSlug(article);
    const idxBySlug = allArticles.findIndex(function (a) {
        return getArticleCanonicalSlug(a) === targetSlug;
    });
    if (idxBySlug >= 0) return idxBySlug;
    return allArticles.findIndex(function (a) { return a === article; });
}

/**
 * Sauvegarde un article dans localStorage
 */
function saveLocalArticle(article) {
    const articles = getLocalArticles();
    articles.push(article);
    return setLocalArticles(articles);
}

/**
 * Supprime tous les articles locaux
 */
function clearLocalArticles() {
    localStorage.removeItem('portfolio-articles');
}

/**
 * Exporte tous les articles (JSON + localStorage) en fichier JSON
 */
function exportArticles() {
    const payload = Array.isArray(currentArticlesData) && currentArticlesData.length
        ? currentArticlesData
        : null;
    const writeExport = function (allArticles) {
        const jsonString = JSON.stringify(allArticles, null, 2);
        const blob = new Blob([jsonString], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'articles.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };
    if (payload) {
        writeExport(payload);
        return;
    }
    resolveArticlesFromAllSources().then(writeExport).catch(function () {
        writeExport(getLocalArticles());
    });
}

/**
 * Crée un élément d'article à partir des données JSON
 * @param {Object} article - Données de l'article
 * @returns {HTMLElement} - Élément HTML de l'article
 */
function getArticlesRelativeLabels() {
    const pack = translations[currentLang] && translations[currentLang].articles && translations[currentLang].articles.relative;
    return pack || {};
}

function formatRelativeTemplate(template, n) {
    return String(template || '').replace(/\{n\}/g, String(n));
}

function parsePublicationDate(dateString) {
    if (dateString == null || dateString === '') return null;
    const raw = String(dateString).trim();
    if (!raw) return null;
    const dateOnly = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (dateOnly) {
        const y = parseInt(dateOnly[1], 10);
        const m = parseInt(dateOnly[2], 10) - 1;
        const d = parseInt(dateOnly[3], 10);
        const local = new Date(y, m, d, 12, 0, 0, 0);
        return Number.isFinite(local.getTime()) ? local : null;
    }
    const parsed = new Date(raw);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function startOfLocalDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function diffCalendarDays(fromDate, toDate) {
    const from = startOfLocalDay(fromDate);
    const to = startOfLocalDay(toDate || new Date());
    return Math.round((to.getTime() - from.getTime()) / 86400000);
}

function getArticlePublicationMeta(articleOrDate) {
    if (articleOrDate && typeof articleOrDate === 'object') {
        if (articleOrDate.publishedAt) {
            const precise = new Date(articleOrDate.publishedAt);
            if (Number.isFinite(precise.getTime())) {
                return { instant: precise, dateOnly: false };
            }
        }
        if (articleOrDate.date) {
            const day = parsePublicationDate(articleOrDate.date);
            if (day) return { instant: day, dateOnly: true };
        }
        return null;
    }
    const day = parsePublicationDate(articleOrDate);
    return day ? { instant: day, dateOnly: true } : null;
}

function formatArticleRelativeDate(articleOrDate) {
    const meta = getArticlePublicationMeta(articleOrDate);
    if (!meta) return '';
    const pub = meta.instant;
    const now = new Date();
    const labels = getArticlesRelativeLabels();
    const isEn = currentLang === 'en';

    if (!meta.dateOnly) {
        const diffMs = Math.max(0, now.getTime() - pub.getTime());
        const minutes = Math.floor(diffMs / 60000);
        const hours = Math.floor(diffMs / 3600000);
        if (minutes < 1) return labels.justNow || (isEn ? 'Just now' : 'À l\'instant');
        if (minutes < 60) return formatRelativeTemplate(labels.minutes || (isEn ? '{n} min ago' : 'Il y a {n} min'), minutes);
        if (hours < 24 && diffCalendarDays(pub, now) === 0) {
            return formatRelativeTemplate(labels.hours || (isEn ? '{n} h ago' : 'Il y a {n} h'), hours);
        }
    }

    const days = diffCalendarDays(pub, now);
    if (days < 0) return formatDate(pub);
    if (days === 0) return labels.today || (isEn ? 'Today' : 'Aujourd\'hui');
    if (days === 1) return labels.yesterday || (isEn ? 'Yesterday' : 'Hier');
    if (days < 7) return formatRelativeTemplate(labels.days || (isEn ? '{n} day(s) ago' : 'Il y a {n} jour(s)'), days);
    const weeks = Math.floor(days / 7);
    if (days < 35) return formatRelativeTemplate(labels.weeks || (isEn ? '{n} wk ago' : 'Il y a {n} sem.'), weeks);
    const months = Math.floor(days / 30);
    if (days < 365) return formatRelativeTemplate(labels.months || (isEn ? '{n} mo ago' : 'Il y a {n} mois'), Math.max(1, months));
    const years = Math.floor(days / 365);
    return formatRelativeTemplate(labels.years || (isEn ? '{n} yr ago' : 'Il y a {n} an(s)'), Math.max(1, years));
}

function formatArticleDisplayDate(article) {
    const meta = getArticlePublicationMeta(article);
    if (!meta) return '';
    return formatDate(meta.instant);
}

function createArticleItem(article, articleIndex) {
    const item = document.createElement('article');
    item.className = 'article-item article-card';

    const hasInternalContent = !!getArticleInternalBody(article);
    const articleUrl = hasInternalContent ? getArticleShareUrl(article) : (article.link || '#');
    const titleSafe = escapeHtml(sanitizeDisplayDashes(article.title || ''));
    const slugAttr = escapeAttr(getArticleCanonicalSlug(article));
    const linkClass = hasInternalContent
        ? 'article-card-link article-link-internal'
        : 'article-card-link';
    const linkTarget = hasInternalContent
        ? `href="${escapeAttr(articleUrl)}" class="${linkClass}" data-article-slug="${slugAttr}"`
        : `href="${escapeAttr(article.link || '#')}" class="${linkClass}" target="_blank" rel="noopener noreferrer"`;

    let mediaHTML = '<div class="article-card-media">';
    if (article.image) {
        mediaHTML += `<img src="${escapeAttr(article.image)}" alt="${titleSafe}" class="article-card-image" loading="lazy" decoding="async" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">`;
    }
    mediaHTML += `<div class="article-card-placeholder" style="display: ${article.image ? 'none' : 'flex'};" aria-hidden="true"><i class="fas fa-newspaper"></i></div>`;
    if (article.category) {
        mediaHTML += `<span class="article-card-badge">${escapeHtml(article.category)}</span>`;
    }
    mediaHTML += '</div>';

    const authorPrefix = currentLang === 'en' ? 'By' : 'Par';
    const metaParts = [];
    // Inutile de répéter l'auteur du portfolio sur chaque carte ; un co-auteur reste affiché.
    if (article.author && (isAdminPage() || normalizeProjectKeyPart(article.author) !== 'olivier mwatsimulamo')) {
        metaParts.push(`<span class="article-card-author">${authorPrefix} ${escapeHtml(article.author)}</span>`);
    }
    if (article.date) {
        metaParts.push(`<span class="article-card-date">${escapeHtml(formatArticleRelativeDate(article))}</span>`);
    }
    const metaHTML = metaParts.length
        ? `<div class="article-card-meta">${metaParts.join('<span class="article-card-meta-sep" aria-hidden="true">·</span>')}</div>`
        : '';

    item.innerHTML = `
        <a ${linkTarget}>
            ${mediaHTML}
            <div class="article-card-body">
                <h3 class="article-card-title">${titleSafe}</h3>
                ${metaHTML}
            </div>
        </a>
    `;
    if (Number.isFinite(articleIndex) && isAdminPage()) {
        item.insertAdjacentHTML('beforeend', `
            <button type="button" class="inline-edit-btn admin-only" data-entity="article" data-index="${articleIndex}" style="display:none;">
                <i class="fas fa-pen"></i>
            </button>
            <button type="button" class="inline-edit-btn inline-delete-btn admin-only" data-entity="article-delete" data-index="${articleIndex}" style="display:none;">
                <i class="fas fa-trash"></i>
            </button>
        `);
    }
    
    return item;
}

// ============================================
// NEWSLETTER
// ============================================

function getNewsletterText(key) {
    const pack = translations[currentLang] && translations[currentLang].newsletter;
    return pack && pack[key] ? pack[key] : '';
}

function updateNewsletterUiTexts() {
    const input = document.getElementById('newsletterEmail');
    if (input) {
        input.placeholder = getNewsletterText('emailPlaceholder') || (currentLang === 'en' ? 'you@email.com' : 'votre@email.com');
    }
}

function setNewsletterStatus(message, type) {
    const statusEl = document.getElementById('newsletterStatus');
    if (!statusEl) return;
    statusEl.textContent = message || '';
    statusEl.classList.remove('newsletter-status--success', 'newsletter-status--error');
    if (type === 'success') statusEl.classList.add('newsletter-status--success');
    if (type === 'error') statusEl.classList.add('newsletter-status--error');
}

/**
 * Initialise le formulaire d'inscription à la newsletter (Supabase).
 */
function initNewsletterForm() {
    const form = document.getElementById('newsletterForm');
    if (!form || form.dataset.bound) return;
    form.dataset.bound = '1';
    updateNewsletterUiTexts();

    form.addEventListener('submit', async function (e) {
        e.preventDefault();
        const emailInput = document.getElementById('newsletterEmail');
        const submitBtn = document.getElementById('newsletterSubmitBtn');
        const email = emailInput && emailInput.value ? emailInput.value.trim() : '';

        if (!email || email.indexOf('@') < 1) {
            setNewsletterStatus(getNewsletterText('invalid') || 'Adresse email invalide.', 'error');
            return;
        }

        if (typeof window.subscribeNewsletterEmail !== 'function') {
            setNewsletterStatus(getNewsletterText('unavailable') || 'Newsletter indisponible.', 'error');
            return;
        }

        if (submitBtn) submitBtn.disabled = true;
        setNewsletterStatus(getNewsletterText('sending') || 'Inscription en cours…', null);

        const res = await window.subscribeNewsletterEmail(email, currentLang);

        if (submitBtn) submitBtn.disabled = false;

        if (!res || !res.ok) {
            if (res && res.reason === 'no_client') {
                setNewsletterStatus(getNewsletterText('unavailable') || 'Newsletter indisponible.', 'error');
                return;
            }
            if (res && res.reason === 'table_missing') {
                setNewsletterStatus(getNewsletterText('setupRequired') || 'Newsletter : table Supabase manquante.', 'error');
                return;
            }
            setNewsletterStatus(getNewsletterText('error') || 'Erreur lors de l\'inscription.', 'error');
            return;
        }

        if (res.already) {
            setNewsletterStatus(getNewsletterText('already') || 'Déjà inscrit.', 'success');
        } else {
            setNewsletterStatus(getNewsletterText('success') || 'Inscription confirmée.', 'success');
            form.reset();
        }
    });
}

/**
 * Notifie les abonnés newsletter lors de la publication d'un nouvel article (admin + Edge Function).
 */
async function sendNewsletterForNewArticle(article) {
    if (typeof window.notifyNewsletterNewArticle !== 'function') return null;

    let shareUrl = typeof getArticleShareUrl === 'function' ? getArticleShareUrl(article) : '';
    if (shareUrl && shareUrl.charAt(0) === '?') {
        shareUrl = window.location.origin + (isAdminPage() ? '/' : window.location.pathname) + shareUrl;
    } else if (shareUrl && !/^https?:\/\//i.test(shareUrl)) {
        shareUrl = window.location.origin + (shareUrl.charAt(0) === '/' ? '' : '/') + shareUrl;
    }

    const excerptSource = article.description || article.content || '';
    const excerpt = String(excerptSource).replace(/\s+/g, ' ').trim().slice(0, 220);

    return window.notifyNewsletterNewArticle({
        title: article.title,
        slug: article.slug,
        url: shareUrl,
        excerpt: excerpt,
        author: article.author || ''
    });
}

// ============================================
// FORMULAIRE DE CONTACT
// ============================================

/**
 * Initialise le formulaire de contact
 */
function initContactForm() {
    const contactForm = document.getElementById('contactForm');
    
    if (contactForm) {
        contactForm.addEventListener('submit', function(e) {
            e.preventDefault();
            handleContactFormSubmit(this);
        });
    }
}

/**
 * Gère la soumission du formulaire de contact
 * Utilise Formspree si FORMSPREE_FORM_ID est défini, sinon mailto vers CONTACT_EMAIL.
 * @param {HTMLFormElement} form - Le formulaire
 */
function handleContactFormSubmit(form) {
    const formData = new FormData(form);
    const submitButton = form.querySelector('button[type="submit"]');
    const originalText = submitButton.innerHTML;
    
    function setLoading(loading) {
        submitButton.disabled = loading;
        if (loading) {
            submitButton.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Envoi...';
        } else {
            submitButton.innerHTML = originalText;
        }
    }
    
    if (FORMSPREE_FORM_ID) {
        setLoading(true);
        // Extraire uniquement l'ID si l'URL complète a été collée (ex: https://formspree.io/f/mjgearjz -> mjgearjz)
        const formId = String(FORMSPREE_FORM_ID).trim().replace(/^https?:\/\/formspree\.io\/f\//i, '').split(/[\/?#]/)[0] || '';
        if (!formId) {
            setLoading(false);
            showToast('Configuration Formspree invalide. Utilisez l\'email direct.', 'info');
            return;
        }
        const body = new FormData(form);
        body.append('_replyto', formData.get('email'));
        body.append('_subject', formData.get('subject'));
        fetch('https://formspree.io/f/' + formId, {
            method: 'POST',
            body: body,
            headers: { 'Accept': 'application/json' }
        })
            .then(async (response) => {
                const data = await response.json().catch(() => ({}));
                if (response.ok) {
                    form.reset();
                    showToast('Message envoyé ! Vous recevrez une réponse sous peu.', 'success');
                } else {
                    const msg = (data && data.error) ? data.error : 'Erreur ' + response.status;
                    throw new Error(msg);
                }
            })
            .catch((err) => {
                const message = err && err.message && !err.message.startsWith('Erreur envoi') ? err.message : 'Erreur lors de l\'envoi. Réessayez ou contactez-moi par email.';
                showToast(message, 'info');
            })
            .finally(() => setLoading(false));
        return;
    }
    
    // Fallback : mailto (ouvre le client mail avec le message prérempli)
    const name = encodeURIComponent(formData.get('name') || '');
    const email = encodeURIComponent(formData.get('email') || '');
    const subject = encodeURIComponent(formData.get('subject') || '');
    const message = encodeURIComponent(
        (formData.get('message') || '') + '\n\n--\nEnvoyé depuis le formulaire portfolio\nDe: ' + (formData.get('name') || '') + ' <' + (formData.get('email') || '') + '>'
    );
    const mailtoUrl = 'mailto:' + CONTACT_EMAIL + '?subject=' + subject + '&body=' + message;
    form.reset();
    window.location.href = mailtoUrl;
    showToast('Ouverture de votre client mail. Si rien ne s\'ouvre, écrivez à ' + CONTACT_EMAIL, 'info');
    setTimeout(() => {
        submitButton.innerHTML = originalText;
        submitButton.disabled = false;
    }, 1500);
    
    // Pour recevoir les messages directement par email sans ouvrir le client du visiteur :
    // 1. Créez un compte sur formspree.io, 2. Créez un formulaire (email = CONTACT_EMAIL),
    // 3. Copiez l'ID du formulaire (ex: xjvqklop) et assignez-le à FORMSPREE_FORM_ID ci-dessus.
}

// ============================================
// APERÇU DU CV
// ============================================

/**
 * Initialise l'aperçu du CV : bouton "Voir le CV" pour afficher/masquer l'aperçu, téléchargement
 */
function initCVPreview() {
    const cvPreview = document.getElementById('cvPreview');
    const cvPreviewContainer = document.getElementById('cvPreviewContainer');
    const toggleBtn = document.getElementById('toggleCvPreviewBtn');
    const downloadCvBtn = document.getElementById('downloadCvBtn');
    
    const cvFileName = 'CV Olivier.pdf';
    const cvPath = `assets/cv/${cvFileName}`;
    const encodedPath = cvPath.replace(/ /g, '%20');
    const cvFullUrl = new URL(cvPath, window.location.href).href;
    
    if (downloadCvBtn) {
        downloadCvBtn.href = cvFullUrl;
        downloadCvBtn.download = cvFileName;
        downloadCvBtn.addEventListener('click', function(e) {
            fetch(encodedPath)
                .then(response => response.blob())
                .then(blob => {
                    const url = window.URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = cvFileName;
                    document.body.appendChild(a);
                    a.click();
                    window.URL.revokeObjectURL(url);
                    document.body.removeChild(a);
                })
                .catch(() => {});
        });
    }
    
    const cvOpenInNewTab = document.getElementById('cvOpenInNewTab');
    if (cvOpenInNewTab) cvOpenInNewTab.href = cvFullUrl;
    
    if (toggleBtn && cvPreviewContainer && cvPreview) {
        toggleBtn.addEventListener('click', function() {
            const isVisible = cvPreviewContainer.style.display !== 'none';
            const viewText = (translations[currentLang] && translations[currentLang].cv && translations[currentLang].cv.view) ? translations[currentLang].cv.view : 'Voir le CV';
            const hideText = (translations[currentLang] && translations[currentLang].cv && translations[currentLang].cv.hide) ? translations[currentLang].cv.hide : 'Masquer le CV';
            if (!isVisible) {
                if (!cvPreview.src) cvPreview.src = cvFullUrl;
                cvPreviewContainer.style.display = 'block';
                toggleBtn.querySelector('span').textContent = hideText;
                toggleBtn.querySelector('i').className = 'fas fa-eye-slash';
            } else {
                cvPreviewContainer.style.display = 'none';
                toggleBtn.querySelector('span').textContent = viewText;
                toggleBtn.querySelector('i').className = 'fas fa-eye';
            }
        });
    }
}

// ============================================
// VÉRIFICATION DE L'IMAGE DE PROFIL
// ============================================

/**
 * Vérifie si l'image de profil existe, sinon affiche le placeholder
 */
function checkProfileImage() {
    const profileImage = document.getElementById('profileImage');
    const profilePlaceholder = document.getElementById('profilePlaceholder');
    
    if (profileImage && profilePlaceholder) {
        profileImage.onerror = function() {
            this.style.display = 'none';
            profilePlaceholder.style.display = 'flex';
        };
        
        // Vérifier si l'image existe
        const img = new Image();
        img.onload = function() {
            profileImage.style.display = 'block';
            profilePlaceholder.style.display = 'none';
        };
        img.onerror = function() {
            profileImage.style.display = 'none';
            profilePlaceholder.style.display = 'flex';
        };
        img.src = profileImage.src;
    }
}

// ============================================
// UTILITAIRES
// ============================================

/**
 * Fonction utilitaire pour formater les dates
 * @param {string} dateString - Date au format ISO
 * @returns {string} - Date formatée
 */
function formatDate(dateInput) {
    let date = null;
    if (dateInput instanceof Date) {
        date = dateInput;
    } else if (dateInput && typeof dateInput === 'object' && dateInput.date) {
        const meta = getArticlePublicationMeta(dateInput);
        date = meta ? meta.instant : null;
    } else {
        date = parsePublicationDate(dateInput);
    }
    if (!date || !Number.isFinite(date.getTime())) return '';
    const locale = currentLang === 'en' ? 'en-US' : 'fr-FR';
    return date.toLocaleDateString(locale, {
        year: 'numeric',
        month: 'long',
        day: 'numeric'
    });
}

// ============================================
// CHARGEMENT DES COMPÉTENCES
// ============================================

function createEmptySkillsData() {
    return {
        frontend: [],
        backend: [],
        blockchain: [],
        tools: [],
        certifications: []
    };
}

function cloneSkillsData(data) {
    const normalized = normalizeSkillsData(data);
    const out = createEmptySkillsData();
    SKILL_CATEGORIES.forEach(function (cat) {
        out[cat] = normalized[cat].map(function (item) { return { ...item }; });
    });
    return out;
}

function hasAnySkills(data) {
    const normalized = normalizeSkillsData(data);
    return SKILL_CATEGORIES.some(function (cat) {
        return normalized[cat].length > 0;
    });
}

function normalizeSkillsData(raw) {
    const base = createEmptySkillsData();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
    SKILL_CATEGORIES.forEach(function (cat) {
        base[cat] = Array.isArray(raw[cat]) ? raw[cat] : [];
    });
    return base;
}

function getLocalSkills() {
    try {
        const stored = localStorage.getItem(SKILLS_STORAGE_KEY);
        if (!stored) return createEmptySkillsData();
        return normalizeSkillsData(JSON.parse(stored));
    } catch (e) {
        return createEmptySkillsData();
    }
}

function setLocalSkills(data) {
    localStorage.setItem(SKILLS_STORAGE_KEY, JSON.stringify(normalizeSkillsData(data)));
}

function clearLocalSkills() {
    localStorage.removeItem(SKILLS_STORAGE_KEY);
}

function saveLocalSkillEntry(category, skill) {
    const all = getLocalSkills();
    if (!SKILL_CATEGORIES.includes(category)) return;
    all[category].push(skill);
    setLocalSkills(all);
}

function ensureSkillsEditableSnapshot() {
    const local = getLocalSkills();
    if (hasAnySkills(local)) {
        currentSkillsData = cloneSkillsData(local);
        return currentSkillsData;
    }
    const seeded = cloneSkillsData(currentSkillsData);
    if (hasAnySkills(seeded)) {
        setLocalSkills(seeded);
    }
    return seeded;
}

function exportSkills() {
    mergeSkillsFromSources()
        .then(function (all) {
            const blob = new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'skills.json';
            a.click();
            URL.revokeObjectURL(url);
        })
        .catch(function () {
            const blob = new Blob([JSON.stringify(getLocalSkills(), null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'skills.json';
            a.click();
            URL.revokeObjectURL(url);
        });
}

/**
 * Libellé i18n d'une catégorie de compétences.
 */
function getSkillCategoryLabel(labelKey) {
    const skillsT = translations[currentLang] && translations[currentLang].skills;
    if (skillsT && skillsT[labelKey]) return skillsT[labelKey];
    return labelKey;
}

/**
 * Libellé du nombre de compétences (singulier / pluriel).
 */
function getSkillCountLabel(count, isCertification) {
    const skillsT = (translations[currentLang] && translations[currentLang].skills) || {};
    const one = isCertification ? (skillsT.certOne || 'certification') : (skillsT.skillOne || 'compétence');
    const many = isCertification ? (skillsT.certMany || 'certifications') : (skillsT.skillMany || 'compétences');
    return count + ' ' + (count <= 1 ? one : many);
}

// Compétences enregistrées dans la base mais masquées sur la page publique.
const HIDDEN_SKILLS = ['project catalyst', 'plutus'];

// Logos des outils ; une compétence absente de cette liste affiche son initiale.
const SKILL_LOGOS = {
    'html': 'html5.svg', 'tailwindcss': 'tailwindcss.svg', 'tailwind css': 'tailwindcss.svg', 'css': 'css.svg',
    'next.js': 'nextdotjs.svg', 'react': 'react.svg', 'javascript': 'javascript.svg', 'typescript': 'typescript.svg',
    'supabase': 'supabase.svg', 'node.js': 'nodedotjs.svg', 'nestjs': 'nestjs.svg', 'postgresql': 'postgresql.svg',
    'cardano wallets': 'cardano.svg', 'marlowe': 'marlowe.webp', 'marlowe playground': 'marlowe.webp',
    'blockfrost': 'blockfrost.webp', 'aiken': 'aiken.webp', 'haskell': 'haskell.svg', 'mesh sdk': 'mesh.webp',
    'zealy quests': 'zealy.webp', 'canva': 'canva.webp', 'demeter.run': 'demeter.webp', 'mentimeter': 'mentimeter.webp',
    'obsidian': 'obsidian.svg', 'git': 'git.svg', 'linux': 'linux.svg', 'figma': 'figma.svg',
    'polkadot blockchain academy (pba-x)': 'polkadot.svg', 'midnight explorer': 'midnight.webp',
    'behaviour change for climate': 'fas fa-leaf'
};

/**
 * Mosaïque des compétences : chaque titre s'étire pour que toutes les lignes soient pleines.
 */
function renderSkillsCategoriesGrid(skillsData) {
    const grid = document.getElementById('skillsCategoriesGrid');
    if (!grid) return;

    grid.innerHTML = '<div></div><div></div>';
    ['blockchain', 'tools', 'frontend', 'backend', 'certifications'].forEach(function (categoryKey, index) {
        const meta = SKILL_CATEGORY_META[categoryKey];

        const skills = (skillsData[categoryKey] || []).filter(function (skill) {
            return !HIDDEN_SKILLS.includes(String(skill.name || '').trim().toLowerCase());
        }).sort(function (a, b) {
            return (Number(b.level) || 0) - (Number(a.level) || 0);
        });
        if (!skills.length) return;

        const tiles = skills.map(function (skill) {
            const name = String(skill.name || '').trim();
            const logo = SKILL_LOGOS[name.toLowerCase()];
            const mark = /^fa/.test(logo || '') ? '<b aria-hidden="true"><i class="' + logo + '"></i></b>' : logo
                ? '<img src="assets/images/skills/' + logo + '" alt="" width="40" height="40" loading="lazy" decoding="async">'
                : '<b aria-hidden="true">' + escapeHtml(name.charAt(0).toUpperCase()) + '</b>';
            // Seules les certifications renvoient vers une preuve ; les autres liens mènent au site de l'outil.
            const url = meta.certifications ? String(skill.link || '').trim() : '';
            const body = mark + '<span>' + escapeHtml(name) + '</span>';
            return '<li>' + (/^https?:/i.test(url)
                ? '<a class="skill-tile" href="' + escapeAttr(url) + '" target="_blank" rel="noopener noreferrer">' + body + '</a>'
                : '<div class="skill-tile">' + body + '</div>') + '</li>';
        }).join('');

        const group = document.createElement('section');
        group.className = 'skill-group skill-group--' + categoryKey + (skills.length % 4 < 2 ? ' skill-group--wide' : '');
        group.style.setProperty('--fill-4', 4 - skills.length % 4);
        group.style.setProperty('--fill-3', 3 - skills.length % 3);
        group.innerHTML = '<h3><i class="' + meta.icon + '" aria-hidden="true"></i><span>' + escapeHtml(getSkillCategoryLabel(meta.labelKey)) + '</span></h3><ul>' + tiles + '</ul>';
        grid.children[index < 2 ? 0 : 1].appendChild(group);
    });
}

/**
 * Ouvre une catégorie dans une modal dédiée.
 */
let skillsModalReturnFocus = null;

function isSkillsModalOpen() {
    const overlay = document.getElementById('skillsModalOverlay');
    return !!(overlay && overlay.classList.contains('skills-modal--open'));
}

function skillsModalOnKeydown(e) {
    if (e.key === 'Escape') {
        e.preventDefault();
        closeSkillsCategory();
    }
}

function openSkillsModalShell() {
    const overlay = document.getElementById('skillsModalOverlay');
    const closeBtn = document.getElementById('skillsModalClose');
    const modal = document.getElementById('skillsModal');
    if (!overlay) return;

    const skillsT = translations[currentLang] && translations[currentLang].skills;
    if (closeBtn) {
        closeBtn.setAttribute('aria-label', (skillsT && skillsT.closeModal) ? skillsT.closeModal : 'Fermer');
    }

    if (!isSkillsModalOpen()) {
        skillsModalReturnFocus = document.activeElement;
        overlay.classList.add('skills-modal--open');
        overlay.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';
        document.addEventListener('keydown', skillsModalOnKeydown);
    }
    if (modal) {
        modal.focus();
    }
}

function closeSkillsModalShell() {
    const overlay = document.getElementById('skillsModalOverlay');
    if (!overlay || !isSkillsModalOpen()) return;

    overlay.classList.remove('skills-modal--open');
    overlay.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    document.removeEventListener('keydown', skillsModalOnKeydown);

    const modalEl = document.getElementById('skillsModal');
    if (modalEl) modalEl.classList.remove('skills-modal--cardano');

    const ref = skillsModalReturnFocus;
    skillsModalReturnFocus = null;
    if (ref && typeof ref.focus === 'function') {
        try { ref.focus(); } catch (_) { /* ignore */ }
    }
}

function openSkillsCategory(categoryKey) {
    if (!SKILL_CATEGORIES.includes(categoryKey)) return;

    activeSkillsCategory = categoryKey;
    renderSkillsCategoryPanel(categoryKey, currentSkillsData);
    openSkillsModalShell();
}

/**
 * Ferme la modal compétences.
 */
function closeSkillsCategory() {
    closeSkillsModalShell();
    activeSkillsCategory = null;
}

/**
 * Rendu des compétences d'une catégorie dans la modal.
 */
function renderSkillsCategoryPanel(categoryKey, skillsData) {
    const meta = SKILL_CATEGORY_META[categoryKey];
    const modal = document.getElementById('skillsModal');
    const titleEl = document.getElementById('skillsModalTitle');
    const countEl = document.getElementById('skillsModalCount');
    const iconWrap = document.getElementById('skillsModalIcon');
    const grid = document.getElementById('skillsModalGrid');
    if (!meta || !titleEl || !grid) return;

    if (modal) {
        modal.classList.toggle('skills-modal--cardano', !!meta.cardano);
    }
    if (iconWrap) {
        iconWrap.innerHTML = '<i class="' + meta.icon + '" aria-hidden="true"></i>';
        iconWrap.classList.toggle('skills-modal-icon--cardano', !!(meta.cardano || meta.certifications));
    }
    grid.className = 'skills-grid' + (meta.certifications ? ' skills-grid--certifications' : '');

    titleEl.textContent = getSkillCategoryLabel(meta.labelKey);

    const skills = (skillsData && skillsData[categoryKey]) ? skillsData[categoryKey] : [];
    if (countEl) countEl.textContent = getSkillCountLabel(skills.length, meta.certifications);

    if (!skills.length) {
        const emptyMsg = (translations[currentLang] && translations[currentLang].skills && translations[currentLang].skills.emptyCategory)
            ? translations[currentLang].skills.emptyCategory
            : 'Aucune compétence dans cette catégorie.';
        grid.innerHTML = '<p class="loading">' + escapeHtml(emptyMsg) + '</p>';
        refreshAdminOnlyVisibility();
        return;
    }

    grid.innerHTML = '';
    skills.forEach(function (skill, index) {
        const skillElement = createSkillItem(skill);
        const wrap = document.createElement('div');
        wrap.className = 'skill-admin-wrap';
        wrap.appendChild(skillElement);
        if (isAdminPage()) {
            wrap.insertAdjacentHTML('beforeend',
                '<button type="button" class="inline-edit-btn inline-edit-btn--skill admin-only" data-entity="skill" data-category="' + categoryKey + '" data-index="' + index + '" style="display:none;">' +
                '<i class="fas fa-pen"></i></button>'
            );
        }
        grid.appendChild(wrap);
    });

    refreshAdminOnlyVisibility();
}

/**
 * Navigation modal compétences.
 */
function initSkillsHub() {
    const overlay = document.getElementById('skillsModalOverlay');
    if (overlay && !overlay.dataset.bound) {
        overlay.dataset.bound = '1';
        overlay.addEventListener('click', function (e) {
            if (e.target === overlay) closeSkillsCategory();
        });
    }
    const closeBtn = document.getElementById('skillsModalClose');
    if (closeBtn && !closeBtn.dataset.bound) {
        closeBtn.dataset.bound = '1';
        closeBtn.addEventListener('click', function (e) {
            e.preventDefault();
            closeSkillsCategory();
        });
    }
}

/**
 * Charge les compétences depuis skills.json et les affiche avec des barres de progression
 */
async function loadSkills() {
    const loadGen = ++contentLoadGeneration.skills;
    try {
        let skillsData = null;
        let usedSupabase = false;
        if (typeof window.fetchPortfolioBody === 'function') {
            try {
                const remote = await window.fetchPortfolioBody('skills');
                if (remote && typeof remote === 'object' && !Array.isArray(remote)) {
                    skillsData = normalizeSkillsData(remote);
                    usedSupabase = true;
                }
            } catch (e) {
                console.warn('Lecture Supabase skills:', e);
            }
        }
        if (!usedSupabase) {
            skillsData = await mergeSkillsFromSources();
        }
        if (loadGen !== contentLoadGeneration.skills) return;
        skillsData = normalizeSkillsData(skillsData);
        currentSkillsData = cloneSkillsData(skillsData);

        renderSkillsCategoriesGrid(currentSkillsData);
        if (isAdminPage()) updateLocalSkillsList();

        if (activeSkillsCategory && SKILL_CATEGORIES.includes(activeSkillsCategory)) {
            renderSkillsCategoryPanel(activeSkillsCategory, currentSkillsData);
            if (isSkillsModalOpen()) {
                openSkillsModalShell();
            }
        } else {
            closeSkillsCategory();
        }
        notifySectionContentLoaded();

    } catch (error) {
        console.error('Erreur lors du chargement des compétences:', error);
        const grid = document.getElementById('skillsCategoriesGrid');
        const loadingMsg = (translations[currentLang] && translations[currentLang].skills && translations[currentLang].skills.loading)
            ? translations[currentLang].skills.loading
            : 'Chargement des compétences...';
        if (grid) {
            grid.innerHTML = '<p class="loading" style="color: #ef4444;">Erreur lors du chargement des compétences.</p>';
        }
        const panelGrid = document.getElementById('skillsModalGrid');
        if (panelGrid) {
            panelGrid.innerHTML = '<p class="loading" style="color: #ef4444;">Erreur lors du chargement des compétences.</p>';
        }
    }
}

/**
 * Crée un élément de compétence premium (sans pourcentage affiché) ; si skill.link est défini, toute la carte est cliquable.
 * @param {Object} skill - Données de la compétence (name, icon, level, link?)
 * @returns {HTMLElement} - Élément HTML de la compétence (a ou div)
 */
function createSkillItem(skill) {
    const hasLink = skill.link && typeof skill.link === 'string' && skill.link.trim() !== '';
    const isCertified = !!skill.certification;
    const safeLevel = Number.isFinite(Number(skill.level)) ? Math.max(0, Math.min(100, Number(skill.level))) : 0;
    const tag = hasLink ? 'a' : 'div';
    const skillItem = document.createElement(tag);
    skillItem.className = 'skill-item' + (hasLink ? ' skill-item--link' : '') + (isCertified ? ' skill-item--certified' : '');
    skillItem.style.setProperty('--skill-level', safeLevel + '%');
    if (hasLink) {
        skillItem.href = skill.link.trim();
        skillItem.target = '_blank';
        skillItem.rel = 'noopener noreferrer';
        skillItem.setAttribute('title', 'Ouvrir ' + skill.name);
    }
    const certifiedText = (translations[currentLang] && translations[currentLang].skills && translations[currentLang].skills.certified) ? translations[currentLang].skills.certified : 'Certifié';
    const badgeText = isCertified ? certifiedText : '';
    skillItem.innerHTML = `
        <span class="skill-item-icon"><i class="${skill.icon}" aria-hidden="true"></i></span>
        <span class="skill-name">${skill.name}</span>
        <span class="skill-meter" aria-hidden="true"><span class="skill-meter-fill"></span></span>
        ${isCertified ? `<span class="skill-badge">${badgeText}</span>` : ''}
        ${hasLink ? '<i class="fas fa-external-link-alt skill-item-external" aria-hidden="true"></i>' : ''}
    `;
    return skillItem;
}


// ============================================
// ARRIÈRE-PLAN UNIFIÉ (parallaxe au scroll)
// ============================================

/**
 * Déplace subtilement les couches du fond selon le scroll (sans coutures entre sections).
 */
function initPortfolioBackground() {
    var bg = document.querySelector('.portfolio-bg');
    if (!bg) return;

    var reducedMotion = false;
    try {
        reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (_e) { /* ignore */ }

    var ticking = false;

    function applyScrollShift() {
        var y = window.scrollY || document.documentElement.scrollTop || 0;
        document.documentElement.style.setProperty('--bg-scroll-y', reducedMotion ? '0' : String(y));
        ticking = false;
    }

    window.addEventListener('scroll', function () {
        if (!ticking) {
            ticking = true;
            requestAnimationFrame(applyScrollShift);
        }
    }, { passive: true });

    applyScrollShift();
}

// ============================================
// ANIMATIONS AU SCROLL
// ============================================

/**
 * Initialise les animations au scroll pour les éléments
 */
function initScrollAnimations() {
    if (!isAdminPage()) return; // Page publique : le contenu s'affiche tout de suite.
    // Sélectionner tous les éléments à animer
    const animatedElements = document.querySelectorAll('.skill-category, .skill-category-card, .project-card, .article-item, .experience-card, .service-card');
    
    
    // Créer un Intersection Observer pour détecter quand les éléments entrent dans la vue
    const observer = new IntersectionObserver((entries) => {
        entries.forEach((entry, index) => {
            if (entry.isIntersecting) {
                // Ajouter un délai progressif pour un effet en cascade
                setTimeout(() => {
                    entry.target.style.opacity = '1';
                    entry.target.style.transform = 'translateY(0)';
                    
                    // Ajouter une classe pour les animations spécifiques
                    if (entry.target.classList.contains('skill-category')) {
                        entry.target.style.animation = 'fadeInScale 0.6s ease forwards';
                    } else if (entry.target.classList.contains('project-card')) {
                        entry.target.style.animation = `zoomIn 0.6s ease forwards ${index * 0.1}s`;
                    } else if (entry.target.classList.contains('service-card')) {
                        entry.target.style.animation = `fadeInUp 0.55s ease forwards ${index * 0.05}s`;
                    } else if (entry.target.classList.contains('article-item')) {
                        const isEven = Array.from(entry.target.parentElement.children).indexOf(entry.target) % 2 === 0;
                        entry.target.style.animation = isEven 
                            ? 'slideInLeft 0.6s ease forwards' 
                            : 'slideInRight 0.6s ease forwards';
                    } else if (entry.target.classList.contains('experience-card')) {
                        entry.target.style.animation = 'fadeInUp 0.55s ease forwards';
                    }
                }, index * 100);
                
                // Ne plus observer cet élément une fois animé
                observer.unobserve(entry.target);
            }
        });
    }, {
        threshold: 0.1,
        rootMargin: '0px 0px -50px 0px'
    });
    
    // Observer tous les éléments
    animatedElements.forEach((element, index) => {
        // Initialiser l'état invisible
        element.style.opacity = '0';
        element.style.transform = 'translateY(30px)';
        element.style.transition = 'opacity 0.6s ease, transform 0.6s ease';
        
        observer.observe(element);
    });
    
    // Animation spéciale pour l'image de profil
    const aboutImage = document.querySelector('.about-image');
    if (aboutImage) {
        const imageObserver = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.style.animation = 'fadeInScale 0.8s ease forwards';
                    imageObserver.unobserve(entry.target);
                }
            });
        }, { threshold: 0.3 });
        
        imageObserver.observe(aboutImage);
    }
}

// ============================================
// SYSTÈME DE TRADUCTION
// ============================================
// Les variables translations et currentLang sont déjà déclarées en haut du fichier

/**
 * Phrases du sous-titre hero (rotation une ligne à la fois).
 * @param {string} lang
 * @returns {string[]}
 */
function getHeroSubtitleRotate(lang) {
    const pack = translations[lang];
    const rotate = pack && pack.hero && pack.hero.subtitleRotate;
    if (!Array.isArray(rotate) || !rotate.length) {
        return [];
    }
    return rotate.filter(function(p) {
        return typeof p === 'string' && p.trim().length;
    });
}

function stopHeroTypewriter() {
    if (heroTypewriterTimerId !== null) {
        clearTimeout(heroTypewriterTimerId);
        heroTypewriterTimerId = null;
    }
    if (heroRotateDelayId !== null) {
        clearTimeout(heroRotateDelayId);
        heroRotateDelayId = null;
    }
}

/**
 * Machine à écrire + rotation continue : chaque phrase sur une seule ligne, puis pause puis suivante.
 */
function startHeroTypewriter(lang) {
    const el = document.getElementById('heroTypewriter');
    if (!el) return;
    stopHeroTypewriter();

    const phrases = getHeroSubtitleRotate(lang);
    el.setAttribute('aria-label', phrases.join(' — '));
    el.classList.remove('hero-typewriter--final');
    el.replaceChildren();

    if (!phrases.length) {
        return;
    }

    let phraseIndex = 0;
    const stepMs = 175;

    function scheduleNextPhrase() {
        heroRotateDelayId = setTimeout(function() {
            heroRotateDelayId = null;
            phraseIndex = (phraseIndex + 1) % phrases.length;
            el.classList.remove('hero-typewriter--final');
            el.replaceChildren();
            beginPhraseTypewriter(phrases[phraseIndex]);
        }, HERO_ROTATE_PAUSE_MS);
    }

    function beginPhraseTypewriter(full) {
        const cursorEl = document.createElement('span');
        cursorEl.className = 'hero-role-cursor';
        cursorEl.setAttribute('aria-hidden', 'true');
        el.appendChild(cursorEl);
        syncHeroRoleLineToNameWidthSoon();

        const chars = Array.from(full);
        let i = 0;

        function tick() {
            if (i >= chars.length) {
                heroTypewriterTimerId = null;
                finalizeHeroTypewriterPlainText(el, full);
                syncHeroRoleLineToNameWidthSoon();
                scheduleNextPhrase();
                return;
            }
            const span = document.createElement('span');
            span.className = 'hero-typewriter-char';
            span.setAttribute('aria-hidden', 'true');
            span.textContent = chars[i];
            el.insertBefore(span, cursorEl);
            i++;
            heroTypewriterTimerId = setTimeout(tick, stepMs);
        }

        heroTypewriterTimerId = setTimeout(tick, 450);
    }

    beginPhraseTypewriter(phrases[0]);
}

/**
 * Initialise le système de traduction
 */
async function initTranslations() {
    try {
        const response = await fetch('translations.json');
        if (!response.ok) {
            throw new Error('Impossible de charger les traductions');
        }
        translations = await response.json();
        try {
            const contentResponse = await fetch('content-translations.json');
            if (contentResponse.ok) contentTranslations = await contentResponse.json();
        } catch (e) {
            console.warn('content-translations.json non disponible, contenus affichés dans leur langue d\'origine.');
        }

        // Appliquer la langue sauvegardée
        changeLanguage(currentLang);
    } catch (error) {
        console.error('Erreur lors du chargement des traductions:', error);
    }
}

/**
 * Change la langue du portfolio
 * @param {string} lang - Code de la langue ('fr' ou 'en')
 */
function changeLanguage(lang) {
    if (!translations[lang]) {
        console.error(`Langue non supportée: ${lang}`);
        return;
    }
    
    currentLang = lang;
    localStorage.setItem('portfolio-lang', lang);
    
    // Mettre à jour l'attribut lang du HTML
    document.documentElement.lang = lang;
    const htmlLang = document.getElementById('htmlLang');
    if (htmlLang) {
        htmlLang.lang = lang;
    }
    
    // Mettre à jour tous les éléments avec data-i18n
    document.querySelectorAll('[data-i18n]').forEach(element => {
        const key = element.getAttribute('data-i18n');
        const keys = key.split('.');
        let value = translations[lang];
        
        // Naviguer dans l'objet de traduction
        for (const k of keys) {
            if (value && value[k]) {
                value = value[k];
            } else {
                value = null;
                break;
            }
        }
        
        if (value) {
            // Si l'élément contient des icônes, préserver le HTML
            if (element.innerHTML.includes('<i class=') || element.innerHTML.includes('<i class="')) {
                const iconMatch = element.innerHTML.match(/<i[^>]*>.*?<\/i>/);
                if (iconMatch) {
                    element.innerHTML = iconMatch[0] + ' ' + value;
                } else {
                    element.textContent = value;
                }
            } else {
                element.textContent = value;
            }
        }
    });
    
    document.querySelectorAll('[data-i18n-placeholder]').forEach(function (element) {
        const key = element.getAttribute('data-i18n-placeholder');
        if (!key) return;
        const keys = key.split('.');
        let value = translations[lang];
        for (let i = 0; i < keys.length; i++) {
            if (value && value[keys[i]]) {
                value = value[keys[i]];
            } else {
                value = null;
                break;
            }
        }
        if (typeof value === 'string') {
            element.placeholder = value;
        }
    });
    
    // Mettre à jour l'indicateur de langue
    const currentLangSpan = document.getElementById('currentLang');
    if (currentLangSpan) {
        currentLangSpan.textContent = lang.toUpperCase();
    }
    
    // Fermer le menu déroulant
    const langDropdown = document.getElementById('langDropdown');
    const langBtnClose = document.getElementById('langBtn');
    if (langDropdown) {
        langDropdown.classList.remove('active');
    }
    if (langBtnClose) {
        langBtnClose.setAttribute('aria-expanded', 'false');
        langBtnClose.closest('.language-selector')?.classList.remove('is-open');
    }

    // Mettre à jour le libellé du bouton de thème selon la langue
    const activeTheme = document.body.getAttribute('data-theme') || 'light';
    applyTheme(activeTheme);
    
    // Recharger projets, expériences, compétences et impact ; réafficher les articles depuis la mémoire
    loadProjects();
    loadExperiences();
    refreshArticlesUiFromCurrentData();
    loadSkills();
    loadImpact();
    syncHeaderStackHeight();
    requestAnimationFrame(function() {
        syncHeroRoleLineToNameWidthSoon();
    });
    startHeroTypewriter(lang);
    updateNewsletterUiTexts();
    if (typeof window.__updateBackToTopLabel === 'function') {
        window.__updateBackToTopLabel();
    }
}

/**
 * Initialise le sélecteur de langue
 */
function initLanguageSelector() {
    const langBtn = document.getElementById('langBtn');
    const langDropdown = document.getElementById('langDropdown');
    const langOptions = document.querySelectorAll('.lang-option');
    
    // Toggle du menu déroulant
    if (langBtn && langDropdown) {
        langBtn.addEventListener('click', function(e) {
            e.stopPropagation();
            langDropdown.classList.toggle('active');
            const open = langDropdown.classList.contains('active');
            langBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
            langBtn.closest('.language-selector')?.classList.toggle('is-open', open);
        });
        
        // Fermer le menu en cliquant ailleurs
        document.addEventListener('click', function() {
            langDropdown.classList.remove('active');
            langBtn.setAttribute('aria-expanded', 'false');
            langBtn.closest('.language-selector')?.classList.remove('is-open');
        });
        
        // Empêcher la fermeture en cliquant dans le menu
        langDropdown.addEventListener('click', function(e) {
            e.stopPropagation();
        });

        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && langDropdown.classList.contains('active')) {
                langDropdown.classList.remove('active');
                langBtn.setAttribute('aria-expanded', 'false');
                langBtn.closest('.language-selector')?.classList.remove('is-open');
                langBtn.focus();
            }
        });
    }
    
    // Gérer les clics sur les options de langue
    langOptions.forEach(option => {
        option.addEventListener('click', function() {
            const lang = this.getAttribute('data-lang');
            changeLanguage(lang);
        });
    });
}

// ============================================
// ADMINISTRATION DES ARTICLES
// ============================================

/**
 * Initialise le système d'administration des articles
 */
function initArticleAdmin() {
    const adminBtn = document.getElementById('adminBtn');
    const adminPanel = document.getElementById('adminPanel');
    const closeAdminBtn = document.getElementById('closeAdminBtn');
    const addArticleForm = document.getElementById('addArticleForm');
    const exportBtn = document.getElementById('exportArticlesBtn');
    const clearBtn = document.getElementById('clearLocalArticlesBtn');
    const typeDirect = document.getElementById('articleTypeDirect');
    const typeExternal = document.getElementById('articleTypeExternal');
    const titleInput = document.getElementById('articleTitle');
    const authorInput = document.getElementById('articleAuthor');
    const categoryInput = document.getElementById('articleCategory');
    const contentInput = document.getElementById('articleContent');
    const linkInput = document.getElementById('articleLink');
    const externalDescriptionInput = document.getElementById('articleExternalDescription');
    const slugInput = document.getElementById('articleSlug');
    
    // Ouvrir le panneau d'administration (réinitialiser le mode édition)
    if (adminBtn && adminPanel) {
        adminBtn.addEventListener('click', function() {
            adminPanel.style.display = 'flex';
            ensureArticlesEditableSnapshot();
            setupArticleCategorySelect('');
            if (addArticleForm) {
                addArticleForm.dataset.editingIndex = '';
                addArticleForm.dataset.editingArticleKey = '';
                addArticleForm.reset();
                window.__articleImageDataUrl = '';
                const imgFile = document.getElementById('articleImageFile');
                const imgStatus = document.getElementById('articleImageStatus');
                if (imgFile) imgFile.value = '';
                if (imgStatus) imgStatus.textContent = 'Choisis une image de couverture (optionnel).';
                const articleDateEl = document.getElementById('articleDate');
                if (articleDateEl) articleDateEl.value = new Date().toISOString().split('T')[0];
                if (typeDirect) typeDirect.checked = true;
                toggleArticleAdminMode();
                const featuredReset = document.getElementById('articleIsFeatured');
                if (featuredReset) featuredReset.checked = false;
                const submitBtn = document.getElementById('articleSubmitBtn');
                if (submitBtn) submitBtn.innerHTML = '<i class="fas fa-plus"></i> Ajouter l\'article';
            }
            updateLocalArticlesList();
            refreshArticleEditorPreview();
        });
    }
    
    // Fermer le panneau d'administration
    if (closeAdminBtn && adminPanel) {
        closeAdminBtn.addEventListener('click', function() {
            adminPanel.style.display = 'none';
        });
    }
    
    // Fermer en cliquant en dehors (overlay modal uniquement)
    if (adminPanel && !isAdminPage()) {
        adminPanel.addEventListener('click', function(e) {
            if (e.target === adminPanel) {
                adminPanel.style.display = 'none';
            }
        });
    }
    
    // Gérer l'ajout ou la mise à jour d'un article
    if (typeDirect) typeDirect.addEventListener('change', toggleArticleAdminMode);
    if (typeExternal) typeExternal.addEventListener('change', toggleArticleAdminMode);
    if (typeDirect) typeDirect.addEventListener('change', refreshArticleEditorPreview);
    if (typeExternal) typeExternal.addEventListener('change', refreshArticleEditorPreview);
    if (titleInput) titleInput.addEventListener('input', function () {
        const slugEl = document.getElementById('articleSlug');
        const isEditing = !!(addArticleForm && addArticleForm.dataset.editingIndex !== undefined && addArticleForm.dataset.editingIndex !== '');
        if (slugEl && !isEditing) slugEl.value = slugifyArticleTitle(titleInput.value || '');
        refreshArticleEditorPreview();
    });
    if (authorInput) authorInput.addEventListener('input', refreshArticleEditorPreview);
    if (categoryInput) categoryInput.addEventListener('input', refreshArticleEditorPreview);
    if (contentInput) contentInput.addEventListener('input', refreshArticleEditorPreview);
    if (linkInput) linkInput.addEventListener('input', refreshArticleEditorPreview);
    if (externalDescriptionInput) externalDescriptionInput.addEventListener('input', refreshArticleEditorPreview);
    if (slugInput) slugInput.addEventListener('input', refreshArticleEditorPreview);

    if (addArticleForm) {
        addArticleForm.addEventListener('submit', async function(e) {
            e.preventDefault();
            const submitBtn = document.getElementById('articleSubmitBtn');
            if (submitBtn) submitBtn.disabled = true;
            try {
            const title = String(document.getElementById('articleTitle').value || '').trim();
            if (!title) {
                notifyUser('Ajoute un titre.', 'info', 5000);
                return;
            }
            const author = document.getElementById('articleAuthor').value.trim();
            const category = normalizeArticleCategory(document.getElementById('articleCategory').value);
            const content = document.getElementById('articleContent').value.trim() || null;
            const link = document.getElementById('articleLink').value.trim() || null;
            const externalDescription = document.getElementById('articleExternalDescription').value.trim() || null;
            let image = (window.__articleImageDataUrl && String(window.__articleImageDataUrl).trim()) ? String(window.__articleImageDataUrl).trim() : null;
            if (image && isDataImageUrl(image)) {
                image = await uploadArticleCoverImage(image);
            }
            const editingKey = addArticleForm.dataset.editingArticleKey || '';
            const editingIndex = addArticleForm.dataset.editingIndex;
            const slug = editingKey
                ? getArticleCanonicalSlug(currentArticlesData.find(function (a) {
                    return getArticleDedupKey(a) === editingKey;
                }) || { title: title })
                : slugifyArticleTitle(title);
            const articleType = typeExternal && typeExternal.checked ? 'external' : 'direct';
            const directContent = articleType === 'direct' ? content : null;
            const externalLink = articleType === 'external' ? link : null;
            if (articleType === 'direct' && !author) {
                notifyUser('Ajoute le nom de l’auteur pour un article direct.', 'info', 5000);
                return;
            }
            if ((articleType === 'direct' && !directContent) || (articleType === 'external' && !externalLink)) {
                notifyUser(articleType === 'direct'
                    ? 'Ajoute le texte de l’article.'
                    : 'Ajoute le lien de l’article.', 'info', 5000);
                return;
            }
            const publishedAt = new Date().toISOString().split('T')[0];
            const dateEl = document.getElementById('articleDate');
            const dateFromForm = dateEl && dateEl.value ? String(dateEl.value).trim() : '';
            const publicationDate = dateFromForm || publishedAt;
            const isNewArticleSubmit = !editingKey;
            const featuredCheckbox = document.getElementById('articleIsFeatured');
            const wantsFeatured = !!(featuredCheckbox && featuredCheckbox.checked);
            const notifyCheckbox = document.getElementById('articleNotify');
            const notifySubscribers = !notifyCheckbox || notifyCheckbox.checked;
            const oldArticle = editingKey
                ? (currentArticlesData.find(function (a) { return getArticleDedupKey(a) === editingKey; }) || {})
                : {};
            let applyFeatured = wantsFeatured;
            if (applyFeatured && !oldArticle.is_featured && countFeaturedArticles(currentArticlesData) >= MAX_FEATURED_ARTICLES) {
                applyFeatured = false;
                notifyUser('Maximum ' + MAX_FEATURED_ARTICLES + ' articles à la une — ajouté sans mise en avant.', 'info', 5000);
            }
            const article = {
                title: title,
                author: author,
                category: category || null,
                content: directContent,
                description: articleType === 'external' ? externalDescription : null,
                slug: slug,
                link: externalLink,
                type: articleType,
                image: image,
                date: publicationDate,
                is_featured: applyFeatured
            };
            if (applyFeatured) {
                article.display_order = oldArticle.is_featured && Number.isFinite(Number(oldArticle.display_order))
                    ? Number(oldArticle.display_order)
                    : (getFeaturedArticlesSorted(currentArticlesData).reduce(function (max, item) {
                        return Math.max(max, Number(item.display_order) || 0);
                    }, 0) + 1);
            }
            if (isNewArticleSubmit) {
                article.publishedAt = new Date().toISOString();
            }
            let next;
            if (editingKey) {
                const old = oldArticle;
                article.slug = old.slug ? normalizeArticleSlug(old.slug) : article.slug;
                if (!article.image && old.image) article.image = old.image;
                if (old.date && !dateFromForm) article.date = old.date;
                if (old.publishedAt) article.publishedAt = old.publishedAt;
                if (old.is_featured && !applyFeatured) {
                    delete article.display_order;
                }
                if (dateFromForm && dateFromForm !== old.date) {
                    article.date = dateFromForm;
                    delete article.publishedAt;
                }
                next = upsertArticleInList(currentArticlesData, editingKey, article);
                addArticleForm.dataset.editingIndex = '';
                addArticleForm.dataset.editingArticleKey = '';
                addArticleForm.reset();
                window.__articleImageDataUrl = '';
                const submitBtn = document.getElementById('articleSubmitBtn');
                if (submitBtn) submitBtn.innerHTML = '<i class="fas fa-plus"></i> Ajouter l\'article';
            } else {
                next = upsertArticleInList(currentArticlesData, '', article);
                addArticleForm.reset();
                window.__articleImageDataUrl = '';
            }
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Enregistrement…';
            }
            const localSave = commitArticlesDataset(next);
            refreshArticleEditorPreview();
            const isNewArticle = isNewArticleSubmit;
            if (localSave && localSave.stripped) {
                notifyUser('Cache local allégé (images lourdes). L’article reste en mémoire et sera synchronisé sur Supabase.', 'info', 6000);
            } else if (localSave && !localSave.ok && localSave.reason === 'quota_exceeded') {
                notifyUser('Cache local plein — article gardé en session. Publiez sur Supabase pour le sauvegarder durablement.', 'info', 7000);
            }
            updateLocalArticlesList();
            const persistRes = await notifySupabasePortfolioPersist('articles');
            if (persistRes && persistRes.ok) showToast(isNewArticle ? 'Article publié.' : 'Article mis à jour.', 'success', 4000);
            refreshArticlesUiFromCurrentData();
            if (persistRes && !persistRes.ok && isAdminPage() && isSupabaseConfigured()) {
                if (persistRes.reason === 'no_admin' || persistRes.reason === 'no_session') {
                    notifyUser('Article gardé ici. Reconnecte-toi pour le publier sur le site.', 'info', 7000);
                }
            }
            if (isNewArticle && notifySubscribers && persistRes && persistRes.ok) {
                const notifyRes = await sendNewsletterForNewArticle(article);
                if (notifyRes && notifyRes.ok) {
                    const sent = Number(notifyRes.sent) || 0;
                    const failed = Number(notifyRes.failed) || 0;
                    if (sent > 0) {
                        showToast('Newsletter : ' + sent + ' notification(s) envoyée(s).', 'success');
                    } else if (failed > 0) {
                        const hint = notifyRes.resendError ? ' ' + String(notifyRes.resendError).slice(0, 120) : '';
                        showToast('Newsletter : envoi échoué pour ' + failed + ' abonné(s).' + hint, 'info');
                    } else if ((Number(notifyRes.total) || 0) === 0) {
                        showToast('Article publié. Aucun abonné newsletter actif.', 'info');
                    }
                } else if (notifyRes && notifyRes.reason === 'no_session') {
                    showToast('Article publié. Connectez-vous à Supabase (admin) pour envoyer la newsletter.', 'info');
                } else if (notifyRes && notifyRes.reason === 'email_not_configured') {
                    showToast('Article publié. Configurez RESEND_API_KEY et NEWSLETTER_FROM_EMAIL dans Supabase.', 'info');
                } else if (notifyRes && notifyRes.reason === 'function_not_deployed') {
                    showToast('Article publié. Déployez la fonction notify-newsletter sur Supabase.', 'info');
                } else if (notifyRes && notifyRes.reason) {
                    showToast('Newsletter : ' + notifyRes.reason, 'info');
                }
            }
            updateLocalArticlesList();
            // Sur /admin, l'éditeur s'est déjà fermé et remis à zéro
            finishAdminOverlaySubmit(adminPanel, 'articles');
            } catch (err) {
                console.error('Erreur ajout article:', err);
                notifyUser('Erreur lors de l’enregistrement : ' + ((err && err.message) ? err.message : 'inconnue'), 'info', 7000);
            } finally {
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.innerHTML = addArticleForm.dataset.editingArticleKey
                        ? '<i class="fas fa-save"></i> Mettre à jour l\'article'
                        : '<i class="fas fa-plus"></i> Ajouter l\'article';
                }
            }
        });
    }
    
    // Exporter les articles
    if (exportBtn) {
        exportBtn.addEventListener('click', function() {
            exportArticles();
            showToast('Fichier articles.json téléchargé !', 'info');
        });
    }
    
    // Effacer les articles locaux
    if (clearBtn) {
        clearBtn.addEventListener('click', function() {
            if (confirm('Vider la copie gardée dans ce navigateur ? Le site ne change pas.')) {
                clearLocalArticles();
                loadArticles();
                updateLocalArticlesList();
                showToast('Articles locaux effacés.', 'info');
            }
        });
    }
    if (isAdminPage()) {
        setupArticleCategorySelect('');
        const articleDateEl = document.getElementById('articleDate');
        if (articleDateEl && !articleDateEl.value) {
            articleDateEl.value = new Date().toISOString().split('T')[0];
        }
        if (typeDirect) typeDirect.checked = true;
        toggleArticleAdminMode();
    }
    refreshArticleEditorPreview();
}

function toggleArticleAdminMode() {
    const isExternal = !!(document.getElementById('articleTypeExternal') && document.getElementById('articleTypeExternal').checked);
    const contentWrap = document.getElementById('articleContentWrap');
    const slugWrap = document.getElementById('articleSlugWrap');
    const linkWrap = document.getElementById('articleLinkWrap');
    const externalDescriptionWrap = document.getElementById('articleExternalDescriptionWrap');
    const imageWrap = document.getElementById('articleImageWrap');
    if (contentWrap) contentWrap.style.display = isExternal ? 'none' : '';
    if (slugWrap) slugWrap.style.display = isExternal ? 'none' : '';
    if (linkWrap) linkWrap.style.display = isExternal ? '' : 'none';
    if (externalDescriptionWrap) externalDescriptionWrap.style.display = isExternal ? '' : 'none';
    if (imageWrap) imageWrap.style.display = '';
}

function initArticleImageTools() {
    const fileInput = document.getElementById('articleImageFile');
    const statusEl = document.getElementById('articleImageStatus');
    if (!fileInput) return;
    window.__articleImageDataUrl = '';

    const setStatus = function (msg) {
        if (statusEl) statusEl.textContent = msg || '';
    };

    fileInput.addEventListener('change', function () {
        const file = fileInput.files && fileInput.files[0];
        if (!file) {
            window.__articleImageDataUrl = '';
            setStatus('Aucun fichier sélectionné.');
            refreshArticleEditorPreview();
            return;
        }
        if (!file.type || !file.type.startsWith('image/')) {
            window.__articleImageDataUrl = '';
            setStatus('Le fichier sélectionné n’est pas une image.');
            refreshArticleEditorPreview();
            return;
        }
        const reader = new FileReader();
        reader.onload = function () {
            window.__articleImageDataUrl = String(reader.result || '');
            setStatus('Image prête pour publication.');
            refreshArticleEditorPreview();
        };
        reader.onerror = function () {
            setStatus('Erreur lors de l’import local.');
        };
        reader.readAsDataURL(file);
    });
}

function getAdminArticleDraft() {
    const title = (document.getElementById('articleTitle') && document.getElementById('articleTitle').value.trim()) || '';
    const author = (document.getElementById('articleAuthor') && document.getElementById('articleAuthor').value.trim()) || '';
    const category = normalizeArticleCategory((document.getElementById('articleCategory') && document.getElementById('articleCategory').value.trim()) || '');
    const content = (document.getElementById('articleContent') && document.getElementById('articleContent').value.trim()) || '';
    const externalLink = (document.getElementById('articleLink') && document.getElementById('articleLink').value.trim()) || '';
    const externalDescription = (document.getElementById('articleExternalDescription') && document.getElementById('articleExternalDescription').value.trim()) || '';
    const isExternal = !!(document.getElementById('articleTypeExternal') && document.getElementById('articleTypeExternal').checked);
    const dateEl = document.getElementById('articleDate');
    const draftDate = dateEl && dateEl.value ? String(dateEl.value).trim() : new Date().toISOString().split('T')[0];
    return {
        title: title,
        author: author,
        category: category,
        content: isExternal ? '' : content,
        description: isExternal ? externalDescription : '',
        type: isExternal ? 'external' : 'direct',
        link: isExternal ? externalLink : null,
        image: (window.__articleImageDataUrl && String(window.__articleImageDataUrl).trim()) ? String(window.__articleImageDataUrl).trim() : null,
        date: draftDate
    };
}

function refreshArticleEditorPreview() {
    const emptyEl = document.getElementById('articleEditorPreviewEmpty');
    const cardEl = document.getElementById('articleEditorPreviewCard');
    const titleEl = document.getElementById('articleEditorPreviewTitle');
    const metaEl = document.getElementById('articleEditorPreviewMeta');
    const coverEl = document.getElementById('articleEditorPreviewCover');
    const bodyEl = document.getElementById('articleEditorPreviewBody');
    if (!emptyEl || !cardEl || !titleEl || !metaEl || !coverEl || !bodyEl) return;

    const draft = getAdminArticleDraft();
    const hasContent = !!(draft.title || draft.author || draft.content || draft.link || draft.image);
    if (!hasContent) {
        emptyEl.style.display = '';
        cardEl.style.display = 'none';
        titleEl.textContent = '';
        metaEl.textContent = '';
        coverEl.innerHTML = '';
        bodyEl.innerHTML = '';
        return;
    }

    emptyEl.style.display = 'none';
    cardEl.style.display = '';
    titleEl.textContent = draft.title || 'Titre de l’article';
    const typeLabel = draft.type === 'external' ? 'Aperçu lien externe' : 'Aperçu article direct';
    const categoryPart = draft.category ? (' - ' + draft.category) : '';
    metaEl.textContent = `${typeLabel} - ${draft.author ? ('Par ' + draft.author + ' - ') : ''}${formatDate(draft.date)}${categoryPart}`;

    coverEl.innerHTML = draft.image
        ? `<img src="${escapeAttr(draft.image)}" alt="${escapeAttr(draft.title || 'Image article')}" loading="lazy">`
        : '';

    if (draft.type === 'external') {
        const desc = draft.description ? `<p class="description-para">${markdownInlineToHtml(draft.description)}</p>` : '';
        if (draft.link) {
            bodyEl.innerHTML = `${desc}<p class="description-para"><strong>Lien externe :</strong> <a href="${escapeAttr(draft.link)}" target="_blank" rel="noopener">${escapeAttr(draft.link)}</a></p>`;
        } else {
            bodyEl.innerHTML = `${desc}<p class="description-para">Ajoutez un lien externe pour voir le rendu.</p>`;
        }
        return;
    }

    const contentSource = draft.content;
    bodyEl.innerHTML = contentSource ? markdownToHtml(contentSource) : '<p class="description-para">Commencez à écrire le contenu de l’article.</p>';
}

function populateArticleAdminForm(article, options) {
    const opts = options || {};
    const form = document.getElementById('addArticleForm');
    if (!form || !article) return false;

    const titleEl = document.getElementById('articleTitle');
    if (titleEl) titleEl.value = article.title || '';

    const articleDateEl = document.getElementById('articleDate');
    if (articleDateEl) articleDateEl.value = article.date ? String(article.date).slice(0, 10) : '';

    const authorEl = document.getElementById('articleAuthor');
    if (authorEl) authorEl.value = article.author || '';

    setupArticleCategorySelect(article.category || '');

    const contentEl = document.getElementById('articleContent');
    if (contentEl) contentEl.value = article.content || '';

    const descriptionEl = document.getElementById('articleExternalDescription');
    if (descriptionEl) descriptionEl.value = article.description || '';

    const slugEl = document.getElementById('articleSlug');
    if (slugEl) slugEl.value = getArticleCanonicalSlug(article);

    window.__articleImageDataUrl = article.image || '';
    const imgFile = document.getElementById('articleImageFile');
    const imgStatus = document.getElementById('articleImageStatus');
    if (imgFile) imgFile.value = '';
    if (imgStatus) {
        imgStatus.textContent = article.image
            ? 'Image déjà enregistrée pour cet article.'
            : 'Choisis une image de couverture (optionnel).';
    }

    const typeExternalEl = document.getElementById('articleTypeExternal');
    const typeDirectEl = document.getElementById('articleTypeDirect');
    const isExternal = article.type === 'external';
    if (typeExternalEl) typeExternalEl.checked = isExternal;
    if (typeDirectEl) typeDirectEl.checked = !isExternal;

    const linkEl = document.getElementById('articleLink');
    if (linkEl) linkEl.value = article.link || '';

    const featuredEl = document.getElementById('articleIsFeatured');
    if (featuredEl) featuredEl.checked = !!article.is_featured;

    toggleArticleAdminMode();

    form.dataset.editingArticleKey = getArticleDedupKey(article);
    if (opts.index !== undefined && opts.index !== null && opts.index !== '') {
        form.dataset.editingIndex = String(opts.index);
    } else {
        delete form.dataset.editingIndex;
    }

    const submitBtn = document.getElementById('articleSubmitBtn');
    if (submitBtn) submitBtn.innerHTML = '<i class="fas fa-save"></i> Mettre à jour';

    form.classList.add('admin-form--editing');
    refreshArticleEditorPreview();

    if (opts.scroll !== false) {
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    if (typeof showToast === 'function' && opts.toast !== false) {
        showToast('Article chargé dans le formulaire.', 'info');
    }

    return true;
}

function resetArticleAdminForm() {
    const form = document.getElementById('addArticleForm');
    if (!form) return;
    form.reset();
    form.classList.remove('admin-form--editing');
    delete form.dataset.editingIndex;
    delete form.dataset.editingArticleKey;
    window.__articleImageDataUrl = '';
    const submitBtn = document.getElementById('articleSubmitBtn');
    if (submitBtn) submitBtn.innerHTML = '<i class="fas fa-plus"></i> Ajouter l\'article';
    const featuredEl = document.getElementById('articleIsFeatured');
    if (featuredEl) featuredEl.checked = false;
    refreshArticleEditorPreview();
}

/** Extrait lisible d'un texte Markdown, pour les listes de l'admin. */
function adminExcerpt(text, max) {
    const plain = String(text || '')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/[*_#>`]+/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    return plain.length > max ? plain.slice(0, max).replace(/\s+\S*$/, '') + '…' : plain;
}

/**
 * Une ligne de liste de l'admin. `thumb` et `actions` sont du HTML, le reste du texte brut.
 */
function adminItemHtml(section, item, opts) {
    const issues = typeof window.getAdminItemIssues === 'function' ? window.getAdminItemIssues(section, item) : [];
    const badges = (opts.badges || []).map(function (badge) {
        return '<span class="admin-badge">' + escapeHtml(badge) + '</span>';
    }).concat(issues.map(function (issue) {
        return '<span class="admin-badge admin-badge--todo">' + escapeHtml(issue) + '</span>';
    })).join('');
    return '<div class="admin-article-item' + (opts.className ? ' ' + opts.className : '') + '"' + (issues.length ? ' data-todo="1"' : '') + '>' +
        '<div class="admin-item-thumb" aria-hidden="true">' + opts.thumb + '</div>' +
        '<div class="admin-article-info">' +
        '<strong>' + escapeHtml(opts.title || 'Sans titre') + '</strong>' +
        (opts.text ? '<p>' + escapeHtml(opts.text) + '</p>' : '') +
        (opts.meta ? '<small>' + escapeHtml(opts.meta) + '</small>' : '') +
        (badges ? '<div class="admin-badges">' + badges + '</div>' : '') +
        '</div>' +
        '<div class="admin-item-actions">' + opts.actions + '</div></div>';
}

function adminThumb(image, icon) {
    return image
        ? '<img src="' + escapeAttr(image) + '" alt="" loading="lazy">'
        : '<i class="' + escapeAttr(icon) + '"></i>';
}

function adminActionBtn(className, icon, label, attrs) {
    return '<button type="button" class="' + className + '" title="' + escapeAttr(label) + '" aria-label="' + escapeAttr(label) + '" ' + attrs + '>' +
        '<i class="fas ' + icon + '" aria-hidden="true"></i></button>';
}

function adminListReady(section) {
    if (typeof window.onAdminListRendered === 'function') window.onAdminListRendered(section);
}

/** Après une suppression : propose de remettre l'élément, sans toucher à ce qui a changé entre-temps. */
function offerAdminUndo(message, restore) {
    showToast(message, 'info', 9000, { label: 'Annuler', onClick: restore });
}

/**
 * Met à jour la liste des articles locaux dans le panneau d'administration
 */
function updateLocalArticlesList() {
    const localArticlesList = document.getElementById('localArticlesList');
    if (!localArticlesList) return;

    const articles = currentArticlesData;

    if (articles.length === 0) {
        localArticlesList.innerHTML = '<p class="admin-empty">Aucun article pour le moment.</p>';
        adminListReady('articles');
        return;
    }

    const featuredSorted = getFeaturedArticlesSorted(articles);
    localArticlesList.innerHTML = articles.map((article, index) => {
        const articleKey = getArticleDedupKey(article);
        const featuredIndex = article.is_featured
            ? featuredSorted.findIndex(function (item) { return getArticleDedupKey(item) === articleKey; })
            : -1;
        const attrs = 'data-index="' + index + '"';
        const publicUrl = article.type === 'external' ? article.link : getArticleShareUrl(article).replace(/^\?/, '/?');
        return adminItemHtml('articles', article, {
            title: article.title,
            text: adminExcerpt(article.description || article.content, 130),
            meta: [article.date ? formatDate(article.date) : 'Sans date', article.category].filter(Boolean).join(' · '),
            thumb: adminThumb(article.image, 'fas fa-newspaper'),
            badges: article.is_featured ? ['À la une ' + (featuredIndex + 1)] : [],
            actions:
                (publicUrl ? '<a class="btn-edit" href="' + escapeAttr(publicUrl) + '" target="_blank" rel="noopener" title="Ouvrir" aria-label="Ouvrir"><i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i></a>' : '') +
                adminActionBtn('btn-edit btn-toggle-article-featured' + (article.is_featured ? ' is-on' : ''), 'fa-star', article.is_featured ? 'Retirer de la une' : 'Mettre à la une', attrs) +
                (article.is_featured
                    ? adminActionBtn('btn-edit btn-move-article-featured-up', 'fa-arrow-up', 'Monter à la une', attrs + (featuredIndex <= 0 ? ' disabled' : '')) +
                      adminActionBtn('btn-edit btn-move-article-featured-down', 'fa-arrow-down', 'Descendre à la une', attrs + (featuredIndex >= featuredSorted.length - 1 ? ' disabled' : ''))
                    : '') +
                adminActionBtn('btn-edit btn-edit-article', 'fa-pen', 'Modifier', attrs) +
                adminActionBtn('btn-remove-article', 'fa-trash', 'Supprimer', attrs)
        });
    }).join('');

    localArticlesList.querySelectorAll('.btn-toggle-article-featured').forEach(function (btn) {
        btn.addEventListener('click', async function () {
            const index = parseInt(btn.getAttribute('data-index'), 10);
            const result = toggleArticleFeaturedAtIndex(currentArticlesData, index);
            if (result.blocked) {
                showToast('Maximum ' + MAX_FEATURED_ARTICLES + ' articles à la une.', 'info');
                return;
            }
            commitArticlesDataset(result.articles);
            await notifySupabasePortfolioPersist('articles');
            refreshArticlesUiFromCurrentData();
        });
    });
    localArticlesList.querySelectorAll('.btn-move-article-featured-up').forEach(function (btn) {
        btn.addEventListener('click', async function () {
            const index = parseInt(btn.getAttribute('data-index'), 10);
            const next = moveFeaturedArticleAtIndex(currentArticlesData, index, 'up');
            commitArticlesDataset(next);
            await notifySupabasePortfolioPersist('articles');
            refreshArticlesUiFromCurrentData();
        });
    });
    localArticlesList.querySelectorAll('.btn-move-article-featured-down').forEach(function (btn) {
        btn.addEventListener('click', async function () {
            const index = parseInt(btn.getAttribute('data-index'), 10);
            const next = moveFeaturedArticleAtIndex(currentArticlesData, index, 'down');
            commitArticlesDataset(next);
            await notifySupabasePortfolioPersist('articles');
            refreshArticlesUiFromCurrentData();
        });
    });
    localArticlesList.querySelectorAll('.btn-edit-article').forEach(btn => {
        btn.addEventListener('click', function() {
            openQuickEditArticle(parseInt(this.getAttribute('data-index'), 10));
        });
    });
    localArticlesList.querySelectorAll('.btn-remove-article').forEach(btn => {
        btn.addEventListener('click', async function() {
            const index = parseInt(this.getAttribute('data-index'), 10);
            const removed = currentArticlesData[index];
            if (!removed) return;
            commitArticlesDataset(currentArticlesData.filter(function (_, i) { return i !== index; }));
            updateLocalArticlesList();
            offerAdminUndo('Article supprimé.', async function () {
                commitArticlesDataset(currentArticlesData.concat(removed));
                updateLocalArticlesList();
                await notifySupabasePortfolioPersist('articles');
            });
            await notifySupabasePortfolioPersist('articles');
            refreshArticlesUiFromCurrentData();
        });
    });
    adminListReady('articles');
}

// ============================================
// ADMINISTRATION DES PROJETS
// ============================================

/**
 * Initialise le système d'administration des projets
 */
function initProjectAdmin() {
    const adminBtn = document.getElementById('adminProjectBtn');
    const adminPanel = document.getElementById('adminProjectPanel');
    const closeAdminBtn = document.getElementById('closeAdminProjectBtn');
    const addProjectForm = document.getElementById('addProjectForm');
    const exportBtn = document.getElementById('exportProjectsBtn');
    const clearBtn = document.getElementById('clearLocalProjectsBtn');
    
    if (adminBtn && adminPanel) {
        adminBtn.addEventListener('click', function() {
            adminPanel.style.display = 'flex';
            ensureProjectsEditableSnapshot();
            if (addProjectForm) {
                addProjectForm.dataset.editingIndex = '';
                addProjectForm.reset();
                resetProjectImageFormState();
                const submitBtn = document.getElementById('projectSubmitBtn');
                if (submitBtn) submitBtn.innerHTML = '<i class="fas fa-plus"></i> Ajouter le projet';
            }
            updateLocalProjectsList();
        });
    }
    
    if (closeAdminBtn && adminPanel) {
        closeAdminBtn.addEventListener('click', function() {
            adminPanel.style.display = 'none';
        });
    }
    
    if (adminPanel && !isAdminPage()) {
        adminPanel.addEventListener('click', function(e) {
            if (e.target === adminPanel) {
                adminPanel.style.display = 'none';
            }
        });
    }
    
    if (addProjectForm) {
        addProjectForm.addEventListener('submit', async function(e) {
            e.preventDefault();
            const title = document.getElementById('projectTitle').value;
            const description = document.getElementById('projectDescription').value;
            const contributions = document.getElementById('projectContributions').value.trim() || null;
            const image = getProjectImageFromForm();
            const technologiesInput = document.getElementById('projectTechnologies').value;
            const technologies = technologiesInput ? technologiesInput.split(',').map(function (t) { return sanitizeTechLabel(t); }).filter(Boolean) : [];
            const github = document.getElementById('projectGithub').value.trim() || null;
            const demo = document.getElementById('projectDemo').value.trim() || null;
            const about = document.getElementById('projectAbout').value.trim() || null;
            const cardano = document.getElementById('projectCardano').checked;
            const project = { title: title, description: description, contributions: contributions, image: image, technologies: technologies, github: github, demo: demo, about: about, cardano: cardano };
            const editingIndex = addProjectForm.dataset.editingIndex;
            const next = currentProjectsData.slice();
            if (editingIndex !== undefined && editingIndex !== '') {
                const idx = parseInt(editingIndex, 10);
                if (idx >= 0 && idx < next.length) next[idx] = project;
                else next.push(project);
                addProjectForm.dataset.editingIndex = '';
                addProjectForm.reset();
                resetProjectImageFormState();
                const submitBtn = document.getElementById('projectSubmitBtn');
                if (submitBtn) submitBtn.innerHTML = '<i class="fas fa-plus"></i> Ajouter le projet';
                showToast('Projet mis à jour !', 'success');
            } else {
                next.unshift(project);
                addProjectForm.reset();
                resetProjectImageFormState();
                showToast('Projet ajouté avec succès !', 'success');
            }
            setCurrentProjectsDataset(next);
            await notifySupabasePortfolioPersist('projects');
            loadProjects();
            updateLocalProjectsList();
            finishAdminOverlaySubmit(adminPanel, 'projets');
        });
    }
    
    if (exportBtn) {
        exportBtn.addEventListener('click', function() {
            exportProjects();
            showToast('Fichier projects.json téléchargé !', 'info');
        });
    }
    
    if (clearBtn) {
        clearBtn.addEventListener('click', function() {
            if (confirm('Vider la copie gardée dans ce navigateur ? Le site ne change pas.')) {
                clearLocalProjects();
                loadProjects();
                updateLocalProjectsList();
                showToast('Projets locaux effacés.', 'info');
            }
        });
    }
}

/**
 * Met à jour la liste des projets locaux dans le panneau d'administration
 */
function updateLocalProjectsList() {
    const localProjectsList = document.getElementById('localProjectsList');
    if (!localProjectsList) return;

    const projects = currentProjectsData;

    if (projects.length === 0) {
        localProjectsList.innerHTML = '<p class="admin-empty">Aucun projet pour le moment.</p>';
        adminListReady('projects');
        return;
    }

    localProjectsList.innerHTML = projects.map((project, index) => {
        const attrs = 'data-index="' + index + '"';
        return adminItemHtml('projects', project, {
            className: 'admin-project-item',
            title: resolveProjectTitle(project),
            text: adminExcerpt(project.description, 130),
            meta: (project.technologies || []).join(', '),
            thumb: adminThumb(project.image, 'fas fa-folder-open'),
            badges: project.cardano ? ['Cardano'] : [],
            actions:
                (project.demo ? '<a class="btn-edit" href="' + escapeAttr(project.demo) + '" target="_blank" rel="noopener" title="Ouvrir" aria-label="Ouvrir"><i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i></a>' : '') +
                adminActionBtn('btn-edit btn-edit-project', 'fa-pen', 'Modifier', attrs) +
                adminActionBtn('btn-remove-article btn-remove-project', 'fa-trash', 'Supprimer', attrs)
        });
    }).join('');

    localProjectsList.querySelectorAll('.btn-edit-project').forEach(btn => {
        btn.addEventListener('click', function() {
            openQuickEditProject(parseInt(this.getAttribute('data-index'), 10));
        });
    });
    localProjectsList.querySelectorAll('.btn-remove-project').forEach(btn => {
        btn.addEventListener('click', async function() {
            const index = parseInt(this.getAttribute('data-index'), 10);
            const next = currentProjectsData.slice();
            const removed = next.splice(index, 1)[0];
            if (!removed) return;
            setCurrentProjectsDataset(next);
            updateLocalProjectsList();
            offerAdminUndo('Projet supprimé.', async function () {
                const restored = currentProjectsData.slice();
                restored.splice(index, 0, removed);
                setCurrentProjectsDataset(restored);
                updateLocalProjectsList();
                await notifySupabasePortfolioPersist('projects');
            });
            await notifySupabasePortfolioPersist('projects');
        });
    });
    adminListReady('projects');
}

// ============================================
// ADMINISTRATION DES EXPÉRIENCES
// ============================================

function initExperienceAdmin() {
    const adminBtn = document.getElementById('adminExperienceBtn');
    const adminPanel = document.getElementById('adminExperiencePanel');
    const closeBtn = document.getElementById('closeAdminExperienceBtn');
    const form = document.getElementById('addExperienceForm');
    const exportBtn = document.getElementById('exportExperiencesBtn');
    const clearBtn = document.getElementById('clearLocalExperiencesBtn');
    
    if (adminBtn && adminPanel) {
        adminBtn.addEventListener('click', function() {
            adminPanel.style.display = 'flex';
            ensureExperiencesEditableSnapshot();
            if (form) {
                form.dataset.editingIndex = '';
                form.reset();
                const submitBtn = document.getElementById('experienceSubmitBtn');
                if (submitBtn) submitBtn.innerHTML = '<i class="fas fa-plus"></i> Ajouter l\'expérience';
            }
            updateLocalExperiencesList();
        });
    }
    if (closeBtn && adminPanel) {
        closeBtn.addEventListener('click', function() {
            adminPanel.style.display = 'none';
        });
    }
    if (adminPanel && !isAdminPage()) {
        adminPanel.addEventListener('click', function(e) {
            if (e.target === adminPanel) adminPanel.style.display = 'none';
        });
    }
    if (form) {
        form.addEventListener('submit', async function(e) {
            e.preventDefault();
            const experience = {
                title: document.getElementById('experienceTitle').value,
                organization: document.getElementById('experienceOrganization').value.trim() || null,
                description: document.getElementById('experienceDescription').value,
                period: document.getElementById('experiencePeriod').value.trim() || null,
                link: document.getElementById('experienceLink').value.trim() || null
            };
            const editingIndex = form.dataset.editingIndex;
            const next = currentExperiencesData.slice();
            if (editingIndex !== undefined && editingIndex !== '') {
                const idx = parseInt(editingIndex, 10);
                if (idx >= 0 && idx < next.length) next[idx] = experience;
                else next.push(experience);
                form.dataset.editingIndex = '';
                form.reset();
                const submitBtn = document.getElementById('experienceSubmitBtn');
                if (submitBtn) submitBtn.innerHTML = '<i class="fas fa-plus"></i> Ajouter l\'expérience';
                showToast('Expérience mise à jour !', 'success');
            } else {
                next.unshift(experience);
                form.reset();
                showToast('Expérience ajoutée avec succès !', 'success');
            }
            setCurrentExperiencesDataset(next);
            await notifySupabasePortfolioPersist('experiences');
            loadExperiences();
            updateLocalExperiencesList();
            finishAdminOverlaySubmit(adminPanel, 'experiences');
        });
    }
    if (exportBtn) {
        exportBtn.addEventListener('click', function() {
            exportExperiences();
            showToast('Fichier experiences.json téléchargé !', 'info');
        });
    }
    if (clearBtn) {
        clearBtn.addEventListener('click', function() {
            if (confirm('Vider la copie gardée dans ce navigateur ? Le site ne change pas.')) {
                clearLocalExperiences();
                loadExperiences();
                updateLocalExperiencesList();
                showToast('Expériences locales effacées.', 'info');
            }
        });
    }
}

function updateLocalExperiencesList() {
    const list = document.getElementById('localExperiencesList');
    if (!list) return;
    const experiences = currentExperiencesData;
    if (experiences.length === 0) {
        list.innerHTML = '<p class="admin-empty">Aucune expérience pour le moment.</p>';
        adminListReady('experiences');
        return;
    }
    list.innerHTML = experiences.map((exp, i) => {
        const attrs = 'data-index="' + i + '"';
        return adminItemHtml('experiences', exp, {
            title: exp.title,
            text: adminExcerpt(exp.description, 130),
            meta: [exp.organization, exp.period].filter(Boolean).join(' · '),
            thumb: adminThumb('', 'fas fa-briefcase'),
            actions:
                (exp.link ? '<a class="btn-edit" href="' + escapeAttr(exp.link) + '" target="_blank" rel="noopener" title="Ouvrir" aria-label="Ouvrir"><i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i></a>' : '') +
                adminActionBtn('btn-edit btn-edit-experience', 'fa-pen', 'Modifier', attrs) +
                adminActionBtn('btn-remove-article btn-remove-experience', 'fa-trash', 'Supprimer', attrs)
        });
    }).join('');
    list.querySelectorAll('.btn-edit-experience').forEach(btn => {
        btn.addEventListener('click', function() {
            openQuickEditExperience(parseInt(this.getAttribute('data-index'), 10));
        });
    });
    list.querySelectorAll('.btn-remove-experience').forEach(btn => {
        btn.addEventListener('click', async function() {
            const index = parseInt(this.getAttribute('data-index'), 10);
            const next = currentExperiencesData.slice();
            const removed = next.splice(index, 1)[0];
            if (!removed) return;
            setCurrentExperiencesDataset(next);
            updateLocalExperiencesList();
            offerAdminUndo('Expérience supprimée.', async function () {
                const restored = currentExperiencesData.slice();
                restored.splice(index, 0, removed);
                setCurrentExperiencesDataset(restored);
                updateLocalExperiencesList();
                await notifySupabasePortfolioPersist('experiences');
            });
            await notifySupabasePortfolioPersist('experiences');
        });
    });
    adminListReady('experiences');
}

function removeProjectAtIndex(index) {
    if (!Array.isArray(currentProjectsData) || !currentProjectsData[index]) return;
    const target = currentProjectsData[index];
    const title = target && target.title ? String(target.title) : 'ce projet';
    if (!confirm(`Supprimer "${title}" ?`)) return;
    const next = currentProjectsData.slice();
    next.splice(index, 1);
    setCurrentProjectsDataset(next);
    notifySupabasePortfolioPersist('projects').then(function () {
        loadProjects();
        updateLocalProjectsList();
        showToast('Projet supprimé.', 'info');
    });
}

function removeExperienceAtIndex(index) {
    if (!Array.isArray(currentExperiencesData) || !currentExperiencesData[index]) return;
    const target = currentExperiencesData[index];
    const title = target && target.title ? String(target.title) : 'cette expérience';
    if (!confirm(`Supprimer "${title}" ?`)) return;
    const next = currentExperiencesData.slice();
    next.splice(index, 1);
    setCurrentExperiencesDataset(next);
    notifySupabasePortfolioPersist('experiences').then(function () {
        loadExperiences();
        updateLocalExperiencesList();
        showToast('Expérience supprimée.', 'info');
    });
}

function initInlineAdminQuickEdit() {
    document.addEventListener('click', function (e) {
        const btn = e.target.closest('.inline-edit-btn');
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();
        const entity = btn.getAttribute('data-entity');
        const index = parseInt(btn.getAttribute('data-index'), 10);
        if (!Number.isFinite(index) || index < 0) return;
        if (entity === 'project') openQuickEditProject(index);
        else if (entity === 'project-delete') removeProjectAtIndex(index);
        else if (entity === 'article') openQuickEditArticle(index);
        else if (entity === 'article-delete') removeArticleAtIndex(index);
        else if (entity === 'experience') openQuickEditExperience(index);
        else if (entity === 'experience-delete') removeExperienceAtIndex(index);
        else if (entity === 'skill') {
            const category = btn.getAttribute('data-category');
            openQuickEditSkill(category, index);
        }
    });
}

function openQuickEditProject(index) {
    const adminPanel = document.getElementById('adminProjectPanel');
    const form = document.getElementById('addProjectForm');
    const submitBtn = document.getElementById('projectSubmitBtn');
    if (!adminPanel || !form || !currentProjectsData[index]) return;
    ensureProjectsEditableSnapshot();
    const p = currentProjectsData[index];
    document.getElementById('projectTitle').value = p.title || resolveProjectTitle(p) || '';
    document.getElementById('projectDescription').value = p.description || '';
    document.getElementById('projectContributions').value = p.contributions || '';
    loadProjectImageIntoForm(p.image || '');
    document.getElementById('projectTechnologies').value = (p.technologies && p.technologies.length) ? p.technologies.join(', ') : '';
    document.getElementById('projectGithub').value = p.github || '';
    document.getElementById('projectDemo').value = p.demo || '';
    document.getElementById('projectAbout').value = p.about || '';
    document.getElementById('projectCardano').checked = !!p.cardano;
    form.dataset.editingIndex = String(index);
    if (submitBtn) submitBtn.innerHTML = '<i class="fas fa-save"></i> Mettre à jour';
    if (typeof window.openAdminEditor === 'function') window.openAdminEditor('projects');
    else if (adminPanel) adminPanel.style.display = 'flex';
    updateLocalProjectsList();
}

function openQuickEditArticle(index) {
    const adminPanel = document.getElementById('adminPanel');
    const form = document.getElementById('addArticleForm');
    if (!adminPanel || !form || !currentArticlesData[index]) return;
    ensureArticlesEditableSnapshot();
    populateArticleAdminForm(currentArticlesData[index], { index: index, scroll: false, toast: false });
    if (typeof window.openAdminEditor === 'function') window.openAdminEditor('articles');
    else adminPanel.style.display = 'flex';
    updateLocalArticlesList();
}

function removeArticleAtIndex(index) {
    if (!Array.isArray(currentArticlesData) || !currentArticlesData[index]) return;
    const target = currentArticlesData[index];
    const title = target && target.title ? String(target.title) : 'cet article';
    if (!confirm(`Supprimer "${title}" ?`)) return;
    const next = currentArticlesData.slice();
    next.splice(index, 1);
    commitArticlesDataset(next);
    notifySupabasePortfolioPersist('articles').then(function () {
        refreshArticlesUiFromCurrentData();
        showToast('Article supprimé.', 'info');
    });
}

function openQuickEditExperience(index) {
    const adminPanel = document.getElementById('adminExperiencePanel');
    const form = document.getElementById('addExperienceForm');
    const submitBtn = document.getElementById('experienceSubmitBtn');
    if (!adminPanel || !form || !currentExperiencesData[index]) return;
    ensureExperiencesEditableSnapshot();
    const exp = currentExperiencesData[index];
    document.getElementById('experienceTitle').value = exp.title || '';
    document.getElementById('experienceOrganization').value = exp.organization || '';
    document.getElementById('experienceDescription').value = exp.description || '';
    document.getElementById('experiencePeriod').value = exp.period || '';
    document.getElementById('experienceLink').value = exp.link || '';
    form.dataset.editingIndex = String(index);
    if (submitBtn) submitBtn.innerHTML = '<i class="fas fa-save"></i> Mettre à jour';
    if (typeof window.openAdminEditor === 'function') window.openAdminEditor('experiences');
    else if (adminPanel) adminPanel.style.display = 'flex';
    updateLocalExperiencesList();
}

function openQuickEditSkill(category, index) {
    const adminPanel = document.getElementById('adminSkillsPanel');
    const form = document.getElementById('addSkillForm');
    const submitBtn = document.getElementById('skillSubmitBtn');
    if (!adminPanel || !form || !SKILL_CATEGORIES.includes(category)) return;
    ensureSkillsEditableSnapshot();
    const skill = currentSkillsData[category] && currentSkillsData[category][index];
    if (!skill) return;
    document.getElementById('skillCategory').value = category;
    document.getElementById('skillName').value = skill.name || '';
    document.getElementById('skillIcon').value = skill.icon || '';
    document.getElementById('skillLevel').value = Number.isFinite(Number(skill.level)) ? Number(skill.level) : 0;
    document.getElementById('skillLink').value = skill.link || '';
    document.getElementById('skillCertification').checked = !!skill.certification;
    form.dataset.editingCategory = category;
    form.dataset.editingIndex = String(index);
    if (submitBtn) submitBtn.innerHTML = '<i class="fas fa-save"></i> Mettre à jour';
    if (typeof window.openAdminEditor === 'function') window.openAdminEditor('skills');
    else if (adminPanel) adminPanel.style.display = 'flex';
    updateLocalSkillsList();
}

// ============================================
// ADMINISTRATION DES COMPÉTENCES
// ============================================

function initSkillsAdmin() {
    const adminBtn = document.getElementById('adminSkillsBtn');
    const adminPanel = document.getElementById('adminSkillsPanel');
    const closeBtn = document.getElementById('closeAdminSkillsBtn');
    const form = document.getElementById('addSkillForm');
    const exportBtn = document.getElementById('exportSkillsBtn');
    const clearBtn = document.getElementById('clearLocalSkillsBtn');

    if (adminBtn && adminPanel) {
        adminBtn.addEventListener('click', function () {
            ensureSkillsEditableSnapshot();
            adminPanel.style.display = 'flex';
            if (form) {
                form.dataset.editingCategory = '';
                form.dataset.editingIndex = '';
                form.reset();
                const submitBtn = document.getElementById('skillSubmitBtn');
                if (submitBtn) submitBtn.innerHTML = '<i class="fas fa-plus"></i> Ajouter la compétence';
            }
            updateLocalSkillsList();
        });
    }

    if (closeBtn && adminPanel) {
        closeBtn.addEventListener('click', function () {
            adminPanel.style.display = 'none';
        });
    }

    if (adminPanel && !isAdminPage()) {
        adminPanel.addEventListener('click', function (e) {
            if (e.target === adminPanel) adminPanel.style.display = 'none';
        });
    }

    if (form) {
        form.addEventListener('submit', async function (e) {
            e.preventDefault();
            const category = document.getElementById('skillCategory').value;
            const skill = {
                name: document.getElementById('skillName').value.trim(),
                icon: document.getElementById('skillIcon').value.trim() || 'fas fa-code',
                level: Math.max(0, Math.min(100, Number(document.getElementById('skillLevel').value))),
                link: document.getElementById('skillLink').value.trim() || null,
                certification: !!document.getElementById('skillCertification').checked
            };
            if (!category || !skill.name || !skill.icon || !Number.isFinite(skill.level)) {
                showToast('Remplis les champs obligatoires.', 'info');
                return;
            }

            const editingCategory = form.dataset.editingCategory;
            const editingIndex = form.dataset.editingIndex;
            const all = cloneSkillsData(currentSkillsData);
            if (editingCategory && editingIndex !== '') {
                const idx = parseInt(editingIndex, 10);
                if (SKILL_CATEGORIES.includes(editingCategory) && Number.isFinite(idx) && all[editingCategory][idx]) {
                    if (category !== editingCategory) {
                        all[editingCategory].splice(idx, 1);
                        if (!Array.isArray(all[category])) all[category] = [];
                        all[category].push(skill);
                    } else {
                        all[editingCategory][idx] = skill;
                    }
                    setLocalSkills(all);
                    currentSkillsData = cloneSkillsData(all);
                    showToast('Compétence mise à jour !', 'success');
                }
                form.dataset.editingCategory = '';
                form.dataset.editingIndex = '';
            } else {
                if (!SKILL_CATEGORIES.includes(category)) {
                    showToast('Catégorie invalide.', 'info');
                    return;
                }
                all[category].push(skill);
                setLocalSkills(all);
                currentSkillsData = cloneSkillsData(all);
                showToast('Compétence ajoutée avec succès !', 'success');
            }

            form.reset();
            const submitBtn = document.getElementById('skillSubmitBtn');
            if (submitBtn) submitBtn.innerHTML = '<i class="fas fa-plus"></i> Ajouter la compétence';
            await notifySupabasePortfolioPersist('skills');
            loadSkills();
            updateLocalSkillsList();
            finishAdminOverlaySubmit(adminPanel, 'competences');
        });
    }

    if (exportBtn) {
        exportBtn.addEventListener('click', function () {
            exportSkills();
            showToast('Fichier skills.json téléchargé !', 'info');
        });
    }

    if (clearBtn) {
        clearBtn.addEventListener('click', async function () {
            if (confirm('Supprimer toutes les compétences du site ? Télécharge d’abord une sauvegarde depuis l’accueil.')) {
                clearLocalSkills();
                currentSkillsData = createEmptySkillsData();
                await notifySupabasePortfolioPersist('skills');
                loadSkills();
                updateLocalSkillsList();
                showToast('Compétences effacées.', 'info');
            }
        });
    }
}

function updateLocalSkillsList() {
    const list = document.getElementById('localSkillsList');
    if (!list) return;
    const local = cloneSkillsData(currentSkillsData);
    const rows = [];
    SKILL_CATEGORIES.forEach(function (cat) {
        local[cat].forEach(function (skill, index) {
            rows.push({ cat: cat, index: index, skill: skill });
        });
    });
    if (rows.length === 0) {
        list.innerHTML = '<p class="admin-empty">Aucune compétence pour le moment.</p>';
        adminListReady('skills');
        return;
    }

    const categoryLabels = { frontend: 'Frontend', backend: 'Backend', blockchain: 'Blockchain et Cardano', tools: 'Outils', certifications: 'Certifications' };
    list.innerHTML = SKILL_CATEGORIES.map(function (cat) {
        const inCat = rows.filter(function (row) { return row.cat === cat; });
        if (!inCat.length) return '';
        return '<section class="admin-skill-group"><h3>' + categoryLabels[cat] + '</h3><div class="admin-skill-grid">' + inCat.map(function (row) {
            const s = row.skill;
            const logo = SKILL_LOGOS[String(s.name || '').trim().toLowerCase()];
            const hidden = HIDDEN_SKILLS.includes(String(s.name || '').trim().toLowerCase());
            const attrs = 'data-category="' + row.cat + '" data-index="' + row.index + '"';
            return adminItemHtml('skills', s, {
                className: 'admin-skill-item',
                title: s.name,
                meta: 'Niveau ' + (Number(s.level) || 0) + ' %',
                thumb: logo && logo.indexOf(' ') < 0
                    ? '<img src="assets/images/skills/' + logo + '" alt="">'
                    : '<b>' + escapeHtml(String(s.name || '?').charAt(0).toUpperCase()) + '</b>',
                badges: hidden ? ['Masquée du site'] : [],
                actions:
                    adminActionBtn('btn-edit btn-edit-skill', 'fa-pen', 'Modifier', attrs) +
                    adminActionBtn('btn-remove-article btn-remove-skill', 'fa-trash', 'Supprimer', attrs)
            });
        }).join('') + '</div></section>';
    }).join('');

    list.querySelectorAll('.btn-edit-skill').forEach(function (btn) {
        btn.addEventListener('click', function () {
            openQuickEditSkill(this.getAttribute('data-category'), parseInt(this.getAttribute('data-index'), 10));
        });
    });

    list.querySelectorAll('.btn-remove-skill').forEach(function (btn) {
        btn.addEventListener('click', async function () {
            const category = this.getAttribute('data-category');
            const index = parseInt(this.getAttribute('data-index'), 10);
            if (!SKILL_CATEGORIES.includes(category) || !Number.isFinite(index)) return;
            const commit = function (change) {
                const all = cloneSkillsData(currentSkillsData);
                change(all[category]);
                setLocalSkills(all);
                currentSkillsData = cloneSkillsData(all);
                updateLocalSkillsList();
            };
            let removed = null;
            commit(function (items) { removed = items.splice(index, 1)[0]; });
            if (!removed) return;
            offerAdminUndo('Compétence supprimée.', async function () {
                commit(function (items) { items.splice(index, 0, removed); });
                await notifySupabasePortfolioPersist('skills');
            });
            await notifySupabasePortfolioPersist('skills');
        });
    });
    adminListReady('skills');
}

// ============================================
// IMPACT & CONTRIBUTIONS
// ============================================

const IMPACT_STORAGE_KEY = 'portfolio-impact';

function createImpactId() {
    return 'impact-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

function normalizeImpactMetric(raw, index) {
    const m = raw && typeof raw === 'object' ? raw : {};
    const now = new Date().toISOString();
    return {
        id: String(m.id || createImpactId()),
        value: String(m.value != null ? m.value : '').trim(),
        label: String(m.label != null ? m.label : '').trim(),
        display_order: Number.isFinite(Number(m.display_order)) ? Number(m.display_order) : (index + 1),
        is_visible: m.is_visible !== false,
        is_featured: !!m.is_featured,
        created_at: m.created_at || now,
        updated_at: m.updated_at || now
    };
}

function normalizeImpactData(list) {
    if (!Array.isArray(list)) return [];
    return list.map(function (item, index) {
        return normalizeImpactMetric(item, index);
    }).filter(function (m) {
        return m.value && m.label;
    }).sort(function (a, b) {
        return a.display_order - b.display_order;
    });
}

function getLocalImpact() {
    try {
        const stored = localStorage.getItem(IMPACT_STORAGE_KEY);
        return stored ? normalizeImpactData(JSON.parse(stored)) : [];
    } catch (e) {
        return [];
    }
}

function setLocalImpact(metrics) {
    localStorage.setItem(IMPACT_STORAGE_KEY, JSON.stringify(normalizeImpactData(metrics)));
}

function mergeImpactListsPreferLocal(local, remote) {
    const map = new Map();
    (Array.isArray(remote) ? remote : []).forEach(function (item) {
        const m = normalizeImpactMetric(item, map.size);
        map.set(m.id, m);
    });
    (Array.isArray(local) ? local : []).forEach(function (item) {
        const m = normalizeImpactMetric(item, map.size);
        map.set(m.id, m);
    });
    return normalizeImpactData(Array.from(map.values()));
}

async function mergeImpactFromSources() {
    let fromFile = [];
    try {
        const response = await fetch('impact.json');
        if (response.ok) fromFile = await response.json();
    } catch (e) {
        console.warn('impact.json non disponible.');
    }
    const local = getLocalImpact();
    if (local.length) return mergeImpactListsPreferLocal(local, fromFile);
    return normalizeImpactData(fromFile);
}

function setCurrentImpactDataset(metrics) {
    currentImpactData = normalizeImpactData(metrics);
    setLocalImpact(currentImpactData);
}

function ensureImpactEditableSnapshot() {
    if (!Array.isArray(currentImpactData) || currentImpactData.length === 0) return;
    setLocalImpact(currentImpactData);
}

function getPublicImpactMetrics(metrics) {
    return normalizeImpactData(metrics).filter(function (m) {
        return m.is_visible !== false;
    });
}

function getImpactIntroText() {
    const t = translations[currentLang] && translations[currentLang].impact;
    if (t && t.intro) return t.intro;
    return 'Measurable contributions across the Cardano and Web3 ecosystem.';
}

function renderImpactMetrics(metrics) {
    const root = document.getElementById('impactMetricsRoot');
    if (!root) return;

    const visible = getPublicImpactMetrics(metrics);
    const featured = visible.filter(function (m) { return m.is_featured; });
    const others = visible.filter(function (m) { return !m.is_featured; });

    function listHtml(items, modifier) {
        if (!items.length) return '';
        return '<ul class="impact-list impact-list--' + modifier + '">' + items.map(function (m) {
            return '<li class="impact-item">' +
                '<span class="impact-item-value">' + escapeHtml(m.value) + '</span>' +
                '<span class="impact-item-label">' + escapeHtml(localizeContent(m.label)) + '</span>' +
                '</li>';
        }).join('') + '</ul>';
    }

    root.innerHTML = listHtml(featured, 'main') + listHtml(others, 'more');
}

async function loadImpact() {
    const loadGen = ++contentLoadGeneration.impact;
    try {
        let metrics = null;
        let usedSupabase = false;
        if (typeof window.fetchPortfolioBody === 'function') {
            try {
                const remote = await window.fetchPortfolioBody('impact');
                if (Array.isArray(remote)) {
                    metrics = mergeImpactListsPreferLocal(getLocalImpact(), remote);
                    usedSupabase = true;
                }
            } catch (e) {
                console.warn('Lecture Supabase impact:', e);
            }
        }
        if (!usedSupabase) {
            metrics = await mergeImpactFromSources();
        }
        if (loadGen !== contentLoadGeneration.impact) return;
        currentImpactData = normalizeImpactData(metrics);
        renderImpactMetrics(currentImpactData);
        if (isAdminPage()) updateLocalImpactList();
        notifySectionContentLoaded();
    } catch (error) {
        console.error('Erreur lors du chargement des métriques impact:', error);
        const root = document.getElementById('impactMetricsRoot');
        if (root) root.innerHTML = '<p class="loading">Erreur lors du chargement.</p>';
    }
}

function exportImpact() {
    mergeImpactFromSources().then(function (all) {
        const blob = new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'impact.json';
        a.click();
        URL.revokeObjectURL(url);
    });
}

function initImpactAdmin() {
    const form = document.getElementById('addImpactForm');
    const exportBtn = document.getElementById('exportImpactBtn');
    if (!form) return;

    form.addEventListener('submit', async function (e) {
        e.preventDefault();
        const value = document.getElementById('impactValue').value.trim();
        const label = document.getElementById('impactLabel').value.trim();
        const orderRaw = document.getElementById('impactDisplayOrder').value;
        const isVisible = !!document.getElementById('impactIsVisible').checked;
        const isFeatured = !!document.getElementById('impactIsFeatured').checked;
        if (!value || !label) {
            showToast('Valeur et description requises.', 'info');
            return;
        }

        const now = new Date().toISOString();
        const editingId = form.dataset.editingId || '';
        let next = currentImpactData.slice();

        if (editingId) {
            const idx = next.findIndex(function (m) { return m.id === editingId; });
            if (idx >= 0) {
                next[idx] = Object.assign({}, next[idx], {
                    value: value,
                    label: label,
                    display_order: Number.isFinite(Number(orderRaw)) ? Number(orderRaw) : next[idx].display_order,
                    is_visible: isVisible,
                    is_featured: isFeatured,
                    updated_at: now
                });
                showToast('Métrique mise à jour.', 'success');
            }
            form.dataset.editingId = '';
        } else {
            const order = Number.isFinite(Number(orderRaw))
                ? Number(orderRaw)
                : (next.length ? Math.max.apply(null, next.map(function (m) { return m.display_order; })) + 1 : 1);
            next.push({
                id: createImpactId(),
                value: value,
                label: label,
                display_order: order,
                is_visible: isVisible,
                is_featured: isFeatured,
                created_at: now,
                updated_at: now
            });
            showToast('Métrique ajoutée.', 'success');
        }

        setCurrentImpactDataset(next);
        form.reset();
        document.getElementById('impactIsVisible').checked = true;
        const submitBtn = document.getElementById('impactSubmitBtn');
        if (submitBtn) submitBtn.innerHTML = '<i class="fas fa-plus"></i> Ajouter la métrique';
        await notifySupabasePortfolioPersist('impact');
        loadImpact();
        updateLocalImpactList();
    });

    if (exportBtn) {
        exportBtn.addEventListener('click', function () {
            exportImpact();
            showToast('Fichier impact.json téléchargé.', 'info');
        });
    }
}

function updateLocalImpactList() {
    const list = document.getElementById('localImpactList');
    if (!list) return;

    const metrics = normalizeImpactData(currentImpactData);
    if (!metrics.length) {
        list.innerHTML = '<p class="admin-empty">Aucune métrique pour le moment.</p>';
        adminListReady('impact');
        return;
    }

    list.innerHTML = metrics.map(function (m, i) {
        const byId = 'data-id="' + escapeAttr(m.id) + '"';
        const byIndex = 'data-index="' + i + '"';
        return adminItemHtml('impact', m, {
            className: 'admin-impact-item' + (m.is_visible ? '' : ' is-hidden'),
            title: m.label,
            thumb: '<b>' + escapeHtml(m.value) + '</b>',
            badges: (m.is_featured ? ['Principale'] : []).concat(m.is_visible ? [] : ['Masquée du site']),
            actions:
                adminActionBtn('btn-edit btn-edit-impact', 'fa-pen', 'Modifier', byId) +
                adminActionBtn('btn-edit btn-toggle-impact-visible', m.is_visible ? 'fa-eye' : 'fa-eye-slash', m.is_visible ? 'Masquer du site' : 'Afficher sur le site', byId) +
                adminActionBtn('btn-edit btn-toggle-impact-featured' + (m.is_featured ? ' is-on' : ''), 'fa-star', m.is_featured ? 'Ne plus mettre en avant' : 'Mettre en avant', byId) +
                adminActionBtn('btn-edit btn-move-impact-up', 'fa-arrow-up', 'Monter', byIndex + (i === 0 ? ' disabled' : '')) +
                adminActionBtn('btn-edit btn-move-impact-down', 'fa-arrow-down', 'Descendre', byIndex + (i === metrics.length - 1 ? ' disabled' : '')) +
                adminActionBtn('btn-remove-article btn-remove-impact', 'fa-trash', 'Supprimer', byId)
        });
    }).join('');

    list.querySelectorAll('.btn-edit-impact').forEach(function (btn) {
        btn.addEventListener('click', function () {
            openQuickEditImpact(btn.getAttribute('data-id'));
        });
    });

    list.querySelectorAll('.btn-toggle-impact-visible').forEach(function (btn) {
        btn.addEventListener('click', async function () {
            const id = btn.getAttribute('data-id');
            const next = currentImpactData.map(function (m) {
                if (m.id !== id) return m;
                return Object.assign({}, m, { is_visible: !m.is_visible, updated_at: new Date().toISOString() });
            });
            setCurrentImpactDataset(next);
            await notifySupabasePortfolioPersist('impact');
            loadImpact();
            updateLocalImpactList();
        });
    });

    list.querySelectorAll('.btn-toggle-impact-featured').forEach(function (btn) {
        btn.addEventListener('click', async function () {
            const id = btn.getAttribute('data-id');
            const next = currentImpactData.map(function (m) {
                if (m.id !== id) return m;
                return Object.assign({}, m, { is_featured: !m.is_featured, updated_at: new Date().toISOString() });
            });
            setCurrentImpactDataset(next);
            await notifySupabasePortfolioPersist('impact');
            loadImpact();
            updateLocalImpactList();
        });
    });

    list.querySelectorAll('.btn-move-impact-up').forEach(function (btn) {
        btn.addEventListener('click', async function () {
            const index = parseInt(btn.getAttribute('data-index'), 10);
            if (!Number.isFinite(index) || index <= 0) return;
            const next = currentImpactData.slice();
            const tmp = next[index - 1];
            next[index - 1] = next[index];
            next[index] = tmp;
            next.forEach(function (m, i) { m.display_order = i + 1; m.updated_at = new Date().toISOString(); });
            setCurrentImpactDataset(next);
            await notifySupabasePortfolioPersist('impact');
            loadImpact();
            updateLocalImpactList();
        });
    });

    list.querySelectorAll('.btn-move-impact-down').forEach(function (btn) {
        btn.addEventListener('click', async function () {
            const index = parseInt(btn.getAttribute('data-index'), 10);
            if (!Number.isFinite(index) || index >= currentImpactData.length - 1) return;
            const next = currentImpactData.slice();
            const tmp = next[index + 1];
            next[index + 1] = next[index];
            next[index] = tmp;
            next.forEach(function (m, i) { m.display_order = i + 1; m.updated_at = new Date().toISOString(); });
            setCurrentImpactDataset(next);
            await notifySupabasePortfolioPersist('impact');
            loadImpact();
            updateLocalImpactList();
        });
    });

    list.querySelectorAll('.btn-remove-impact').forEach(function (btn) {
        btn.addEventListener('click', async function () {
            const id = btn.getAttribute('data-id');
            const metric = currentImpactData.find(function (m) { return m.id === id; });
            if (!metric) return;
            const commit = function (next) {
                setCurrentImpactDataset(next);
                updateLocalImpactList();
            };
            commit(currentImpactData.filter(function (m) { return m.id !== id; }));
            offerAdminUndo('Métrique supprimée.', async function () {
                commit(currentImpactData.concat(metric));
                await notifySupabasePortfolioPersist('impact');
            });
            await notifySupabasePortfolioPersist('impact');
        });
    });
    adminListReady('impact');
}

function openQuickEditImpact(id) {
    const form = document.getElementById('addImpactForm');
    const metric = currentImpactData.find(function (m) { return m.id === id; });
    if (!metric || !form) return;
    document.getElementById('impactValue').value = metric.value || '';
    document.getElementById('impactLabel').value = metric.label || '';
    document.getElementById('impactDisplayOrder').value = metric.display_order;
    document.getElementById('impactIsVisible').checked = metric.is_visible !== false;
    document.getElementById('impactIsFeatured').checked = !!metric.is_featured;
    form.dataset.editingId = metric.id;
    const submitBtn = document.getElementById('impactSubmitBtn');
    if (submitBtn) submitBtn.innerHTML = '<i class="fas fa-save"></i> Mettre à jour';
    if (typeof window.openAdminEditor === 'function') window.openAdminEditor('impact');
}

