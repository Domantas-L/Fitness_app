const express = require("express");
const db = require("../db/init");
const { syncLevel } = require("../db/points");
const { escapeHtml, renderView } = require("./layout");
const { requireLogin, paginate } = require("./common");

const router = express.Router();

// Draws labelled bars with the <progress> element, so no inline styles are needed
// (the Content-Security-Policy blocks inline style attributes).
function barChart(rows, labelKey, valueKey) {
    if (!rows.length) return `<p class="muted">No data yet.</p>`;
    const max = Math.max(1, ...rows.map((row) => row[valueKey]));
    return rows.map((row) => `
        <article class="group">
          <div class="row">
            <strong>${escapeHtml(String(row[labelKey]))}</strong>
            <span class="muted">${row[valueKey]}</span>
          </div>
          <progress max="${max}" value="${row[valueKey]}"></progress>
        </article>
    `).join("");
}

router.get("/progress", requireLogin, (req, res) => {
    const user = db.prepare(`SELECT Vardas, Lygis, Taskai_is_viso FROM Vartotojai WHERE id = ?`).get(req.session.userId);
    user.Lygis = syncLevel(req.session.userId);

    const total = db.prepare("SELECT COUNT(*) AS n FROM Tasku_irasai WHERE Vartotojo_ID = ?").get(req.session.userId).n;
    const page = paginate(req, total);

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
        ORDER BY t.Sukurta DESC, t.id DESC
        LIMIT ? OFFSET ?
    `).all(req.session.userId, page.limit, page.offset);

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
                  <strong>${row.Taskai > 0 ? "+" : ""}${row.Taskai}</strong>
                </div>
              </article>
            `;
    }).join("")
        : `<p class="muted">No points yet.</p>`;

    const byActivity = db.prepare(`
        SELECT i.Veiklos_tipas AS label, COUNT(*) AS n
        FROM Progreso_irasai p
        JOIN Issukiai i ON i.id = p.Issukio_ID
        WHERE p.Vartotojo_ID = ?
        GROUP BY i.Veiklos_tipas
        ORDER BY n DESC, i.Veiklos_tipas
    `).all(req.session.userId);

    const byWeek = db.prepare(`
        SELECT strftime('%Y-%W', p.Veiklos_data) AS label, COUNT(*) AS n
        FROM Progreso_irasai p
        WHERE p.Vartotojo_ID = ?
        GROUP BY label
        ORDER BY label DESC
        LIMIT 8
    `).all(req.session.userId).reverse();
    // "2026-48" reads better as "2026 W48".
    for (const row of byWeek) row.label = row.label.replace("-", " W");

    renderView(req, res, "progress.html", {
        name: escapeHtml(user.Vardas),
        level: user.Lygis,
        points: user.Taskai_is_viso,
        activityChart: barChart(byActivity, "label", "n"),
        weeklyChart: barChart(byWeek, "label", "n"),
        log: logHtml + page.links
    });
});

module.exports = router;
