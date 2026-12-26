
const { getAdmin } = require("./_lib/firebaseAdmin");

function getMatchTimestampIST(date, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) {
    throw new Error("Invalid match date.");
  }

  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(time || ""))) {
    throw new Error("Invalid match start time.");
  }

  const [year, month, day] = date.split("-").map(Number);
  const [hours, minutes] = time.split(":").map(Number);

  return Date.UTC(year, month - 1, day, hours - 5, minutes - 30);
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", process.env.ALLOWED_ORIGIN || "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");

  if (req.method === "OPTIONS") return res.status(204).end();

  if (!["GET", "POST"].includes(req.method)) {
    return res.status(405).json({ error: "Method not allowed." });
  }

  try {
    const authorization = req.headers.authorization || "";
    const token = authorization.startsWith("Bearer ")
      ? authorization.slice(7)
      : "";

    if (!token) {
      return res.status(401).json({ error: "Please sign in again." });
    }

    const admin = getAdmin();
    const decoded = await admin.auth().verifyIdToken(token);

    if (decoded.role !== "player" || !decoded.playerId) {
      return res.status(403).json({ error: "Player access required." });
    }

    const db = admin.firestore();

    const playerDoc = await db.collection("players").doc(decoded.playerId).get();

    if (!playerDoc.exists || !playerDoc.data().active) {
      return res.status(403).json({ error: "Player account is inactive." });
    }

    const matchId = String(
      req.method === "GET"
        ? req.query.matchId || ""
        : req.body?.matchId || ""
    ).trim();

    if (!matchId || matchId.length > 150) {
      return res.status(400).json({ error: "A valid match is required." });
    }

    const fixtureDoc = await db.collection("fixtures").doc(matchId).get();

    if (!fixtureDoc.exists) {
      return res.status(404).json({ error: "Match not found." });
    }

    const fixture = fixtureDoc.data();

    const predictionRef = db
      .collection("predictions")
      .doc(`${matchId}_${decoded.playerId}`);

    // GET: Return this player's own predictions only.
    if (req.method === "GET") {
      const predictionDoc = await predictionRef.get();
      const prediction = predictionDoc.exists ? predictionDoc.data() : {};

      return res.status(200).json({
        matchId,
        winner: prediction.winner || null,
        mom: prediction.mom || null
      });
    }

    // POST: Check that the match is still open.
    if (fixture.status !== "Scheduled") {
      return res.status(400).json({
        error: "Predictions are closed for this match."
      });
    }

    const startTimestamp = getMatchTimestampIST(
      fixture.date,
      fixture.startTime
    );

    if (Date.now() >= startTimestamp) {
      return res.status(400).json({
        error: "The match has started. Predictions are now locked."
      });
    }

    const body = req.body || {};
    const updates = {};

    // Validate winner only when the request includes it.
    if (Object.prototype.hasOwnProperty.call(body, "winner")) {
      const winner = String(body.winner || "").trim();

      if (![fixture.team1, fixture.team2].includes(winner)) {
        return res.status(400).json({
          error: "Select one of the two teams in this match."
        });
      }

      updates.winner = winner;
    }

    // Validate Man of the Match only when the request includes it.
    if (Object.prototype.hasOwnProperty.call(body, "mom")) {
      const mom = String(body.mom || "").trim();

      if (!mom) {
        return res.status(400).json({
          error: "Please select a Man of the Match."
        });
      }

      const squadSnapshot = await db
        .collection("teamSquads")
        .where("team", "in", [fixture.team1, fixture.team2])
        .get();

      const validPlayers = squadSnapshot.docs.map(doc =>
        String(doc.data().name || "").trim()
      );

      if (!validPlayers.includes(mom)) {
        return res.status(400).json({
          error: "Select a player from one of the two match squads."
        });
      }

      updates.mom = mom;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        error: "No prediction was provided."
      });
    }

    updates.matchId = matchId;
    updates.playerId = decoded.playerId;
    updates.updatedAt = admin.firestore.FieldValue.serverTimestamp();

    await predictionRef.set(updates, { merge: true });

    return res.status(200).json({
      message: "Prediction saved successfully.",
      ...updates,
      updatedAt: undefined
    });

  } catch (error) {
    console.error("Player prediction error:", error);

    if (
      error.message === "Invalid match date." ||
      error.message === "Invalid match start time."
    ) {
      return res.status(400).json({ error: error.message });
    }

    return res.status(500).json({
      error: "Unable to process your prediction right now."
    });
  }
};
