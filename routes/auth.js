const express = require("express");
const bcrypt = require("bcryptjs");
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const db = require("../db/init");
const { SqliteLimitStore } = require("../db/limits");
const { escapeHtml, errorHtml, renderView } = require("./layout");
const { rotateCsrf, ensureCsrf, csrfIsValid } = require("./common");
const twoFactor = require("../db/twofactor");
const router = express.Router();

// Compared when the email does not exist, so that both answers take the same time.
const dummyHash = bcrypt.hashSync("no such user", 12);

function readEmail(req) {
    return String(req.body.email || "").trim().toLowerCase();
}

function passwordError(password) {
    if (password.length < 8)
        return "Password must be at least 8 characters long";
    // bcrypt ignores everything after 72 bytes.
    if (Buffer.byteLength(password) > 72)
        return "Password is too long";
    return "";
}

function renderRegistration(req, res, error) {
    renderView(req, res, "registration.html", { csrf: escapeHtml(ensureCsrf(req)), error: errorHtml(error) });
}

function renderLogin(req, res, error) {
    renderView(req, res, "login.html", { csrf: escapeHtml(ensureCsrf(req)), error: errorHtml(error) });
}

// The limiters count a request before the password is checked,
// so parallel requests cannot get past the limit. A successful login is not counted.
function loginLimiter(name, limit, keyGenerator) {
    return rateLimit({
        windowMs: 10 * 60 * 1000,
        limit,
        store: new SqliteLimitStore(name),
        keyGenerator,
        skipSuccessfulRequests: true,
        legacyHeaders: false,
        handler: (req, res) => {
            res.status(429);
            renderLogin(req, res, "Too many login attempts. Please try again later");
        }
    });
}

const loginByIp = loginLimiter("login-ip", 30, (req) => ipKeyGenerator(req.ip));
// The IP is part of the key, so a stranger cannot lock somebody else's account.
const loginByAccount = loginLimiter("login-account", 5, (req) => ipKeyGenerator(req.ip) + "|" + readEmail(req).slice(0, 255));

const registrationLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 20,
    store: new SqliteLimitStore("registration"),
    legacyHeaders: false,
    handler: (req, res) => {
        res.status(429);
        renderRegistration(req, res, "Too many registrations. Please try again later");
    }
});

router.get("/registration", (req, res) => renderRegistration(req, res, ""));

router.get("/login", (req, res) => renderLogin(req, res, ""));

router.post("/registration", registrationLimiter, async (req, res) => {
    if (!csrfIsValid(req))
        return renderRegistration(req, res, "The form expired. Please try again");
    const name = String(req.body.userName || "").trim();
    const email = readEmail(req);
    const password = String(req.body.password || "");
    if (!name || name.length > 100)
        return renderRegistration(req, res, "Enter your name");
    if (!email.includes("@") || email.length > 255)
        return renderRegistration(req, res, "Enter a valid email address");
    const badPassword = passwordError(password);
    if (badPassword)
        return renderRegistration(req, res, badPassword);

    const hash = await bcrypt.hash(password, 12);
    const created = db.prepare("INSERT INTO Vartotojai (Vardas, El_pastas, Slaptazodis_hash) VALUES (?, ?, ?) ON CONFLICT (El_pastas) DO NOTHING")
        .run(name, email, hash);
    if (!created.changes)
        return renderRegistration(req, res, "This email is already registered");

    rotateCsrf(req);
    res.redirect("/login");
});

router.post("/login", loginByIp, loginByAccount, async (req, res, next) => {
    if (!csrfIsValid(req)) {
        res.status(403);
        return renderLogin(req, res, "The form expired. Please try again");
    }

    const user = db.prepare("SELECT id, Slaptazodis_hash FROM Vartotojai WHERE El_pastas = ?").get(readEmail(req));
    const matches = await bcrypt.compare(String(req.body.password || ""), user ? user.Slaptazodis_hash : dummyHash);
    if (!user || !matches) {
        res.status(401);
        return renderLogin(req, res, "Invalid email or password");
    }

    req.session.regenerate((err) => {
        if (err) return next(err);
        rotateCsrf(req);
        if (twoFactor.isEnabled(user.id)) {
            req.session.pendingUserId = user.id;
            req.session.pendingUntil = Date.now() + 5 * 60 * 1000;
            return res.redirect("/login/code");
        }
        req.session.userId = user.id;
        res.redirect("/home");
    });
});

router.post("/logout", (req, res) => {
    if (!csrfIsValid(req))
        return res.redirect("/login");
    req.session.destroy(() => res.redirect("/home"));
});

module.exports = router;
module.exports.passwordError = passwordError;
