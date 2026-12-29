const express = require("express");
const db = require("../db/init");
const { addPoints, updateCompletion } = require("../db/points");
const { escapeHtml, renderView } = require("./layout");
const { requireLogin, rotateCsrf, ensureCsrf, csrfIsValid, paginate } = require("./common");

const router = express.Router();

function loadReviewableEntry(req, res) {
    const entryId = Number(req.params.id);
    if (!Number.isInteger(entryId)) {
        res.redirect("/confirmations");
        return null;
    }

    const entry = db.prepare(`SELECT p.id, p.Issukio_ID, p.Kiekis, p.Veiklos_data, p.Komentaras, p.Vartotojo_ID, v.Vardas, i.Pavadinimas AS issukis, i.Vienetas, i.Grupes_ID, g.Pavadinimas AS grupe
        FROM Progreso_irasai p
        JOIN Vartotojai v ON v.id = p.Vartotojo_ID
        JOIN Issukiai i ON i.id = p.Issukio_ID
        JOIN Grupes g ON g.id = i.Grupes_ID
        WHERE p.id = ?`).get(entryId);

    if (!entry || entry.Vartotojo_ID === req.session.userId) {
        res.redirect("/confirmations");
        return null;
    }

    const member = db.prepare(`SELECT id FROM Grupiu_nariai WHERE Grupes_ID = ? AND Vartotojo_ID = ?`).get(entry.Grupes_ID, req.session.userId);

    if (!member) {
        res.redirect("/confirmations");
        return null;
    }

    const decided = db.prepare(`SELECT id FROM Irasu_patvirtinimai WHERE Iraso_ID = ? AND Vartotojo_ID = ?`).get(entry.id, req.session.userId);

    if (decided) {
        res.redirect("/confirmations");
        return null;
    }

    return entry;
}

router.get("/confirmations", requireLogin, (req, res) => {
    const userId = req.session.userId;
    const waiting = `FROM Progreso_irasai p
        JOIN Vartotojai v ON v.id = p.Vartotojo_ID
        JOIN Issukiai i ON i.id = p.Issukio_ID
        JOIN Grupiu_nariai n ON n.Grupes_ID = i.Grupes_ID AND n.Vartotojo_ID = ?
        WHERE p.Vartotojo_ID <> ? AND NOT EXISTS (
            SELECT 1 FROM Irasu_patvirtinimai t
            WHERE t.Iraso_ID = p.id AND t.Vartotojo_ID = ?
        )`;
    const total = db.prepare(`SELECT COUNT(*) AS n ${waiting}`).get(userId, userId, userId).n;
    const page = paginate(req, total);
    const entries = db.prepare(`SELECT p.id, p.Kiekis, p.Veiklos_data, v.Vardas, i.Pavadinimas AS issukis, i.Vienetas
        ${waiting}
        ORDER BY p.Sukurta, p.id
        LIMIT ? OFFSET ?`).all(userId, userId, userId, page.limit, page.offset);

    const entriesHtml = entries.length ? entries.map((entry) =>
        `<article class="panel">
             <h2><a href="/confirmations/${entry.id}">${escapeHtml(entry.Vardas)}</a></h2>
             <p class="muted">${escapeHtml(entry.issukis)} · ${entry.Kiekis} ${escapeHtml(entry.Vienetas)} · ${escapeHtml(entry.Veiklos_data)}</p>
             </article>`).join("") : `<p class="muted">No entries waiting for your confirmation.</p>`;

    renderView(req, res, "confirmations.html", { entries: entriesHtml + page.links });
});

router.get("/confirmations/:id", requireLogin, (req, res) => {
    const entry = loadReviewableEntry(req, res);
    if (!entry) return;

    renderView(req, res, "confirmation.html", {
        kicker: escapeHtml(entry.grupe + " · " + entry.issukis),
        member: escapeHtml(entry.Vardas),
        amount: escapeHtml(entry.Kiekis + " " + entry.Vienetas),
        date: escapeHtml(entry.Veiklos_data),
        comment: escapeHtml(entry.Komentaras || "—"),
        id: entry.id,
        csrf: escapeHtml(ensureCsrf(req)),
        error: ""
    });
});

router.post("/confirmations/:id", requireLogin, (req, res) => {
    const entry = loadReviewableEntry(req, res);
    if (!entry) return;
    if (!csrfIsValid(req))
        return res.redirect("/confirmations/" + entry.id);

    if (req.body.decision !== "confirm" && req.body.decision !== "reject")
        return res.redirect("/confirmations/" + entry.id);

    const confirmed = req.body.decision === "confirm" ? 1 : 0;
    const save = db.transaction(() => {
        db.prepare(`
            INSERT INTO Irasu_patvirtinimai (Iraso_ID, Vartotojo_ID, Patvirtinta)
            VALUES (?, ?, ?)
        `).run(entry.id, req.session.userId, confirmed);

        if (confirmed) {
            addPoints(req.session.userId, 1, "Entry confirmed", "confirmation", entry.id);
        }
        updateCompletion(entry.Issukio_ID, entry.Vartotojo_ID, !confirmed);
    });

    save();
    rotateCsrf(req);
    res.redirect("/confirmations");
});

module.exports = router;
