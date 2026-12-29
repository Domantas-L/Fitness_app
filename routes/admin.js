const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const db = require("../db/init");
const { escapeHtml, applyLayout } = require("./layout");

const router = express.Router();

function requireAdmin(req, res, next) {
    if (!req.session.userId) return res.redirect("/login");
    const user = db.prepare("SELECT Ar_Administratorius FROM Vartotojai WHERE id = ?").get(req.session.userId);
    if (!user || user.Ar_Administratorius !== 1) return res.redirect("/home");
    next();
}

function ensureCsrf(req) {
    if (!req.session.csrf)
        req.session.csrf = crypto.randomBytes(24).toString("hex");
    return req.session.csrf;
}

function isDate(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function challengeStatus(challenge) {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    const today = local.toISOString().slice(0, 10);
    if (today < challenge.Pradzios_data) return "Upcoming";
    if (today > challenge.Pabaigos_data) return "Finished";
    return "Active";
}

function renderAdmin(req, res, error) {
    const users = db.prepare(`SELECT v.id, v.Vardas, v.Taskai_is_viso, v.Ar_Administratorius,
    EXISTS(SELECT 1 FROM Grupiu_nariai n WHERE n.Vartotojo_ID = v.id AND n.Role = 'Administratorius') AS Grupes_administratorius
    FROM Vartotojai v
    ORDER BY v.Vardas`).all();

    const groups = db.prepare(`SELECT g.id, g.Pavadinimas, g.Kvietimo_kodas,(SELECT COUNT(*) FROM Grupiu_nariai n WHERE n.Grupes_ID = g.id ) AS nariai
        FROM Grupes g
        ORDER BY g.Pavadinimas`).all();

    const challenges = db.prepare(`
        SELECT i.id, i.Pavadinimas, i.Pradzios_data, i.Pabaigos_data, g.Pavadinimas AS grupe
        FROM Issukiai i
        LEFT JOIN Grupes g ON g.id = i.Grupes_ID
        ORDER BY i.Pradzios_data DESC`).all();

    const usersHtml = users.map((user) => {
        let role = "Member";
        if (user.Ar_Administratorius === 1)
            role = "System administrator";
        else if (user.Grupes_administratorius)
            role = "Group administrator";
        const deleteLink = user.id === req.session.userId
            ? ""
            : `<a class="small-btn" href="/admin/users/${user.id}/delete">Delete</a>`;
        return `
          <article class="group">
            <div class="row">
              <div>
                <h3>${escapeHtml(user.Vardas)}</h3>
                <p class="muted">${role} · ${user.Taskai_is_viso} ${user.Taskai_is_viso === 1 ? "point" : "points"}</p>
              </div>
              ${deleteLink}
            </div>
          </article>`;
    }).join("");

    const groupsHtml = groups.length ? groups.map((group) => `
            <article class="group">
              <div class="row">
                <div>
                  <h3>${escapeHtml(group.Pavadinimas)}</h3>
                  <p class="muted">${escapeHtml(group.Kvietimo_kodas)} · ${group.nariai} members</p>
                </div>
                <a class="small-btn" href="/admin/groups/${group.id}/delete">Delete</a>
              </div>
            </article>
          `).join("") : `<p class="muted">No groups yet.</p>`;

    const challengesHtml = challenges.length ? challenges.map((challenge) => `
            <article class="group">
              <div class="row">
                <div>
                  <h3>${escapeHtml(challenge.Pavadinimas)}</h3>
                  <p class="muted">${escapeHtml(challenge.grupe || "Catalog")} · ${challengeStatus(challenge)}</p>
                </div>
                <a class="small-btn" href="/admin/challenges/${challenge.id}/delete">Delete</a>
              </div>
            </article>
          `).join("") : `<p class="muted">No challenges yet.</p>`;

    let html = fs.readFileSync(path.join(__dirname, "..", "views", "admin.html"), "utf8");
    html = html.replaceAll("{{userCount}}", String(users.length));
    html = html.replaceAll("{{groupCount}}", String(groups.length));
    html = html.replaceAll("{{challengeCount}}", String(challenges.length));
    html = html.replaceAll("{{csrf}}", escapeHtml(ensureCsrf(req)));
    html = html.replace("{{users}}", usersHtml || `<p class="muted">No users yet.</p>`);
    html = html.replace("{{groups}}", groupsHtml);
    html = html.replace("{{challenges}}", challengesHtml);
    html = html.replace("{{error}}", error ? `<p class="error">${escapeHtml(error)}</p>` : "");
    res.send(applyLayout(html, req));
}

function renderDelete(req, res, page) {
    let html = fs.readFileSync(path.join(__dirname, "..", "views", "delete.html"), "utf8");
    html = html.replaceAll("{{kicker}}", escapeHtml(page.kicker));
    html = html.replaceAll("{{title}}", escapeHtml(page.title));
    html = html.replaceAll("{{subtitle}}", escapeHtml(page.subtitle));
    html = html.replaceAll("{{warning}}", escapeHtml(page.warning));
    html = html.replace("{{details}}", page.details);
    html = html.replaceAll("{{cancel}}", page.cancel);
    html = html.replaceAll("{{action}}", page.action);
    html = html.replaceAll("{{button}}", escapeHtml(page.button));
    html = html.replaceAll("{{csrf}}", escapeHtml(ensureCsrf(req)));
    res.send(applyLayout(html, req));
}

router.get("/admin", requireAdmin, (req, res) => {
    renderAdmin(req, res, "");
});

router.post("/admin/catalog", requireAdmin, (req, res) => {
    if (!req.body.csrf || req.body.csrf !== req.session.csrf)
        return renderAdmin(req, res, "The form expired. Please try again.");

    const name = String(req.body.name || "").trim();
    const activity = String(req.body.activity || "").trim();
    const goal = Number(req.body.goal);
    const unit = String(req.body.unit || "").trim();
    const start = String(req.body.start || "");
    const end = String(req.body.end || "");
    const points = Number(req.body.points);

    if (!name || name.length > 100) return renderAdmin(req, res, "Enter a challenge name.");
    if (!activity || activity.length > 50) return renderAdmin(req, res, "Enter an activity.");
    if (!Number.isFinite(goal) || goal <= 0) return renderAdmin(req, res, "Enter a goal greater than 0.");
    if (!unit || unit.length > 20) return renderAdmin(req, res, "Enter a unit.");
    if (!isDate(start) || !isDate(end) || end < start) return renderAdmin(req, res, "End date must be on or after the start date.");
    if (!Number.isInteger(points) || points < 0) return renderAdmin(req, res, "Enter points as a whole number.");

    db.prepare(`INSERT INTO Issukiai (Grupes_ID, Kurejo_ID, Pavadinimas, Veiklos_tipas, Tikslo_kiekis, Vienetas, Pradzios_data, Pabaigos_data, Tasku_verte)
        VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?)`).
        run(req.session.userId, name, activity, goal, unit, start, end, points);

    req.session.csrf = crypto.randomBytes(24).toString("hex");
    res.redirect("/admin");
});

router.get("/admin/challenges/:id/delete", requireAdmin, (req, res) => {
    const challenge = db.prepare(` SELECT i.id, i.Pavadinimas, i.Pradzios_data, i.Pabaigos_data, i.Tasku_verte, g.Pavadinimas AS grupe
        FROM Issukiai i
        LEFT JOIN Grupes g ON g.id = i.Grupes_ID
        WHERE i.id =?`).get(Number(req.params.id));
    if (!challenge)
        return res.redirect("/admin");

    const participants = db.prepare("SELECT COUNT(*) AS n FROM Issukiu_dalyviai WHERE Issukio_ID = ?").get(challenge.id).n;
    const entries = db.prepare("SELECT COUNT(*) AS n FROM Progreso_irasai WHERE Issukio_ID = ?").get(challenge.id).n;
    const confirmations = db.prepare(`SELECT COUNT(*) AS n FROM Irasu_patvirtinimai t
        JOIN Progreso_irasai p ON p.id = t.Iraso_ID
        WHERE p.Issukio_ID = ?
    `).get(challenge.id).n;

    renderDelete(req, res, {
        kicker: "DELETE CHALLENGE",
        title: challenge.Pavadinimas,
        subtitle: (challenge.grupe || "Catalog") + " · " + challenge.Pradzios_data + " – " + challenge.Pabaigos_data + " · " + challenge.Tasku_verte + " points",
        warning: "Deleting this challenge also removes its participants, progress entries, and confirmations. Points already written to the points log stay.",
        details: `<p>Participants: ${participants}</p><p>Progress entries: ${entries}</p><p>Confirmations: ${confirmations}</p>`,
        cancel: "/admin",
        action: "/admin/challenges/" + challenge.id + "/delete",
        button: "Delete challenge"
    });
});

router.post("/admin/challenges/:id/delete", requireAdmin, (req, res) => {
    if (!req.body.csrf || req.body.csrf !== req.session.csrf)
        return res.redirect("/admin");

    db.prepare("DELETE FROM Issukiai WHERE id = ?").run(Number(req.params.id));
    req.session.csrf = crypto.randomBytes(24).toString("hex");
    res.redirect("/admin");
});

router.get("/admin/groups/:id/delete", requireAdmin, (req, res) => {
    const group = db.prepare("SELECT id, Pavadinimas, Kvietimo_kodas FROM Grupes WHERE id = ?").get(Number(req.params.id));
    if (!group)
        return res.redirect("/admin");

    const members = db.prepare("SELECT COUNT(*) AS n FROM Grupiu_nariai WHERE Grupes_ID = ?").get(group.id).n;
    const challenges = db.prepare("SELECT COUNT(*) AS n FROM Issukiai WHERE Grupes_ID = ?").get(group.id).n;

    renderDelete(req, res, {
        kicker: "DELETE GROUP",
        title: group.Pavadinimas,
        subtitle: "Invite code " + group.Kvietimo_kodas,
        warning: "Deleting this group also removes its members, challenges, progress entries, and confirmations.",
        details: `<p>Members: ${members}</p><p>Challenges: ${challenges}</p>`,
        cancel: "/admin",
        action: "/admin/groups/" + group.id + "/delete",
        button: "Delete group"
    });
});

router.post("/admin/groups/:id/delete", requireAdmin, (req, res) => {
    if (!req.body.csrf || req.body.csrf !== req.session.csrf)
        return res.redirect("/admin");

    db.prepare("DELETE FROM Grupes WHERE id = ?").run(Number(req.params.id));
    req.session.csrf = crypto.randomBytes(24).toString("hex");
    res.redirect("/admin");
});

router.get("/admin/users/:id/delete", requireAdmin, (req, res) => {
    const userId = Number(req.params.id);
    if (userId === req.session.userId) return res.redirect("/admin");

    const user = db.prepare("SELECT id, Vardas, El_pastas FROM Vartotojai WHERE id = ?").get(userId);
    if (!user) return res.redirect("/admin");

    const groups = db.prepare("SELECT COUNT(*) AS n FROM Grupes WHERE Savininko_ID = ?").get(userId).n;
    const challenges = db.prepare("SELECT COUNT(*) AS n FROM Issukiai WHERE Kurejo_ID = ?").get(userId).n;

    renderDelete(req, res, {
        kicker: "DELETE USER",
        title: user.Vardas,
        subtitle: user.El_pastas,
        warning: "Deleting this user also removes the groups they own, the challenges they created, and their progress entries.",
        details: `<p>Owned groups: ${groups}</p><p>Created challenges: ${challenges}</p>`,
        cancel: "/admin",
        action: "/admin/users/" + user.id + "/delete",
        button: "Delete user"
    });
});

router.post("/admin/users/:id/delete", requireAdmin, (req, res) => {
    if (!req.body.csrf || req.body.csrf !== req.session.csrf)
        return res.redirect("/admin");

    const userId = Number(req.params.id);
    if (userId === req.session.userId)
        return res.redirect("/admin");

    const removeUser = db.transaction(() => {
        db.prepare("DELETE FROM Grupes WHERE Savininko_ID = ?").run(userId);
        db.prepare("DELETE FROM Issukiai WHERE Kurejo_ID = ?").run(userId);
        db.prepare("DELETE FROM Vartotojai WHERE id = ?").run(userId);
    });
    removeUser();

    req.session.csrf = crypto.randomBytes(24).toString("hex");
    res.redirect("/admin");
});

module.exports = router;