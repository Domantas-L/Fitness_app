const db = require("./init");

db.exec(`CREATE TABLE IF NOT EXISTS Ribojimai(
    Raktas VARCHAR(400) PRIMARY KEY,
    Kiekis INTEGER NOT NULL,
    Galioja_iki INTEGER NOT NULL
)`);

const hit = db.prepare(`INSERT INTO Ribojimai (Raktas, Kiekis, Galioja_iki) VALUES (@key, 1, @reset)
    ON CONFLICT (Raktas) DO UPDATE SET
        Kiekis = CASE WHEN Galioja_iki <= @now THEN 1 ELSE Kiekis + 1 END,
        Galioja_iki = CASE WHEN Galioja_iki <= @now THEN @reset ELSE Galioja_iki END
    RETURNING Kiekis, Galioja_iki`);
const undo = db.prepare("UPDATE Ribojimai SET Kiekis = Kiekis - 1 WHERE Raktas = ? AND Kiekis > 0");
const remove = db.prepare("DELETE FROM Ribojimai WHERE Raktas = ?");
const removeExpired = db.prepare("DELETE FROM Ribojimai WHERE Galioja_iki <= ?");

class SqliteLimitStore {
    constructor(prefix) {
        this.prefix = prefix + ":";
        this.localKeys = false;
    }
    init(options) {
        this.windowMs = options.windowMs;
    }
    increment(key) {
        const now = Date.now();
        const row = hit.get({ key: this.prefix + key, now, reset: now + this.windowMs });
        return { totalHits: row.Kiekis, resetTime: new Date(row.Galioja_iki) };
    }
    decrement(key) {
        undo.run(this.prefix + key);
    }
    resetKey(key) {
        remove.run(this.prefix + key);
    }
}

setInterval(() => removeExpired.run(Date.now()), 60 * 60 * 1000).unref();

module.exports = { SqliteLimitStore };
