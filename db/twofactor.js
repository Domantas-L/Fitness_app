const crypto = require("crypto");
const { generateSecret, verifySync } = require("otplib");
const db = require("./init");

if (!/^[0-9a-f]{64}$/i.test(process.env.TFA_KEY || ""))
    throw new Error("Set TFA_KEY in .env (64 hex characters).");
const key = Buffer.from(process.env.TFA_KEY,"hex");

db.exec(`CREATE TABLE IF NOT EXISTS D_faktoriu_authen(
    Vartotojo_ID INTEGER PRIMARY KEY,
    Paslaptis TEXT NOT NULL,
    Ijungta BOOLEAN NOT NULL DEFAULT 0,
    Paskutinis_zingsnis INTEGER NOT NULL DEFAULT 0,
     FOREIGN KEY (Vartotojo_ID) REFERENCES Vartotojai(id) ON DELETE CASCADE
);
    CREATE TABLE IF NOT EXISTS Atsarginiai_kodai(
    Vartotojo_ID INTEGER NOT NULL,
    Kodo_hash TEXT NOT NULL,
    PRIMARY KEY (Vartotojo_ID, Kodo_hash),
    FOREIGN KEY (Vartotojo_ID) REFERENCES Vartotojai(id) ON DELETE CASCADE
);`);


function encrypt(text)
{
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm",key,iv);
    const data = Buffer.concat([cipher.update(text,"utf8"),cipher.final()]);

     return [iv, cipher.getAuthTag(), data].map((part) => part.toString("hex")).join(".");
}

function decrypt(value)
{
    const [iv, tag, data] = value.split(".").map((part) => Buffer.from(part, "hex"));

    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });

    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

function hashBackupCode(code)
{
    return crypto.createHmac("sha256",key).update(code).digest("hex");
}

function getRow(userId)
{
    return db.prepare("SELECT * FROM D_faktoriu_authen WHERE Vartotojo_ID =?").get(userId);
}

function isEnabled(userId)
{
    const row = getRow(userId);
    return Boolean(row&&row.Ijungta);
}

function getSetupSecret(userId)
{
    const row = getRow(userId);
    if(row)
        return decrypt(row.Paslaptis);
    const secret = generateSecret();
    db.prepare("INSERT INTO D_faktoriu_authen(Vartotojo_ID, Paslaptis) VALUES(?,?)").run(userId,encrypt(secret));
    return secret;
}

function checkAppCode(userId,code)
{
    const row = getRow(userId);
    if (!row || !/^\d{6}$/.test(code)) 
        return false;
    const result = verifySync({secret:decrypt(row.Paslaptis),token:code,epochTolerance:30});
    if(!result.valid)
        return false;
    return db.prepare("UPDATE D_faktoriu_authen SET Paskutinis_zingsnis = ? WHERE Vartotojo_ID = ? AND Paskutinis_zingsnis < ?")
        .run(result.timeStep, userId, result.timeStep).changes === 1;
}

// Accepts a code from the app or a backup code. A used backup code is deleted.
function checkCode(userId, input)
{
    const code = String(input || "").replace(/[\s-]/g, "").toLowerCase();
    if (checkAppCode(userId, code))
        return true;
    return db.prepare("DELETE FROM Atsarginiai_kodai WHERE Vartotojo_ID = ? AND Kodo_hash = ?")
        .run(userId, hashBackupCode(code)).changes === 1;
}

function enable(userId)
{
    const codes = Array.from({ length: 8 }, () => crypto.randomBytes(5).toString("hex"));

    db.transaction(()=>{
        db.prepare("DELETE FROM Atsarginiai_kodai WHERE Vartotojo_ID = ?").run(userId);
        for(const code of codes)
        {
            db.prepare("INSERT INTO Atsarginiai_kodai (Vartotojo_ID, Kodo_hash) VALUES (?, ?)").run(userId, hashBackupCode(code));
        }
        db.prepare("UPDATE D_faktoriu_authen SET Ijungta = 1 WHERE Vartotojo_ID = ?").run(userId);
    })();

    return codes;
}

function disable(userId) {
    db.transaction(() => {
        db.prepare("DELETE FROM Atsarginiai_kodai WHERE Vartotojo_ID = ?").run(userId);
        db.prepare("DELETE FROM D_faktoriu_authen WHERE Vartotojo_ID = ?").run(userId);
    })();
}

module.exports = { isEnabled, getSetupSecret, checkCode, enable, disable };