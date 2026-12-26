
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

  return Date.UTC(
    year,
    month - 1,
    day,
    hours - 5,
    minutes - 30
  );
}

module.exports = async (req, res) => {
  res.setHeader(
    "Access-Control-Allow-Origin",
    process.env.ALLOWED_ORIGIN || "*"
  );
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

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

    const playerDoc = await db
      .collection("players")
      .doc(decoded.playerId)
      .get();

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

    const fixtureDoc = await db
      .collection("fixtures")
      .doc(matchId)
      .get();

    if (!fixtureDoc.exists) {
      return res.status(404).json({ error: "Match not found." });
    }

    const fixture = fixtureDoc.data();

    const predictionRef = db
      .collection("predictions")
      .doc(`${matchId}_${decoded.playerId}`);

    // GET: Return only this player's prediction.
    if (req.method === "GET") {
      const predictionDoc = await predictionRef.get();

      return res.status(200).json({
        matchId,
        winner: predictionDoc.exists
          ? predictionDoc.data().winner || null
          : null
      });
    }

    // POST: Save or update the winner prediction.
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
        error: "The match has started. Winner predictions are now locked."
      });
    }

    const winner = String(req.body?.winner || "").trim();

    if (![fixture.team1, fixture.team2].includes(winner)) {
      return res.status(400).json({
        error: "Select one of the two teams in this match."
      });
    }

    await predictionRef.set(
      {
        matchId,
        playerId: decoded.playerId,
        winner,
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      },
      { merge: true }
    );

    return res.status(200).json({
      message: "Winner prediction saved successfully.",
      winner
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
