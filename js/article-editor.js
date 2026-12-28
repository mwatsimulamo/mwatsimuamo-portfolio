/**
 * Éditeur visuel des articles directs (Tiptap). Le champ caché #articleContent reste la source :
 * l'éditeur y écrit son HTML, et se recharge quand script.js ou admin-studio.js le remplit.
 */
(function () {
    'use strict';

    var K = window.TiptapKit;
    var $ = function (id) { return document.getElementById(id); };
    var editor = null;
    var lastHtml = '';
    var preparing = 0;
    var uploads = {};       // adresse locale (blob:) -> { file, state }

    // ============================================
    // BLOCS PROPRES AU SITE
    // ============================================

    var Figure = K.Node.create({
        name: 'figure', group: 'block', content: 'inline*', draggable: true, isolating: true, defining: true,
        addAttributes: function () {
            return { src: { default: '' }, alt: { default: '' }, width: { default: null }, height: { default: null }, size: { default: 'text' } };
        },
        parseHTML: function () {
            var read = function (img, size) {
                return { src: img.getAttribute('src'), alt: img.getAttribute('alt') || '', width: img.getAttribute('width'), height: img.getAttribute('height'), size: size };
            };
            return [{
                tag: 'figure',
                contentElement: function (el) { return el.querySelector('figcaption') || document.createElement('span'); },
                getAttrs: function (el) {
                    var img = el.querySelector('img[src]');
                    if (!img) return false;
                    var size = el.className.match(/fig--(\w+)/);
                    return read(img, size ? size[1] : 'text');
                }
            }, { tag: 'img[src]', getAttrs: function (img) { return read(img, 'text'); } }];
        },
        renderHTML: function (p) {
            var a = p.node.attrs;
            var img = { src: a.src, alt: a.alt };
            if (a.width) img.width = a.width;
            if (a.height) img.height = a.height;
            return ['figure', { class: 'fig fig--' + a.size }, ['img', img], ['figcaption', 0]];
        },
        addKeyboardShortcuts: function () {
            return {
                Enter: function (p) {
                    var from = p.editor.state.selection.$from;
                    if (from.parent.type.name !== 'figure') return false;
                    var after = from.after();
                    return p.editor.chain().insertContentAt(after, { type: 'paragraph' }).setTextSelection(after + 1).run();
                },
                Backspace: function (p) {
                    var sel = p.editor.state.selection;
                    if (!sel.empty || sel.$from.parent.type.name !== 'figure' || sel.$from.parent.content.size) return false;
                    return p.editor.commands.deleteNode('figure');
                }
            };
        }
    });

    var Callout = K.Node.create({
        name: 'callout', group: 'block', content: 'block+', defining: true,
        parseHTML: function () { return [{ tag: 'aside' }]; },
        renderHTML: function () { return ['aside', { class: 'callout' }, 0]; }
    });

    var Video = K.Node.create({
        name: 'video', group: 'block', atom: true, draggable: true,
        addAttributes: function () { return { id: { default: '' } }; },
        parseHTML: function () { return [{ tag: 'div[data-youtube]', getAttrs: function (el) { return { id: el.dataset.youtube }; } }]; },
        renderHTML: function (p) { return ['div', { class: 'video', 'data-youtube': p.node.attrs.id }]; },
        addNodeView: function () {
            return function (p) {
                var dom = document.createElement('div');
                dom.className = 'video';
                var img = document.createElement('img');
                img.src = 'https://i.ytimg.com/vi/' + p.node.attrs.id + '/hqdefault.jpg';
                img.alt = 'Vidéo YouTube';
                dom.append(img);
                return { dom: dom };
            };
        }
    });

    var Cta = K.Node.create({
        name: 'cta', group: 'block', atom: true, draggable: true,
        addAttributes: function () { return { href: { default: '' }, label: { default: '' } }; },
        parseHTML: function () {
            return [{ tag: 'div.cta', getAttrs: function (el) {
                var a = el.querySelector('a[href]');
                return a ? { href: a.getAttribute('href'), label: a.textContent } : false;
            } }];
        },
        renderHTML: function (p) { return ['div', { class: 'cta' }, ['a', { href: p.node.attrs.href }, p.node.attrs.label]]; }
    });

    // StarterKit ne lit que ## et plus : « # » donne aussi un titre de partie
    var Signs = K.Extension.create({
        name: 'signs',
        addInputRules: function () {
            return [K.textblockTypeInputRule({ find: /^#\s$/, type: this.editor.schema.nodes.heading, getAttributes: { level: 2 } })];
        }
    });

    var Lead = K.Extension.create({
        name: 'lead',
        addGlobalAttributes: function () {
            return [{ types: ['paragraph'], attributes: { lead: {
                default: false,
                parseHTML: function (el) { return el.classList.contains('lead'); },
                renderHTML: function (a) { return a.lead ? { class: 'lead' } : {}; }
            } } }];
        }
    });

    // ============================================
    // PETITE BOÎTE DE QUESTION
    // ============================================

    /** fields : [{ name, label, value, type, hint }]. Renvoie les valeurs, null si annulé, ou { remove: true }. */
    function ask(title, fields, options) {
        var opts = options || {};
        var dialog = $('editorAsk');
        dialog.innerHTML = '<form method="dialog"><h2>' + escapeHtml(title) + '</h2>' + fields.map(function (f) {
            return '<div class="form-group"><label for="ask-' + f.name + '">' + escapeHtml(f.label) + '</label><input id="ask-' + f.name + '" name="' + f.name + '" type="text" value="' + escapeAttr(f.value || '') + '"' +
                (f.optional ? '' : ' required') + ' placeholder="' + escapeAttr(f.placeholder || '') + '" autocomplete="off"></div>';
        }).join('') + '<p class="editor-ask-error" role="alert"></p><div class="admin-actions"><button class="btn btn-primary" value="ok">' + (opts.ok || 'Insérer') + '</button>' +
            (opts.canRemove ? '<button type="button" class="btn btn-secondary" data-ask="remove">Retirer</button>' : '') +
            '<button type="button" class="btn btn-secondary" data-ask="cancel">Annuler</button></div></form>';
        return new Promise(function (resolve) {
            var result = null;
            var form = dialog.firstElementChild;
            form.addEventListener('submit', function (e) {
                var values = {};
                fields.forEach(function (f) { values[f.name] = form.elements[f.name].value.trim(); });
                var error = opts.validate && opts.validate(values);
                if (error) {
                    e.preventDefault();
                    form.querySelector('.editor-ask-error').textContent = error;
                    return;
                }
                result = values;
            });
            form.addEventListener('click', function (e) {
                var what = e.target.dataset.ask;
                if (!what) return;
                result = what === 'remove' ? { remove: true } : null;
                dialog.close();
            });
            dialog.addEventListener('close', function () { resolve(result); }, { once: true });
            dialog.showModal();
            form.elements[fields[0].name].select();
        });
    }

    function fixUrl(url) {
        if (/^(https?:\/\/|mailto:|tel:)/i.test(url)) return url;
        if (/^[\w.+-]+@[\w-]+\.[\w.]+$/.test(url)) return 'mailto:' + url;
        return 'https://' + url;
    }

    function badUrl(url) {
        try { var u = new URL(fixUrl(url)); return u.protocol.indexOf('http') === 0 && u.hostname.indexOf('.') < 0 ? 'Cette adresse n’est pas complète.' : ''; } catch (e) { return 'Cette adresse n’est pas valable.'; }
    }

    // ============================================
    // ACTIONS
    // ============================================

    async function editLink() {
        var current = editor.getAttributes('link').href || '';
        var empty = editor.state.selection.empty && !current;
        var fields = [{ name: 'url', label: 'Adresse du lien', value: current, placeholder: 'https://…' }];
        if (empty) fields.push({ name: 'text', label: 'Texte affiché', value: '' });
        var out = await ask(current ? 'Modifier le lien' : 'Ajouter un lien', fields, {
            ok: current ? 'Mettre à jour' : 'Ajouter', canRemove: !!current, validate: function (v) { return badUrl(v.url); }
        });
        if (!out) { editor.commands.focus(); return; }
        var chain = editor.chain().focus().extendMarkRange('link');
        if (out.remove) chain.unsetLink().run();
        else if (empty) chain.insertContent([{ type: 'text', text: out.text, marks: [{ type: 'link', attrs: { href: fixUrl(out.url) } }] }, { type: 'text', text: ' ' }]).run();
        else chain.setLink({ href: fixUrl(out.url) }).run();
    }

    async function addVideo() {
        var idOf = function (url) {
            var m = url.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/);
            return m ? m[1] : '';
        };
        var out = await ask('Ajouter une vidéo YouTube', [{ name: 'url', label: 'Lien de la vidéo', placeholder: 'https://www.youtube.com/watch?v=…' }], {
            validate: function (v) { return idOf(v.url) ? '' : 'Colle un lien de vidéo YouTube.'; }
        });
        if (out) insertBlock({ type: 'video', attrs: { id: idOf(out.url) } });
    }

    async function editCta() {
        var active = editor.isActive('cta');
        var attrs = active ? editor.getAttributes('cta') : {};
        var out = await ask(active ? 'Modifier le bouton' : 'Ajouter un bouton', [
            { name: 'label', label: 'Texte du bouton', value: attrs.label, placeholder: 'Rejoindre la formation' },
            { name: 'href', label: 'Adresse', value: attrs.href, placeholder: 'https://…' }
        ], { ok: active ? 'Mettre à jour' : 'Insérer', canRemove: active, validate: function (v) { return badUrl(v.href); } });
        if (!out) return;
        if (out.remove) editor.chain().focus().deleteSelection().run();
        else if (active) editor.chain().focus().updateAttributes('cta', { label: out.label, href: fixUrl(out.href) }).run();
        else insertBlock({ type: 'cta', attrs: { label: out.label, href: fixUrl(out.href) } });
    }

    async function editAlt() {
        var out = await ask('Décrire l’image', [{ name: 'alt', label: 'Ce qu’on voit, pour les lecteurs aveugles et Google', value: editor.getAttributes('figure').alt, optional: true }], { ok: 'Enregistrer' });
        if (out) editor.chain().focus().updateAttributes('figure', { alt: out.alt }).run();
    }

    function insertBlock(node) {
        var state = editor.state;
        var from = state.selection.$from;
        var chain = editor.chain().focus();
        // Ligne vide : le bloc la remplace ; sinon il se place après le bloc en cours
        if (from.parent.type.name === 'paragraph' && !from.parent.content.size && from.depth > 0) {
            chain.insertContentAt({ from: from.before(), to: from.after() }, [node, { type: 'paragraph' }]).run();
        } else {
            chain.insertContentAt(from.depth > 0 ? from.after(1) : state.selection.to, [node, { type: 'paragraph' }]).run();
        }
    }

    function clearFormat() {
        editor.chain().focus().unsetAllMarks().clearNodes().unsetTextAlign().updateAttributes('paragraph', { lead: false }).run();
    }

    // --- images -------------------------------------------------

    /** Réduit une photo avant l'envoi : page légère même sur une petite connexion. */
    window.shrinkImageFile = async function (file, max) {
        if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return { file: file };
        var bitmap;
        try { bitmap = await createImageBitmap(file); } catch (e) { return { file: file }; }
        var ratio = Math.min(1, (max || 1800) / Math.max(bitmap.width, bitmap.height));
        var canvas = document.createElement('canvas');
        canvas.width = Math.round(bitmap.width * ratio);
        canvas.height = Math.round(bitmap.height * ratio);
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        var blob = await new Promise(function (done) { canvas.toBlob(done, 'image/webp', 0.84); });
        var out = { file: file, width: canvas.width, height: canvas.height };
        if (blob && blob.type === 'image/webp' && (blob.size < file.size || ratio < 1)) {
            out.file = new File([blob], file.name.replace(/\.\w+$/, '') + '.webp', { type: 'image/webp' });
        }
        return out;
    };

    function eachFigure(src, run) {
        editor.state.doc.descendants(function (node, pos) {
            if (node.type.name === 'figure' && node.attrs.src === src) run(node, pos);
        });
    }

    function setFigure(src, attrs) {
        var tr = editor.state.tr;
        eachFigure(src, function (node, pos) { tr.setNodeMarkup(pos, null, Object.assign({}, node.attrs, attrs)); });
        if (tr.docChanged) editor.view.dispatch(tr);
    }

    async function sendImage(local) {
        var item = uploads[local];
        item.state = 'sending';
        showCounts();
        var out;
        try {
            out = await window.uploadPortfolioInlineImage(item.file, { pathPrefix: 'articles/inline' });
        } catch (e) {
            out = { ok: false, reason: e && e.message };
        }
        if (out && out.ok && out.url) {
            delete uploads[local];
            setFigure(local, { src: out.url });
        } else {
            item.state = 'failed';
            showToast('Image non envoyée' + (out && out.reason ? ' : ' + out.reason : '') + '.', 'info', 12000, { label: 'Réessayer', onClick: function () { sendImage(local); } });
        }
        showCounts();
    }

    async function addImages(files, pos) {
        var images = Array.from(files).filter(function (f) { return /^image\//.test(f.type); });
        for (var i = 0; i < images.length; i++) {
            preparing++;
            var small = await window.shrinkImageFile(images[i]).finally(function () { preparing--; });
            var local = URL.createObjectURL(small.file);
            uploads[local] = { file: small.file, state: 'sending' };
            var node = { type: 'figure', attrs: { src: local, alt: '', width: small.width || null, height: small.height || null, size: 'text' } };
            if (pos != null) { editor.commands.insertContentAt(pos, node); pos = null; } else insertBlock(node);
            sendImage(local);
        }
    }

    function pickImages() {
        var input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.multiple = true;
        input.addEventListener('change', function () { addImages(input.files); });
        input.click();
    }

    /** Images collées depuis Word ou Google Docs en données brutes : envoyées comme les autres. */
    function adoptPastedImages() {
        var found = [];
        editor.state.doc.descendants(function (node) {
            if (node.type.name === 'figure' && /^data:image\//.test(node.attrs.src)) found.push(node.attrs.src);
        });
        found.forEach(async function (src) {
            var blob = await (await fetch(src)).blob();
            var small = await window.shrinkImageFile(new File([blob], 'image', { type: blob.type }));
            var local = URL.createObjectURL(small.file);
            uploads[local] = { file: small.file, state: 'sending' };
            setFigure(src, { src: local, width: small.width || null, height: small.height || null });
            sendImage(local);
        });
    }

    /** Message si l'article ne peut pas encore partir. */
    window.articleEditorBlocker = function () {
        if (!editor) return '';
        var waiting = preparing ? 'Une image est en préparation, patiente un instant.' : '';
        editor.state.doc.descendants(function (node) {
            var item = node.type.name === 'figure' && uploads[node.attrs.src];
            if (item) waiting = item.state === 'failed' ? 'Une image n’a pas pu être envoyée. Réessaie ou supprime-la.' : 'Une image est encore en cours d’envoi, patiente un instant.';
        });
        return waiting;
    };

    // ============================================
    // COLLER
    // ============================================

    function looksLikeMarkdown(text) {
        return /^\[(justify|center|left|right)\]|^#{1,4}\s\S|^\s*[-*]\s\S|^\d+\.\s\S|^>\s|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(https?:|^```/m.test(text);
    }

    function cleanPasted(html) {
        var body = new DOMParser().parseFromString(html, 'text/html').body;
        // Google Docs enveloppe tout dans un <b> qui n'est pas du gras
        body.querySelectorAll('b[style*="font-weight:normal"], b[style*="font-weight: normal"]').forEach(function (b) { b.replaceWith.apply(b, Array.from(b.childNodes)); });
        body.querySelectorAll('span').forEach(function (span) {
            var st = span.style;
            if (/^(bold|[6-9]00)$/.test(st.fontWeight) && !span.closest('h1,h2,h3,h4')) { var b = document.createElement('strong'); b.append.apply(b, Array.from(span.childNodes)); span.append(b); }
            if (st.fontStyle === 'italic') { var i = document.createElement('em'); i.append.apply(i, Array.from(span.childNodes)); span.append(i); }
        });
        body.querySelectorAll('img').forEach(function (img) { if (!/^(https:|data:image\/)/.test(img.getAttribute('src') || '')) img.remove(); });
        body.querySelectorAll('h1').forEach(function (h) { var h2 = document.createElement('h2'); h2.append.apply(h2, Array.from(h.childNodes)); h.replaceWith(h2); });
        body.querySelectorAll('h5,h6').forEach(function (h) { var h4 = document.createElement('h4'); h4.append.apply(h4, Array.from(h.childNodes)); h.replaceWith(h4); });
        return body.innerHTML;
    }

    // ============================================
    // BARRE D'OUTILS
    // ============================================

    var run = function (name, arg) { return function () { editor.chain().focus()[name](arg).run(); }; };
    var style = function (level) {
        return function () {
            var chain = editor.chain().focus();
            if (typeof level === 'number') chain.setHeading({ level: level }).run();
            else chain.setParagraph().updateAttributes('paragraph', { lead: level === 'lead' }).run();
        };
    };
    var align = function (side) { return { icon: 'fa-align-' + side, run: run('setTextAlign', side), on: function () { return editor.isActive({ textAlign: side }); } }; };
    var is = function (name, attrs) { return function () { return editor.isActive(name, attrs); }; };

    // nom : { icône, libellé, action, actif ?, mots-clés du menu « / » }
    var TOOLS = {
        undo: { icon: 'fa-rotate-left', label: 'Annuler (Ctrl Z)', run: run('undo'), off: function () { return !editor.can().undo(); } },
        redo: { icon: 'fa-rotate-right', label: 'Rétablir (Ctrl Y)', run: run('redo'), off: function () { return !editor.can().redo(); } },
        bold: { icon: 'fa-bold', label: 'Gras (Ctrl B)', run: run('toggleBold'), on: is('bold') },
        italic: { icon: 'fa-italic', label: 'Italique (Ctrl I)', run: run('toggleItalic'), on: is('italic') },
        underline: { icon: 'fa-underline', label: 'Souligné (Ctrl U)', run: run('toggleUnderline'), on: is('underline') },
        strike: { icon: 'fa-strikethrough', label: 'Barré', run: run('toggleStrike'), on: is('strike') },
        mark: { icon: 'fa-highlighter', label: 'Surligner', run: run('toggleHighlight'), on: is('highlight') },
        link: { icon: 'fa-link', label: 'Lien (Ctrl Maj L)', run: editLink, on: is('link') },
        clear: { icon: 'fa-eraser', label: 'Enlever la mise en forme', run: clearFormat },
        left: Object.assign(align('left'), { label: 'Aligner à gauche' }),
        center: Object.assign(align('center'), { label: 'Centrer' }),
        right: Object.assign(align('right'), { label: 'Aligner à droite' }),
        justify: Object.assign(align('justify'), { label: 'Justifier', on: function () {
            // Sans réglage, un paragraphe est justifié
            return editor.isActive({ textAlign: 'justify' }) || (editor.isActive('paragraph') && !editor.getAttributes('paragraph').textAlign);
        } }),
        h2: { icon: 'fa-heading', label: 'Titre de partie', run: style(2), on: is('heading', { level: 2 }), slash: 'titre partie h2' },
        h3: { icon: 'fa-heading', label: 'Sous-titre', run: style(3), on: is('heading', { level: 3 }), slash: 'sous-titre h3' },
        lead: { icon: 'fa-paragraph', label: 'Introduction', run: style('lead'), slash: 'introduction accroche chapeau' },
        bullets: { icon: 'fa-list-ul', label: 'Liste à puces', run: run('toggleBulletList'), on: is('bulletList'), slash: 'liste puces' },
        numbers: { icon: 'fa-list-ol', label: 'Liste numérotée', run: run('toggleOrderedList'), on: is('orderedList'), slash: 'liste numerotee etapes' },
        quote: { icon: 'fa-quote-left', label: 'Citation', run: run('toggleBlockquote'), on: is('blockquote'), slash: 'citation' },
        callout: { icon: 'fa-lightbulb', label: 'Encadré', run: run('toggleWrap', 'callout'), on: is('callout'), slash: 'encadre astuce note a retenir' },
        image: { icon: 'fa-image', label: 'Image', run: pickImages, slash: 'image photo' },
        video: { icon: 'fa-circle-play', label: 'Vidéo YouTube', run: addVideo, slash: 'video youtube' },
        cta: { icon: 'fa-hand-pointer', label: 'Bouton', run: editCta, on: is('cta'), slash: 'bouton lien appel action' },
        table: { icon: 'fa-table', label: 'Tableau', run: run('insertTable', { rows: 3, cols: 3, withHeaderRow: true }), on: is('table'), slash: 'tableau' },
        hr: { icon: 'fa-minus', label: 'Séparateur', run: run('setHorizontalRule'), slash: 'separateur ligne trait' },
        code: { icon: 'fa-code', label: 'Bloc de code', run: run('toggleCodeBlock'), on: is('codeBlock'), slash: 'code' }
    };
    var BAR = [['undo', 'redo'], ['bold', 'italic', 'underline', 'strike', 'mark', 'link', 'clear'], ['left', 'center', 'right', 'justify'],
        ['bullets', 'numbers', 'quote', 'callout'], ['image', 'video', 'cta', 'table', 'code', 'hr']];
    var BUBBLE = ['bold', 'italic', 'underline', 'mark', 'link', 'h2', 'h3', 'quote'];

    var SIZES = [['small', 'Petite'], ['text', 'Normale'], ['wide', 'Large'], ['left', 'À gauche du texte'], ['right', 'À droite du texte']];
    var CONTEXT = {
        figure: function () {
            var size = editor.getAttributes('figure').size;
            return '<span>Image</span>' + SIZES.map(function (s) { return '<button type="button" data-size="' + s[0] + '" aria-pressed="' + (size === s[0]) + '">' + s[1] + '</button>'; }).join('') +
                '<button type="button" data-ctx="alt">Décrire</button><button type="button" data-ctx="removeFigure">Supprimer</button>';
        },
        table: function () {
            return '<span>Tableau</span>' + [['addRowAfter', '+ Ligne'], ['addColumnAfter', '+ Colonne'], ['deleteRow', 'Supprimer la ligne'], ['deleteColumn', 'Supprimer la colonne'], ['deleteTable', 'Supprimer le tableau']]
                .map(function (b) { return '<button type="button" data-cmd="' + b[0] + '">' + b[1] + '</button>'; }).join('');
        },
        cta: function () { return '<span>Bouton</span><button type="button" data-ctx="cta">Modifier</button>'; }
    };

    function toolButton(name) {
        var t = TOOLS[name];
        return '<button type="button" data-tool="' + name + '" title="' + escapeAttr(t.label) + '" aria-label="' + escapeAttr(t.label) + '">' +
            (name === 'h2' || name === 'h3' ? '<b>' + name.toUpperCase() + '</b>' : '<i class="fas ' + t.icon + '" aria-hidden="true"></i>') + '</button>';
    }

    function refreshBar() {
        document.querySelectorAll('#editorBar [data-tool], #editorBubble [data-tool]').forEach(function (btn) {
            var t = TOOLS[btn.dataset.tool];
            if (t.on) btn.setAttribute('aria-pressed', !!t.on());
            if (t.off) btn.disabled = t.off();
        });
        var level = editor.getAttributes('heading').level;
        $('editorStyle').value = editor.isActive('heading') ? 'h' + level : editor.getAttributes('paragraph').lead ? 'lead' : 'p';
        var key = Object.keys(CONTEXT).find(function (name) { return editor.isActive(name); });
        var box = $('editorContext');
        var html = key ? CONTEXT[key]() : '';
        if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
        box.hidden = !key;
        placeBubble();
    }

    function placeBubble() {
        var bubble = $('editorBubble');
        var sel = editor.state.selection;
        var show = !sel.empty && !sel.node && editor.isFocused && !editor.isActive('codeBlock') && !matchMedia('(pointer: coarse)').matches;
        bubble.hidden = !show;
        if (!show) return;
        var a = editor.view.coordsAtPos(sel.from);
        var b = editor.view.coordsAtPos(sel.to);
        var middle = a.top === b.top ? (a.left + b.left) / 2 : a.left + 80;
        var width = bubble.offsetWidth;
        bubble.style.left = Math.max(8, Math.min(innerWidth - width - 8, middle - width / 2)) + 'px';
        bubble.style.top = (a.top - bubble.offsetHeight - 8 > $('editorBar').getBoundingClientRect().bottom ? a.top - bubble.offsetHeight - 8 : b.bottom + 8) + 'px';
    }

    // --- menu « / » ---------------------------------------------

    var slash = { open: false, items: [], index: 0, from: 0 };

    function readSlash() {
        var from = editor.state.selection.$from;
        var text = from.parent.type.name === 'paragraph' && editor.state.selection.empty ? from.parent.textBetween(0, from.parentOffset) : '';
        var m = text.match(/^\/([\p{L}\d -]{0,20})$/u);
        var norm = function (s) { return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); };
        slash.items = m ? Object.keys(TOOLS).filter(function (name) {
            var t = TOOLS[name];
            return t.slash && norm(t.slash + ' ' + t.label).includes(norm(m[1]));
        }) : [];
        slash.open = slash.items.length > 0;
        slash.index = 0;
        slash.from = from.start();
        renderSlash();
    }

    function renderSlash() {
        var menu = $('editorSlash');
        menu.hidden = !slash.open;
        if (!slash.open) return;
        menu.innerHTML = slash.items.map(function (name, i) {
            return '<button type="button" role="option" aria-selected="' + (i === slash.index) + '" data-slash="' + name + '"><i class="fas ' + TOOLS[name].icon + '" aria-hidden="true"></i>' + TOOLS[name].label + '</button>';
        }).join('');
        var at = editor.view.coordsAtPos(editor.state.selection.from);
        menu.style.left = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, at.left)) + 'px';
        menu.style.top = (at.bottom + menu.offsetHeight + 12 > innerHeight ? Math.max(8, at.top - menu.offsetHeight - 6) : at.bottom + 6) + 'px';
        var selected = menu.querySelector('[aria-selected="true"]');
        if (selected) selected.scrollIntoView({ block: 'nearest' });
    }

    function runSlash(name) {
        slash.open = false;
        renderSlash();
        editor.chain().focus().deleteRange({ from: slash.from, to: editor.state.selection.from }).run();
        TOOLS[name].run();
    }

    function slashKeys(e) {
        if (!slash.open) return false;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            slash.index = (slash.index + (e.key === 'ArrowDown' ? 1 : -1) + slash.items.length) % slash.items.length;
            renderSlash();
            return true;
        }
        if (e.key === 'Enter' || e.key === 'Tab') { runSlash(slash.items[slash.index]); return true; }
        if (e.key === 'Escape') { slash.open = false; renderSlash(); return true; }
        return false;
    }

    // ============================================
    // MODÈLES
    // ============================================

    var MODELS = {
        tuto: ['Tutoriel', '<p class="lead">Ce que le lecteur saura faire à la fin, en une phrase.</p><h2>Ce qu’il te faut</h2><ul><li><p>Premier prérequis</p></li><li><p>Deuxième prérequis</p></li></ul><h2>Étape 1 : …</h2><p>Une action par étape, avec une capture d’écran.</p><h2>Étape 2 : …</h2><p></p><aside class="callout"><p><strong>Astuce.</strong> L’erreur la plus courante et comment l’éviter.</p></aside><h2>Et maintenant ?</h2><p>La prochaine chose à essayer.</p>'],
        analyse: ['Analyse', '<p class="lead">Ta conclusion d’abord : ce que le lecteur doit retenir.</p><h2>Le contexte</h2><p>Que se passe-t-il, et pourquoi maintenant ?</p><h2>Ce que montrent les faits</h2><p>Chiffres et sources, avec les liens.</p><h2>Ce que cela change</h2><p>Pour qui, et comment.</p><h2>Les limites</h2><p>Ce qu’on ne sait pas encore.</p><aside class="callout"><p><strong>À retenir.</strong> Trois lignes maximum.</p></aside>'],
        evenement: ['Compte rendu d’événement', '<p class="lead">Quoi, où, quand, et le moment le plus fort.</p><h2>Pourquoi cette rencontre</h2><p></p><h2>Ce qu’on a fait</h2><p>Raconte, puis ajoute une photo.</p><h2>Ce que les participants en disent</h2><blockquote><p>Une phrase entendue sur place, avec le nom de la personne.</p></blockquote><h2>La suite</h2><p>Prochaine date et comment participer.</p>'],
        opportunites: ['Liste d’opportunités', '<p class="lead">Les opportunités de la semaine, classées par date limite.</p><h2>Nom de l’opportunité</h2><p><strong>Pour qui :</strong> …</p><p><strong>Date limite :</strong> …</p><p>Pourquoi cela vaut le coup.</p><hr><h2>Nom de l’opportunité</h2><p><strong>Pour qui :</strong> …</p><p><strong>Date limite :</strong> …</p>']
    };

    // ============================================
    // LIAISON AVEC LE FORMULAIRE
    // ============================================

    // editor.isEmpty dit « vide » pour un article fait seulement d'images
    function isBlank() {
        var doc = editor.state.doc;
        return doc.childCount === 1 && doc.firstChild.type.name === 'paragraph' && !doc.firstChild.content.size;
    }

    function htmlOf() {
        if (isBlank()) return '';
        var html = editor.getHTML();
        if (html.indexOf('blob:') < 0 && html.indexOf('src="data:') < 0) return html;
        // Images pas encore envoyées : elles ne quittent pas l'éditeur
        var body = new DOMParser().parseFromString(html, 'text/html').body;
        body.querySelectorAll('img[src^="blob:"], img[src^="data:"]').forEach(function (img) { img.closest('figure').remove(); });
        return body.innerHTML;
    }

    function push() {
        lastHtml = htmlOf();
        var field = $('articleContent');
        field.value = lastHtml;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        showCounts();
    }

    function showCounts() {
        var n = window.articleWordCount(lastHtml);
        var sending = Object.keys(uploads).some(function (k) { return uploads[k].state === 'sending'; });
        $('editorCount').textContent = (n ? n + (n > 1 ? ' mots' : ' mot') + ' · ' + window.articleReadingMinutes(lastHtml) + ' min de lecture' : '') + (sending ? ' · Image en cours d’envoi…' : '');
        $('editorModels').hidden = !isBlank();
    }

    /** Appelé à chaque rafraîchissement du formulaire : recharge l'éditeur si le champ a changé ailleurs. */
    window.syncArticleEditor = function () {
        if (!editor) return;
        var value = $('articleContent').value;
        if (value === lastHtml) return;
        lastHtml = value;
        uploads = {};
        editor.commands.setContent(window.articleToEditorHtml(value), { emitUpdate: false });
        // Un article repris ne doit pas pouvoir « annuler » vers le précédent
        editor.view.updateState(editor.state.constructor.create({ doc: editor.state.doc, plugins: editor.state.plugins }));
        showCounts();
        refreshBar();
    };

    function setFocusMode(on) {
        document.body.classList.toggle('admin-writing', on);
        var btn = $('editorFocus');
        btn.setAttribute('aria-pressed', on);
        btn.lastElementChild.textContent = on ? 'Quitter le plein écran' : 'Plein écran';
    }

    function openPreview() {
        var draft = getAdminArticleDraft();
        window.renderArticlePage($('previewPage'), draft);
        $('articlePreview').showModal();
        $('previewPage').scrollTop = 0;
    }

    document.addEventListener('DOMContentLoaded', function () {
        $('editorBar').insertAdjacentHTML('beforeend', BAR.map(function (group) {
            return '<div role="group">' + group.map(toolButton).join('') + '</div>';
        }).join(''));
        $('editorBubble').innerHTML = BUBBLE.map(toolButton).join('');
        $('editorModels').insertAdjacentHTML('beforeend', Object.keys(MODELS).map(function (key) {
            return '<button type="button" data-model="' + key + '">' + MODELS[key][0] + '</button>';
        }).join(''));

        editor = new K.Editor({
            element: $('articleEditor'),
            extensions: [
                K.StarterKit.configure({ heading: { levels: [2, 3, 4] }, link: { openOnClick: false, defaultProtocol: 'https', HTMLAttributes: { target: null, rel: null } } }),
                K.TextAlign.configure({ types: ['heading', 'paragraph'], alignments: ['left', 'center', 'right', 'justify'] }),
                K.TableKit.configure({ table: { resizable: false } }),
                K.Highlight, Figure, Callout, Video, Cta, Signs, Lead,
                K.Placeholder.configure({ placeholder: function (p) { return p.node.type.name === 'heading' ? 'Titre' : 'Écris ici, ou tape / pour ajouter une image, une citation, un tableau…'; } })
            ],
            editorProps: {
                attributes: { class: 'prose', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Texte de l’article', spellcheck: 'true', lang: 'fr' },
                transformPastedHTML: cleanPasted,
                handleKeyDown: function (_view, e) { return slashKeys(e); },
                handlePaste: function (_view, e) {
                    var data = e.clipboardData;
                    var files = Array.from(data.files).filter(function (f) { return /^image\//.test(f.type); });
                    var html = data.getData('text/html');
                    if (files.length && !/<(p|h\d|li|table)/i.test(html)) { addImages(files); return true; }
                    var text = data.getData('text/plain');
                    // Texte à signes copié d'une page ou d'un chat : ses # et > comptent plus que son habillage
                    if (!/<(h[1-6]|ul|ol|blockquote|table)[\s>]/i.test(html) && !editor.isActive('codeBlock') && looksLikeMarkdown(text)) {
                        editor.commands.insertContent(window.articleToEditorHtml(text));
                        return true;
                    }
                    return false;
                },
                handleDrop: function (view, e, _slice, moved) {
                    if (moved || !e.dataTransfer || !e.dataTransfer.files.length) return false;
                    e.preventDefault();
                    var at = view.posAtCoords({ left: e.clientX, top: e.clientY });
                    addImages(e.dataTransfer.files, at ? at.pos : null);
                    return true;
                }
            },
            onUpdate: function () { push(); readSlash(); adoptPastedImages(); },
            onTransaction: function () { if (editor) refreshBar(); },
            onBlur: function () { setTimeout(function () { if (!editor.isFocused) { $('editorBubble').hidden = true; slash.open = false; renderSlash(); } }, 150); }
        });
        window.syncArticleEditor();
        showCounts();
        refreshBar();

        // mousedown : la sélection dans le texte ne doit pas être perdue
        ['editorBar', 'editorBubble', 'editorSlash', 'editorContext'].forEach(function (id) {
            $(id).addEventListener('mousedown', function (e) { if (e.target.closest('button')) e.preventDefault(); });
        });
        document.addEventListener('click', function (e) {
            var btn = e.target.closest('button');
            if (!btn) return;
            var d = btn.dataset;
            if (d.tool) TOOLS[d.tool].run();
            else if (d.slash) runSlash(d.slash);
            else if (d.size) editor.chain().focus().updateAttributes('figure', { size: d.size }).run();
            else if (d.cmd) editor.chain().focus()[d.cmd]().run();
            else if (d.ctx === 'alt') editAlt();
            else if (d.ctx === 'cta') editCta();
            else if (d.ctx === 'removeFigure') editor.chain().focus().deleteNode('figure').run();
            else if (d.model) { editor.chain().focus('start').setContent(MODELS[d.model][1], { emitUpdate: true }).run(); }
            else if (d.previewWidth) {
                $('previewPage').dataset.width = d.previewWidth;
                document.querySelectorAll('[data-preview-width]').forEach(function (b) { b.setAttribute('aria-pressed', b === btn); });
            }
        });
        $('editorStyle').addEventListener('change', function () {
            var v = this.value;
            style(v[0] === 'h' ? +v[1] : v)();
        });
        $('editorFocus').addEventListener('click', function () { setFocusMode(!document.body.classList.contains('admin-writing')); });
        $('editorPreviewBtn').addEventListener('click', openPreview);
        $('previewClose').addEventListener('click', function () { $('articlePreview').close(); });
        window.addEventListener('admin-tab', function () { setFocusMode(false); });
        window.addEventListener('scroll', function () { if (!$('editorBubble').hidden) placeBubble(); }, { passive: true });

        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && document.body.classList.contains('admin-writing') && !document.querySelector('dialog[open]')) setFocusMode(false);
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'l' && editor.isFocused) { e.preventDefault(); editLink(); }
        });
        // Entrée dans le titre ou le résumé : passer à la suite, pas envoyer le formulaire
        $('articleTitle').addEventListener('input', function () {
            if (/\n/.test(this.value)) this.value = this.value.replace(/\s*\n\s*/g, ' ');
        });
        $('articleTitle').addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); $('articleExternalDescription').focus(); }
        });
    });
})();
