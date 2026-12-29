// Usage: npm run make-admin -- user@example.com
const fs = require("fs");
const path = require("path");

const envFile = path.join(__dirname, "..", ".env");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const db = require("./init");

const email = String(process.argv[2] || "").trim().toLowerCase();
const result = db.prepare("UPDATE Vartotojai SET Ar_Administratorius = 1 WHERE El_pastas = ?").run(email);
if (!result.changes) {
    console.error("User not found. Register first, then run: npm run make-admin -- user@example.com");
    process.exitCode = 1;
} else {
    console.log(email + " is now an administrator.");
}
