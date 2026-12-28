const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const db = require("../db/init");
const { syncLevel } = require("../db/points");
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

function RenderProfile(req, res, error, result) {
    const user = db.prepare(`SELECT Vardas, El_pastas, Aprasymas, Lygis, Taskai_is_viso FROM Vartotojai WHERE id = ?`)
        .get(req.session.userId);

    if (!user) 
        return res.redirect("/login");
    user.Lygis = syncLevel(req.session.userId);
    let html = fs.readFileSync(path.join(__dirname, "..", "views", "profile.html"), "utf8");
    html = html.replaceAll("{{level}}", String(user.Lygis));
    html = html.replaceAll("{{points}}", String(user.Taskai_is_viso));
    html = html.replaceAll("{{name}}", escapeHtml(user.Vardas));
    html = html.replaceAll("{{email}}", escapeHtml(user.El_pastas));
    html = html.replaceAll("{{about}}", escapeHtml(user.Aprasymas || ""));
    html = html.replaceAll("{{csrf}}", escapeHtml(ensureCsrf(req)));
    html = html.replace("{{error}}", error ? `<p class="error">${escapeHtml(error)}</p>` : "");
    html = html.replace("{{result}}", result ? `<p class="muted">${escapeHtml(result)}</p>` : "");
    res.send(html);
}

router.get("/profile", requireLogin, (req, res) => {
    renderProfile(req, res, "", "");
});

router.post("/profile", requireLogin, async (req, res) => {
    if (!req.body.csrf || req.body.csrf !== req.session.csrf)
        return renderProfile(req, res, "The form expired. Please try again.", "");

    const name = String(req.body.name || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const about = String(req.body.about || "").trim();
    const password = String(req.body.password || "");

    if (!name || name.length > 100)
        return renderProfile(req, res, "Enter your name.", "");
    if (!email.includes("@") || email.length > 255)
        return renderProfile(req, res, "Enter a valid email.", "");
    if (password && password.length < 8)
        return renderProfile(req, res, "Password must be at least 8 characters.", "");

    const taken = db.prepare("SELECT id FROM Vartotojai WHERE El_pastas = ? AND id <> ?").
    get(email, req.session.userId);

    if (taken)
        return renderProfile(req, res, "This email is already registered.", "");

    if (password) {
        const hash = await bcrypt.hash(password, 12);
        db.prepare(`UPDATE Vartotojai SET Vardas = ?, El_pastas = ?, Aprasymas = ?, Slaptazodis_hash = ? WHERE id = ?`).
        run(name, email, about, hash, req.session.userId);
    } 
    else {
        db.prepare(`UPDATE Vartotojai SET Vardas = ?, El_pastas = ?, Aprasymas = ? WHERE id = ?`).
        run(name, email, about, req.session.userId);
    }

    req.session.userName = name;
    req.session.csrf = crypto.randomBytes(24).toString("hex");
    renderProfile(req, res, "", "Profile saved.");
});

module.exports = router;