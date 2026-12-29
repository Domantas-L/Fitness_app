const db = require("../db/init");

function escapeHtml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
}

function initialsFromName(name) {
    return String(name || "")
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((part) => part[0])
        .join("")
        .slice(0, 2)
        .toUpperCase();
}

function applyLayout(html, req) {
    let initials = "";
    let adminNav = "";

    if (req.session && req.session.userId) {
        const user = db.prepare("SELECT Vardas, Ar_Administratorius FROM Vartotojai WHERE id = ?").get(req.session.userId);
        if (user) {
            initials = initialsFromName(user.Vardas);
            if (user.Ar_Administratorius === 1)
                adminNav = `<a href="/admin">Admin</a>`;
        }
    }

    return html
        .replaceAll("{{initials}}", escapeHtml(initials))
        .replaceAll("{{adminNav}}", adminNav);
}

module.exports = { escapeHtml, initialsFromName, applyLayout };