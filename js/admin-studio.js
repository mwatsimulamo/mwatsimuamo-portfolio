/**
 * Page /admin : accueil, vérifications, recherche rapide, brouillons, import et aides à la saisie.
 * Tout se calcule dans le navigateur, sans service d'IA. Le chargement et l'enregistrement restent dans script.js.
 */
(function () {
    'use strict';

    // L'admin est en français, quelle que soit la langue choisie sur le site public.
    currentLang = 'fr';

    var $ = function (id) { return document.getElementById(id); };
    var val = function (id) { var el = $(id); return el ? String(el.value || '').trim() : ''; };
    var norm = function (text) {
        return String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
    };
    var plural = function (n, one, many) { return n + ' ' + (n > 1 ? many : one); };

    var SECTIONS = {
        articles: {
            panel: 'adminPanel', form: 'addArticleForm', label: 'Articles', icon: 'fa-newspaper',
            one: 'article', many: 'articles', fresh: 'Nouvel article', titleField: 'articleTitle',
            items: function () { return currentArticlesData; },
            title: function (a) { return a.title; },
            edit: function (i) { openQuickEditArticle(i); },
            reset: function () {
                resetArticleAdminForm();
                setupArticleCategorySelect('');
                $('articleDate').value = new Date().toISOString().split('T')[0];
                $('articleAuthor').value = usualAuthor();
                $('articleTypeDirect').checked = true;
                $('articleImageStatus').textContent = 'Choisis une image de couverture (optionnel).';
                toggleArticleAdminMode();
                refreshArticleEditorPreview();
                notifyTouched = false;
                adviseNewsletter();
            },
            read: function () { return getAdminArticleDraft(); }
        },
        projects: {
            panel: 'adminProjectPanel', form: 'addProjectForm', label: 'Projets', icon: 'fa-folder-open',
            one: 'projet', many: 'projets', fresh: 'Nouveau projet', titleField: 'projectTitle',
            items: function () { return currentProjectsData; },
            title: function (p) { return resolveProjectTitle(p); },
            edit: function (i) { openQuickEditProject(i); },
            reset: function () {
                resetPlainForm('addProjectForm', 'projectSubmitBtn', 'Ajouter le projet');
                resetProjectImageFormState();
            },
            read: function () {
                return {
                    title: val('projectTitle'), description: val('projectDescription'), contributions: val('projectContributions'),
                    image: getProjectImageFromForm(), github: val('projectGithub'), demo: val('projectDemo'),
                    technologies: val('projectTechnologies').split(',').filter(function (t) { return t.trim(); })
                };
            }
        },
        experiences: {
            panel: 'adminExperiencePanel', form: 'addExperienceForm', label: 'Expériences', icon: 'fa-briefcase',
            one: 'expérience', many: 'expériences', fresh: 'Nouvelle expérience', titleField: 'experienceTitle',
            items: function () { return currentExperiencesData; },
            title: function (e) { return e.title; },
            edit: function (i) { openQuickEditExperience(i); },
            reset: function () { resetPlainForm('addExperienceForm', 'experienceSubmitBtn', 'Ajouter l’expérience'); },
            read: function () {
                return {
                    title: val('experienceTitle'), organization: val('experienceOrganization'),
                    description: val('experienceDescription'), period: val('experiencePeriod'), link: val('experienceLink')
                };
            }
        },
        skills: {
            panel: 'adminSkillsPanel', form: 'addSkillForm', label: 'Compétences', icon: 'fa-shapes',
            one: 'compétence', many: 'compétences', fresh: 'Nouvelle compétence', titleField: 'skillName',
            items: function () {
                return SKILL_CATEGORIES.reduce(function (all, cat) {
                    return all.concat((currentSkillsData[cat] || []).map(function (skill, index) {
                        return Object.assign({}, skill, { _cat: cat, _index: index });
                    }));
                }, []);
            },
            title: function (s) { return s.name; },
            edit: function (i) { var s = SECTIONS.skills.items()[i]; if (s) openQuickEditSkill(s._cat, s._index); },
            reset: function () {
                resetPlainForm('addSkillForm', 'skillSubmitBtn', 'Ajouter la compétence');
                $('skillLevel').value = 50;
            },
            read: function () { return { name: val('skillName'), link: val('skillLink'), level: val('skillLevel') }; }
        },
        impact: {
            panel: 'adminImpactPanel', form: 'addImpactForm', label: 'Impact', icon: 'fa-chart-simple',
            one: 'chiffre', many: 'chiffres', fresh: 'Nouvelle métrique', titleField: 'impactLabel',
            items: function () { return currentImpactData; },
            title: function (m) { return m.value + ' ' + m.label; },
            edit: function (i) { if (currentImpactData[i]) openQuickEditImpact(currentImpactData[i].id); },
            reset: function () {
                resetPlainForm('addImpactForm', 'impactSubmitBtn', 'Ajouter la métrique');
                $('impactIsVisible').checked = true;
            },
            read: function () { return { value: val('impactValue'), label: val('impactLabel') }; }
        }
    };
    var KEYS = Object.keys(SECTIONS);

    var editor = null;          // section dont l'éditeur est ouvert
    var editorIsNew = false;
    var editorDirty = false;
    var submitted = {};         // formulaires envoyés, en attente de leur publication
    var translationsReady = false;
    var notifyTouched = false;

    function resetPlainForm(formId, buttonId, label) {
        var form = $(formId);
        form.reset();
        ['editingIndex', 'editingCategory', 'editingId'].forEach(function (key) {
            if (form.dataset[key] !== undefined) form.dataset[key] = '';
        });
        $(buttonId).innerHTML = '<i class="fas fa-plus" aria-hidden="true"></i> ' + label;
    }

    function usualAuthor() {
        var counts = {};
        currentArticlesData.forEach(function (a) { if (a.author) counts[a.author] = (counts[a.author] || 0) + 1; });
        return Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; })[0] || 'Olivier Mwatsimulamo';
    }

    // ============================================
    // LECTURE DE LA BASE : a-t-elle répondu ?
    // ============================================

    var readFromBase = {};
    var fetchBody = window.fetchPortfolioBody;
    if (typeof fetchBody === 'function') {
        window.fetchPortfolioBody = async function (key) {
            var body = await fetchBody(key);
            readFromBase[key] = !window.__portfolioReadErrors[key];
            scheduleHome();
            return body;
        };
    }
    window.isAdminContentUnread = function (key) { return readFromBase[key] !== true; };

    // ============================================
    // VÉRIFICATIONS
    // ============================================

    function words(text) { return (String(text || '').match(/[\p{L}\p{N}’'-]+/gu) || []).length; }

    function isTranslated(text) {
        if (!translationsReady || !text) return true;
        var key = String(text).replace(/\s+/g, ' ').trim();
        return !!((contentTranslations.fr && contentTranslations.fr[key]) || (contentTranslations.en && contentTranslations.en[key]));
    }

    function validUrl(url) {
        try { return /^https?:$/.test(new URL(url).protocol); } catch (e) { return false; }
    }

    /** Liste de contrôles : { ok, label (à cocher), issue (étiquette si manquant), must } */
    function check(section, item, siblings) {
        var list = [];
        var add = function (ok, label, issue, must) { list.push({ ok: !!ok, label: label, issue: issue, must: !!must }); };
        if (section === 'articles') {
            var external = item.type === 'external';
            var linkKey = normalizeArticleLinkKey(item.link);
            var twin = siblings.find(function (a) {
                return (linkKey && normalizeArticleLinkKey(a.link) === linkKey) || (item.title && norm(a.title) === norm(item.title));
            });
            add(item.title, 'Un titre', 'Sans titre', true);
            add(!twin, twin ? 'Existe déjà : « ' + twin.title + ' »' : 'Pas de doublon', 'Doublon', true);
            if (external) {
                add(validUrl(item.link), 'Un lien complet', 'Sans lien', true);
                add(item.description, 'Un résumé d’une ou deux phrases', 'Sans résumé');
            } else {
                var count = window.articleWordCount(item.content);
                add(count, 'Le texte de l’article', 'Sans texte', true);
                add(item.description, 'Un résumé qui donne envie', 'Sans résumé');
                if (count) add(count >= 150, plural(count, 'mot', 'mots') + ', environ ' + window.articleReadingMinutes(item.content) + ' min de lecture', 'Très court');
            }
            add(item.category, 'Une catégorie', 'Sans catégorie');
            add(item.image, 'Une image de couverture', 'Sans image');
            add(item.date, 'Une date', 'Sans date');
        } else if (section === 'projects') {
            add(item.title || item.titleKey, 'Un titre', 'Sans titre', true);
            add(item.description || item.descriptionKey, 'Une description', 'Sans description', true);
            add(item.image, 'Une image', 'Sans image');
            add(item.demo || item.github, 'Un lien à visiter', 'Sans lien');
            add((item.technologies || []).length, 'Les technologies', 'Sans technologies');
            add(isTranslated(item.description) && isTranslated(item.contributions), 'Traduit en français et en anglais', 'À traduire');
        } else if (section === 'experiences') {
            add(item.title, 'L’intitulé du rôle', 'Sans titre', true);
            add(item.description, 'Une description', 'Sans description', true);
            add(item.organization, 'L’organisation', 'Sans organisation');
            add(item.period, 'La période', 'Sans période');
            add(item.link, 'Un lien qui prouve le rôle', 'Sans lien');
            add(isTranslated(item.title) && isTranslated(item.description), 'Traduit en français et en anglais', 'À traduire');
        } else if (section === 'skills') {
            var name = norm(item.name);
            add(name, 'Un nom', 'Sans nom', true);
            add(!siblings.some(function (s) { return norm(s.name) === name; }), 'Pas de doublon', 'Doublon', true);
            add(SKILL_LOGOS[name], 'Un logo connu du site', 'Sans logo');
            add(item.link, 'Un lien', 'Sans lien');
        } else {
            add(item.value, 'Une valeur', 'Sans valeur', true);
            add(item.label, 'Une description', 'Sans description', true);
            add(isTranslated(item.label), 'Traduit en français et en anglais', 'À traduire');
        }
        return list;
    }

    /** Règles d'écriture web classiques : une idée par paragraphe, des intertitres, des phrases courtes. */
    function writingTips(item) {
        var tips = [];
        var add = function (ok, label) { tips.push({ ok: ok, label: label }); };
        if (item.title) add(item.title.length <= 70, item.title.length <= 70 ? 'Titre de bonne longueur' : 'Titre plus court (' + item.title.length + ' signes, 70 au plus pour Google)');
        var body = new DOMParser().parseFromString(window.articleToEditorHtml(item.content), 'text/html').body;
        var count = window.articleWordCount(item.content);
        if (count < 80) return tips;
        if (count > 300) add(body.querySelectorAll('h2,h3').length >= Math.floor(count / 400) + 1, 'Des titres de partie, un tous les 300 mots environ');
        var paragraphs = Array.from(body.querySelectorAll('p'));
        var heavy = paragraphs.filter(function (p) { return words(p.textContent) > 110; }).length;
        add(!heavy, heavy ? 'Couper ' + plural(heavy, 'paragraphe trop long', 'paragraphes trop longs') : 'Des paragraphes courts');
        var sentences = paragraphs.map(function (p) { return p.textContent; }).join(' ').split(/[.!?…]+\s/).filter(function (t) { return words(t) > 2; });
        var long = sentences.filter(function (t) { return words(t) > 35; }).length;
        add(!long, long ? 'Alléger ' + plural(long, 'phrase de plus de 35 mots', 'phrases de plus de 35 mots') : 'Des phrases faciles à lire');
        if (count > 400) add(!!body.querySelector('img,table,blockquote,aside,[data-youtube]'), 'Une image, une citation ou un encadré pour respirer');
        var blind = Array.from(body.querySelectorAll('img')).filter(function (img) { return !img.alt; }).length;
        if (body.querySelector('img')) add(!blind, blind ? 'Décrire ' + plural(blind, 'image', 'images') : 'Images décrites');
        add(!!body.querySelector('a'), 'Un lien vers une source ou la suite');
        return tips;
    }

    function others(section, item) {
        return SECTIONS[section].items().filter(function (other) {
            if (other === item) return false;
            return !(section === 'skills' && item._cat === other._cat && item._index === other._index);
        });
    }

    window.getAdminItemIssues = function (section, item) {
        var siblings = section === 'skills'
            ? currentSkillsData && SECTIONS.skills.items().filter(function (s) { return norm(s.name) === norm(item.name); }).slice(1)
            : others(section, item);
        return check(section, item, siblings).filter(function (c) { return !c.ok; }).map(function (c) { return c.issue; });
    };

    function allIssues() {
        var groups = {};
        KEYS.forEach(function (section) {
            var conf = SECTIONS[section];
            conf.items().forEach(function (item, index) {
                if (section === 'skills' && HIDDEN_SKILLS.includes(norm(item.name))) return;
                window.getAdminItemIssues(section, item).forEach(function (issue) {
                    var key = section + '|' + issue;
                    if (!groups[key]) groups[key] = { section: section, issue: issue, items: [] };
                    groups[key].items.push({ index: index, title: conf.title(item) || 'Sans titre' });
                });
            });
        });
        var urgent = ['Doublon', 'Sans lien', 'Sans texte', 'Sans titre', 'Sans description'];
        return Object.keys(groups).map(function (key) { return groups[key]; }).sort(function (a, b) {
            return (urgent.includes(b.issue) - urgent.includes(a.issue)) || (b.items.length - a.items.length);
        });
    }

    // ============================================
    // LISTES : compteurs et filtres
    // ============================================

    function applyFilter(section) {
        var list = document.querySelector('[data-list="' + section + '"]');
        if (!list) return;
        var query = norm(document.querySelector('[data-admin-filter="' + section + '"]').value);
        var todo = document.querySelector('[data-admin-todo="' + section + '"]').checked;
        var shown = 0;
        list.querySelectorAll('.admin-article-item').forEach(function (row) {
            var match = (!query || norm(row.querySelector('.admin-article-info').textContent).includes(query)) && (!todo || row.dataset.todo);
            row.hidden = !match;
            if (match) shown++;
        });
        list.querySelectorAll('.admin-skill-group').forEach(function (group) {
            group.hidden = !group.querySelector('.admin-article-item:not([hidden])');
        });
        list.classList.toggle('admin-list--none', !shown && !list.querySelector('.admin-empty'));
    }

    window.onAdminListRendered = function (section) {
        applyFilter(section);
        var badge = document.querySelector('[data-count="' + section + '"]');
        if (badge) badge.textContent = SECTIONS[section].items().length;
        scheduleHome();
    };

    // ============================================
    // ACCUEIL
    // ============================================

    var homeTimer = 0;
    function scheduleHome() {
        clearTimeout(homeTimer);
        homeTimer = setTimeout(renderHome, 60);
    }

    function daysSince(date) {
        var time = new Date(date).getTime();
        return Number.isFinite(time) ? Math.floor((Date.now() - time) / 86400000) : null;
    }

    function headline() {
        var last = currentArticlesData.map(function (a) { return daysSince(a.date); })
            .filter(function (d) { return d !== null && d >= 0; }).sort(function (a, b) { return a - b; })[0];
        if (last === undefined) return 'Publie ton premier article.';
        if (last === 0) return 'Tu as publié aujourd’hui.';
        if (last <= 30) return 'Dernier article il y a ' + plural(last, 'jour', 'jours') + '.';
        return 'Aucun article depuis ' + last + ' jours. On en ajoute un ?';
    }

    function drafts() {
        return KEYS.map(function (section) { return { section: section, draft: readDraft(section) }; })
            .filter(function (d) { return d.draft; });
    }

    function renderHome() {
        var panel = $('adminHomePanel');
        if (!panel) return;
        var opened = Array.from(panel.querySelectorAll('details[open]')).map(function (d) { return d.dataset.group; });
        var issues = allIssues();
        var unread = KEYS.filter(function (key) { return readFromBase[key] === false; });
        var hour = new Date().getHours();
        var toTranslate = textsToTranslate().length;

        panel.innerHTML =
            '<section class="admin-hero"><div>' +
            '<p>' + new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + '</p>' +
            '<h1>' + (hour >= 18 || hour < 4 ? 'Bonsoir' : 'Bonjour') + ' Olivier</h1>' +
            '<p class="admin-hero-line">' + headline() + '</p>' +
            '<div class="admin-hero-actions">' +
            '<button type="button" class="btn btn-ink" data-admin-new="articles"><i class="fas fa-pen" aria-hidden="true"></i> Écrire un article</button>' +
            '<button type="button" class="btn btn-line" data-admin-import><i class="fas fa-paste" aria-hidden="true"></i> Coller des articles</button>' +
            '</div></div><img src="assets/images/olivier-mwatsimulamo.jpg" alt=""></section>' +

            (unread.length ? '<p class="admin-alert"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i> La base n’a pas répondu pour : ' +
                unread.map(function (k) { return SECTIONS[k].label.toLowerCase(); }).join(', ') +
                '. Tu vois peut-être une copie ancienne : recharge avant de modifier.</p>' : '') +

            drafts().map(function (d) {
                return '<p class="admin-alert admin-alert--draft"><i class="fas fa-file-pen" aria-hidden="true"></i><span>Brouillon en cours : <b>' +
                    escapeHtml(d.draft.values[SECTIONS[d.section].titleField] || SECTIONS[d.section].fresh) + '</b></span>' +
                    '<button type="button" class="btn btn-secondary" data-admin-new="' + d.section + '">Reprendre</button></p>';
            }).join('') +

            '<div class="admin-tiles">' + KEYS.map(function (key) {
                var n = SECTIONS[key].items().length;
                return '<button type="button" class="admin-tile admin-tile--' + key + '" data-admin-go="' + key + '">' +
                    '<i class="fas ' + SECTIONS[key].icon + '" aria-hidden="true"></i><b>' + n + '</b><span>' + (n > 1 ? SECTIONS[key].many : SECTIONS[key].one) + '</span></button>';
            }).join('') + '</div>' +

            '<div class="admin-home-cols"><section class="admin-card admin-todo"><h2>À compléter</h2>' +
            (issues.length ? issues.map(function (g) {
                var id = g.section + '|' + g.issue;
                return '<details data-group="' + escapeAttr(id) + '"' + (opened.includes(id) ? ' open' : '') + '><summary><i class="fas ' + SECTIONS[g.section].icon + '" aria-hidden="true"></i>' +
                    '<span>' + g.issue + '</span><small>' + plural(g.items.length, SECTIONS[g.section].one, SECTIONS[g.section].many) + '</small></summary><ul>' +
                    g.items.map(function (item) {
                        return '<li><button type="button" data-admin-edit="' + g.section + '" data-index="' + item.index + '">' + escapeHtml(item.title) + '<i class="fas fa-arrow-right" aria-hidden="true"></i></button></li>';
                    }).join('') + '</ul></details>';
            }).join('') : '<p class="admin-empty">Rien à signaler, tout est complet.</p>') +
            '</section>' +

            '<section class="admin-card"><h2>Outils</h2><div class="admin-tools">' +
            '<button type="button" data-admin-tool="links"><i class="fas fa-link" aria-hidden="true"></i><span>Tester les liens<small>Voir si chaque site répond</small></span></button>' +
            '<button type="button" data-admin-tool="backup"><i class="fas fa-box-archive" aria-hidden="true"></i><span>Télécharger une sauvegarde<small>Tout le contenu dans un fichier</small></span></button>' +
            (toTranslate ? '<button type="button" data-admin-tool="translate"><i class="fas fa-language" aria-hidden="true"></i><span>Copier les textes à traduire<small>' + plural(toTranslate, 'texte n’existe', 'textes n’existent') + ' que dans une langue</small></span></button>' : '') +
            '</div><div id="adminLinkReport" aria-live="polite">' + linkReport + '</div></section></div>';
    }

    // ============================================
    // OUTILS
    // ============================================

    var linkReport = '';
    var linkTestRunning = false;

    function collectLinks() {
        var seen = {};
        KEYS.forEach(function (section) {
            SECTIONS[section].items().forEach(function (item, index) {
                [item.link, item.demo, item.github, item.about].forEach(function (url) {
                    // X refuse toujours ce test : inutile de l'annoncer comme muet
                    if (validUrl(url) && !/^https?:\/\/(www\.)?(x|twitter)\.com\//i.test(url) && !seen[url]) seen[url] = { url: url, section: section, index: index, title: SECTIONS[section].title(item) };
                });
            });
        });
        return Object.keys(seen).map(function (url) { return seen[url]; });
    }

    function showLinkReport(html) {
        linkReport = html;
        var box = $('adminLinkReport');
        if (box) box.innerHTML = html;
    }

    async function testLinks() {
        if (linkTestRunning) return;
        linkTestRunning = true;
        var links = collectLinks();
        var queue = links.slice();
        var silent = [];
        var done = 0;
        var worker = async function () {
            var link;
            while ((link = queue.shift())) {
                var abort = new AbortController();
                var timer = setTimeout(abort.abort.bind(abort), 15000);
                try {
                    await fetch(link.url, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: abort.signal });
                } catch (e) {
                    silent.push(link);
                }
                clearTimeout(timer);
                done++;
                showLinkReport('<p>' + done + ' sur ' + links.length + '…</p>');
            }
        };
        await Promise.all([1, 2, 3, 4, 5, 6].map(worker));
        linkTestRunning = false;
        showLinkReport('<p>' + plural(links.length - silent.length, 'site répond', 'sites répondent') + ' sur ' + links.length + '.' +
            (silent.length ? ' À ouvrir toi-même pour vérifier, certains sites refusent simplement ce test :' : '') + '</p>' +
            (silent.length ? '<ul>' + silent.map(function (link) {
                return '<li><a href="' + escapeAttr(link.url) + '" target="_blank" rel="noopener">' + escapeHtml(link.title || link.url) + '</a>' +
                    '<button type="button" data-admin-edit="' + link.section + '" data-index="' + link.index + '">Modifier</button></li>';
            }).join('') + '</ul>' : ''));
    }

    function backup() {
        var data = {
            date: new Date().toISOString(),
            articles: currentArticlesData, projects: currentProjectsData, experiences: currentExperiencesData,
            skills: currentSkillsData, impact: currentImpactData
        };
        var url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
        var a = document.createElement('a');
        a.href = url;
        a.download = 'portfolio-sauvegarde-' + data.date.slice(0, 10) + '.json';
        a.click();
        URL.revokeObjectURL(url);
        showToast('Sauvegarde téléchargée.', 'success');
    }

    function textsToTranslate() {
        var texts = [];
        currentProjectsData.forEach(function (p) { texts.push(p.description, p.contributions); });
        currentExperiencesData.forEach(function (e) { texts.push(e.title, e.description); });
        currentImpactData.forEach(function (m) { texts.push(m.label); });
        return texts.filter(function (text, i) { return text && !isTranslated(text) && texts.indexOf(text) === i; });
    }

    async function copyTranslations() {
        try {
            await navigator.clipboard.writeText(textsToTranslate().join('\n\n---\n\n'));
            showToast('Textes copiés.', 'success');
        } catch (e) {
            showToast('Copie refusée par le navigateur.', 'info');
        }
    }

    var TOOLS = { links: testLinks, backup: backup, translate: copyTranslations };

    // ============================================
    // ÉDITEUR
    // ============================================

    function isEditing(section) {
        var data = $(SECTIONS[section].form).dataset;
        return !!(data.editingArticleKey || data.editingIndex || data.editingId);
    }

    function setView(section, view) {
        $(SECTIONS[section].panel).dataset.view = view;
    }

    /** Ouvre l'éditeur ; le formulaire est déjà rempli (modification) ou remis à zéro (création). */
    window.openAdminEditor = function (section) {
        var conf = SECTIONS[section];
        editor = section;
        editorIsNew = !isEditing(section);
        editorDirty = false;
        window.switchAdminTab(section);
        setView(section, 'edit');
        var panel = $(conf.panel);
        panel.querySelector('[data-editor-title]').textContent = editorIsNew ? conf.fresh : 'Modifier';
        panel.querySelector('[data-admin-restart]').hidden = true;
        if (section === 'articles') {
            $('articleNotifyWrap').hidden = !editorIsNew;
            showAdminFormStatus('');
        }
        refreshCheck();
        window.scrollTo(0, 0);
    };

    function closeEditor() {
        if (!editor) return;
        var section = editor;
        editor = null;
        editorDirty = false;
        submitted = {};
        setView(section, 'list');
        SECTIONS[section].reset();
        scheduleHome();
    }

    /** Vrai si on peut quitter l'éditeur. Une création est gardée en brouillon, une modification demande confirmation. */
    window.leaveAdminEditor = function () {
        if (!editor) return true;
        if (editorDirty && !editorIsNew && !confirm('Abandonner les modifications non enregistrées ?')) return false;
        if (editorDirty && editorIsNew) {
            saveDraft();
            showToast('Brouillon gardé.', 'info');
        }
        closeEditor();
        return true;
    };

    function newItem(section) {
        if (!window.leaveAdminEditor()) return;
        SECTIONS[section].reset();
        window.openAdminEditor(section);
        var draft = readDraft(section);
        if (draft) {
            applyDraft(section, draft);
            $(SECTIONS[section].panel).querySelector('[data-admin-restart]').hidden = false;
            showToast('Brouillon repris.', 'info');
        }
        $(SECTIONS[section].titleField).focus({ preventScroll: true });
    }

    function editItem(section, index) {
        if (!window.leaveAdminEditor()) return;
        SECTIONS[section].edit(index);
    }

    function refreshCheck() {
        if (!editor) return;
        var item = SECTIONS[editor].read();
        var form = $(SECTIONS[editor].form);
        var siblings = SECTIONS[editor].items();
        if (!editorIsNew) {
            siblings = siblings.filter(function (other, i) {
                if (editor === 'articles') return getArticleDedupKey(other) !== form.dataset.editingArticleKey;
                if (editor === 'skills') return !(other._cat === form.dataset.editingCategory && String(other._index) === form.dataset.editingIndex);
                if (editor === 'impact') return other.id !== form.dataset.editingId;
                return String(i) !== form.dataset.editingIndex;
            });
        }
        var list = check(editor, item, siblings);
        var ready = list.every(function (c) { return c.ok || !c.must; });
        var logo = editor === 'skills' ? SKILL_LOGOS[norm(item.name)] : '';
        document.querySelector('[data-check="' + editor + '"]').innerHTML =
            (editor === 'skills' ? '<div class="admin-logo-preview">' + (logo && logo.indexOf(' ') < 0
                ? '<img src="assets/images/skills/' + logo + '" alt="">' : '<b>' + escapeHtml((item.name || '?').charAt(0).toUpperCase()) + '</b>') + '</div>' : '') +
            '<h3>' + (ready ? 'Prêt à publier' : 'Il manque l’essentiel') + '</h3><ul>' + list.concat(editor === 'articles' && item.type !== 'external' ? writingTips(item) : []).map(function (c) {
                return '<li class="' + (c.ok ? 'is-ok' : c.must ? 'is-must' : 'is-nice') + '"><i class="fas ' + (c.ok ? 'fa-check' : c.must ? 'fa-xmark' : 'fa-minus') + '" aria-hidden="true"></i>' +
                    '<span>' + escapeHtml(c.label) + (c.ok || c.must ? '' : ' <small>conseillé</small>') + '</span></li>';
            }).join('') + '</ul>';
    }

    // Un vieil article qu'on rattrape ne mérite pas un email aux abonnés.
    function adviseNewsletter() {
        var age = daysSince(val('articleDate'));
        var old = age !== null && age > 30;
        if (!notifyTouched) $('articleNotify').checked = !old;
        $('articleNotifyHint').textContent = old ? 'Décoché tout seul : l’article date de plus d’un mois.' : 'Un email part à chaque abonné dès la publication.';
    }

    // ============================================
    // BROUILLONS
    // ============================================

    function draftKey(section) { return 'admin-draft-' + section; }

    function readDraft(section) {
        try { return JSON.parse(localStorage.getItem(draftKey(section))); } catch (e) { return null; }
    }

    function clearDraft(section) { localStorage.removeItem(draftKey(section)); }

    function draftFields(section) {
        return Array.from($(SECTIONS[section].form).elements).filter(function (el) {
            return el.id && el.id !== 'editorStyle' && el.type !== 'file' && el.type !== 'submit' && el.type !== 'button';
        });
    }

    function saveDraft() {
        if (!editor || !editorIsNew) return;
        var values = {};
        draftFields(editor).forEach(function (el) {
            values[el.id] = el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value;
        });
        try { localStorage.setItem(draftKey(editor), JSON.stringify({ values: values })); } catch (e) { /* stockage plein */ }
    }

    function applyDraft(section, draft) {
        draftFields(section).forEach(function (el) {
            if (!(el.id in draft.values)) return;
            if (el.type === 'checkbox' || el.type === 'radio') el.checked = draft.values[el.id];
            else el.value = draft.values[el.id];
        });
        afterProgrammaticFill(section);
    }

    /** Après un remplissage automatique : aperçu, contrôles et brouillon à jour. */
    function afterProgrammaticFill(section) {
        editorDirty = true;
        if (section === 'articles') {
            toggleArticleAdminMode();
            $('articleSlug').value = slugifyArticleTitle(val('articleTitle'));
            adviseNewsletter();
            refreshArticleEditorPreview();
        }
        if (section === 'projects' && val('projectImageUrl')) setProjectImagePreview(val('projectImageUrl'), 'Aperçu depuis l’URL.');
        refreshCheck();
        saveDraft();
    }

    // ============================================
    // COLLER DES ARTICLES
    // ============================================

    var MONTHS = ['janvier|january|jan', 'fevrier|february|fev|feb', 'mars|march|mar', 'avril|april|avr|apr', 'mai|may', 'juin|june|jun', 'juillet|july|juil|jul',
        'aout|august|aug', 'septembre|september|sept|sep', 'octobre|october|oct', 'novembre|november|nov', 'decembre|december|dec'];
    var MONTH_RE = MONTHS.join('|');

    function isoDate(y, m, d) {
        var date = new Date(Date.UTC(+y, m - 1, +d));
        if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== +d) return '';
        return date.toISOString().slice(0, 10);
    }

    /** Trouve une date dans un texte ; renvoie { iso, raw } pour pouvoir la retirer du titre. */
    function findDate(text) {
        var plain = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        var source = plain.length === text.length ? text : plain;
        var month = function (name) {
            return MONTHS.findIndex(function (names) { return names.split('|').includes(name.toLowerCase()); }) + 1;
        };
        var m;
        var iso = '';
        if ((m = plain.match(/\b(20\d\d)[-/](\d{1,2})[-/](\d{1,2})\b/))) iso = isoDate(m[1], +m[2], m[3]);
        else if ((m = plain.match(/\b(\d{1,2})[/.](\d{1,2})[/.](20\d\d)\b/))) iso = isoDate(m[3], +m[2], m[1]);
        else if ((m = plain.match(new RegExp('\\b(\\d{1,2})(?:er|st|nd|rd|th)?\\s+(' + MONTH_RE + ')\\.?\\s+(20\\d\\d)\\b', 'i')))) iso = isoDate(m[3], month(m[2]), m[1]);
        else if ((m = plain.match(new RegExp('\\b(' + MONTH_RE + ')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d\\d)\\b', 'i')))) iso = isoDate(m[3], month(m[1]), m[2]);
        return iso ? { iso: iso, raw: source.substr(m.index, m[0].length) } : null;
    }

    var CATEGORY_WORDS = {
        'Cardano Blockchain': /\b(cardano|ada|catalyst|midnight|hydra|marlowe|aiken|plutus|ouroboros|spo|drep)\b/g,
        'Crypto': /\b(crypto\w*|bitcoin|btc|ethereum|stablecoins?|tokens?|trading)\b/g,
        'IA': /\b(ia|ai|intelligence artificielle|claude|chatgpt|gpt|llm|prompts?)\b/g,
        'Tutoriels': /\b(tutoriel|tutorial|guide|comment|debuter|etapes?|how to|installer|pas a pas)\b/g,
        'Education': /\b(formation|etudiants?|universite|ateliers?|apprendre|education|workshop|cours)\b/g,
        'Developpement': /\b(code|react|javascript|typescript|next\.?js|api|developpeurs?|developpement|github|sdk)\b/g,
        'Communaute': /\b(communaute|community|ambassadeurs?|ambassadors?|meetup|evenement|goma|rdc)\b/g,
        'Web3': /\b(web3|dapps?|nft|blockchain|smart contracts?|contrats? intelligents?|decentrali\w+)\b/g,
        'Actualites': /\b(annonce|lancement|actualites?|nouveautes?|news|mise a jour)\b/g
    };

    function guessCategory(title, body) {
        var best = '';
        var score = 0;
        Object.keys(CATEGORY_WORDS).forEach(function (cat) {
            var points = (norm(title).match(CATEGORY_WORDS[cat]) || []).length * 4 + Math.min(6, (norm(body).match(CATEGORY_WORDS[cat]) || []).length);
            if (points > score) { score = points; best = cat; }
        });
        return best;
    }

    /** « /t/debuter-avec-cardano/156437 » devient « Debuter avec cardano ». Vide si l'adresse ne dit rien. */
    function titleFromUrl(url) {
        try {
            var part = new URL(url).pathname.split('/').filter(Boolean).reverse().find(function (p) {
                return /[a-z]/i.test(p) && (p.match(/[-_]/g) || []).length >= 2;
            });
            if (!part) return '';
            var text = decodeURIComponent(part).replace(/\.\w{2,5}$/, '').replace(/-[0-9a-f]{8,}$/i, '').replace(/[-_]+/g, ' ').trim();
            return text.charAt(0).toUpperCase() + text.slice(1);
        } catch (e) { return ''; }
    }

    function parseLinks(text) {
        var rows = [];
        var pending = '';
        text.split(/\r?\n/).forEach(function (line) {
            line = line.trim();
            if (!line) { pending = ''; return; }
            var found = line.match(/https?:\/\/[^\s|<>")\]]+/);
            if (!found) { pending = pending ? pending + ' ' + line : line; return; }
            var url = found[0].replace(/[.,;]+$/, '');
            var label = (pending + ' ' + line.replace(found[0], ' ')).trim();
            pending = '';
            var date = findDate(label) || findDate(new URL(url).pathname);
            if (date) label = label.replace(date.raw, ' ');
            label = label.replace(/[[\]()|]+/g, ' ').replace(/^[\s\-–—•*:.\d]*(?=\D)/, '').replace(/[\s\-–—:]+$/, '').replace(/\s+/g, ' ').trim();
            var title = label || titleFromUrl(url);
            rows.push({ title: title, link: url, date: date ? date.iso : '', category: guessCategory(title, url) });
        });
        return rows;
    }

    function parseText(text) {
        var lines = text.replace(/\r/g, '').split('\n');
        var first = lines.findIndex(function (l) { return l.trim(); });
        var head = lines[first].trim().replace(/^#+\s*/, '').replace(/\*\*/g, '');
        var hasTitle = head.length <= 140;
        var date = findDate(lines.slice(first, first + 6).join('\n'));
        var body = (hasTitle ? lines.slice(first + 1) : lines.slice(first)).filter(function (line, i) {
            // La ligne qui ne porte que la date n'a pas à rester dans le texte
            return !(date && i < 6 && line.includes(date.raw) && line.trim().length <= date.raw.length + 12);
        }).join('\n').trim();
        return { title: hasTitle ? head : '', content: body, date: date ? date.iso : '', category: guessCategory(head, body) };
    }

    function analyseImport() {
        var text = $('adminImportText').value.trim();
        var box = $('adminImportResult');
        var actions = $('adminImportActions');
        box.innerHTML = '';
        actions.hidden = true;
        if (!text) return;
        var urls = text.match(/https?:\/\/\S+/g) || [];
        // Beaucoup de texte par lien : c'est un article, pas une liste de liens
        if (!urls.length || words(text.replace(/https?:\/\/\S+/g, '')) > urls.length * 40) {
            var article = parseText(text);
            box.innerHTML = '<div class="admin-import-text"><b>' + escapeHtml(article.title || 'Titre à écrire') + '</b><small>' +
                [plural(words(article.content), 'mot', 'mots'), article.category, article.date && formatDate(article.date)].filter(Boolean).map(escapeHtml).join(' · ') + '</small></div>';
            actions.hidden = false;
            $('adminImportStatus').textContent = '';
            $('adminImportSave').disabled = false;
            $('adminImportSave').textContent = 'Ouvrir dans l’éditeur';
            $('adminImportSave').onclick = function () {
                if (readDraft('articles') && !confirm('Remplacer le brouillon d’article en cours ?')) return;
                $('adminImport').close();
                clearDraft('articles');
                newItem('articles');
                $('articleTitle').value = article.title;
                $('articleContent').value = article.content;
                if (article.date) $('articleDate').value = article.date;
                setupArticleCategorySelect(article.category);
                afterProgrammaticFill('articles');
            };
            return;
        }
        box.innerHTML = parseLinks(text).map(function (row, i) {
            var id = 'import' + i;
            return '<fieldset class="admin-import-row"><legend>' + escapeHtml(row.link) + '</legend>' +
                '<label for="' + id + 't">Titre</label><input id="' + id + 't" data-f="title" value="' + escapeAttr(row.title) + '">' +
                '<label for="' + id + 'd">Date</label><input id="' + id + 'd" type="date" data-f="date" value="' + row.date + '">' +
                '<label for="' + id + 'c">Catégorie</label><input id="' + id + 'c" data-f="category" list="articleCategoryOptions" value="' + escapeAttr(row.category) + '">' +
                '<button type="button" class="admin-icon-btn" data-import-remove aria-label="Retirer cette ligne" title="Retirer"><i class="fas fa-xmark" aria-hidden="true"></i></button>' +
                '<input type="hidden" data-f="link" value="' + escapeAttr(row.link) + '"><p class="admin-import-note"></p></fieldset>';
        }).join('');
        actions.hidden = false;
        $('adminImportSave').onclick = saveImport;
        reviewImport();
    }

    function importRows() {
        return Array.from(document.querySelectorAll('.admin-import-row')).map(function (row) {
            var data = { row: row };
            row.querySelectorAll('[data-f]').forEach(function (input) { data[input.dataset.f] = input.value.trim(); });
            return data;
        });
    }

    function reviewImport() {
        var rows = importRows();
        var seen = {};
        var ready = rows.filter(function (r) {
            var key = normalizeArticleLinkKey(r.link);
            var twin = seen[key] || currentArticlesData.find(function (a) {
                return normalizeArticleLinkKey(a.link) === key || (r.title && norm(a.title) === norm(r.title));
            });
            seen[key] = true;
            var note = twin ? 'Déjà sur ton portfolio, sera ignoré.' : !r.title ? 'Écris un titre.' : !r.date ? 'Mets la vraie date de publication.' : '';
            r.row.querySelector('.admin-import-note').textContent = note;
            r.row.dataset.state = twin ? 'skip' : note ? 'todo' : 'ok';
            return !note;
        });
        var waiting = rows.filter(function (r) { return r.row.dataset.state === 'todo'; }).length;
        $('adminImportStatus').textContent = waiting ? plural(waiting, 'ligne à compléter', 'lignes à compléter') : 'Aucun email ne sera envoyé aux abonnés.';
        $('adminImportSave').textContent = ready.length ? 'Ajouter ' + plural(ready.length, 'article', 'articles') : 'Rien à ajouter';
        $('adminImportSave').disabled = !ready.length || waiting > 0;
        return ready;
    }

    async function saveImport() {
        var ready = reviewImport();
        if (!ready.length) return;
        var author = usualAuthor();
        var added = ready.map(function (r) {
            ensureArticleCategoryOption(r.category);
            return {
                title: r.title, author: author, category: r.category || null, content: null, description: null,
                slug: slugifyArticleTitle(r.title), link: r.link, type: 'external', image: null, date: r.date, is_featured: false
            };
        });
        commitArticlesDataset(added.reduce(function (list, article) { return upsertArticleInList(list, '', article); }, currentArticlesData));
        updateLocalArticlesList();
        $('adminImport').close();
        $('adminImportText').value = '';
        analyseImport();
        if (window.leaveAdminEditor()) window.switchAdminTab('articles');
        var res = await notifySupabasePortfolioPersist('articles');
        if (res && res.ok) showToast(plural(added.length, 'article ajouté', 'articles ajoutés') + '. Pense aux résumés.', 'success', 5000);
    }

    // ============================================
    // AIDES À LA SAISIE
    // ============================================

    async function fillFromGithub() {
        var match = val('projectGithub').match(/github\.com\/([\w.-]+)\/([\w.-]+)/i);
        if (!match) { showToast('Colle d’abord le lien d’un dépôt GitHub.', 'info'); return; }
        var btn = $('projectGithubFill');
        var api = 'https://api.github.com/repos/' + match[1] + '/' + match[2].replace(/\.git$/, '');
        btn.disabled = true;
        try {
            var out = await Promise.all([api, api + '/languages'].map(function (url) { return fetch(url); }));
            if (!out[0].ok) {
                showToast(out[0].status === 404 ? 'Dépôt introuvable ou privé.' : 'GitHub ne répond pas pour le moment.', 'info', 5000);
                return;
            }
            var repo = await out[0].json();
            var languages = out[1].ok ? Object.keys(await out[1].json()).slice(0, 4) : [];
            var filled = [];
            var put = function (id, value, label) {
                if (value && !val(id)) { $(id).value = value; filled.push(label); }
            };
            put('projectTitle', String(repo.name || '').replace(/[-_]+/g, ' ').replace(/^./, function (c) { return c.toUpperCase(); }), 'titre');
            put('projectDescription', repo.description, 'description');
            put('projectDemo', validUrl(repo.homepage) ? repo.homepage : '', 'démo');
            put('projectTechnologies', languages.join(', '), 'technologies');
            afterProgrammaticFill('projects');
            showToast(filled.length ? 'Rempli : ' + filled.join(', ') + '.' : 'Rien à ajouter, tout est déjà rempli.', 'success', 4000);
        } catch (e) {
            showToast('GitHub est injoignable.', 'info');
        } finally {
            btn.disabled = false;
        }
    }

    // ============================================
    // RECHERCHE RAPIDE (Ctrl K)
    // ============================================

    var paletteItems = [];
    var paletteIndex = 0;

    function paletteSource() {
        var list = KEYS.map(function (key) {
            return { icon: 'fa-plus', label: SECTIONS[key].fresh, hint: 'Créer', run: function () { newItem(key); } };
        });
        list.push(
            { icon: 'fa-paste', label: 'Coller des articles', hint: 'Action', run: openImport },
            { icon: 'fa-link', label: 'Tester les liens', hint: 'Action', run: function () { goTo('home'); testLinks(); } },
            { icon: 'fa-box-archive', label: 'Télécharger une sauvegarde', hint: 'Action', run: backup },
            { icon: 'fa-moon', label: 'Changer de thème', hint: 'Action', run: toggleTheme },
            { icon: 'fa-arrow-up-right-from-square', label: 'Voir le site', hint: 'Action', run: function () { window.open('/', '_blank', 'noopener'); } },
            { icon: 'fa-house', label: 'Accueil', hint: 'Aller à', run: function () { goTo('home'); } }
        );
        KEYS.forEach(function (key) {
            list.push({ icon: SECTIONS[key].icon, label: SECTIONS[key].label, hint: 'Aller à', run: function () { goTo(key); } });
        });
        KEYS.forEach(function (key) {
            SECTIONS[key].items().forEach(function (item, index) {
                list.push({ icon: SECTIONS[key].icon, label: SECTIONS[key].title(item) || 'Sans titre', hint: 'Modifier', content: true, run: function () { editItem(key, index); } });
            });
        });
        return list;
    }

    function renderPalette() {
        var terms = norm($('adminPaletteInput').value).split(' ').filter(Boolean);
        paletteItems = paletteSource().filter(function (item) {
            if (!terms.length) return !item.content;
            var text = norm(item.label + ' ' + item.hint);
            return terms.every(function (t) { return text.includes(t); });
        }).slice(0, 12);
        paletteIndex = 0;
        $('adminPaletteList').innerHTML = paletteItems.length ? paletteItems.map(function (item, i) {
            return '<li role="option" id="palette' + i + '" data-i="' + i + '"><i class="fas ' + item.icon + '" aria-hidden="true"></i><span>' + escapeHtml(item.label) + '</span><small>' + item.hint + '</small></li>';
        }).join('') : '<li class="admin-empty">Rien trouvé.</li>';
        markPalette();
    }

    function markPalette() {
        $('adminPaletteList').querySelectorAll('[role="option"]').forEach(function (li, i) {
            li.setAttribute('aria-selected', i === paletteIndex);
            if (i === paletteIndex) li.scrollIntoView({ block: 'nearest' });
        });
        $('adminPaletteInput').setAttribute('aria-activedescendant', paletteItems.length ? 'palette' + paletteIndex : '');
    }

    function runPalette(i) {
        var item = paletteItems[i];
        if (!item) return;
        $('adminPalette').close();
        item.run();
    }

    function openPalette() {
        if (document.querySelector('dialog[open]')) return;
        $('adminPaletteInput').value = '';
        renderPalette();
        $('adminPalette').showModal();
        $('adminPaletteInput').focus();
    }

    function openImport() {
        setupArticleCategorySelect(val('articleCategory'));
        $('adminImport').showModal();
        $('adminImportText').focus();
    }

    function goTo(section) {
        if (!window.leaveAdminEditor()) return;
        window.switchAdminTab(section);
        window.scrollTo(0, 0);
    }

    function toggleTheme() {
        applyTheme(document.body.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
        showThemeIcon();
    }

    function showThemeIcon() {
        $('adminThemeBtn').firstElementChild.className = 'fas ' + (document.body.getAttribute('data-theme') === 'dark' ? 'fa-sun' : 'fa-moon');
    }

    // ============================================
    // ÉTAT DE PUBLICATION
    // ============================================

    var unsaved = {};

    window.addEventListener('admin-persist', function (ev) {
        var key = ev.detail.key;
        var state = ev.detail.state;
        var pill = $('adminSync');
        if (state === 'failed') unsaved[key] = true;
        if (state === 'saved') { delete unsaved[key]; readFromBase[key] = true; }
        var failed = Object.keys(unsaved).length > 0;
        pill.dataset.state = state === 'saving' ? 'saving' : failed ? 'failed' : 'saved';
        pill.lastElementChild.textContent = state === 'saving' ? 'Publication…' : failed ? 'Non publié, réessayer'
            : 'Publié à ' + new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
        // Le formulaire a été relu par script.js : l'éditeur peut se fermer, sauf en cas d'échec avant enregistrement.
        if (state === 'saving' && submitted[key]) {
            if (submitted[key] === 'new') clearDraft(key);
            delete submitted[key];
            if (editor === key) closeEditor();
        }
    });

    // ============================================
    // MISE EN PLACE
    // ============================================

    document.addEventListener('DOMContentLoaded', function () {
        showThemeIcon();
        KEYS.forEach(function (section) {
            var form = $(SECTIONS[section].form);
            setView(section, 'list');
            var draftTimer = 0;
            var onChange = function () {
                if (editor !== section) return;
                editorDirty = true;
                refreshCheck();
                clearTimeout(draftTimer);
                draftTimer = setTimeout(saveDraft, 500);
            };
            form.addEventListener('input', onChange);
            // Les images sont lues après coup : un second passage met la liste à jour
            form.addEventListener('change', function () { onChange(); setTimeout(refreshCheck, 400); });
            form.addEventListener('click', function (e) { if (e.target.closest('.description-toolbar')) onChange(); });
            form.addEventListener('submit', function () { submitted[section] = editorIsNew ? 'new' : 'edit'; }, true);
        });
        SECTIONS.articles.reset();
        SECTIONS.skills.reset();

        $('articleNotify').addEventListener('change', function () { notifyTouched = true; });
        $('articleDate').addEventListener('input', adviseNewsletter);
        $('projectGithubFill').addEventListener('click', fillFromGithub);
        $('adminSearchBtn').addEventListener('click', openPalette);
        $('adminThemeBtn').addEventListener('click', toggleTheme);
        $('adminSync').addEventListener('click', function () {
            Object.keys(unsaved).forEach(function (key) { notifySupabasePortfolioPersist(key); });
        });

        $('adminPaletteInput').addEventListener('input', renderPalette);
        $('adminPaletteInput').addEventListener('keydown', function (e) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                if (!paletteItems.length) return;
                paletteIndex = (paletteIndex + (e.key === 'ArrowDown' ? 1 : -1) + paletteItems.length) % paletteItems.length;
                markPalette();
            } else if (e.key === 'Enter') {
                e.preventDefault();
                runPalette(paletteIndex);
            }
        });
        $('adminPaletteList').addEventListener('click', function (e) {
            var li = e.target.closest('[data-i]');
            if (li) runPalette(+li.dataset.i);
        });

        $('adminImportText').addEventListener('input', analyseImport);
        $('adminImportResult').addEventListener('input', reviewImport);
        $('adminImportResult').addEventListener('click', function (e) {
            var btn = e.target.closest('[data-import-remove]');
            if (!btn) return;
            btn.closest('.admin-import-row').remove();
            reviewImport();
        });

        // Clic sur le fond : ferme la boîte
        document.querySelectorAll('.admin-dialog').forEach(function (dialog) {
            dialog.addEventListener('mousedown', function (e) {
                if (e.target !== dialog) return;
                var box = dialog.getBoundingClientRect();
                if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) dialog.close();
            });
        });

        document.addEventListener('input', function (e) {
            if (e.target.dataset.adminFilter) applyFilter(e.target.dataset.adminFilter);
            if (e.target.dataset.adminTodo) applyFilter(e.target.dataset.adminTodo);
        });

        document.addEventListener('click', function (e) {
            var btn = e.target.closest('button');
            if (!btn) return;
            var d = btn.dataset;
            if (d.adminNew) newItem(d.adminNew);
            else if (d.adminGo) goTo(d.adminGo);
            else if (d.adminEdit) editItem(d.adminEdit, +d.index);
            else if (d.adminTool) TOOLS[d.adminTool]();
            else if (d.adminBack) window.leaveAdminEditor();
            else if (d.adminRestart) {
                clearDraft(d.adminRestart);
                editorDirty = false;
                SECTIONS[d.adminRestart].reset();
                newItem(d.adminRestart);
            } else if ('adminImport' in d) openImport();
            else if ('importClose' in d) $('adminImport').close();
        });

        document.addEventListener('keydown', function (e) {
            if (!document.body.classList.contains('admin-dashboard--ready') || !(e.ctrlKey || e.metaKey) || e.altKey) return;
            var key = e.key.toLowerCase();
            if (key === 'k') {
                e.preventDefault();
                openPalette();
            } else if (key === 's' && editor) {
                e.preventDefault();
                $(SECTIONS[editor].form).requestSubmit();
            }
        });

        window.addEventListener('beforeunload', function (e) {
            if ((editorDirty && !editorIsNew) || Object.keys(unsaved).length) e.preventDefault();
        });

        fetch('content-translations.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (data) {
            if (!data) return;
            contentTranslations = data;
            translationsReady = true;
            updateLocalProjectsList();
            updateLocalExperiencesList();
            updateLocalImpactList();
        }).catch(function () { /* la vérification des traductions est simplement ignorée */ });
    });
})();
