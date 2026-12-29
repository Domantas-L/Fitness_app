const express = require("express");
const db = require("../db/init");
const { destroyUserSessions } = require("../db/sessions");
const twoFactor = require("../db/twofactor");
const { escapeHtml, errorHtml, renderView } = require("./layout");
const { rotateCsrf, ensureCsrf, csrfIsValid, challengeStatus, readChallengeForm, challengeFormError, paginate } = require("./common");

const router = express.Router();

function requireAdmin(req, res, next) {
    if (!req.session.userId) return res.redirect("/login");
    const user = db.prepare("SELECT Ar_Administratorius FROM Vartotojai WHERE id = ?").get(req.session.userId);
    if (!user || user.Ar_Administratorius !== 1) return res.redirect("/home");
    if (!twoFactor.isEnabled(req.session.userId)) return res.redirect("/2fa");
    next();
}

function renderAdmin(req, res, error) {
    const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
    const userCount = count("Vartotojai");
    const groupCount = count("Grupes");
    const challengeCount = count("Issukiai");
    const userPage = paginate(req, userCount, "users", "/admin");
    const groupPage = paginate(req, groupCount, "groups", "/admin");
    const challengePage = paginate(req, challengeCount, "challenges", "/admin");

    const users = db.prepare(`SELECT v.id, v.Vardas, v.Taskai_is_viso, v.Ar_Administratorius,
    EXISTS(SELECT 1 FROM Grupiu_nariai n WHERE n.Vartotojo_ID = v.id AND n.Role = 'Administratorius') AS Grupes_administratorius
    FROM Vartotojai v
    ORDER BY v.Vardas, v.id
        LIMIT ? OFFSET ?`).all(userPage.limit, userPage.offset);

    const groups = db.prepare(`SELECT g.id, g.Pavadinimas, g.Kvietimo_kodas,(SELECT COUNT(*) FROM Grupiu_nariai n WHERE n.Grupes_ID = g.id ) AS nariai
        FROM Grupes g
        ORDER BY g.Pavadinimas, g.id
        LIMIT ? OFFSET ?`).all(groupPage.limit, groupPage.offset);

    const challenges = db.prepare(`
        SELECT i.id, i.Pavadinimas, i.Pradzios_data, i.Pabaigos_data, g.Pavadinimas AS grupe
        FROM Issukiai i
        LEFT JOIN Grupes g ON g.id = i.Grupes_ID
        ORDER BY i.Pradzios_data DESC, i.id
        LIMIT ? OFFSET ?`).all(challengePage.limit, challengePage.offset);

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

    const challengesHtml = challenges.length ? challenges.map((challenge) => {
        // Only catalog challenges (no group) are edited here; group challenges are edited by the group admin.
        const editLink = challenge.grupe ? "" : `<a class="small-btn" href="/admin/catalog/${challenge.id}/edit">Edit</a> `;
        return `
            <article class="group">
              <div class="row">
                <div>
                  <h3>${escapeHtml(challenge.Pavadinimas)}</h3>
                  <p class="muted">${escapeHtml(challenge.grupe || "Catalog")} · ${challengeStatus(challenge)}</p>
                </div>
                <span>${editLink}<a class="small-btn" href="/admin/challenges/${challenge.id}/delete">Delete</a></span>
              </div>
            </article>`;
    }).join("") : `<p class="muted">No challenges yet.</p>`;

    renderView(req, res, "admin.html", {
        userCount,
        groupCount,
        challengeCount,
        csrf: escapeHtml(ensureCsrf(req)),
        users: usersHtml + userPage.links,
        groups: groupsHtml + groupPage.links,
        challenges: challengesHtml + challengePage.links,
        error: errorHtml(error)
    });
}

function renderDelete(req, res, page) {
    renderView(req, res, "delete.html", {
        kicker: escapeHtml(page.kicker),
        title: escapeHtml(page.title),
        subtitle: escapeHtml(page.subtitle),
        warning: escapeHtml(page.warning),
        details: page.details,
        cancel: page.cancel,
        action: page.action,
        button: escapeHtml(page.button),
        csrf: escapeHtml(ensureCsrf(req))
    });
}

router.get("/admin", requireAdmin, (req, res) => {
    renderAdmin(req, res, "");
});

router.post("/admin/catalog", requireAdmin, (req, res) => {
    if (!csrfIsValid(req))
        return renderAdmin(req, res, "The form expired. Please try again.");

    const form = readChallengeForm(req.body);
    const error = challengeFormError(form);
    if (error) return renderAdmin(req, res, error);

    db.prepare(`INSERT INTO Issukiai (Grupes_ID, Kurejo_ID, Pavadinimas, Veiklos_tipas, Tikslo_kiekis, Vienetas, Pradzios_data, Pabaigos_data, Tasku_verte)
        VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?)`).
        run(req.session.userId, form.name, form.activity, form.goal, form.unit, form.start, form.end, form.points);

    rotateCsrf(req);
    res.redirect("/admin");
});

function renderEditCatalog(req, res, challenge, error, form) {
    const values = form || {
        name: challenge.Pavadinimas,
        activity: challenge.Veiklos_tipas,
        goal: challenge.Tikslo_kiekis,
        unit: challenge.Vienetas,
        start: challenge.Pradzios_data,
        end: challenge.Pabaigos_data,
        points: challenge.Tasku_verte
    };
    renderView(req, res, "edit-catalog.html", {
        challengeId: challenge.id,
        csrf: escapeHtml(ensureCsrf(req)),
        name: escapeHtml(values.name),
        activity: escapeHtml(values.activity),
        goal: escapeHtml(values.goal),
        unit: escapeHtml(values.unit),
        start: escapeHtml(values.start),
        end: escapeHtml(values.end),
        points: escapeHtml(values.points),
        error: errorHtml(error)
    });
}

router.get("/admin/catalog/:id/edit", requireAdmin, (req, res) => {
    const challenge = db.prepare("SELECT * FROM Issukiai WHERE id = ? AND Grupes_ID IS NULL").get(Number(req.params.id));
    if (!challenge) return res.redirect("/admin");
    renderEditCatalog(req, res, challenge, "", null);
});

router.post("/admin/catalog/:id/edit", requireAdmin, (req, res) => {
    const challenge = db.prepare("SELECT id FROM Issukiai WHERE id = ? AND Grupes_ID IS NULL").get(Number(req.params.id));
    if (!challenge) return res.redirect("/admin");

    const form = readChallengeForm(req.body);
    if (!csrfIsValid(req))
        return renderEditCatalog(req, res, challenge, "The form expired. Please try again.", form);

    const error = challengeFormError(form);
    if (error) return renderEditCatalog(req, res, challenge, error, form);

    db.prepare(`
        UPDATE Issukiai
        SET Pavadinimas = ?, Veiklos_tipas = ?, Tikslo_kiekis = ?, Vienetas = ?,
            Pradzios_data = ?, Pabaigos_data = ?, Tasku_verte = ?
        WHERE id = ? AND Grupes_ID IS NULL
    `).run(form.name, form.activity, form.goal, form.unit, form.start, form.end, form.points, challenge.id);

    rotateCsrf(req);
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
    if (!csrfIsValid(req))
        return res.redirect("/admin");

    db.prepare("DELETE FROM Issukiai WHERE id = ?").run(Number(req.params.id));
    rotateCsrf(req);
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
    if (!csrfIsValid(req))
        return res.redirect("/admin");

    db.prepare("DELETE FROM Grupes WHERE id = ?").run(Number(req.params.id));
    rotateCsrf(req);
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
    if (!csrfIsValid(req))
        return res.redirect("/admin");

    const userId = Number(req.params.id);
    if (userId === req.session.userId)
        return res.redirect("/admin");

    const removeUser = db.transaction(() => {
        db.prepare("DELETE FROM Grupes WHERE Savininko_ID = ?").run(userId);
        db.prepare("DELETE FROM Issukiai WHERE Kurejo_ID = ?").run(userId);
        db.prepare("DELETE FROM Vartotojai WHERE id = ?").run(userId);
        destroyUserSessions(userId);
    });
    removeUser();

    rotateCsrf(req);
    res.redirect("/admin");
});

module.exports = router;
