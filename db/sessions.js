const session = require("express-session");
const db = require("./init");

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

const selectSession = db.prepare("SELECT Duomenys FROM Sesijos WHERE id = ? AND Galioja_iki > ?");
const saveSession = db.prepare(`INSERT INTO Sesijos (id, Vartotojo_ID, Duomenys, Galioja_iki) VALUES (?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET Vartotojo_ID = excluded.Vartotojo_ID, Duomenys = excluded.Duomenys, Galioja_iki = excluded.Galioja_iki`);
const extendSession = db.prepare("UPDATE Sesijos SET Galioja_iki = ? WHERE id = ? AND Galioja_iki < ?");
const deleteSession = db.prepare("DELETE FROM Sesijos WHERE id = ?");
const deleteUserSessions = db.prepare("DELETE FROM Sesijos WHERE Vartotojo_ID = ?");
const deleteExpired = db.prepare("DELETE FROM Sesijos WHERE Galioja_iki <= ?");

function run(callback, action) {
    let result;
    try {
        result = action();
    } catch (err) {
        return callback && callback(err);
    }
    if (callback) callback(null, result);
}

class SqliteSessionStore extends session.Store {
    get(id, callback) {
        run(callback, () => {
            const row = selectSession.get(id, Date.now());
            return row ? JSON.parse(row.Duomenys) : null;
        });
    }

    set(id, data, callback) {
        run(callback, () => {
            saveSession.run(id, data.userId || null, JSON.stringify(data), Date.now() + SESSION_MS);
        });
    }

    // Written at most once an hour, so that page views do not write to the database.
    touch(id, data, callback) {
        run(callback, () => {
            const expires = Date.now() + SESSION_MS;
            extendSession.run(expires, id, expires - HOUR_MS);
        });
    }

    destroy(id, callback) {
        run(callback, () => { deleteSession.run(id); });
    }
}

function destroyUserSessions(userId) {
    deleteUserSessions.run(userId);
}

deleteExpired.run(Date.now());
setInterval(() => deleteExpired.run(Date.now()), HOUR_MS).unref();

module.exports = { SqliteSessionStore, SESSION_MS, destroyUserSessions };
