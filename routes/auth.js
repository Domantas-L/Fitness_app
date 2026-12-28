const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const db = require("../db/init");

const router = express.Router();
const loginAttemts = new Map();

function escapeHtml(value)
{
    return String(value).
    replaceAll("&","&amp;").
    replaceAll("<","&lt;").
    replaceAll(">","&gt;").
    replaceAll('"', "&quot;");
}

function RenderRegistrationErrors(req,res,error)
{
    if(!req.session.csrf)
        req.session.csrf = crypto.randomBytes(24).toString("hex");
    let html = fs.readFileSync(path.join(__dirname,"..","views","registration.html"),"utf8");
    html = html.replace("{{csrf}}", req.session.csrf);
    html = html.replace("{{error}}", error ? `<p class="error">${escapeHtml(error)}</p>` : "");
    res.send(html);
}

function RenderLoginErrors(req,res,error)
{
    if(!req.session.csrf)
        req.session.csrf = crypto.randomBytes(24).toString("hex");
    let html = fs.readFileSync(path.join(__dirname,"..","views","login.html"),"utf8");
    html = html.replace("{{csrf}}", req.session.csrf);
    html = html.replace("{{error}}", error ? `<p class="error">${escapeHtml(error)}</p>` : "");
    res.send(html);
}



router.get("/registration",(req,res)=> RenderRegistrationErrors(req,res,""));
router.get("/login",(req,res)=> RenderLoginErrors(req,res,""));



router.post("/registration",async(req,res)=>{
    if(!req.body.csrf||req.body.csrf!==req.session.csrf)
        return RenderRegistrationErrors(req,res,"The form expired. Please try again");
    const name = String(req.body.userName||"").trim();
    const email =String(req.body.email||"").trim().toLowerCase();
    const password =String(req.body.password||"");
    if(!name|| name.length>100) return RenderRegistrationErrors(req,res,"Enter your name");
    if(!email.includes("@")||email.length>255) return RenderRegistrationErrors(req,res,"Enter a valid email address");
    if(password.length<8) return RenderRegistrationErrors(req,res,"Password must be atleast 8 characters long");

    const existing = db.prepare("Select id FROM Vartotojai WHERE El_pastas =?").get(email);
    if(existing) return RenderRegistrationErrors(req,res,"This email is already registered");
    const hash = await bcrypt.hash(password,12);
    db.prepare("INSERT INTO Vartotojai (Vardas, El_pastas, Slaptazodis_hash) VALUES (?, ?, ?)").run(name, email, hash);

    req.session.csrf = crypto.randomBytes(24).toString("hex");
    res.redirect("/login");
});

router.post("/login", async (req,res)=>
{
    if(!req.body.csrf||req.body.csrf!==req.session.csrf)
        return RenderLoginErrors(req,res,"The form expired. Please try again");
    const email =String(req.body.email||"").trim().toLowerCase();
    const password =String(req.body.password||"");
    const attemts = loginAttemts.get(email)||{count:0,until:0};

    if(attemts.until>Date.now())
        return RenderLoginErrors(req,res,"Too many login attemts. Please try again later");
    const user = db.prepare("SELECT id, Vardas,Slaptazodis_hash FROM Vartotojai WHERE El_pastas =?").get(email);
    const ok = user && await bcrypt.compare(password,user.Slaptazodis_hash);
    if(!ok)
    {
        attemts.count++;
        if(attemts.count >=5)
        {
            attemts.until = Date.now()+10*60*1000;
            attemts.count =0;
        }
        loginAttemts.set(email,attemts);
        return RenderLoginErrors(req,res,"Invalid email or password");
    }
    loginAttemts.delete(email);
    req.session.regenerate((err)=>
    {
        if(err)
            return RenderLoginErrors(req,res,"Could not start a session");
        req.session.userId = user.id;
        req.session.userName=user.Vardas;
        req.session.csrf = crypto.randomBytes(24).toString("hex");
        res.redirect("/home");
    });
});

router.post("/logout",(req,res)=>
{
    if (!req.body.csrf || req.body.csrf !== req.session.csrf)
        return res.redirect("/login");
    req.session.destroy(() => res.redirect("/login"));
});


module.exports = router;

