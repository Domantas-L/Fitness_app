const crypto = require("crypto");
const db = require("../db/init");

const PAGE_SIZE = 20;
const MAX_POINTS = 1000;
const MAX_TEXT = 1000;

function requireLogin(req, res, next) {
    if (!req.session.userId) return res.redirect("/login");
    if (!db.prepare("SELECT id FROM Vartotojai WHERE id = ?").get(req.session.userId))
        return req.session.destroy(() => res.redirect("/login"));
    next();
}

function rotateCsrf(req) {
    req.session.csrf = crypto.randomBytes(24).toString("hex");
}

function ensureCsrf(req) {
    if (!req.session.csrf) rotateCsrf(req);
    return req.session.csrf;
}

function csrfIsValid(req) {
    return typeof req.body.csrf === "string" && req.body.csrf !== "" && req.body.csrf === req.session.csrf;
}

// Browsers send a new line as two characters but count it as one for maxlength.
function readText(value) {
    return String(value || "").replaceAll("\r\n", "\n").trim();
}

function today() {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
}

function isDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + "T00:00:00Z");
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function challengeStatus(challenge) {
    const day = today();
    if (day < challenge.Pradzios_data) return "Upcoming";
    if (day > challenge.Pabaigos_data) return "Finished";
    return "Active";
}

function readChallengeForm(body) {
    return {
        name: String(body.name || "").trim(),
        description: readText(body.description),
        activity: String(body.activity || "").trim(),
        goal: Number(body.goal),
        unit: String(body.unit || "").trim(),
        start: String(body.start || ""),
        end: String(body.end || ""),
        points: Number(body.points)
    };
}

function challengeFormError(form) {
    if (!form.name || form.name.length > 100) return "Enter a challenge name.";
    if (form.description.length > MAX_TEXT) return "The description is too long.";
    if (!form.activity || form.activity.length > 50) return "Enter an activity.";
    if (!Number.isFinite(form.goal) || form.goal <= 0) return "Enter a goal greater than 0.";
    if (!form.unit || form.unit.length > 20) return "Enter a unit.";
    if (!isDate(form.start) || !isDate(form.end)) return "Enter valid dates.";
    if (form.end < form.start) return "End date must be on or after the start date.";
    if (!Number.isInteger(form.points) || form.points < 0 || form.points > MAX_POINTS)
        return `Enter points as a whole number from 0 to ${MAX_POINTS}.`;
    return "";
}

// Reads ?name=2 and returns the LIMIT/OFFSET values and the page links.
function paginate(req, total, name = "page", path = "") {
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const wanted = Number(req.query[name]);
    const page = Number.isInteger(wanted) ? Math.min(Math.max(wanted, 1), pages) : 1;

    function link(target, text) {
        const query = new URLSearchParams();
        for (const [key, value] of Object.entries(req.query))
            if (/^\w+$/.test(key) && /^\d+$/.test(String(value))) query.set(key, String(value));
        query.set(name, String(target));
        return `<a class="small-btn" href="${path}?${query.toString().replaceAll("&", "&amp;")}">${text}</a>`;
    }

    const links = pages === 1 ? "" : `<nav class="row pager" aria-label="Pages">
        ${page > 1 ? link(page - 1, "Previous") : "<span></span>"}
        <span class="muted">Page ${page} of ${pages}</span>
        ${page < pages ? link(page + 1, "Next") : "<span></span>"}
      </nav>`;

    return { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE, links };
}

module.exports = {
    MAX_TEXT, requireLogin, rotateCsrf, ensureCsrf, csrfIsValid, readText,
    today, isDate, challengeStatus, readChallengeForm, challengeFormError, paginate
};
