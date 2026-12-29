const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");

const db = new Database(path.join(__dirname, "..", "FitQuest.db"));
db.pragma("foreign_keys = ON");
db.pragma("journal_mode = WAL");
db.pragma("busy_timeout = 5000");

const hasUsers = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'Vartotojai'").get();
if (!hasUsers) {
    const schema = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
    db.exec(schema);
}

module.exports = db;