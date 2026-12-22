const express = require("express");
const session = require("express-session");
const path = require("path");
const authRoutes = require("./routes/auth");
require("./db/init");

const app = express();

app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));
app.use(session({
    secret: "fitquest-local-secret",
    resave: false,
    saveUninitialized: true,
    cookie: { httpOnly: true, sameSite: "lax" }
}));

app.use((req, res, next) => {
    res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self'");
    next();
});
app.get("/", (req, res) => res.redirect("/registration"));

app.get("/home", (req, res) => {
  if (!req.session.userId) return res.redirect("/login");
  const name = String(req.session.userName || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
  res.send(`
    <h1>Hello, ${name}</h1>
    <form method="post" action="/logout">
      <input type="hidden" name="csrf" value="${req.session.csrf}">
      <button type="submit">Sign out</button>
    </form>
  `);
});

app.use(authRoutes);

app.listen(3000, () => { console.log("http://localhost:3000") });

