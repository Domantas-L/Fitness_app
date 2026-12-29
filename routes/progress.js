const express = require("express");
const fs = require("fs");
const path = require("path");
const db = require("../db/init");
const { syncLevel } = require("../db/points");
const { escapeHtml, applyLayout } = require("./layout");

const router = express.Router();

function requireLogin(req, res, next) {
    if (!req.session.userId) return res.redirect("/login");
    next();
}

router.get("/progress", requireLogin, (req, res) => {
    const user = db.prepare(`SELECT Vardas, Lygis, Taskai_is_viso FROM Vartotojai WHERE id = ?`).get(req.session.userId);
    if (!user)
        return res.redirect("/login");
    user.Lygis = syncLevel(req.session.userId);

    const rows = db.prepare(`
        SELECT t.Taskai, t.Priezastis, t.Sukurta,
          CASE
            WHEN t.Susijes_tipas = 'challenge' THEN i.Pavadinimas
            WHEN t.Susijes_tipas = 'confirmation' THEN ci.Pavadinimas
            ELSE ''
          END AS detail
        FROM Tasku_irasai t
        LEFT JOIN Issukiai i
          ON t.Susijes_tipas = 'challenge' AND i.id = t.Susijes_ID
        LEFT JOIN Progreso_irasai p
          ON t.Susijes_tipas = 'confirmation' AND p.id = t.Susijes_ID
        LEFT JOIN Issukiai ci
          ON ci.id = p.Issukio_ID
        WHERE t.Vartotojo_ID = ?
        ORDER BY t.Sukurta DESC
    `).all(req.session.userId);

    const logHtml = rows.length ? rows.map((row) => {
        const date = String(row.Sukurta).slice(5, 10);
        return `
              <article class="group">
                <div class="row">
                  <div>
                    <p class="muted">${escapeHtml(date)}</p>
                    <h2>${escapeHtml(row.Priezastis || "Points")}</h2>
                    <p class="muted">${escapeHtml(row.detail || "")}</p>
                  </div>
                  <strong>+${row.Taskai}</strong>
                </div>
              </article>
            `;
    }).join("")
        : `<p class="muted">No points yet.</p>`;

    let html = fs.readFileSync(path.join(__dirname, "..", "views", "progress.html"), "utf8");
    html = html.replaceAll("{{name}}", escapeHtml(user.Vardas));
    html = html.replaceAll("{{level}}", String(user.Lygis));
    html = html.replaceAll("{{points}}", String(user.Taskai_is_viso));
    html = html.replace("{{log}}", logHtml);
    res.send(applyLayout(html, req));
});

module.exports = router;