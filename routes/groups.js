const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const db = require("../db/init");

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


function createInviteCode() {
    return "FQ-" + crypto.randomBytes(4).toString("hex").toUpperCase();
}

function renderNewGroup(req, res, error, result) {
    if (!req.session.csrf)
        req.session.csrf = crypto.randomBytes(24).toString("hex");

    let html = fs.readFileSync(path.join(__dirname, "..", "views", "new-group.html"), "utf8");
    html = html.replace("{{csrf}}", escapeHtml(req.session.csrf));
    html = html.replace("{{error}}", error ? `<p class="error">${escapeHtml(error)}</p>` : "");
    html = html.replace("{{result}}", result || "");
    res.send(html);
}

function renderJoinGroup(req, res, error, result) {
    if (!req.session.csrf)
        req.session.csrf = crypto.randomBytes(24).toString("hex");

    let html = fs.readFileSync(path.join(__dirname, "..", "views", "join-group.html"), "utf8");
    html = html.replace("{{csrf}}", escapeHtml(req.session.csrf));
    html = html.replace("{{error}}", error ? `<p class="error">${escapeHtml(error)}</p>` : "");
    html = html.replace("{{result}}", result || "");
    res.send(html)
}

router.get("/groups/new", requireLogin, (req, res) => {
    renderNewGroup(req, res, "", "");
});

router.post("/groups/new", requireLogin, (req, res) => {
    if (!req.body.csrf || req.body.csrf !== req.session.csrf)
        return renderNewGroup(req, res, "The form is expired. Please try again", "");
    const name = String(req.body.name || "").trim();
    const description = String(req.body.description || "").trim();

    if (!name || name.length > 100)
        return renderNewGroup(req, res, "Enter a group name", "");
    let code = createInviteCode();

    while (db.prepare("SELECT id FROM Grupes WHERE Kvietimo_kodas =?").get(code)) {
        code = createInviteCode();
    }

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
    req.session.csrf = crypto.randomBytes(24).toString("hex");
    renderNewGroup(req, res, "", `<p class="panel">Group created. Invite code: <strong>${escapeHtml(code)}</strong></p>`);
});



router.get("/groups/join", requireLogin, (req, res) => {
    renderJoinGroup(req, res, "", "");
});


router.post("/groups/join", requireLogin, (req, res) => {
    if (!req.body.csrf || req.body.csrf !== req.session.csrf)
        return renderJoinGroup(req, res, "The form is expired. Please try again", "");

    const code = String(req.body.code || "").trim().toUpperCase();
    if (!code || code.length > 12)
        return renderJoinGroup(req, res, "Enter an invite code.", "");
    const group = db.prepare("SELECT id, Pavadinimas FROM Grupes WHERE Kvietimo_kodas =?").get(code);

    if (!group)
        return renderJoinGroup(req, res, "No group found with this code.", "");

    const member = db.prepare("SELECT id FROM Grupiu_nariai WHERE Grupes_ID =? and Vartotojo_ID =?").get(group.id, req.session.userId);

    if (member) {
        return renderJoinGroup(req, res, "You are already in this group.", "");
    }

    db.prepare(`INSERT INTO Grupiu_nariai(Grupes_ID, Vartotojo_ID,Role) VALUES (?,?,'Narys')`).run(group.id, req.session.userId);

    req.session.csrf = crypto.randomBytes(24).toString("hex");
    renderJoinGroup(req, res, "", `<p class="panel">You joined ${escapeHtml(group.Pavadinimas)}.</p>`);

});


router.get("/groups",requireLogin,(req,res)=>{
    const groups = db.prepare(`SELECT g.id, g.Pavadinimas, g.Kvietimo_kodas
        FROM Grupiu_nariai n
        JOIN Grupes g ON g.id = n.Grupes_ID
        WHERE n.Vartotojo_ID = ?
        ORDER BY g.Pavadinimas`).all(req.session.userId);

    const groupsHtml = groups.length
        ? groups.map((group) => `
            <article class="group">
              <h3><a href="/groups/${group.id}">${escapeHtml(group.Pavadinimas)}</a></h3>
              <p class="muted">code ${escapeHtml(group.Kvietimo_kodas)}</p>
            </article>
          `).join("")
        : `<p class="muted">You are not in a group yet.</p>`;

    let html = fs.readFileSync(path.join(__dirname, "..", "views", "group-list.html"), "utf8");
    html = html.replace("{{groups}}", groupsHtml);
    res.send(html);

});
router.get("/groups/:id", requireLogin, (req, res) => {
    const groupId = Number(req.params.id);
    if (!Number.isInteger(groupId))
        return res.redirect("/home");

    const membership = db.prepare(
        "SELECT Role FROM Grupiu_nariai WHERE Grupes_ID = ? AND Vartotojo_ID = ?"
    ).get(groupId, req.session.userId);
    if (!membership)
        return res.redirect("/home");

    const group = db.prepare(
        "SELECT Pavadinimas, Kvietimo_kodas FROM Grupes WHERE id = ?"
    ).get(groupId);
    if (!group)
        return res.redirect("/home");

    const members = db.prepare(`
        SELECT v.Vardas, n.Role, v.Taskai_is_viso
        FROM Grupiu_nariai n
        JOIN Vartotojai v ON v.id = n.Vartotojo_ID
        WHERE n.Grupes_ID = ?
        ORDER BY v.Taskai_is_viso DESC
    `).all(groupId);

    const challenges = db.prepare(`
        SELECT Pavadinimas, Veiklos_tipas, Tasku_verte, Pradzios_data, Pabaigos_data
        FROM Issukiai
        WHERE Grupes_ID = ?
        ORDER BY Pradzios_data
    `).all(groupId);

    const today = new Date().toISOString().slice(0, 10);
    const challengesHtml = challenges.length
        ? challenges.map((challenge) => {
            let status = "Active";
            if (today < challenge.Pradzios_data) status = "Upcoming";
            if (today > challenge.Pabaigos_data) status = "Finished";
            return `
                <article class="group">
                    <h3>${escapeHtml(challenge.Pavadinimas)}</h3>
                    <p class="muted">${escapeHtml(challenge.Veiklos_tipas)} · ${challenge.Tasku_verte} points · until ${escapeHtml(challenge.Pabaigos_data)}</p>
                    <p class="muted">${status}</p>
                </article>
            `;
        }).join("")
        : `<p class="muted">No challenges yet.</p>`;

    const membersHtml = members.map((member) => `
        <article class="group">
            <h3>${escapeHtml(member.Vardas)}</h3>
            <p class="muted">${escapeHtml(member.Role)} · ${member.Taskai_is_viso} points</p>
        </article>
    `).join("");

    const newChallenge = membership.Role === "Administratorius"
        ? `<a class="small-btn" href="/groups/${groupId}/challenges/new">New challenge</a>`
        : "";

    let html = fs.readFileSync(path.join(__dirname, "..", "views", "groups.html"), "utf8");
    html = html.replaceAll("{{role}}", membership.Role === "Administratorius" ? "GROUP ADMINISTRATOR" : "GROUP MEMBER");
    html = html.replaceAll("{{name}}", escapeHtml(group.Pavadinimas));
    html = html.replaceAll("{{code}}", escapeHtml(group.Kvietimo_kodas));
    html = html.replaceAll("{{memberCount}}", String(members.length));
    html = html.replace("{{newChallenge}}", newChallenge);
    html = html.replace("{{challenges}}", challengesHtml);
    html = html.replace("{{members}}", membersHtml);
    res.send(html);
});
module.exports = router;
