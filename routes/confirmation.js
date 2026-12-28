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

function loadReviewableEntry(req, res) {
    const entryId = Number(req.params.id);
    if (!Number.isInteger(entryId)) {
        res.redirect("/confirmations");
        return null;
    }

    const entry = db.prepare(`SELECT p.id, p.kiekis, p.Veiklos_data, p.Komentaras, p.Vartotojo_ID, v.Vardas,i.Pavadinimas AS issukis, i.Vienetas, i.Grupes_ID, g.Pavadinimas AS grupe
        FROM Progreso_irasai p
        JOIN Vartotojai v ON v.id = p.Vartotojo_ID
        JOIN Issukiai i ON i.id = p.Issukio_ID
        JOIN grupes g ON  g.id = i.grupes_ID
        WHERE p.id = ?`).get(entryId);

    if (!entry || entry.Vartotojo_ID === req.session.userId) {
        res.redirect("/confirmations")
        return null;
    }

    const member = db.prepare(`SELECT id FROM  Grupiu_nariai WHERE Grupes_ID =? AND Vartotojo_ID =?`).get(entry.Grupes_ID, req.session.userId);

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

    const entries = db.prepare(`SELECT p.id, p.Kiekis, p.Veiklos_data, v.Vardas, i.Pavadinimas AS issukis, i.Vienetas
        FROM Progreso_irasai p
        JOIN Vartotojai v ON v.id = p.Vartotojo_ID
        JOIN Issukiai i ON i.id p.Issukio_ID
        JOIN Grupiu_nariai n ON n.Grupes_ID = i.Grupes_ID AND n.Vartotojo_ID = ?
        WHERE p.Vartotojo_ID <> ? AND NOT EXISTS(SELECT 1 FROM Irasu_patvirtinimai t
                                                 wHERE t.Iraso_ID = p.id AND t.Vartotojo_ID = ? )
        ORDER BY p.Sukurta`).all(req.session.userId, req.session.userId, req.session.userId);

        const entriesHtml = entries.length ? entries.map((entry) => 
            `<article class="panel">
             <h2><a href="/confirmations/${entry.id}">${escapeHtml(entry.Vardas)}</a></h2>
             <p class="muted">${escapeHtml(entry.issukis)} · ${entry.Kiekis} ${escapeHtml(entry.Vienetas)} · ${escapeHtml(entry.Veiklos_data)}</p>
             </article>`).join("") : `<p class="muted">No entries waiting for your confirmation.</p>`;

    let html = fs.readFileSync(path.join(__dirname, "..", "views", "confirmations.html"), "utf8");
    html = html.replace("{{entries}}", entriesHtml);
    res.send(html);
});

router.get("/confirmations/:id", requireLogin, (req, res) => {
    const entry = loadReviewableEntry(req, res);
    if (!entry) return;

    let html = fs.readFileSync(path.join(__dirname, "..", "views", "confirmation.html"), "utf8");
    html = html.replaceAll("{{kicker}}", escapeHtml(entry.grupe + " · " + entry.issukis));
    html = html.replaceAll("{{member}}", escapeHtml(entry.Vardas));
    html = html.replaceAll("{{amount}}", escapeHtml(entry.Kiekis + " " + entry.Vienetas));
    html = html.replaceAll("{{date}}", escapeHtml(entry.Veiklos_data));
    html = html.replaceAll("{{comment}}", escapeHtml(entry.Komentaras || "—"));
    html = html.replaceAll("{{id}}", String(entry.id));
    html = html.replaceAll("{{csrf}}", escapeHtml(ensureCsrf(req)));
    html = html.replace("{{error}}", "");
    res.send(html);
});

router.post("/confirmations/:id", requireLogin,(req,res) =>{
    const entry = loadReviewableEntry(req, res);
    if (!entry) return;
    if (!req.body.csrf || req.body.csrf !== req.session.csrf)
        return res.redirect("/confirmations/" + entry.id);

    const confirmed = req.body.decision === "confirm" ? 1 : 0;
    if (req.body.decision !== "confirm" && req.body.decision !== "reject")
        return res.redirect("/confirmations/" + entry.id);

    const save = db.transaction(() => {
        db.prepare(`INSERT INTO Irasu_patvirtinimai (Iraso_ID, Vartotojo_ID, Patvirtinta) VALUES (?, ?, ?)`).
        run(entry.id, req.session.userId, confirmed);

        if (confirmed) {
            db.prepare(`INSERT INTO Tasku_irasai (Vartotojo_ID, Taskai, Priezastis, Susijes_tipas, Susijes_ID) VALUES (?, 1, 'Entry confirmed', 'confirmation', ?)`).
            run(req.session.userId, entry.id);

            db.prepare(`UPDATE Vartotojai SET Taskai_is_viso = Taskai_is_viso + 1 WHERE id = ?`).
            run(req.session.userId);
        }
    });

    save();
    req.session.csrf = crypto.randomBytes(24).toString("hex");
    res.redirect("/confirmations");
});


module.exports = router;

