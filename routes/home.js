const express = require("express");
const fs = require("fs");
const path = require("path");
const db = require("../db/init");
const { syncLevel } = require("../db/points");
const { escapeHtml, applyLayout } = require("./layout");

const router = express.Router();

function renderHome(req, res, values) {
    let html = fs.readFileSync(path.join(__dirname, "..", "views", "home.html"), "utf8");
    html = html.replaceAll("{{name}}", escapeHtml(values.name));
    html = html.replaceAll("{{level}}", escapeHtml(values.level));
    html = html.replaceAll("{{points}}", escapeHtml(values.points));
    html = html.replaceAll("{{monthPoints}}", escapeHtml(values.monthPoints));
    html = html.replaceAll("{{groupCount}}", escapeHtml(values.groupCount));
    html = html.replace("{{challenge}}", values.challenge);
    html = html.replace("{{groups}}", values.groups);
    html = html.replace("{{accountAction}}", values.accountAction);
    res.send(applyLayout(html, req));
}

router.get("/home", (req, res) => {
    if (!req.session.userId) {
        return renderHome(req, res, {
            name: "guest",
            level: "-",
            points: "Sign in to see your points",
            monthPoints: "-",
            groupCount: "-",
            challenge: `<p class="muted">Sign in to see your active challenge.</p>
                <p><a href="/catalog">Open the catalog</a></p>`,
            groups: `<p class="muted">Sign in to see your groups.</p>
                <p><a href="/login">Sign in</a> · <a href="/registration">Register</a></p>`,
            accountAction: `<p><a class="small-btn" href="/login">Sign in</a> <a class="small-btn" href="/registration">Register</a></p>`
        });
    }

    const userId = req.session.userId;
    const user = db.prepare("SELECT Vardas, Lygis, Taskai_is_viso FROM Vartotojai WHERE id = ?").get(userId);
    if (!user)
        return res.redirect("/login");
    user.Lygis = syncLevel(userId);

    const monthPoints = db.prepare(`SELECT COALESCE(SUM(Taskai), 0) AS points
        FROM Tasku_irasai
        WHERE Vartotojo_ID = ? AND Sukurta >= date('now', 'localtime', 'start of month')`).get(userId).points;

    const groups = db.prepare(`SELECT g.id, g.Pavadinimas, g.Kvietimo_kodas,
          (SELECT COUNT(*) FROM Grupiu_nariai n2 WHERE n2.Grupes_ID = g.id) AS nariai
        FROM Grupiu_nariai n
        JOIN Grupes g ON g.id = n.Grupes_ID
        WHERE n.Vartotojo_ID = ?`).all(userId);

    const challenge = db.prepare(`
        SELECT i.id, i.Pavadinimas, i.Tikslo_kiekis, i.Vienetas, i.Pabaigos_data,
        g.Pavadinimas AS grupes_pavadinimas
        FROM Issukiu_dalyviai d
        JOIN Issukiai i ON i.id = d.Issukio_ID
        LEFT JOIN Grupes g ON g.id = i.Grupes_ID
        WHERE d.Vartotojo_ID = ? AND i.Pradzios_data <= date('now', 'localtime') AND i.Pabaigos_data >= date('now', 'localtime')
        ORDER BY i.Pabaigos_data
        LIMIT 1`).get(userId);

    let challengeHtml = `<p class="muted">No active challenge yet.</p>`;
    if (challenge) {
        const done = db.prepare(`
            SELECT COALESCE(SUM(Kiekis), 0) AS done
            FROM Progreso_irasai
            WHERE Issukio_ID = ? AND Vartotojo_ID = ?`).get(challenge.id, userId).done;
        const percent = Math.max(0, Math.min(100, (done / challenge.Tikslo_kiekis) * 100));
        const left = Math.max(0, challenge.Tikslo_kiekis - done);
        const groupName = challenge.grupes_pavadinimas || "Catalog";
        challengeHtml = `
            <h2><a href="/challenges/${challenge.id}">${escapeHtml(challenge.Pavadinimas)}</a></h2>
            <p class="muted">${escapeHtml(groupName)} · until ${escapeHtml(challenge.Pabaigos_data)}</p>
            <progress max="100" value="${percent}"></progress>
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

    const firstName = user.Vardas.trim().split(/\s+/)[0];

    renderHome(req, res, {
        name: firstName,
        level: String(user.Lygis),
        points: `${user.Taskai_is_viso} ${user.Taskai_is_viso === 1 ? "point" : "points"}`,
        monthPoints: `${monthPoints} ${monthPoints === 1 ? "point" : "points"}`,
        groupCount: String(groups.length),
        challenge: challengeHtml,
        groups: groupsHtml,
        accountAction: `<form method="post" action="/logout">
            <input type="hidden" name="csrf" value="${escapeHtml(req.session.csrf || "")}">
            <button type="submit">Sign out</button>
        </form>`
    });
});

module.exports = router;