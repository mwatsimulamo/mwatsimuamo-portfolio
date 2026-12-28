/**
 * Mise en page d'un article écrit sur le site : en-tête, couverture, texte, partage, suite de lecture.
 * Utilisé par la page publique et par l'aperçu de l'admin. Chargé avant script.js, appelé après.
 */
(function () {
    'use strict';

    var TEXT = {
        fr: { read: 'min de lecture', copy: 'Copier le lien', copied: 'Lien copié', on: 'Partager sur', next: 'À lire aussi', close: 'Fermer l’image', zoom: 'Agrandir l’image', empty: 'Le contenu de cet article n’est pas encore disponible.' },
        en: { read: 'min read', copy: 'Copy link', copied: 'Link copied', on: 'Share on', next: 'Read next', close: 'Close image', zoom: 'Enlarge image', empty: 'This article is not available yet.' }
    };
    var PHOTO = 'assets/images/olivier-mwatsimulamo.jpg';

    function shareLinks(article, t) {
        var url = encodeURIComponent(new URL(getArticleShareUrl(article), location.href).href);
        var title = encodeURIComponent(article.title || '');
        return '<div class="article-share">' + [
            ['fab fa-x-twitter', 'X', 'https://twitter.com/intent/tweet?text=' + title + '&url=' + url, 'X'],
            ['fab fa-linkedin-in', 'LinkedIn', 'https://www.linkedin.com/sharing/share-offsite/?url=' + url],
            ['fab fa-whatsapp', 'WhatsApp', 'https://wa.me/?text=' + title + '%20' + url],
            ['fab fa-facebook-f', 'Facebook', 'https://www.facebook.com/sharer/sharer.php?u=' + url]
        ].map(function (s) {
            // La police d'icônes du site (6.4.0) n'a pas encore le logo X
            var icon = s[3] ? '<b aria-hidden="true">𝕏</b>' : '<i class="' + s[0] + '" aria-hidden="true"></i>';
            return '<a href="' + s[2] + '" target="_blank" rel="noopener" aria-label="' + t.on + ' ' + s[1] + '" title="' + t.on + ' ' + s[1] + '">' + icon + '</a>';
        }).join('') + '<button type="button" data-copy-link><i class="fas fa-link" aria-hidden="true"></i><span>' + t.copy + '</span></button></div>';
    }

    function readNext(article) {
        var key = getArticleCanonicalSlug(article);
        var list = currentArticlesData.filter(function (a) { return getArticleCanonicalSlug(a) !== key; });
        var score = function (a) { return (getArticleInternalBody(a) ? 2 : 0) + (article.category && a.category === article.category ? 3 : 0); };
        return list.map(function (a, i) { return { a: a, i: i, s: score(a) }; })
            .sort(function (x, y) { return y.s - x.s || x.i - y.i; }).slice(0, 3).map(function (x) { return x.a; });
    }

    /** Remplit `root` avec l'article. */
    window.renderArticlePage = function (root, article) {
        var t = TEXT[currentLang === 'en' ? 'en' : 'fr'];
        var content = getArticleInternalBody(article);
        var minutes = window.articleReadingMinutes(content);
        var date = article.date ? formatDate(article.date) : '';
        var mine = !article.author || /mwatsimulamo/i.test(article.author);
        root.innerHTML =
            '<header class="article-head">' +
            (article.category ? '<p class="article-tag">' + escapeHtml(article.category) + '</p>' : '') +
            '<h1 id="articleReaderTitle">' + escapeHtml(article.title || '') + '</h1>' +
            (content && article.description ? '<p class="article-lead">' + escapeHtml(article.description) + '</p>' : '') +
            '<div class="article-by">' + (mine ? '<img src="' + PHOTO + '" alt="" width="48" height="48">' : '') +
            '<p><b>' + escapeHtml(article.author || 'Olivier Mwatsimulamo') + '</b><span>' + [date, content ? minutes + ' ' + t.read : ''].filter(Boolean).join(' · ') + '</span></p>' +
            '</div></header>' +
            (article.image ? '<img class="article-cover" src="' + escapeAttr(article.image) + '" alt="" decoding="async" fetchpriority="high">' : '') +
            '<div class="prose" lang="' + window.articleLanguage(content) + '">' +
            (window.renderArticleContent(content || article.description) || '<p>' + t.empty + '</p>') + '</div>';
        root.querySelectorAll('.prose .fig img').forEach(function (img) {
            img.tabIndex = 0;
            img.setAttribute('role', 'button');
            img.setAttribute('aria-label', (img.alt ? img.alt + '. ' : '') + t.zoom);
        });
    };

    window.renderArticleShare = function (root, article) {
        var t = TEXT[currentLang === 'en' ? 'en' : 'fr'];
        root.innerHTML = shareLinks(article, t);
        root.querySelector('[data-copy-link]').addEventListener('click', async function () {
            var label = this.lastElementChild;
            try {
                await navigator.clipboard.writeText(new URL(getArticleShareUrl(article), location.href).href);
                label.textContent = t.copied;
                setTimeout(function () { label.textContent = t.copy; }, 2500);
            } catch (e) { showToast('Copie impossible.', 'info'); }
        });
    };

    window.renderReadNext = function (root, article) {
        var list = readNext(article);
        root.hidden = !list.length;
        if (!list.length) return;
        root.innerHTML = '<h2>' + TEXT[currentLang === 'en' ? 'en' : 'fr'].next + '</h2><div class="article-next-grid"></div>';
        list.forEach(function (a) { root.lastElementChild.append(createArticleItem(a)); });
    };

    function zoom(img) {
        var t = TEXT[currentLang === 'en' ? 'en' : 'fr'];
        var dialog = document.createElement('dialog');
        dialog.className = 'article-zoom';
        dialog.innerHTML = '<button type="button" aria-label="' + t.close + '"><i class="fas fa-xmark" aria-hidden="true"></i></button>';
        var big = document.createElement('img');
        big.src = img.src;
        big.alt = img.alt;
        dialog.append(big);
        document.body.append(dialog);
        dialog.addEventListener('click', function () { dialog.close(); });
        dialog.addEventListener('close', function () { dialog.remove(); img.focus({ preventScroll: true }); });
        dialog.showModal();
    }
    document.addEventListener('click', function (e) {
        if (e.target.matches && e.target.matches('.prose .fig img[role="button"]')) zoom(e.target);
    });
    document.addEventListener('keydown', function (e) {
        if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.prose .fig img[role="button"]')) { e.preventDefault(); zoom(e.target); }
    });

    // Barre de progression de lecture
    window.addEventListener('scroll', function () {
        var bar = document.getElementById('articleProgress');
        if (!bar || !document.body.classList.contains('article-page-open')) return;
        var prose = document.querySelector('#articleView .prose');
        if (!prose) return;
        var box = prose.getBoundingClientRect();
        var total = box.height - innerHeight * 0.6;
        bar.style.transform = 'scaleX(' + Math.max(0, Math.min(1, total > 0 ? -box.top / total : 1)) + ')';
    }, { passive: true });
})();
