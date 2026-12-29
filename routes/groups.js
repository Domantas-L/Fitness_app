const express = require("express");
const crypto = require("crypto");
const db = require("../db/init");
const { escapeHtml, errorHtml, renderView } = require("./layout");
const { MAX_TEXT, requireLogin, rotateCsrf, ensureCsrf, csrfIsValid, readText, challengeStatus } = require("./common");

const router = express.Router();

function createInviteCode() {
    return "FQ-" + crypto.randomBytes(4).toString("hex").toUpperCase();
}

function uniqueInviteCode() {
    let code = createInviteCode();
    while (db.prepare("SELECT id FROM Grupes WHERE Kvietimo_kodas = ?").get(code))
        code = createInviteCode();
    return code;
}

function parseId(value) {
    const id = Number(value);
    return Number.isInteger(id) ? id : null;
}

// Returns a UTC cutoff string ("YYYY-MM-DD HH:MM:SS") to compare with Tasku_irasai.Sukurta,
// or null for the all-time ranking.
function cutoffFor(period) {
    const now = new Date();
    if (period === "week") now.setUTCDate(now.getUTCDate() - 7);
    else if (period === "month") now.setUTCMonth(now.getUTCMonth() - 1);
    else return null;
    return now.toISOString().slice(0, 19).replace("T", " ");
}

function rankingTabs(groupId, active) {
    const tab = (key, label) => key === active
        ? `<strong>${label}</strong>`
        : `<a class="small-btn" href="/groups/${groupId}?period=${key}">${label}</a>`;
    return `<nav class="row" aria-label="Ranking period">
        <span class="muted">Ranking</span>
        <span>${tab("week", "Week")} ${tab("month", "Month")} ${tab("all", "All time")}</span>
      </nav>`;
}

function getMembership(groupId, userId) {
    return db.prepare(`
        SELECT Role FROM Grupiu_nariai
        WHERE Grupes_ID = ? AND Vartotojo_ID = ?
    `).get(groupId, userId);
}

function renderNewGroup(req, res, error, result) {
    renderView(req, res, "new-group.html", {
        csrf: escapeHtml(ensureCsrf(req)),
        error: errorHtml(error),
        result: result || ""
    });
}

function renderJoinGroup(req, res, error, result) {
    renderView(req, res, "join-group.html", {
        csrf: escapeHtml(ensureCsrf(req)),
        error: errorHtml(error),
        result: result || ""
    });
}

function renderGroup(req, res, groupId) {
    const membership = getMembership(groupId, req.session.userId);
    if (!membership)
        return res.redirect("/home");

    const group = db.prepare(`
        SELECT id, Pavadinimas, Kvietimo_kodas, Savininko_ID
        FROM Grupes WHERE id = ?
    `).get(groupId);
    if (!group) return res.redirect("/home");

    const period = ["week", "month"].includes(req.query.period) ? req.query.period : "all";
    const cutoff = cutoffFor(period);
    // All-time uses the stored total; week/month sum the points logged inside the period.
    const members = cutoff === null
        ? db.prepare(`
            SELECT v.id, v.Vardas, n.Role, v.Taskai_is_viso AS score
            FROM Grupiu_nariai n
            JOIN Vartotojai v ON v.id = n.Vartotojo_ID
            WHERE n.Grupes_ID = ?
            ORDER BY score DESC, v.Vardas
        `).all(groupId)
        : db.prepare(`
            SELECT v.id, v.Vardas, n.Role,
              COALESCE((SELECT SUM(t.Taskai) FROM Tasku_irasai t
                WHERE t.Vartotojo_ID = v.id AND t.Sukurta >= ?), 0) AS score
            FROM Grupiu_nariai n
            JOIN Vartotojai v ON v.id = n.Vartotojo_ID
            WHERE n.Grupes_ID = ?
            ORDER BY score DESC, v.Vardas
        `).all(cutoff, groupId);

    const challenges = db.prepare(`
        SELECT id, Pavadinimas, Veiklos_tipas, Tasku_verte, Pradzios_data, Pabaigos_data
        FROM Issukiai
        WHERE Grupes_ID = ?
        ORDER BY Pradzios_data
    `).all(groupId);

    const csrf = escapeHtml(ensureCsrf(req));
    const isAdmin = membership.Role === "Administratorius";

    const challengesHtml = challenges.length
        ? challenges.map((challenge) => {
            const actions = isAdmin
                ? `<p><a href="/challenges/${challenge.id}/edit">Edit</a> · <a href="/challenges/${challenge.id}/delete">Delete</a></p>`
                : "";
            return `
                <article class="group">
                  <h3><a href="/challenges/${challenge.id}">${escapeHtml(challenge.Pavadinimas)}</a></h3>
                  <p class="muted">${escapeHtml(challenge.Veiklos_tipas)} · ${challenge.Tasku_verte} points · until ${escapeHtml(challenge.Pabaigos_data)}</p>
                  <p class="muted">${challengeStatus(challenge)}</p>
                  ${actions}
                </article>
            `;
        }).join("")
        : `<p class="muted">No challenges yet.</p>`;

    const membersHtml = members.map((member) => {
        const canRemove = isAdmin
            && member.id !== req.session.userId
            && member.id !== group.Savininko_ID;
        const removeButton = canRemove
            ? `<form method="post" action="/groups/${groupId}/members/${member.id}/remove">
                 <input type="hidden" name="csrf" value="${csrf}">
                 <button type="submit">Remove</button>
               </form>`
            : "";
        return `
            <article class="group">
              <div class="row">
                <div>
                  <h3>${escapeHtml(member.Vardas)}</h3>
                  <p class="muted">${member.Role === "Administratorius" ? "Administrator" : "Member"} · ${member.score} ${member.score === 1 ? "point" : "points"}</p>
                </div>
                ${removeButton}
              </div>
            </article>
        `;
    }).join("");

    renderView(req, res, "groups.html", {
        role: isAdmin ? "GROUP ADMINISTRATOR" : "GROUP MEMBER",
        name: escapeHtml(group.Pavadinimas),
        code: escapeHtml(group.Kvietimo_kodas),
        memberCount: String(members.length),
        newChallenge: isAdmin ? `<a class="small-btn" href="/groups/${groupId}/challenges/new">New challenge</a>` : "",
        newCode: isAdmin ? `<form method="post" action="/groups/${groupId}/code"><input type="hidden" name="csrf" value="${csrf}"><button type="submit">New code</button></form>` : "",
        challenges: challengesHtml,
        members: rankingTabs(groupId, period) + membersHtml
    });
}

router.get("/groups", requireLogin, (req, res) => {
    const groups = db.prepare(`
        SELECT g.id, g.Pavadinimas, g.Kvietimo_kodas
        FROM Grupiu_nariai n
        JOIN Grupes g ON g.id = n.Grupes_ID
        WHERE n.Vartotojo_ID = ?
        ORDER BY g.Pavadinimas
    `).all(req.session.userId);

    const groupsHtml = groups.length
        ? groups.map((group) => `
            <article class="group">
              <h2><a href="/groups/${group.id}">${escapeHtml(group.Pavadinimas)}</a></h2>
              <p class="muted">code ${escapeHtml(group.Kvietimo_kodas)}</p>
            </article>
          `).join("")
        : `<p class="muted">You are not in a group yet.</p>`;

    renderView(req, res, "group-list.html", { groups: groupsHtml });
});

router.get("/groups/new", requireLogin, (req, res) => {
    renderNewGroup(req, res, "", "");
});

router.post("/groups/new", requireLogin, (req, res) => {
    if (!csrfIsValid(req))
        return renderNewGroup(req, res, "The form is expired. Please try again", "");

    const name = String(req.body.name || "").trim();
    const description = readText(req.body.description);
    if (!name || name.length > 100)
        return renderNewGroup(req, res, "Enter a group name", "");
    if (description.length > MAX_TEXT)
        return renderNewGroup(req, res, "The description is too long", "");

    const code = uniqueInviteCode();
    const createGroup = db.transaction(() => {
        const group = db.prepare(`
            INSERT INTO Grupes (Savininko_ID, Pavadinimas, Aprasymas, Kvietimo_kodas)
            VALUES (?, ?, ?, ?)
        `).run(req.session.userId, name, description, code);

        db.prepare(`
            INSERT INTO Grupiu_nariai (Grupes_ID, Vartotojo_ID, Role)
            VALUES (?, ?, 'Administratorius')
        `).run(group.lastInsertRowid, req.session.userId);
    });
    createGroup();

    rotateCsrf(req);
    renderNewGroup(req, res, "", `<p class="panel">Group created. Invite code: <strong>${escapeHtml(code)}</strong></p>`);
});

router.get("/groups/join", requireLogin, (req, res) => {
    renderJoinGroup(req, res, "", "");
});

router.post("/groups/join", requireLogin, (req, res) => {
    if (!csrfIsValid(req))
        return renderJoinGroup(req, res, "The form is expired. Please try again", "");

    const code = String(req.body.code || "").trim().toUpperCase();
    if (!code || code.length > 12)
        return renderJoinGroup(req, res, "Enter an invite code.", "");

    const group = db.prepare("SELECT id, Pavadinimas FROM Grupes WHERE Kvietimo_kodas = ?").get(code);
    if (!group)
        return renderJoinGroup(req, res, "No group found with this code.", "");
    if (getMembership(group.id, req.session.userId))
        return renderJoinGroup(req, res, "You are already in this group.", "");

    db.prepare(`
        INSERT INTO Grupiu_nariai (Grupes_ID, Vartotojo_ID, Role)
        VALUES (?, ?, 'Narys')
    `).run(group.id, req.session.userId);

    rotateCsrf(req);
    renderJoinGroup(req, res, "", `<p class="panel">You joined ${escapeHtml(group.Pavadinimas)}.</p>`);
});

router.get("/groups/:id", requireLogin, (req, res) => {
    const groupId = parseId(req.params.id);
    if (!groupId) return res.redirect("/home");
    renderGroup(req, res, groupId);
});

router.post("/groups/:id/code", requireLogin, (req, res) => {
    const groupId = parseId(req.params.id);
    if (!groupId) return res.redirect("/home");
    if (!csrfIsValid(req)) return res.redirect("/groups/" + groupId);

    const membership = getMembership(groupId, req.session.userId);
    if (!membership || membership.Role !== "Administratorius")
        return res.redirect("/groups/" + groupId);

    db.prepare("UPDATE Grupes SET Kvietimo_kodas = ? WHERE id = ?").run(uniqueInviteCode(), groupId);
    rotateCsrf(req);
    res.redirect("/groups/" + groupId);
});

router.post("/groups/:id/members/:userId/remove", requireLogin, (req, res) => {
    const groupId = parseId(req.params.id);
    const userId = parseId(req.params.userId);
    if (!groupId || !userId) return res.redirect("/home");
    if (!csrfIsValid(req)) return res.redirect("/groups/" + groupId);

    const membership = getMembership(groupId, req.session.userId);
    if (!membership || membership.Role !== "Administratorius")
        return res.redirect("/groups/" + groupId);

    const group = db.prepare("SELECT Savininko_ID FROM Grupes WHERE id = ?").get(groupId);
    if (!group || userId === req.session.userId || userId === group.Savininko_ID)
        return res.redirect("/groups/" + groupId);

    const removeMember = db.transaction(() => {
        db.prepare(`
            DELETE FROM Progreso_irasai
            WHERE Vartotojo_ID = ?
              AND Issukio_ID IN (SELECT id FROM Issukiai WHERE Grupes_ID = ?)
        `).run(userId, groupId);
        db.prepare(`
            DELETE FROM Issukiu_dalyviai
            WHERE Vartotojo_ID = ?
              AND Issukio_ID IN (SELECT id FROM Issukiai WHERE Grupes_ID = ?)
        `).run(userId, groupId);
        db.prepare(`
            DELETE FROM Grupiu_nariai
            WHERE Grupes_ID = ? AND Vartotojo_ID = ?
        `).run(groupId, userId);
    });
    removeMember();

    rotateCsrf(req);
    res.redirect("/groups/" + groupId);
});

module.exports = router;
