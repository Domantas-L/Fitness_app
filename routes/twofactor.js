const express = require("express");
const bcrypt = require("bcryptjs");
const QRCode = require("qrcode");
const { generateURI } = require("otplib");
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const db = require("../db/init");
const { SqliteLimitStore } = require("../db/limits");
const twoFactor = require("../db/twofactor");
const { escapeHtml, errorHtml, renderView } = require("./layout");
const { requireLogin, rotateCsrf, ensureCsrf, csrfIsValid } = require("./common");


const router = express.Router();

function pendingUser(req)
{
    return req.session.pendingUntil>Date.now()? req.session.pendingUserId :null;
}

function renderCode(req,res,error)
{
    renderView(req, res, "login-code.html", { csrf: escapeHtml(ensureCsrf(req)), error: errorHtml(error) });
}

async function renderSettings(req,res,error) {
    const userId = req.session.userId;
    const enabled = twoFactor.isEnabled(userId);
    let setup ="";

    if(!enabled){
        const user = db.prepare("SELECT El_pastas FROM Vartotojai WHERE id =?").get(userId);
        const secret = twoFactor.getSetupSecret(userId);
        const qr = await QRCode.toDataURL(generateURI({ issuer: "FitQuest", label: user.El_pastas, secret }));

        setup = `<p>Scan the QR code with an authenticator app, then enter the code it shows.</p>
            <img src="${qr}" alt="QR code for the authenticator app" width="200" height="200">
            <p class="muted">Or enter this key by hand: ${escapeHtml(secret)}</p>`;
    }
    renderView(req,res,"two-factor.html",{
        status:enabled?"On":"Off",
        setup,
        action: enabled ? "/2fa/disable" : "/2fa/enable",
        button: enabled ? "Turn off" : "Turn on",
        csrf: escapeHtml(ensureCsrf(req)),
        error: errorHtml(error)
    });
}

function codeLimiter(name,getUserId,render)
{
    return rateLimit({
        windowMs: 10 * 60 * 1000,
        limit: 5,
        store: new SqliteLimitStore(name),
        keyGenerator: (req) => getUserId(req) ? "user-" + getUserId(req) : ipKeyGenerator(req.ip),
        skipSuccessfulRequests: true,
        requestWasSuccessful: (req, res) => res.statusCode !== 401,
        legacyHeaders: false,
        handler: (req, res) => {
            res.status(429);
            return render(req, res, "Too many attempts. Please try again later.");
        }
    });
}

const loginLimiter = codeLimiter("2fa-login",pendingUser,renderCode);

const settingsLimiter = codeLimiter("2fa-settings",(req)=> req.session.userId, renderSettings)

router.get("/login/code", (req, res) => {
    if (!pendingUser(req))
         return res.redirect("/login");
    renderCode(req, res, "");
});

router.post("/login/code", loginLimiter, (req, res, next) => {
    const userId = pendingUser(req);
    if (!userId) 
        return res.redirect("/login");
    if (!csrfIsValid(req)) 
        return renderCode(req, res, "The form expired. Please try again.");

    if (!twoFactor.checkCode(userId, req.body.code)) {
        res.status(401);
        return renderCode(req, res, "Wrong code.");
    }

    req.session.regenerate((err) => {
        if (err) return next(err);
        req.session.userId = userId;
        rotateCsrf(req);
        res.redirect("/home");
    });
});

router.get("/2fa", requireLogin, (req, res) => renderSettings(req, res, ""));

async function checkForm(req,res) {
    if(!csrfIsValid(req))
       {
        await renderSettings(req, res, "The form expired. Please try again.");
        return false;
       }
       const userId = req.session.userId;
       const user = db.prepare("SELECT Slaptazodis_hash FROM Vartotojai WHERE id = ?").get(userId);
       const passwordOk = await bcrypt.compare(String(req.body.password || ""), user.Slaptazodis_hash);
       if (!passwordOk || !twoFactor.checkCode(userId, req.body.code)) {
            res.status(401);
            await renderSettings(req, res, "Wrong password or code.");
            return false;
    }
    return true;
}

router.post("/2fa/enable", requireLogin, settingsLimiter, async (req, res) => {
    if (twoFactor.isEnabled(req.session.userId)) 
        return res.redirect("/2fa");
    if (!await checkForm(req, res)) 
        return;
    const codes = twoFactor.enable(req.session.userId);
    rotateCsrf(req);
    renderView(req, res, "backup-codes.html", {
        codes: codes.map((code) => `<li>${code.slice(0, 5)}-${code.slice(5)}</li>`).join("")
    });
});

router.post("/2fa/disable", requireLogin, settingsLimiter, async (req, res) => {
    if (!twoFactor.isEnabled(req.session.userId)) 
        return res.redirect("/2fa");
    if (!await checkForm(req, res)) 
        return;
    twoFactor.disable(req.session.userId);
    rotateCsrf(req);
    res.redirect("/2fa");
});

module.exports = router;