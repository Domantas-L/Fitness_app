const express = require("express");
const session = require("express-session");
const path = require("path");
const authRoutes = require("./routes/auth");
const homeRoutes = require("./routes/home");
const groupRoutes = require("./routes/groups");
const challengeRoutes = require("./routes/challenges");
const confirmationRoutes = require("./routes/confirmations");
const progressRoutes = require("./routes/progress");
const profileRoutes = require("./routes/profile");
const adminRoutes = require("./routes/admin");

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
app.get("/", (req, res) => res.redirect("/home"));
app.use(authRoutes);
app.use(homeRoutes);
app.use(groupRoutes);
app.use(challengeRoutes);
app.use(confirmationRoutes);
app.use(progressRoutes);
app.use(profileRoutes);
app.use(adminRoutes);

app.listen(3000, () => { console.log("http://localhost:3000") });

