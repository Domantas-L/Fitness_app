const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");

// On a server DB_PATH points to the persistent disk.
const dbPath = process.env.DB_PATH || path.join(__dirname, "..", "FitQuest.db");
const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.pragma("busy_timeout = 5000");

const hasUsers = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'Vartotojai'").get();
if (hasUsers)
    addAutoincrement(["Vartotojai", "Issukiai", "Progreso_irasai"]);

// Every statement uses IF NOT EXISTS, so this also adds missing tables and indexes.
db.exec(fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"));
db.pragma("foreign_keys = ON");

// Without AUTOINCREMENT SQLite can give a deleted row's id to a new row.
// SQLite cannot add it to an existing table, so old tables are rebuilt once.
function addAutoincrement(tables) {
    const readSql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?");
    const outdated = tables
        .map((name) => ({ name, sql: readSql.get(name).sql }))
        .filter((table) => !/AUTOINCREMENT/i.test(table.sql));
    if (!outdated.length) return;

    const backupPath = path.join(path.dirname(dbPath), `FitQuest.backup-${Date.now()}.db`);
    db.prepare("VACUUM INTO ?").run(backupPath);

    db.pragma("foreign_keys = OFF");
    db.transaction(() => {
        for (const { name, sql } of outdated) {
            const newSql = sql
                .replace(name, () => name + "_new")
                .replace(/id INTEGER PRIMARY KEY/i, "id INTEGER PRIMARY KEY AUTOINCREMENT");
            db.exec(newSql);
            db.exec(`INSERT INTO ${name}_new SELECT * FROM ${name}`);
            db.exec(`DROP TABLE ${name}`);
            db.exec(`ALTER TABLE ${name}_new RENAME TO ${name}`);
        }
        if (db.pragma("foreign_key_check").length)
            throw new Error("Database upgrade failed: foreign keys do not match.");
    })();
    console.log("Database upgraded. Backup: " + path.basename(backupPath));
}

module.exports = db;
