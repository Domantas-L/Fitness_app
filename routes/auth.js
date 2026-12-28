const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const db = require("../db/init");

const router = express.Router();
const loginAttempts = new Map();


// Paverčia tekstą saugiu HTML, kad į puslapį nepatektų kenksmingas kodas.
function escapeHtml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
}

// Parodo registracijos puslapį ir, jei reikia, klaidos pranešimą.

function rengerRegistration(req,res,error)
{
    if(!req.session.crsf)
        req.session.csrf = crypto.randomBytes(24).toString("hex");
    let html = fs.readFileSync(path.join(__dirname, "..", "views", "registration.html"), "utf8");
    html = html.replace("{{csrf}}", escapeHtml(req.session.csrf));
    html = html.replace("{{error}}", error ? `<p class="error">${escapeHtml(error)}</p>` : "");
    res.send(html);
}

function renderLogin(req,res,error)
{
     if (!req.session.csrf)
        req.session.csrf = crypto.randomBytes(24).toString("hex");
    let html = fs.readFileSync(path.join(__dirname, "..", "views", "login.html"), "utf8");
    html = html.replace("{{csrf}}", escapeHtml(req.session.csrf));
    html = html.replace("{{error}}", error ? `<p class="error">${escapeHtml(error)}</p>` : "");
    res.send(html);
}

router.get("/registration", (req, res) => renderRegistration(req, res, ""));

router.get("/login",(req,res) =>renderLogin(req,res,""));

router.post("/registration",async (req,res)=>{
    if (!req.body.csrf || req.body.csrf !== req.session.csrf)
        return renderRegistration(req, res, "The form expired. Please try again");
    const name = String(req.body.userName || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    if (!name || name.length > 100) 
        return renderRegistration(req, res, "Enter your name");
    if (!email.includes("@") || email.length > 255) 
        return renderRegistration(req, res, "Enter a valid email address");
    if (password.length < 8) 
        return renderRegistration(req, res, "Password must be at least 8 characters long");
    const existing = db.prepare("SELECT id FROM Vartotojai WHERE El_pastas =?").get(email);
    if(existing)
        return renderRegistration(req, res, "This email is already registered");
    const hash = await bcrypt.hash(password,12);
    db.prepare("INSERT INTO Vartotojai(Vardas, El_pastas,Slaptazodis_hashed VALUES(?,?,?)").
    run(name, email, hash);

    req.session.csrf = crypto.randomBytes(24).toString("hex");
    res.redirect("/login");
});

router.post("/login", async (req, res) => {
    if (!req.body.csrf || req.body.csrf !== req.session.csrf)
        return renderLogin(req, res, "The form expired. Please try again");

    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const attempts = loginAttempts.get(email) || { count: 0, until: 0 };

    if (attempts.until > Date.now())
        return renderLogin(req, res, "Too many login attempts. Please try again later");
    const user = db.prepare("SELECT id, Vardas, Slaptazodis_hash FROM Vartotojai WHERE El_pastas = ?").get(email);
    const ok = user && await bcrypt.compare(password, user.Slaptazodis_hash);
    if (!ok) {
        attempts.count++;
        if (attempts.count >= 5) {
            attempts.until = Date.now() + 10 * 60 * 1000;
            attempts.count = 0;
        }
        loginAttempts.set(email, attempts);
        return renderLogin(req, res, "Invalid email or password");
    }

    loginAttempts.delete(email);
    req.session.regenerate((err) => {
        if (err) return renderLogin(req, res, "Could not start a session");
        req.session.userId = user.id;
        req.session.userName = user.Vardas;
        req.session.csrf = crypto.randomBytes(24).toString("hex");
        res.redirect("/home");
    });
});

router.post("/logout", (req, res) => {
    if (!req.body.csrf || req.body.csrf !== req.session.csrf)
        return res.redirect("/login");
    req.session.destroy(() => res.redirect("/login"));
});

module.exports = router;