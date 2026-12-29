const fs = require("fs");
const path = require("path");
const db = require("../db/init");

const viewsDir = path.join(__dirname, "..", "views");
const templates = new Map();

function escapeHtml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

function initialsFromName(name) {
    return String(name || "")
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((part) => Array.from(part)[0])
        .slice(0, 2)
        .join("")
        .toUpperCase();
}

// In production each template is read from disk once.
function loadTemplate(fileName) {
    if (templates.has(fileName)) return templates.get(fileName);
    const html = fs.readFileSync(path.join(viewsDir, fileName), "utf8");
    if (process.env.NODE_ENV === "production") templates.set(fileName, html);
    return html;
}

function errorHtml(error) {
    return error ? `<p class="error">${escapeHtml(error)}</p>` : "";
}

// Values must already be escaped. All placeholders are replaced in one pass by a function,
// so "$`" or "{{csrf}}" typed by a user stays plain text.
function renderView(req, res, fileName, values) {
    const all = { initials: "", adminNav: "", ...values };

    if (req.session && req.session.userId) {
        const user = db.prepare("SELECT Vardas, Ar_Administratorius FROM Vartotojai WHERE id = ?").get(req.session.userId);
        if (user) {
            all.initials = escapeHtml(initialsFromName(user.Vardas));
            if (user.Ar_Administratorius === 1)
                all.adminNav = `<a href="/admin">Admin</a>`;
        }
    }

    res.send(loadTemplate(fileName).replace(/\{\{(\w+)\}\}/g, (placeholder, key) =>
        Object.hasOwn(all, key) ? String(all[key]) : placeholder));
}

module.exports = { escapeHtml, errorHtml, renderView };
