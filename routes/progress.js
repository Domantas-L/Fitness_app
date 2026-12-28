const express = require("express");
const fs = require("fs");
const path = require("path");
const db = require("../db/init");
const { syncLevel } = require("../db/points");

const router = express.Router();

function escapeHtml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
}

function requireLogin(req, res, next) {
    if (!req.session.userId) return res.redirect("/login");
    next();
}

router.get("/progress", requireLogin, (req, res) => {
    const user = db.prepare(`SELECT Vardas, Lygis, Taskai_is_viso FROM Vartotojai WHERE id =?`).get(req.session.userId);
    if (!user)
        res.redirect("/login");
     user.Lygis = syncLevel(req.session.userId);

    const rows = db.prepare(`SELECT Taskai, Priezastis, Susijes_tipas, Susijes_id,Sukurta FROM Tasku_irasai WHERE Vartotojo_ID = ? ORDER BY Sukurta DESC`).all(req.session.userId);

    const logHtml = rows.length ? rows.map((row) => {
        let detail = "";
        if (row.Susijes_tipas === "challenge") {
            const challenge = db.prepare("SELECT Pavadinimas FROM Issukiai WHERE id = ?").get(row.Susijes_ID);
            if (challenge)
                detail = challenge.Pavadinimas;
        }
        if (row.Susijes_tipas === "confirmation") {
            const entry = db.prepare(`SELECT i.Pavadinimas FROM Progreso_irasai p JOIN Issukiai i ON i.id = p.Issukio_ID WHERE p.id = ?`).
                get(row.Susijes_ID);
            if (entry)
                detail = entry.Pavadinimas;
        }

        const date = String(row.Sukurta).slice(5, 10);
        return `
              <article class="group">
                <div class="row">
                  <div>
                    <p class="muted">${escapeHtml(date)}</p>
                    <h3>${escapeHtml(row.Priezastis || "Points")}</h3>
                    <p class="muted">${escapeHtml(detail)}</p>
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
    res.send(html);
});

module.exports = router;