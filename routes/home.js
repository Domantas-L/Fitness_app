const express = require("express");
const fs = require("fs");
const path = require("path");
const db = require("../db/init");
const { syncLevel } = require("../db/points");

const router = express.Router();

// Paverčia tekstą saugiu HTML.
function escapeHtml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
}

function requireLogin(req,res,next)
{
    if (!req.session.userId) 
        return res.redirect("/login");
    next();
}

router.get("/home", requireLogin, (req, res) => {
    const userId = req.session.userId;
    const user = db.prepare("SELECT Vardas, Lygis, Taskai_is_viso FROM Vartotojai WHERE id = ?").
    get(userId);
    if (!user) 
        return res.redirect("/login");
    user.Lygis = syncLevel(userId);

    const monthPoints = db.prepare(`SELECT COALESCE(SUM(Taskai), 0) AS points
        FROM Tasku_irasai
        WHERE Vartotojo_ID = ? AND Sukurta >= date('now', 'start of month')`).
    get(userId).points;

    const groups = db.prepare(`SELECT g.id, g.Pavadinimas, g.Kvietimo_kodas,
          (SELECT COUNT(*) FROM Grupiu_nariai n2 WHERE n2.Grupes_ID = g.id) AS nariai
        FROM Grupiu_nariai n
        JOIN Grupes g ON g.id = n.Grupes_ID
        WHERE n.Vartotojo_ID = ?`).
    all(userId);

    const challenge = db.prepare(`
        SELECT i.id, i.Pavadinimas, i.Tikslo_kiekis, i.Vienetas, i.Pabaigos_data,
        g.Pavadinimas AS grupes_pavadinimas
        FROM Issukiu_dalyviai d
        JOIN Issukiai i ON i.id = d.Issukio_ID
        LEFT JOIN Grupes g ON g.id = i.Grupes_ID
        WHERE d.Vartotojo_ID = ? AND i.Pradzios_data <= date('now') AND i.Pabaigos_data >= date('now')
        ORDER BY i.Pabaigos_data
        LIMIT 1`).
        get(userId);


    let challengeHtml = `<p class="muted">No active challenge yet.</p>`;
    if (challenge) {
        const done = db.prepare(`
            SELECT COALESCE(SUM(Kiekis), 0) AS done
            FROM Progreso_irasai
            WHERE Issukio_ID = ? AND Vartotojo_ID = ?`).
        get(challenge.id, userId).done;
        const percent = Math.max(0, Math.min(100, (done / challenge.Tikslo_kiekis) * 100));
        const left = Math.max(0, challenge.Tikslo_kiekis - done);
        const groupName = challenge.grupes_pavadinimas || "Catalog";
        challengeHtml = `
            <h2><a href="/challenges/${challenge.id}">${escapeHtml(challenge.Pavadinimas)}</a></h2>
            <p class="muted">${escapeHtml(groupName)} · until ${escapeHtml(challenge.Pabaigos_data)}</p>
            <div class="bar"><span style="width:${percent}%"></span></div>
            <p class="muted">${done} of ${challenge.Tikslo_kiekis} ${escapeHtml(challenge.Vienetas)} · ${left} left</p>
        `;
    }

    const groupsHtml = groups.length
        ? groups.map((group) => `
            <article class="group">
              <h3><a href="/groups/${group.id}">${escapeHtml(group.Pavadinimas)}</a></h3>
              <p class="muted">${group.nariai} members · code ${escapeHtml(group.Kvietimo_kodas)}</p>
            </article>
          `).join("")
        : `<p class="muted">You are not in a group yet.</p>`;

    const initials = user.Vardas.trim().split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();

    let html = fs.readFileSync(path.join(__dirname, "..", "views", "home.html"), "utf8");
    html = html.replaceAll("{{name}}", escapeHtml(user.Vardas));
    html = html.replaceAll("{{initials}}", escapeHtml(initials));
    html = html.replaceAll("{{level}}", String(user.Lygis));
    html = html.replaceAll("{{points}}", String(user.Taskai_is_viso));
    html = html.replaceAll("{{monthPoints}}", String(monthPoints));
    html = html.replaceAll("{{groupCount}}", String(groups.length));
    html = html.replace("{{challenge}}", challengeHtml);
    html = html.replace("{{groups}}", groupsHtml);
    html = html.replaceAll("{{csrf}}", escapeHtml(req.session.csrf || ""));
    res.send(html);
});

module.exports = router;