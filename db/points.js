const db = require("./init");

function levelFromPoints(points){
    return Math.floor(Number(points) / 50) + 1;
}

function syncLevel(userId)
{
    const user = db.prepare("SELECT Taskai_is_viso FROM Vartotojai WHERE id = ?").get(userId);
    if (!user) 
        return 1
    const level = levelFromPoints(user.Taskai_is_viso);
    db.prepare("UPDATE Vartotojai SET Lygis = ? WHERE id = ?").run(level, userId);
    return level;
}

function addPoints(userId, points, reason, relatedType, relatedId) {
    db.prepare(` INSERT INTO Tasku_irasai (Vartotojo_ID, Taskai, Priezastis, Susijes_tipas, Susijes_ID) VALUES (?,?,?,?,?)`).
    run(userId, points, reason, relatedType, relatedId);

    db.prepare(`UPDATE Vartotojai SET Taskai_is_viso = Taskai_is_viso + ? WHERE id = ?`).
    run(points, userId);

    return syncLevel(userId);
}

module.exports = { levelFromPoints, syncLevel, addPoints };