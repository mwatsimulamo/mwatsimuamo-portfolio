const fs = require('fs');
const path = require('path');

let html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panelStart = html.indexOf("<!-- Panneau d'Administration -->");
const panelEnd = html.indexOf('<!-- Section CV -->');
if (panelStart >= 0 && panelEnd > panelStart) {
    html = html.slice(0, panelStart) + html.slice(panelEnd);
}
const modalStart = html.indexOf('<!-- Modal connexion admin Supabase -->');
const modalEnd = html.indexOf('<!-- Footer -->');
if (modalStart >= 0 && modalEnd > modalStart) {
    html = html.slice(0, modalStart) + html.slice(modalEnd);
}
fs.writeFileSync(path.join(__dirname, '..', 'index.html'), html);
console.log('Admin markup removed from index.html');
