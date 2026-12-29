const express = require("express");
const session = require("express-session");
const path = require("path");
const authRoutes = require("./routes/auth");
const homeRoutes = require("./routes/home");
const groupRoutes = require("./routes/groups");
const challengeRoutes = require("./routes/challenges");
const confirmationRoutes = require("./routes/confirmation");
const progressRoutes = require("./routes/progress");
const profileRoutes = require("./routes/profile");
const adminRoutes = require("./routes/admin");

require("./db/init");

const app = express();

app.disable("x-powered-by");

app.use((req, res, next) => {
    res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'self'");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("X-Content-Type-Options", "nosniff");
    next();
});

app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));
app.use(session({
    secret: "fitquest-local-secret",
    resave: false,
    saveUninitialized: true,
    cookie: { httpOnly: true, sameSite: "lax" }
}));

app.get("/", (req, res) => res.redirect("/home"));
app.get("/robots.txt", (req, res) => {
    res.type("text/plain").send("User-agent: *\nDisallow:\n");
});

app.use(authRoutes);
app.use(homeRoutes);
app.use(groupRoutes);
app.use(challengeRoutes);
app.use(confirmationRoutes);
app.use(progressRoutes);
app.use(profileRoutes);
app.use(adminRoutes);

app.use((req, res) => {
    res.status(404).send("Page not found.");
});

app.listen(3000, () => { console.log("http://localhost:3000") });