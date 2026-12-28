/**
 * Page /admin : authentification, navigation latérale, sections CRUD.
 */
(function () {
    'use strict';

    var TAB_PANEL_MAP = {
        home: 'adminHomePanel',
        articles: 'adminPanel',
        projects: 'adminProjectPanel',
        experiences: 'adminExperiencePanel',
        skills: 'adminSkillsPanel',
        impact: 'adminImpactPanel'
    };

    var authResolved = false;
    var dashboardShown = false;

    function getAuthScreen() {
        return document.getElementById('adminAuthScreen');
    }

    function getDashboard() {
        return document.getElementById('adminDashboard');
    }

    function isAuthenticated() {
        return !!(window.__portfolioSupabaseSession
            || (typeof supabaseAdminAuthenticated !== 'undefined' && supabaseAdminAuthenticated));
    }

    function isAuthReady() {
        return !!window.__portfolioSupabaseAuthReady;
    }

    function hideAllPanels() {
        Object.keys(TAB_PANEL_MAP).forEach(function (key) {
            var panel = document.getElementById(TAB_PANEL_MAP[key]);
            if (panel) panel.classList.remove('admin-panel--active');
        });
    }

    function activatePanelForTab(tabKey) {
        var panelId = TAB_PANEL_MAP[tabKey];
        if (!panelId) return;
        hideAllPanels();
        var panel = document.getElementById(panelId);
        if (panel) panel.classList.add('admin-panel--active');
        document.querySelectorAll('.admin-page-tab').forEach(function (btn) {
            var active = btn.getAttribute('data-admin-tab') === tabKey;
            btn.classList.toggle('admin-page-tab--active', active);
            btn.setAttribute('aria-current', active ? 'page' : 'false');
        });
        history.replaceState(null, '', '#' + tabKey);
        window.dispatchEvent(new CustomEvent('admin-tab', { detail: { tab: tabKey } }));
    }

    function refreshActiveTabLists() {
        if (typeof updateLocalArticlesList === 'function') updateLocalArticlesList();
        if (typeof updateLocalProjectsList === 'function') updateLocalProjectsList();
        if (typeof updateLocalExperiencesList === 'function') updateLocalExperiencesList();
        if (typeof updateLocalSkillsList === 'function') updateLocalSkillsList();
        if (typeof updateLocalImpactList === 'function') updateLocalImpactList();
    }

    function showAuthScreen() {
        var authScreen = getAuthScreen();
        var dashboard = getDashboard();
        document.body.classList.remove('admin-dashboard--ready');
        if (dashboard) dashboard.hidden = true;
        dashboardShown = false;
        if (authScreen) authScreen.hidden = false;
    }

    function showDashboard() {
        if (!isAuthenticated()) return;
        var authScreen = getAuthScreen();
        var dashboard = getDashboard();
        if (authScreen) authScreen.hidden = true;
        if (dashboard) dashboard.hidden = false;
        document.body.classList.add('admin-dashboard--ready');
        // Supabase renvoie la session à chaque retour sur l'onglet : ne pas quitter la section en cours.
        if (!dashboardShown) {
            dashboardShown = true;
            var wanted = location.hash.slice(1);
            activatePanelForTab(TAB_PANEL_MAP[wanted] ? wanted : 'home');
        }
        refreshActiveTabLists();
        if (typeof refreshArticleEditorPreview === 'function') refreshArticleEditorPreview();
    }

    window.showAdminDashboard = showDashboard;
    window.hideAdminDashboard = showAuthScreen;

    window.switchAdminTab = function (tabKey) {
        if (!TAB_PANEL_MAP[tabKey]) return;
        activatePanelForTab(tabKey);
    };

    function resolveAuthUi() {
        authResolved = true;
        if (isAuthenticated()) {
            showDashboard();
        } else {
            showAuthScreen();
        }
    }

    function bindInlineLogin() {
        var form = document.getElementById('adminInlineLoginForm');
        if (!form || form.dataset.bound) return;
        form.dataset.bound = '1';

        var toggleBtn = document.getElementById('adminInlineTogglePassword');
        var passwordInput = document.getElementById('adminInlinePassword');
        if (toggleBtn && passwordInput) {
            toggleBtn.addEventListener('click', function () {
                var show = passwordInput.type === 'password';
                passwordInput.type = show ? 'text' : 'password';
                toggleBtn.innerHTML = show
                    ? '<i class="fas fa-eye-slash" aria-hidden="true"></i>'
                    : '<i class="fas fa-eye" aria-hidden="true"></i>';
            });
        }

        form.addEventListener('submit', async function (e) {
            e.preventDefault();
            var emailEl = document.getElementById('adminInlineEmail');
            var passEl = document.getElementById('adminInlinePassword');
            var submitBtn = document.getElementById('adminInlineSubmit');
            var email = emailEl ? String(emailEl.value || '').trim() : '';
            var password = passEl ? String(passEl.value || '') : '';
            if (!email || !password) {
                if (typeof showToast === 'function') showToast('Email et mot de passe requis.', 'info');
                return;
            }
            if (typeof window.portfolioSbSignInWithPassword !== 'function') {
                if (typeof showToast === 'function') showToast('Supabase non configuré.', 'info');
                return;
            }
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Connexion…';
            }
            try {
                var out = await window.portfolioSbSignInWithPassword(email, password);
                if (!out || !out.ok) {
                    if (typeof showToast === 'function') {
                        showToast((out && out.reason) ? out.reason : 'Connexion impossible.', 'info');
                    }
                    return;
                }
                if (out.session && typeof setAdminFromSupabaseSession === 'function') {
                    setAdminFromSupabaseSession(out.session);
                }
                showDashboard();
                if (typeof showToast === 'function') showToast('Connexion réussie.', 'success');
            } finally {
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.innerHTML = 'Se connecter';
                }
            }
        });
    }

    function promptLogout() {
        if (typeof showAdminLogoutConfirm === 'function') {
            showAdminLogoutConfirm().then(function (confirmed) {
                if (confirmed && typeof logoutAdminSession === 'function') logoutAdminSession();
            });
            return;
        }
        if (typeof logoutAdminSession === 'function') logoutAdminSession();
    }

    function bindTabs() {
        document.querySelectorAll('.admin-page-tab').forEach(function (btn) {
            btn.addEventListener('click', function () {
                var tab = btn.getAttribute('data-admin-tab');
                if (!tab) return;
                // Un clic dans le menu ramène toujours à la liste
                if (typeof window.leaveAdminEditor === 'function' && !window.leaveAdminEditor()) return;
                activatePanelForTab(tab);
                window.scrollTo(0, 0);
                if (tab === 'articles' && typeof ensureArticlesEditableSnapshot === 'function') {
                    ensureArticlesEditableSnapshot();
                    if (typeof setupArticleCategorySelect === 'function') {
                        var catEl = document.getElementById('articleCategory');
                        setupArticleCategorySelect(catEl ? catEl.value : '');
                    }
                    if (typeof updateLocalArticlesList === 'function') updateLocalArticlesList();
                } else if (tab === 'projects' && typeof ensureProjectsEditableSnapshot === 'function') {
                    ensureProjectsEditableSnapshot();
                    if (typeof updateLocalProjectsList === 'function') updateLocalProjectsList();
                } else if (tab === 'experiences' && typeof ensureExperiencesEditableSnapshot === 'function') {
                    ensureExperiencesEditableSnapshot();
                    if (typeof updateLocalExperiencesList === 'function') updateLocalExperiencesList();
                } else if (tab === 'skills' && typeof ensureSkillsEditableSnapshot === 'function') {
                    ensureSkillsEditableSnapshot();
                    if (typeof updateLocalSkillsList === 'function') updateLocalSkillsList();
                } else if (tab === 'impact' && typeof ensureImpactEditableSnapshot === 'function') {
                    ensureImpactEditableSnapshot();
                    if (typeof updateLocalImpactList === 'function') updateLocalImpactList();
                }
            });
        });
    }

    function bindHeaderActions() {
        var logoutBtn = document.getElementById('adminPageLogoutBtn');
        if (logoutBtn) logoutBtn.addEventListener('click', promptLogout);
        var topbarLogout = document.getElementById('adminTopbarLogout');
        if (topbarLogout) topbarLogout.addEventListener('click', promptLogout);
    }

    window.initAdminPage = function () {
        if (isAuthenticated()) {
            showDashboard();
        } else {
            showAuthScreen();
        }
        bindTabs();
        bindHeaderActions();
        bindInlineLogin();

        window.addEventListener('portfolio-supabase-auth-ready', function () {
            resolveAuthUi();
        });

        window.addEventListener('portfolio-supabase-auth-changed', function (ev) {
            if (!isAuthReady()) return;
            var session = ev && ev.detail ? ev.detail.session : null;
            if (session) {
                if (typeof setAdminFromSupabaseSession === 'function') {
                    setAdminFromSupabaseSession(session);
                }
                showDashboard();
                return;
            }
            if (authResolved) {
                showAuthScreen();
            }
        });

        if (isAuthReady()) {
            resolveAuthUi();
        }
    };
})();
