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

function ensureCsrf(req) {
    if (!req.session.csrf)
        req.session.csrf = crypto.randomBytes(24).toString("hex");
    return req.session.csrf;
}

function today() {
    return new Date().toISOString().slice(0, 10);
}

function challengeStatus(challenge) {
    const day = today();
    if (day < challenge.Pradzios_data) return "Upcoming";
    if (day > challenge.Pabaigos_data) return "Finished";
    return "Active";
}

function getGroupAdmin(req, res) {
    const groupId = Number(req.params.id);
    if (!Number.isInteger(groupId)) {
        res.redirect("/home");
        return null;
    }

    const membership = db.prepare(
        "SELECT Role FROM Grupiu_nariai WHERE Grupes_ID = ? AND Vartotojo_ID = ?"
    ).get(groupId, req.session.userId);

    if (!membership || membership.Role !== "Administratorius") {
        res.redirect("/groups/" + groupId);
        return null;
    }

    const group = db.prepare("SELECT id, Pavadinimas FROM Grupes WHERE id = ?").get(groupId);
    if (!group) {
        res.redirect("/home");
        return null;
    }
    return group;
}

function loadChallenge(req, res) {
    const challengeId = Number(req.params.id);
    if (!Number.isInteger(challengeId)) {
        res.redirect("/home");
        return null;
    }

    const challenge = db.prepare("SELECT * FROM Issukiai WHERE id = ?").get(challengeId);
    if (!challenge) {
        res.redirect("/home");
        return null;
    }

    if (challenge.Grupes_ID) {
        const member = db.prepare(
            "SELECT id FROM Grupiu_nariai WHERE Grupes_ID = ? AND Vartotojo_ID = ?"
        ).get(challenge.Grupes_ID, req.session.userId);
        if (!member) {
            res.redirect("/home");
            return null;
        }
    }

    return challenge;
}

function renderNewChallenge(req, res, group, error) {
    const csrf = ensureCsrf(req);
    let html = fs.readFileSync(path.join(__dirname, "..", "views", "new-challenge.html"), "utf8");
    html = html.replaceAll("{{groupName}}", escapeHtml(group.Pavadinimas));
    html = html.replaceAll("{{groupId}}", String(group.id));
    html = html.replaceAll("{{csrf}}", escapeHtml(csrf));
    html = html.replace("{{error}}", error ? `<p class="error">${escapeHtml(error)}</p>` : "");
    res.send(html);
}

function renderChallenge(req, res, challenge, error) {
    const csrf = ensureCsrf(req);
    const status = challengeStatus(challenge);
    const participants = db.prepare(`
        SELECT v.Vardas, d.Vartotojo_ID,
          COALESCE((SELECT SUM(p.Kiekis) FROM Progreso_irasai p
            WHERE p.Issukio_ID = d.Issukio_ID AND p.Vartotojo_ID = d.Vartotojo_ID), 0) AS done,
          (SELECT COUNT(*) FROM Progreso_irasai p
            WHERE p.Issukio_ID = d.Issukio_ID AND p.Vartotojo_ID = d.Vartotojo_ID) AS entries
        FROM Issukiu_dalyviai d
        JOIN Vartotojai v ON v.id = d.Vartotojo_ID
        WHERE d.Issukio_ID = ?
        ORDER BY done DESC
    `).all(challenge.id);

    const total = participants.reduce((sum, person) => sum + person.done, 0);
    const joined = participants.some((person) => person.Vartotojo_ID === req.session.userId);
    const percent = Math.max(0, Math.min(100, (total / challenge.Tikslo_kiekis) * 100));

    const participantsHtml = participants.length
        ? participants.map((person) => `
            <article class="group">
              <h3>${escapeHtml(person.Vardas)}</h3>
              <p class="muted">${person.done} ${escapeHtml(challenge.Vienetas)} · ${person.entries} entries</p>
            </article>
          `).join("")
        : `<p class="muted">No participants yet.</p>`;

    let action = "";
    if (!joined && status !== "Finished") {
        action = `
          <form method="post" action="/challenges/${challenge.id}/join">
            <input type="hidden" name="csrf" value="${escapeHtml(csrf)}">
            <button type="submit">Join challenge</button>
          </form>
        `;
    } else if (joined && status === "Active") {
        action = `
          <form class="panel" method="post" action="/challenges/${challenge.id}/entries">
            <input type="hidden" name="csrf" value="${escapeHtml(csrf)}">
            <h2>Enter a result</h2>
            <label for="amount">Amount, ${escapeHtml(challenge.Vienetas)}</label>
            <input id="amount" name="amount" type="number" min="0.01" step="0.01" required>
            <label for="date">Date</label>
            <input id="date" name="date" type="date" required>
            <label for="comment">Comment</label>
            <textarea id="comment" name="comment" maxlength="255" rows="3"></textarea>
            <button type="submit">Save entry</button>
          </form>
        `;
    }

    const groupName = challenge.Grupes_ID
        ? db.prepare("SELECT Pavadinimas FROM Grupes WHERE id = ?").get(challenge.Grupes_ID).Pavadinimas
        : "Catalog";

    let html = fs.readFileSync(path.join(__dirname, "..", "views", "challenge.html"), "utf8");
    html = html.replaceAll("{{kicker}}", escapeHtml(groupName + " · " + challenge.Veiklos_tipas));
    html = html.replaceAll("{{name}}", escapeHtml(challenge.Pavadinimas));
    html = html.replaceAll("{{dates}}", escapeHtml(challenge.Pradzios_data + " – " + challenge.Pabaigos_data));
    html = html.replaceAll("{{points}}", String(challenge.Tasku_verte));
    html = html.replaceAll("{{status}}", status);
    html = html.replaceAll("{{done}}", String(total));
    html = html.replaceAll("{{goal}}", String(challenge.Tikslo_kiekis));
    html = html.replaceAll("{{unit}}", escapeHtml(challenge.Vienetas));
    html = html.replaceAll("{{percent}}", String(percent));
    html = html.replace("{{participants}}", participantsHtml);
    html = html.replace("{{action}}", action);
    html = html.replace("{{error}}", error ? `<p class="error">${escapeHtml(error)}</p>` : "");
    res.send(html);
}

router.get("/groups/:id/challenges/new", requireLogin, (req, res) => {
    const group = getGroupAdmin(req, res);
    if (!group) return;
    renderNewChallenge(req, res, group, "");
});

router.post("/groups/:id/challenges/new", requireLogin, (req, res) => {
    const group = getGroupAdmin(req, res);
    if (!group) return;

    if (!req.body.csrf || req.body.csrf !== req.session.csrf)
        return renderNewChallenge(req, res, group, "The form expired. Please try again.");

    const name = String(req.body.name || "").trim();
    const description = String(req.body.description || "").trim();
    const activity = String(req.body.activity || "").trim();
    const goal = Number(req.body.goal);
    const unit = String(req.body.unit || "").trim();
    const start = String(req.body.start || "");
    const end = String(req.body.end || "");
    const points = Number(req.body.points);

    if (!name || name.length > 100)
        return renderNewChallenge(req, res, group, "Enter a challenge name.");
    if (!activity || activity.length > 50)
        return renderNewChallenge(req, res, group, "Enter an activity.");
    if (!Number.isFinite(goal) || goal <= 0)
        return renderNewChallenge(req, res, group, "Enter a goal greater than 0.");
    if (!unit || unit.length > 25)
        return renderNewChallenge(req, res, group, "Enter a unit.");
    if (!start || !end || end < start)
        return renderNewChallenge(req, res, group, "End date must be on or after the start date.");
    if (!Number.isInteger(points) || points < 0)
        return renderNewChallenge(req, res, group, "Enter points as a whole number.");

    const created = db.prepare(`
        INSERT INTO Issukiai
          (Grupes_ID, Kurejo_ID, Pavadinimas, Aprasymas, Veiklos_tipas, Tikslo_kiekis, Vienetas, Pradzios_data, Pabaigos_data, Tasku_verte)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(group.id, req.session.userId, name, description, activity, goal, unit, start, end, points);

    db.prepare(`
        INSERT INTO Issukiu_dalyviai (Issukio_ID, Vartotojo_ID)
        VALUES (?, ?)
    `).run(created.lastInsertRowid, req.session.userId);

    req.session.csrf = crypto.randomBytes(24).toString("hex");
    res.redirect("/groups/" + group.id);
});

router.get("/catalog", requireLogin, (req, res) => {
    const csrf = ensureCsrf(req);
    const challenges = db.prepare(`
        SELECT id, Pavadinimas, Tikslo_kiekis, Vienetas, Tasku_verte, Pradzios_data, Pabaigos_data
        FROM Issukiai
        WHERE Grupes_ID IS NULL
        ORDER BY Pradzios_data
    `).all();

    const challengesHtml = challenges.length
        ? challenges.map((challenge) => {
            const status = challengeStatus(challenge);
            const joined = db.prepare(`
                SELECT id FROM Issukiu_dalyviai
                WHERE Issukio_ID = ? AND Vartotojo_ID = ?
            `).get(challenge.id, req.session.userId);

            const done = db.prepare(`
                SELECT COALESCE(SUM(Kiekis), 0) AS done
                FROM Progreso_irasai
                WHERE Issukio_ID = ? AND Vartotojo_ID = ?
            `).get(challenge.id, req.session.userId).done;

            const percent = Math.max(0, Math.min(100, (done / challenge.Tikslo_kiekis) * 100));
            let action = "";
            if (status !== "Finished" && !joined) {
                action = `
                    <form method="post" action="/catalog/${challenge.id}/join">
                      <input type="hidden" name="csrf" value="${escapeHtml(csrf)}">
                      <button type="submit">Join</button>
                    </form>
                `;
            } else if (joined) {
                action = `<p class="muted">Already joined</p>`;
            }

            return `
                <article class="panel">
                  <div class="kicker">${status}</div>
                  <h2><a href="/challenges/${challenge.id}">${escapeHtml(challenge.Pavadinimas)}</a></h2>
                  <p class="muted">${challenge.Tikslo_kiekis} ${escapeHtml(challenge.Vienetas)} · ${challenge.Tasku_verte} points</p>
                  <div class="bar"><span style="width:${percent}%"></span></div>
                  <p class="muted">${done} of ${challenge.Tikslo_kiekis} ${escapeHtml(challenge.Vienetas)}</p>
                  ${action}
                </article>
            `;
        }).join("")
        : `<p class="muted">No catalog challenges yet.</p>`;

    let html = fs.readFileSync(path.join(__dirname, "..", "views", "catalog.html"), "utf8");
    html = html.replace("{{challenges}}", challengesHtml);
    res.send(html);
});

router.post("/catalog/:id/join", requireLogin, (req, res) => {
    if (!req.body.csrf || req.body.csrf !== req.session.csrf)
        return res.redirect("/catalog");

    const challengeId = Number(req.params.id);
    const challenge = db.prepare(`
        SELECT id, Pabaigos_data FROM Issukiai
        WHERE id = ? AND Grupes_ID IS NULL
    `).get(challengeId);

    if (!challenge || today() > challenge.Pabaigos_data)
        return res.redirect("/catalog");

    const joined = db.prepare(`
        SELECT id FROM Issukiu_dalyviai
        WHERE Issukio_ID = ? AND Vartotojo_ID = ?
    `).get(challengeId, req.session.userId);

    if (!joined) {
        db.prepare(`
            INSERT INTO Issukiu_dalyviai (Issukio_ID, Vartotojo_ID)
            VALUES (?, ?)
        `).run(challengeId, req.session.userId);
    }

    res.redirect("/challenges/" + challengeId);
});

router.get("/challenges/:id", requireLogin, (req, res) => {
    const challenge = loadChallenge(req, res);
    if (!challenge) return;
    renderChallenge(req, res, challenge, "");
});

router.post("/challenges/:id/join", requireLogin, (req, res) => {
    const challenge = loadChallenge(req, res);
    if (!challenge) return;
    if (!req.body.csrf || req.body.csrf !== req.session.csrf)
        return renderChallenge(req, res, challenge, "The form expired. Please try again.");
    if (challengeStatus(challenge) === "Finished")
        return renderChallenge(req, res, challenge, "This challenge has finished.");

    const joined = db.prepare(`
        SELECT id FROM Issukiu_dalyviai WHERE Issukio_ID = ? AND Vartotojo_ID = ?
    `).get(challenge.id, req.session.userId);

    if (!joined) {
        db.prepare(`
            INSERT INTO Issukiu_dalyviai (Issukio_ID, Vartotojo_ID) VALUES (?, ?)
        `).run(challenge.id, req.session.userId);
    }
    res.redirect("/challenges/" + challenge.id);
});

router.post("/challenges/:id/entries", requireLogin, (req, res) => {
    const challenge = loadChallenge(req, res);
    if (!challenge) return;
    if (!req.body.csrf || req.body.csrf !== req.session.csrf)
        return renderChallenge(req, res, challenge, "The form expired. Please try again.");
    if (challengeStatus(challenge) !== "Active")
        return renderChallenge(req, res, challenge, "Entries can be added only while the challenge is active.");

    const joined = db.prepare(`
        SELECT id FROM Issukiu_dalyviai WHERE Issukio_ID = ? AND Vartotojo_ID = ?
    `).get(challenge.id, req.session.userId);
    if (!joined)
        return renderChallenge(req, res, challenge, "Join the challenge first.");

    const amount = Number(req.body.amount);
    const date = String(req.body.date || "");
    const comment = String(req.body.comment || "").trim();

    if (!Number.isFinite(amount) || amount <= 0)
        return renderChallenge(req, res, challenge, "Enter an amount greater than 0.");
    if (!date || date < challenge.Pradzios_data || date > challenge.Pabaigos_data)
        return renderChallenge(req, res, challenge, "The date must be inside the challenge period.");
    if (comment.length > 255)
        return renderChallenge(req, res, challenge, "The comment is too long.");

    db.prepare(`
        INSERT INTO Progreso_irasai (Issukio_ID, Vartotojo_ID, Kiekis, Veiklos_data, Komentaras)
        VALUES (?, ?, ?, ?, ?)
    `).run(challenge.id, req.session.userId, amount, date, comment);

    const done = db.prepare(`
        SELECT COALESCE(SUM(Kiekis), 0) AS done
        FROM Progreso_irasai
        WHERE Issukio_ID = ? AND Vartotojo_ID = ?
    `).get(challenge.id, req.session.userId).done;

    const participant = db.prepare(`
        SELECT Ivykdymo_data FROM Issukiu_dalyviai
        WHERE Issukio_ID = ? AND Vartotojo_ID = ?
    `).get(challenge.id, req.session.userId);

    if (done >= challenge.Tikslo_kiekis && !participant.Ivykdymo_data) {
        db.prepare(`
            UPDATE Issukiu_dalyviai SET Ivykdymo_data = ?
            WHERE Issukio_ID = ? AND Vartotojo_ID = ?
        `).run(date, challenge.id, req.session.userId);

        db.prepare(`
            INSERT INTO Tasku_irasai (Vartotojo_ID, Taskai, Priezastis, Susijes_tipas, Susijes_ID)
            VALUES (?, ?, ?, 'challenge', ?)
        `).run(req.session.userId, challenge.Tasku_verte, "Challenge completed", challenge.id);

        db.prepare(`
            UPDATE Vartotojai SET Taskai_is_viso = Taskai_is_viso + ? WHERE id = ?
        `).run(challenge.Tasku_verte, req.session.userId);
    }

    req.session.csrf = crypto.randomBytes(24).toString("hex");
    res.redirect("/challenges/" + challenge.id);
});

module.exports = router;