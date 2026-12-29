const db = require("./init");

function levelFromPoints(points) {
    return Math.floor(Number(points) / 50) + 1;
}

function syncLevel(userId) {
    const user = db.prepare("SELECT Taskai_is_viso, Lygis FROM Vartotojai WHERE id = ?").get(userId);
    if (!user)
        return 1;
    const level = levelFromPoints(user.Taskai_is_viso);
    if (level !== user.Lygis)
        db.prepare("UPDATE Vartotojai SET Lygis = ? WHERE id = ?").run(level, userId);
    return level;
}

function addPoints(userId, points, reason, relatedType, relatedId) {
    db.prepare(`INSERT INTO Tasku_irasai (Vartotojo_ID, Taskai, Priezastis, Susijes_tipas, Susijes_ID) VALUES (?,?,?,?,?)`)
        .run(userId, points, reason, relatedType, relatedId);

    db.prepare(`UPDATE Vartotojai SET Taskai_is_viso = Taskai_is_viso + ? WHERE id = ?`)
        .run(points, userId);

    return syncLevel(userId);
}

// Catalog challenges have no group, so nobody can confirm them and every entry counts.
// In a group an entry counts when more members confirmed it than rejected it.
function countedProgress(challenge, userId) {
    const onlyConfirmed = challenge.Grupes_ID
        ? `AND (SELECT COALESCE(SUM(CASE WHEN t.Patvirtinta = 1 THEN 1 ELSE -1 END), 0)
             FROM Irasu_patvirtinimai t WHERE t.Iraso_ID = p.id) > 0`
        : "";
    return db.prepare(`
        SELECT COALESCE(SUM(p.Kiekis), 0) AS done, MAX(p.Veiklos_data) AS lastDate
        FROM Progreso_irasai p
        WHERE p.Issukio_ID = ? AND p.Vartotojo_ID = ? ${onlyConfirmed}
    `).get(challenge.id, userId);
}

// Call inside a transaction, after an entry or a confirmation is saved.
function updateCompletion(challengeId, userId, afterRejection) {
    const challenge = db.prepare("SELECT id, Grupes_ID, Tikslo_kiekis, Tasku_verte FROM Issukiai WHERE id = ?").get(challengeId);
    const participant = db.prepare("SELECT id, Ivykdymo_data FROM Issukiu_dalyviai WHERE Issukio_ID = ? AND Vartotojo_ID = ?")
        .get(challengeId, userId);
    if (!challenge || !participant) return;

    const progress = countedProgress(challenge, userId);
    // The small margin covers rounding, for example 0.7 + 0.1.
    const reached = progress.done + 1e-9 >= challenge.Tikslo_kiekis;
    const setDate = db.prepare("UPDATE Issukiu_dalyviai SET Ivykdymo_data = ? WHERE id = ?");
    // The points log also stops a second award after leaving and rejoining the group.
    const awarded = db.prepare(`SELECT COALESCE(SUM(Taskai), 0) AS n FROM Tasku_irasai
        WHERE Vartotojo_ID = ? AND Susijes_tipas = 'challenge' AND Susijes_ID = ?`).get(userId, challengeId).n;

    if (reached && !participant.Ivykdymo_data) {
        setDate.run(progress.lastDate, participant.id);
        if (awarded <= 0 && challenge.Tasku_verte > 0)
            addPoints(userId, challenge.Tasku_verte, "Challenge completed", "challenge", challengeId);
    } else if (afterRejection && !reached && participant.Ivykdymo_data) {
        setDate.run(null, participant.id);
        if (awarded > 0)
            addPoints(userId, -awarded, "Entry rejected", "challenge", challengeId);
    }
}

module.exports = { levelFromPoints, syncLevel, addPoints, countedProgress, updateCompletion };
