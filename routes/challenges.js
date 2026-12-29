const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const db = require("../db/init");
const { addPoints } = require("../db/points");
const { escapeHtml, applyLayout } = require("./layout");

const router = express.Router();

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
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
}

function isDate(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(value);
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
        res.redirect("/catalog");
        return null;
    }

    const challenge = db.prepare("SELECT * FROM Issukiai WHERE id = ?").get(challengeId);
    if (!challenge) {
        res.redirect("/catalog");
        return null;
    }

    if (challenge.Grupes_ID) {
        if (!req.session.userId) {
            res.redirect("/login");
            return null;
        }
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

function loadEditableChallenge(req, res) {
    const challenge = loadChallenge(req, res);
    if (!challenge) return null;

    if (!challenge.Grupes_ID) {
        res.redirect("/catalog");
        return null;
    }

    const membership = db.prepare(
        "SELECT Role FROM Grupiu_nariai WHERE Grupes_ID = ? AND Vartotojo_ID = ?"
    ).get(challenge.Grupes_ID, req.session.userId);

    if (!membership || membership.Role !== "Administratorius") {
        res.redirect("/groups/" + challenge.Grupes_ID);
        return null;
    }

    return challenge;
}

function readChallengeForm(body) {
    return {
        name: String(body.name || "").trim(),
        description: String(body.description || "").trim(),
        activity: String(body.activity || "").trim(),
        goal: Number(body.goal),
        unit: String(body.unit || "").trim(),
        start: String(body.start || ""),
        end: String(body.end || ""),
        points: Number(body.points)
    };
}

function challengeFormError(form) {
    if (!form.name || form.name.length > 100) return "Enter a challenge name.";
    if (!form.activity || form.activity.length > 50) return "Enter an activity.";
    if (!Number.isFinite(form.goal) || form.goal <= 0) return "Enter a goal greater than 0.";
    if (!form.unit || form.unit.length > 20) return "Enter a unit.";
    if (!isDate(form.start) || !isDate(form.end) || form.end < form.start) return "End date must be on or after the start date.";
    if (!Number.isInteger(form.points) || form.points < 0) return "Enter points as a whole number.";
    return "";
}

function renderNewChallenge(req, res, group, error) {
    const csrf = ensureCsrf(req);
    let html = fs.readFileSync(path.join(__dirname, "..", "views", "new-challenge.html"), "utf8");
    html = html.replaceAll("{{groupName}}", escapeHtml(group.Pavadinimas));
    html = html.replaceAll("{{groupId}}", String(group.id));
    html = html.replaceAll("{{csrf}}", escapeHtml(csrf));
    html = html.replace("{{error}}", error ? `<p class="error">${escapeHtml(error)}</p>` : "");
    res.send(applyLayout(html, req));
}

function renderEditChallenge(req, res, challenge, error, form) {
    const csrf = ensureCsrf(req);
    const group = db.prepare("SELECT Pavadinimas FROM Grupes WHERE id = ?").get(challenge.Grupes_ID);
    const values = form || {
        name: challenge.Pavadinimas,
        description: challenge.Aprasymas || "",
        activity: challenge.Veiklos_tipas,
        goal: challenge.Tikslo_kiekis,
        unit: challenge.Vienetas,
        start: challenge.Pradzios_data,
        end: challenge.Pabaigos_data,
        points: challenge.Tasku_verte
    };

    let html = fs.readFileSync(path.join(__dirname, "..", "views", "edit-challenge.html"), "utf8");
    html = html.replaceAll("{{groupName}}", escapeHtml(group.Pavadinimas));
    html = html.replaceAll("{{challengeId}}", String(challenge.id));
    html = html.replaceAll("{{csrf}}", escapeHtml(csrf));
    html = html.replaceAll("{{name}}", escapeHtml(values.name));
    html = html.replaceAll("{{description}}", escapeHtml(values.description));
    html = html.replaceAll("{{activity}}", escapeHtml(values.activity));
    html = html.replaceAll("{{goal}}", escapeHtml(values.goal));
    html = html.replaceAll("{{unit}}", escapeHtml(values.unit));
    html = html.replaceAll("{{start}}", escapeHtml(values.start));
    html = html.replaceAll("{{end}}", escapeHtml(values.end));
    html = html.replaceAll("{{points}}", escapeHtml(values.points));
    html = html.replace("{{error}}", error ? `<p class="error">${escapeHtml(error)}</p>` : "");
    res.send(applyLayout(html, req));
}

function renderDeleteChallenge(req, res, challenge) {
    const group = db.prepare("SELECT Pavadinimas FROM Grupes WHERE id = ?").get(challenge.Grupes_ID);
    const participants = db.prepare("SELECT COUNT(*) AS n FROM Issukiu_dalyviai WHERE Issukio_ID = ?").get(challenge.id).n;
    const entries = db.prepare("SELECT COUNT(*) AS n FROM Progreso_irasai WHERE Issukio_ID = ?").get(challenge.id).n;
    const confirmations = db.prepare(`
        SELECT COUNT(*) AS n FROM Irasu_patvirtinimai t
        JOIN Progreso_irasai p ON p.id = t.Iraso_ID
        WHERE p.Issukio_ID = ?
    `).get(challenge.id).n;

    let html = fs.readFileSync(path.join(__dirname, "..", "views", "delete.html"), "utf8");
    html = html.replaceAll("{{kicker}}", "DELETE CHALLENGE");
    html = html.replaceAll("{{title}}", escapeHtml(challenge.Pavadinimas));
    html = html.replaceAll("{{subtitle}}", escapeHtml(group.Pavadinimas + " · " + challenge.Pradzios_data + " – " + challenge.Pabaigos_data + " · " + challenge.Tasku_verte + " points"));
    html = html.replaceAll("{{warning}}", "Deleting this challenge also removes its participants, progress entries, and confirmations. Points already written to the points log stay.");
    html = html.replace("{{details}}", `<p>Participants: ${participants}</p><p>Progress entries: ${entries}</p><p>Confirmations: ${confirmations}</p>`);
    html = html.replaceAll("{{cancel}}", "/groups/" + challenge.Grupes_ID);
    html = html.replaceAll("{{action}}", "/challenges/" + challenge.id + "/delete");
    html = html.replaceAll("{{button}}", "Delete challenge");
    html = html.replaceAll("{{csrf}}", escapeHtml(ensureCsrf(req)));
    res.send(applyLayout(html, req));
}

function renderChallenge(req, res, challenge, error) {
    const csrf = ensureCsrf(req);
    const status = challengeStatus(challenge);
    const signedIn = Boolean(req.session.userId);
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

    const mine = signedIn
        ? participants.find((person) => person.Vartotojo_ID === req.session.userId)
        : null;
    const done = mine ? mine.done : 0;
    const joined = Boolean(mine);
    const percent = Math.max(0, Math.min(100, (done / challenge.Tikslo_kiekis) * 100));

    const participantsHtml = participants.length
        ? participants.map((person) => `
            <article class="group">
              <h3>${escapeHtml(person.Vardas)}</h3>
              <p class="muted">${person.done} ${escapeHtml(challenge.Vienetas)} · ${person.entries} ${person.entries === 1 ? "entry" : "entries"}</p>
            </article>
          `).join("")
        : `<p class="muted">No participants yet.</p>`;

    let action = "";
    if (!signedIn) {
        action = `<p class="muted"><a href="/login">Sign in to join this challenge.</a></p>`;
    } else if (!joined && status !== "Finished") {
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
    html = html.replaceAll("{{done}}", String(done));
    html = html.replaceAll("{{goal}}", String(challenge.Tikslo_kiekis));
    html = html.replaceAll("{{unit}}", escapeHtml(challenge.Vienetas));
    html = html.replaceAll("{{percent}}", String(percent));
    html = html.replace("{{participants}}", participantsHtml);
    html = html.replace("{{action}}", action);
    html = html.replace("{{error}}", error ? `<p class="error">${escapeHtml(error)}</p>` : "");
    res.send(applyLayout(html, req));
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

    const form = readChallengeForm(req.body);
    const error = challengeFormError(form);
    if (error) return renderNewChallenge(req, res, group, error);

    const created = db.prepare(`
        INSERT INTO Issukiai
          (Grupes_ID, Kurejo_ID, Pavadinimas, Aprasymas, Veiklos_tipas, Tikslo_kiekis, Vienetas, Pradzios_data, Pabaigos_data, Tasku_verte)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(group.id, req.session.userId, form.name, form.description, form.activity, form.goal, form.unit, form.start, form.end, form.points);

    db.prepare(`
        INSERT INTO Issukiu_dalyviai (Issukio_ID, Vartotojo_ID)
        VALUES (?, ?)
    `).run(created.lastInsertRowid, req.session.userId);

    req.session.csrf = crypto.randomBytes(24).toString("hex");
    res.redirect("/groups/" + group.id);
});

router.get("/challenges/:id/edit", requireLogin, (req, res) => {
    const challenge = loadEditableChallenge(req, res);
    if (!challenge) return;
    renderEditChallenge(req, res, challenge, "", null);
});

router.post("/challenges/:id/edit", requireLogin, (req, res) => {
    const challenge = loadEditableChallenge(req, res);
    if (!challenge) return;

    const form = readChallengeForm(req.body);
    if (!req.body.csrf || req.body.csrf !== req.session.csrf)
        return renderEditChallenge(req, res, challenge, "The form expired. Please try again.", form);

    const error = challengeFormError(form);
    if (error) return renderEditChallenge(req, res, challenge, error, form);

    db.prepare(`
        UPDATE Issukiai
        SET Pavadinimas = ?, Aprasymas = ?, Veiklos_tipas = ?, Tikslo_kiekis = ?,
            Vienetas = ?, Pradzios_data = ?, Pabaigos_data = ?, Tasku_verte = ?
        WHERE id = ? AND Grupes_ID = ?
    `).run(form.name, form.description, form.activity, form.goal, form.unit, form.start, form.end, form.points, challenge.id, challenge.Grupes_ID);

    req.session.csrf = crypto.randomBytes(24).toString("hex");
    res.redirect("/challenges/" + challenge.id);
});

router.get("/challenges/:id/delete", requireLogin, (req, res) => {
    const challenge = loadEditableChallenge(req, res);
    if (!challenge) return;
    renderDeleteChallenge(req, res, challenge);
});

router.post("/challenges/:id/delete", requireLogin, (req, res) => {
    const challenge = loadEditableChallenge(req, res);
    if (!challenge) return;
    if (!req.body.csrf || req.body.csrf !== req.session.csrf)
        return res.redirect("/groups/" + challenge.Grupes_ID);

    db.prepare("DELETE FROM Issukiai WHERE id = ? AND Grupes_ID = ?").run(challenge.id, challenge.Grupes_ID);
    req.session.csrf = crypto.randomBytes(24).toString("hex");
    res.redirect("/groups/" + challenge.Grupes_ID);
});

router.get("/catalog", (req, res) => {
    const csrf = ensureCsrf(req);
    const signedIn = Boolean(req.session.userId);
    const userId = req.session.userId || 0;
    const challenges = db.prepare(`
        SELECT i.id, i.Pavadinimas, i.Tikslo_kiekis, i.Vienetas, i.Tasku_verte,
               i.Pradzios_data, i.Pabaigos_data,
               d.id AS dalyvio_id,
               COALESCE(SUM(p.Kiekis), 0) AS done
        FROM Issukiai i
        LEFT JOIN Issukiu_dalyviai d
          ON d.Issukio_ID = i.id AND d.Vartotojo_ID = ?
        LEFT JOIN Progreso_irasai p
          ON p.Issukio_ID = i.id AND p.Vartotojo_ID = ?
        WHERE i.Grupes_ID IS NULL
        GROUP BY i.id
        ORDER BY i.Pradzios_data
    `).all(userId, userId);

    const challengesHtml = challenges.length
        ? challenges.map((challenge) => {
            const status = challengeStatus(challenge);
            const joined = signedIn && Boolean(challenge.dalyvio_id);
            const done = signedIn ? challenge.done : 0;
            const percent = Math.max(0, Math.min(100, (done / challenge.Tikslo_kiekis) * 100));
            let action = "";
            if (!signedIn) {
                action = `<p class="muted"><a href="/login">Sign in to join</a></p>`;
            } else if (status !== "Finished" && !joined) {
                action = `
                    <form method="post" action="/catalog/${challenge.id}/join">
                      <input type="hidden" name="csrf" value="${escapeHtml(csrf)}">
                      <button type="submit">Join</button>
                    </form>
                `;
            } else if (joined) {
                action = `<p class="muted">Already joined</p>`;
            }

            const progress = signedIn
                ? `<progress max="100" value="${percent}"></progress>
                   <p class="muted">${done} of ${challenge.Tikslo_kiekis} ${escapeHtml(challenge.Vienetas)}</p>`
                : "";

            return `
                <article class="panel">
                  <div class="kicker">${status}</div>
                  <h2><a href="/challenges/${challenge.id}">${escapeHtml(challenge.Pavadinimas)}</a></h2>
                  <p class="muted">${challenge.Tikslo_kiekis} ${escapeHtml(challenge.Vienetas)} · ${challenge.Tasku_verte} points</p>
                  ${progress}
                  ${action}
                </article>
            `;
        }).join("")
        : `<p class="muted">No catalog challenges yet.</p>`;

    let html = fs.readFileSync(path.join(__dirname, "..", "views", "catalog.html"), "utf8");
    html = html.replace("{{challenges}}", challengesHtml);
    html = html.replace("{{guestNote}}", signedIn ? "" : `<p class="muted">You can browse the catalog. Sign in to join a challenge.</p>`);
    res.send(applyLayout(html, req));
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

router.get("/challenges/:id", (req, res) => {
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
    if (!isDate(date))
        return renderChallenge(req, res, challenge, "Enter a valid date.");
    if (date < challenge.Pradzios_data || date > challenge.Pabaigos_data)
        return renderChallenge(req, res, challenge, "The date must be inside the challenge period.");
    if (comment.length > 255)
        return renderChallenge(req, res, challenge, "The comment is too long.");

    const saveEntry = db.transaction(() => {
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

            addPoints(req.session.userId, challenge.Tasku_verte, "Challenge completed", "challenge", challenge.id);
        }
    });

    saveEntry();

    req.session.csrf = crypto.randomBytes(24).toString("hex");
    res.redirect("/challenges/" + challenge.id);
});

module.exports = router;