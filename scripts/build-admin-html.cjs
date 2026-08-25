const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = html.indexOf("<!-- Panneau d'Administration -->");
const end = html.indexOf('<!-- Section CV -->');
const panels = html.slice(start, end);
const modalsStart = html.indexOf('<!-- Modal connexion admin Supabase -->');
const modalsEnd = html.indexOf('<!-- Connexion Supabase');
const modals = html.slice(modalsStart, modalsEnd);

const adminHtml = `<!DOCTYPE html>
<html lang="fr">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="robots" content="noindex, nofollow">
    <meta name="googlebot" content="noindex, nofollow">
    <meta name="theme-color" content="#ffffff">
    <title>Administration — mwatsimulamo</title>
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Outfit:wght@500;600;700&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="style.css">
</head>
<body data-page="admin" data-theme="light">
    <script>
        (function () {
            try {
                var theme = localStorage.getItem('portfolio-theme');
                if (theme === 'dark') {
                    document.documentElement.setAttribute('data-theme', 'dark');
                    document.body.setAttribute('data-theme', 'dark');
                }
            } catch (e) {}
        })();
    </script>

    <div id="adminAuthScreen" class="admin-auth-screen">
        <div class="admin-auth-screen-inner">
            <div class="admin-auth-screen-icon"><i class="fas fa-lock" aria-hidden="true"></i></div>
            <h1 class="admin-auth-screen-title">Administration</h1>
            <p class="admin-auth-screen-text">Connectez-vous pour gérer le contenu du portfolio.</p>
            <button type="button" class="btn btn-primary" id="adminAuthLoginBtn"><i class="fas fa-sign-in-alt"></i> Se connecter</button>
            <a href="/" class="admin-auth-screen-back">← Retour au portfolio</a>
        </div>
    </div>

    <div id="adminDashboard" class="admin-dashboard" hidden>
        <header class="admin-page-header">
            <div class="admin-page-header-start">
                <a href="/" class="admin-page-back"><i class="fas fa-arrow-left"></i> Portfolio</a>
                <h1 class="admin-page-title">Administration</h1>
            </div>
            <button type="button" class="btn btn-secondary" id="adminPageLogoutBtn"><i class="fas fa-sign-out-alt"></i> Déconnexion</button>
        </header>
        <nav class="admin-page-tabs" aria-label="Sections administration">
            <button type="button" class="admin-page-tab admin-page-tab--active" data-admin-tab="articles"><i class="fas fa-newspaper"></i> Articles</button>
            <button type="button" class="admin-page-tab" data-admin-tab="projects"><i class="fas fa-folder-open"></i> Projets</button>
            <button type="button" class="admin-page-tab" data-admin-tab="experiences"><i class="fas fa-briefcase"></i> Expériences</button>
            <button type="button" class="admin-page-tab" data-admin-tab="skills"><i class="fas fa-code"></i> Compétences</button>
        </nav>
        <main class="admin-page-main">
${panels.replace(/class="admin-panel"/g, 'class="admin-panel admin-panel--page"').replace(/style="display: none;"/g, '')}
        </main>
    </div>

${modals}
    <div id="toastContainer" class="toast-container" aria-live="polite"></div>

    <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.1/dist/umd/supabase.min.js"></script>
    <script src="supabase-config.js"></script>
    <script src="supabase-portfolio.js"></script>
    <script src="js/article-slugs.js"></script>
    <script src="js/markdown-portfolio.js"></script>
    <script src="script.js"></script>
    <script src="js/admin-page.js"></script>
</body>
</html>`;

fs.writeFileSync(path.join(__dirname, '..', 'admin.html'), adminHtml);
console.log('admin.html written');
