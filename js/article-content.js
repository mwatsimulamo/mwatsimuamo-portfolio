/**
 * Contenu des articles écrits sur le site : HTML de l'éditeur (nettoyé à l'affichage) ou ancien Markdown.
 * Partagé par le site public et l'admin. Chargé après js/markdown-portfolio.js.
 */
(function () {
    'use strict';

    var ALIGN = /^(left|center|right|justify)$/;
    var ALLOWED = {
        P: ['class', 'style'], H2: ['style'], H3: ['style'], H4: ['style'], BR: [], HR: [],
        STRONG: [], EM: [], U: [], S: [], MARK: [], CODE: ['class'], PRE: [], A: ['href'],
        UL: [], OL: ['start'], LI: [], BLOCKQUOTE: [], ASIDE: ['class'],
        FIGURE: ['class'], IMG: ['src', 'alt', 'width', 'height'], FIGCAPTION: [],
        DIV: ['class', 'data-youtube'],
        TABLE: [], TBODY: [], THEAD: [], TR: [], TH: ['colspan', 'rowspan'], TD: ['colspan', 'rowspan']
    };
    var RENAME = { B: 'STRONG', I: 'EM', H1: 'H2', H5: 'H4', H6: 'H4', DEL: 'S', STRIKE: 'S' };
    var CLASSES = /^(lead|callout|cta|video|fig|fig--(text|wide|small|left|right)|language-[\w-]+)$/;
    var DROP = /^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|TEMPLATE|NOSCRIPT|SVG|MATH|FORM|INPUT|BUTTON|TEXTAREA|SELECT|LINK|META|TITLE)$/i;

    function parse(html) {
        return new DOMParser().parseFromString('<body>' + html + '</body>', 'text/html').body;
    }

    function safeAttr(name, value) {
        value = String(value || '').trim();
        if (name === 'href') return /^(https?:|mailto:|tel:)/i.test(value) ? value : '';
        if (name === 'src') return /^(https:\/\/|http:\/\/localhost|assets\/|\/assets\/|blob:|data:image\/(png|jpe?g|webp|gif);)/i.test(value) ? value : '';
        if (name === 'class') return value.split(/\s+/).filter(function (c) { return CLASSES.test(c); }).join(' ');
        if (name === 'data-youtube') return /^[\w-]{11}$/.test(value) ? value : '';
        if (name === 'alt') return value;
        return /^\d{1,5}$/.test(value) ? value : '';
    }

    function clean(node) {
        Array.from(node.childNodes).forEach(function (child) {
            if (child.nodeType === 3) return;
            if (child.nodeType !== 1 || DROP.test(child.tagName)) { child.remove(); return; }
            clean(child);
            var tag = RENAME[child.tagName] || child.tagName;
            if (!ALLOWED[tag]) { child.replaceWith.apply(child, Array.from(child.childNodes)); return; }
            var fresh = node.ownerDocument.createElement(tag);
            ALLOWED[tag].forEach(function (name) {
                if (name === 'style') {
                    if (ALIGN.test(child.style.textAlign)) fresh.style.textAlign = child.style.textAlign;
                    return;
                }
                if (!child.hasAttribute(name)) return;
                var value = safeAttr(name, child.getAttribute(name));
                if (value || name === 'alt') fresh.setAttribute(name, value);
            });
            if (tag === 'IMG' && !fresh.hasAttribute('src')) { child.remove(); return; }
            fresh.append.apply(fresh, Array.from(child.childNodes));
            child.replaceWith(fresh);
        });
    }

    window.isRichArticle = function (content) {
        return /^\s*<(p|h[1-6]|ul|ol|blockquote|figure|pre|hr|table|div|aside)[\s>/]/i.test(String(content || ''));
    };

    /** Ne garde que les balises et attributs produits par l'éditeur. */
    window.sanitizeArticleHtml = function (html) {
        var body = parse(html);
        clean(body);
        return body.innerHTML;
    };

    /** Signes # et > restés en texte au début d'un paragraphe (certains claviers de téléphone) : titre ou citation. */
    function readSigns(html) {
        if (!/<p[^>]*>(#{1,4}|&gt;)\s/.test(html)) return html;
        var body = parse(html);
        Array.from(body.children).forEach(function (p) {
            var first = p.firstChild;
            var m = p.tagName === 'P' && first && first.nodeType === 3 && first.data.match(/^(#{1,4}|>)\s+/);
            if (!m || p.textContent.length === m[0].length) return;
            first.data = first.data.slice(m[0].length);
            if (m[1] === '>') {
                var quote = p.previousElementSibling && p.previousElementSibling.dataset.signs ? p.previousElementSibling : body.ownerDocument.createElement('blockquote');
                quote.dataset.signs = '1';
                p.replaceWith(quote);
                quote.append(p);
            } else {
                var title = body.ownerDocument.createElement('h' + Math.max(2, m[1].length));
                title.append.apply(title, Array.from(p.childNodes));
                p.replaceWith(title);
            }
        });
        body.querySelectorAll('[data-signs]').forEach(function (q) { q.removeAttribute('data-signs'); });
        return body.innerHTML;
    }

    /** Langue du texte, pour couper les mots au bon endroit quand il est justifié. */
    window.articleLanguage = function (content) {
        var text = ' ' + window.articlePlainText(content).toLowerCase() + ' ';
        var count = function (re) { return (text.match(re) || []).length; };
        return count(/ (the|and|of|is|to|in|for)(?= )/g) > count(/ (le|la|les|des|et|est|un|une|pour)(?= )/g) ? 'en' : 'fr';
    };

    /** Ancien article en Markdown : converti pour l'éditeur. */
    window.articleToEditorHtml = function (content) {
        if (!content) return '';
        if (window.isRichArticle(content)) return readSigns(window.sanitizeArticleHtml(content));
        var body = parse(markdownToHtml(String(content)));
        body.querySelectorAll('.description-list-marker').forEach(function (el) { el.remove(); });
        body.querySelectorAll('.description-align').forEach(function (box) {
            var side = box.className.match(/description-align--(\w+)/)[1];
            box.querySelectorAll(side === 'justify' ? 'p' : 'p,h1,h2,h3,h4').forEach(function (el) { el.style.textAlign = side; });
            box.replaceWith.apply(box, Array.from(box.childNodes));
        });
        body.querySelectorAll('[class*="description-para--"]').forEach(function (el) {
            el.style.textAlign = el.className.match(/description-para--(\w+)/)[1];
        });
        // Une image seule dans son paragraphe devient une figure
        body.querySelectorAll('p > img').forEach(function (img) {
            var p = img.parentNode;
            var figure = body.ownerDocument.createElement('figure');
            figure.className = 'fig fig--text';
            if (p.childNodes.length === 1) { p.replaceWith(figure); } else { p.after(figure); }
            figure.append(img);
        });
        clean(body);
        return body.innerHTML;
    };

    /** Rendu pour le lecteur. */
    window.renderArticleContent = function (content) {
        var body = parse(window.articleToEditorHtml(content));
        var doc = body.ownerDocument;
        body.querySelectorAll('a[href]').forEach(function (a) {
            if (!/^https?:/i.test(a.getAttribute('href'))) return;
            a.target = '_blank';
            a.rel = 'noopener';
        });
        body.querySelectorAll('img').forEach(function (img) { img.loading = 'lazy'; img.decoding = 'async'; });
        body.querySelectorAll('figcaption').forEach(function (el) { if (!el.textContent.trim()) el.remove(); });
        body.querySelectorAll('table').forEach(function (table) {
            var wrap = doc.createElement('div');
            wrap.className = 'table-wrap';
            wrap.tabIndex = 0;
            table.replaceWith(wrap);
            wrap.append(table);
        });
        // La vidéo n'est chargée qu'au clic : rien ne part chez YouTube avant, sauf la vignette
        body.querySelectorAll('[data-youtube]').forEach(function (div) {
            var id = div.dataset.youtube;
            div.innerHTML = '<button type="button" aria-label="Lire la vidéo"><img src="https://i.ytimg.com/vi/' + id + '/hqdefault.jpg" alt="" loading="lazy"></button>';
        });
        return body.innerHTML;
    };

    /** Texte seul : recherche, extraits, nombre de mots. */
    window.articlePlainText = function (content) {
        if (!content) return '';
        var body = parse(window.articleToEditorHtml(content));
        body.querySelectorAll('p,h2,h3,h4,li,td,th,pre,figcaption,blockquote').forEach(function (el) { el.append(' '); });
        return body.textContent.replace(/\s+/g, ' ').trim();
    };

    window.articleWordCount = function (content) {
        return (window.articlePlainText(content).match(/[\p{L}\p{N}’'-]+/gu) || []).length;
    };

    window.articleReadingMinutes = function (content) {
        return Math.max(1, Math.round(window.articleWordCount(content) / 200));
    };

    document.addEventListener('click', function (e) {
        var play = e.target.closest && e.target.closest('.prose .video button');
        if (!play) return;
        var box = play.parentNode;
        box.innerHTML = '<iframe src="https://www.youtube-nocookie.com/embed/' + box.dataset.youtube + '?autoplay=1" title="Vidéo YouTube" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>';
    });
})();
