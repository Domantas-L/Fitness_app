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

function createInviteCode()
{
    return "FQ-"+ crypto.randomBytes(4).toString("hex").toUpperCase();
}

function renderNewGroup(req,res,error,result)
{
    if(!req.session.csrf)
        req.session.csrf=crypto.randomBytes(24).toString("hex");

    let html = fs.readFileSync(path.join(__dirname, "..", "views", "new-group.html"), "utf8");
    html = html.replace("{{csrf}}", escapeHtml(req.session.csrf));
    html = html.replace("{{error}}", error ? `<p class="error">${escapeHtml(error)}</p>` : "");
    html = html.replace("{{result}}", result || "");
    res.send(html);
}

router.get("/groups/new",requireLogin,(req,res)=>{
     renderNewGroup(req, res, "", "");
});

router.post("/groups/new",requireLogin,(req,res)=>{
     if (!req.body.csrf || req.body.csrf !== req.session.csrf)
        return renderNewGroup(req,res,"The form is expired. Please try again","");
    const name = String(req.body.name||"").trim();
    const description = String(req.body.description||"").trim();

    if(!name||name.length >100)
        return renderNewGroup(req,res,"Enter a group name","");
    let code = createInviteCode();

    while(db.prepare("SELECT id FROM Grupes WHERE Kvietimo_kodas =?").get(code))
    {
        code = createInviteCode();
    }

    const createGroup = db.transaction(() => {
    const group = db.prepare(`
      INSERT INTO Grupes (Savininko_ID, Pavadinimas, Aprasymas, Kvietimo_kodas)
      VALUES (?, ?, ?, ?)
    `).run(req.session.userId, name, description, code);

    db.prepare(`
      INSERT INTO Grupiu_nariai (Grupes_ID, Vartotojo_ID, Role)
      VALUES (?, ?, 'Administratorius')
    `).run(group.lastInsertRowid, req.session.userId);
  });


  createGroup();
  req.session.csrf = crypto.randomBytes(24).toString("hex");
  renderNewGroup(req,res,"",`<p class="panel">Group created. Invite code: <strong>${escapeHtml(code)}</strong></p>`);
});

module.exports = router;
