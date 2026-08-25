/**
 * Page /admin : authentification, navigation latérale, sections CRUD.
 */
(function () {
    'use strict';

    var TAB_PANEL_MAP = {
        articles: 'adminPanel',
        projects: 'adminProjectPanel',
        experiences: 'adminExperiencePanel',
        skills: 'adminSkillsPanel',
        impact: 'adminImpactPanel'
    };

    var authResolved = false;

    function getAuthLoading() {
        return document.getElementById('adminAuthLoading');
    }

    function getAuthScreen() {
        return document.getElementById('adminAuthScreen');
    }

    function getDashboard() {
        return document.getElementById('adminDashboard');
    }

    function isAuthenticated() {
        return !!(window.__portfolioSupabaseSession || (typeof supabaseAdminAuthenticated !== 'undefined' && supabaseAdminAuthenticated));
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
    }

    function refreshActiveTabLists() {
        if (typeof updateLocalArticlesList === 'function') updateLocalArticlesList();
        if (typeof updateLocalProjectsList === 'function') updateLocalProjectsList();
        if (typeof updateLocalExperiencesList === 'function') updateLocalExperiencesList();
        if (typeof updateLocalSkillsList === 'function') updateLocalSkillsList();
        if (typeof updateLocalImpactList === 'function') updateLocalImpactList();
    }

    function showLoadingState() {
        var loading = getAuthLoading();
        var authScreen = getAuthScreen();
        var dashboard = getDashboard();
        document.body.classList.remove('admin-dashboard--ready');
        if (loading) loading.hidden = false;
        if (authScreen) authScreen.hidden = true;
        if (dashboard) dashboard.hidden = true;
    }

    function showAuthScreen() {
        var loading = getAuthLoading();
        var authScreen = getAuthScreen();
        var dashboard = getDashboard();
        document.body.classList.remove('admin-dashboard--ready');
        if (loading) loading.hidden = true;
        if (dashboard) dashboard.hidden = true;
        if (authScreen) authScreen.hidden = false;
    }

    function showDashboard() {
        if (!isAuthenticated()) return;
        var loading = getAuthLoading();
        var authScreen = getAuthScreen();
        var dashboard = getDashboard();
        if (loading) loading.hidden = true;
        if (authScreen) authScreen.hidden = true;
        if (dashboard) dashboard.hidden = false;
        document.body.classList.add('admin-dashboard--ready');
        activatePanelForTab('articles');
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
        if (!isAuthReady()) {
            showLoadingState();
            return;
        }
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
                    submitBtn.innerHTML = '<i class="fas fa-sign-in-alt" aria-hidden="true"></i> Se connecter';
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
                activatePanelForTab(tab);
                if (tab === 'articles' && typeof ensureArticlesEditableSnapshot === 'function') {
                    ensureArticlesEditableSnapshot();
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
    }

    window.initAdminPage = function () {
        showLoadingState();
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
                showDashboard();
            } else {
                showAuthScreen();
            }
        });

        if (isAuthReady()) {
            resolveAuthUi();
        }
    };
})();
