const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const net = require("net");

const envFile = path.join(__dirname, ".env");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const express = require("express");
const session = require("express-session");
const compression = require("compression");
const { SqliteSessionStore, SESSION_MS } = require("./db/sessions");
const authRoutes = require("./routes/auth");
const homeRoutes = require("./routes/home");
const groupRoutes = require("./routes/groups");
const challengeRoutes = require("./routes/challenges");
const confirmationRoutes = require("./routes/confirmation");
const progressRoutes = require("./routes/progress");
const profileRoutes = require("./routes/profile");
const adminRoutes = require("./routes/admin");
const twoFactorRoutes = require("./routes/twofactor");

const production = process.env.NODE_ENV === "production";
const port = Number(process.env.PORT) || 3000;

if (production && !process.env.SESSION_SECRET)
    throw new Error("Set SESSION_SECRET before starting in production.");
// In development a random secret is enough; users are signed out on restart.
const sessionSecret = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");

const app = express();

app.disable("x-powered-by");
// Number of proxies in front of the app. Needed for HTTPS cookies and for limits by IP.
if (process.env.TRUST_PROXY)
    app.set("trust proxy", Number(process.env.TRUST_PROXY));

// Some hosts (Railway) put the real visitor IP in their own header, for example X-Real-IP.
// X-Forwarded-For can be faked there, so it is replaced with that value.
if (process.env.CLIENT_IP_HEADER) {
    const header = process.env.CLIENT_IP_HEADER.toLowerCase();
    app.set("trust proxy", 1);
    app.use((req, res, next) => {
        const ip = String(req.headers[header] || "").trim();
        if (net.isIP(ip)) req.headers["x-forwarded-for"] = ip;
        else delete req.headers["x-forwarded-for"];
        next();
    });
}

app.use((req, res, next) => {
    res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; form-action 'self'; base-uri 'self'");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    if (production)
        res.setHeader("Strict-Transport-Security", "max-age=31536000");
    next();
});

app.use(compression());
app.use(express.static(path.join(__dirname, "public"), { maxAge: production ? "1d" : 0 }));
app.get("/robots.txt", (req, res) => {
    res.type("text/plain").send("User-agent: *\nDisallow:\n");
});

app.use(express.urlencoded({ extended: false, limit: "20kb" }));
app.use((req, res, next) => {
    if (!req.body) req.body = {};
    // Pages contain personal data, so browsers and proxies must not store them.
    res.setHeader("Cache-Control", "no-store");
    next();
});
app.use(session({
    name: "fitquest.sid",
    secret: sessionSecret,
    store: new SqliteSessionStore(),
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: "lax", secure: production, maxAge: SESSION_MS }
}));

app.get("/", (req, res) => res.redirect("/home"));

app.use(authRoutes);
app.use(twoFactorRoutes);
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

app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error(err);
    res.status(status).send(status === 500 ? "Something went wrong. Please try again later." : "The request is not valid.");
});

app.listen(port, () => { console.log(`http://localhost:${port}`); });
