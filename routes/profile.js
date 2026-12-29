const express = require("express");
const bcrypt = require("bcryptjs");
const { rateLimit } = require("express-rate-limit");
const db = require("../db/init");
const { SqliteLimitStore } = require("../db/limits");
const { syncLevel } = require("../db/points");
const { destroyUserSessions } = require("../db/sessions");
const { escapeHtml, errorHtml, renderView } = require("./layout");
const { MAX_TEXT, requireLogin, rotateCsrf, ensureCsrf, csrfIsValid, readText } = require("./common");
const { passwordError } = require("./auth");

const router = express.Router();

function renderProfile(req, res, error, result) {
    const level = syncLevel(req.session.userId);
    const user = db.prepare(`SELECT Vardas, El_pastas, Aprasymas, Taskai_is_viso FROM Vartotojai WHERE id = ?`)
        .get(req.session.userId);

    renderView(req, res, "profile.html", {
        level,
        points: user.Taskai_is_viso,
        name: escapeHtml(user.Vardas),
        email: escapeHtml(user.El_pastas),
        about: escapeHtml(user.Aprasymas || ""),
        csrf: escapeHtml(ensureCsrf(req)),
        error: errorHtml(error),
        result: result ? `<p class="muted">${escapeHtml(result)}</p>` : ""
    });
}

// Only wrong current passwords (401) are counted.
const passwordLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: 5,
    store: new SqliteLimitStore("password"),
    keyGenerator: (req) => "user-" + req.session.userId,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (req, res) => res.statusCode !== 401,
    legacyHeaders: false,
    handler: (req, res) => {
        res.status(429);
        renderProfile(req, res, "Too many attempts. Please try again later.", "");
    }
});

router.get("/profile", requireLogin, (req, res) => {
    renderProfile(req, res, "", "");
});

router.post("/profile", requireLogin, passwordLimiter, async (req, res, next) => {
    if (!csrfIsValid(req))
        return renderProfile(req, res, "The form expired. Please try again.", "");

    const userId = req.session.userId;
    const name = String(req.body.name || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const about = readText(req.body.about);
    const password = String(req.body.password || "");

    if (!name || name.length > 100)
        return renderProfile(req, res, "Enter your name.", "");
    if (!email.includes("@") || email.length > 255)
        return renderProfile(req, res, "Enter a valid email.", "");
    if (about.length > MAX_TEXT)
        return renderProfile(req, res, "The description is too long.", "");
    if (password && passwordError(password))
        return renderProfile(req, res, passwordError(password) + ".", "");

    const user = db.prepare("SELECT El_pastas, Slaptazodis_hash FROM Vartotojai WHERE id = ?").get(userId);
    let hash = user.Slaptazodis_hash;

    if (password || email !== user.El_pastas) {
        if (!await bcrypt.compare(String(req.body.currentPassword || ""), user.Slaptazodis_hash)) {
            res.status(401);
            return renderProfile(req, res, "Enter your current password to change the email or password.", "");
        }
        if (password)
            hash = await bcrypt.hash(password, 12);
    }

    const taken = db.prepare("SELECT id FROM Vartotojai WHERE El_pastas = ? AND id <> ?").get(email, userId);
    if (taken)
        return renderProfile(req, res, "This email is already registered.", "");

    db.prepare(`UPDATE Vartotojai SET Vardas = ?, El_pastas = ?, Aprasymas = ?, Slaptazodis_hash = ? WHERE id = ?`)
        .run(name, email, about, hash, userId);

    if (!password) {
        rotateCsrf(req);
        return renderProfile(req, res, "", "Profile saved.");
    }

    // A new password signs out every other device.
    destroyUserSessions(userId);
    req.session.regenerate((err) => {
        if (err) return next(err);
        req.session.userId = userId;
        rotateCsrf(req);
        renderProfile(req, res, "", "Profile saved. Other devices were signed out.");
    });
});

module.exports = router;
