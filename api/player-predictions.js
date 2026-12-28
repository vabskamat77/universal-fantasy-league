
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

function isPlayoffMatch(fixture) {
  const matchNumber = Number(fixture.matchNumber);
  return matchNumber >= 71 && matchNumber <= 74;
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

// Planned matches are not accessible for player predictions.
if (fixture.status === "Planned") {
  return res.status(403).json({
    error: "This match is not yet available for predictions."
  });
}
    
    const predictionRef = db
      .collection("predictions")
      .doc(`${matchId}_${decoded.playerId}`);

    // GET: Return this player's own predictions.
    if (req.method === "GET") {
      const predictionDoc = await predictionRef.get();
      const usageDoc = await db
  .collection("playerPowerplayUsage")
  .doc(decoded.playerId)
  .get();

const powerplayUsed = usageDoc.exists
  ? Number(usageDoc.data().usedCount || 0)
  : 0;

const settingsDoc = await db
  .collection("leagueSettings")
  .doc("points")
  .get();

const powerplayLimit = settingsDoc.exists
  ? Number(settingsDoc.data().powerplayLimit ?? 5)
  : 5;
      const prediction = predictionDoc.exists ? predictionDoc.data() : {};

return res.status(200).json({
  matchId,
  winner: prediction.winner || null,
  mom: prediction.mom || null,
  impactPlayer: prediction.impactPlayer || null,
  score: Number.isInteger(prediction.score) ? prediction.score : null,
  powerplay: typeof prediction.powerplay === "boolean"
    ? prediction.powerplay
    : null,
  powerplayUsed,
  powerplayLimit,
powerplayRemaining: Math.max(0, powerplayLimit - powerplayUsed),
powerplayAvailable: powerplayUsed < powerplayLimit,
  lockWinnerMomPP: fixture.lockWinnerMomPP === true,
  lockScore: fixture.lockScore === true
});
    }  
const body = req.body || {};

const includesWinnerMomPP =
  Object.prototype.hasOwnProperty.call(body, "winner") ||
  Object.prototype.hasOwnProperty.call(body, "mom") ||
  Object.prototype.hasOwnProperty.call(body, "impactPlayer") ||
  Object.prototype.hasOwnProperty.call(body, "powerplay");

const includesScore =
  Object.prototype.hasOwnProperty.call(body, "score");

// Enforce administrator-controlled locks before processing any updates.
if (includesWinnerMomPP && fixture.lockWinnerMomPP === true) {
  return res.status(400).json({
    error: "Winner, Man of the Match and Powerplay predictions are locked by the administrator."
  });
}

if (includesScore && fixture.lockScore === true) {
  return res.status(400).json({
    error: "1st Innings Score prediction is locked by the administrator."
  });
}

const updates = {};

    // Score prediction is editable even after the match starts.
    if (Object.prototype.hasOwnProperty.call(body, "score")) {
      const rawScore = body.score;

      if (
        !/^\d{1,3}$/.test(String(rawScore)) ||
        !Number.isInteger(Number(rawScore)) ||
        Number(rawScore) < 0 ||
        Number(rawScore) > 999
      ) {
        return res.status(400).json({
          error: "Score must be a whole number between 0 and 999."
        });
      }

      updates.score = Number(rawScore);
    }

    // Winner and Man of the Match remain locked after match start.
const includesLockedPrediction =
  Object.prototype.hasOwnProperty.call(body, "winner") ||
  Object.prototype.hasOwnProperty.call(body, "mom") ||
  Object.prototype.hasOwnProperty.call(body, "impactPlayer") ||
  Object.prototype.hasOwnProperty.call(body, "powerplay");

    if (includesLockedPrediction) {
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
          error: "The match has started. Winner and Man of the Match predictions are now locked."
        });
      }
    }

    if (Object.prototype.hasOwnProperty.call(body, "winner")) {
      const winner = String(body.winner || "").trim();

      if (![fixture.team1, fixture.team2].includes(winner)) {
        return res.status(400).json({
          error: "Select one of the two teams in this match."
        });
      }

      updates.winner = winner;
    }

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

    // IMPACT PLAYER PREDICTION (PLAYOFFS ONLY)
if (Object.prototype.hasOwnProperty.call(body, "impactPlayer")) {
  if (!isPlayoffMatch(fixture)) {
    return res.status(400).json({
      error: "Impact Player predictions are only available for playoff matches."
    });
  }

  const impactPlayer = String(body.impactPlayer || "").trim();

  if (!impactPlayer) {
    return res.status(400).json({
      error: "Please select an Impact Player."
    });
  }

  const squadSnapshot = await db
    .collection("teamSquads")
    .where("team", "in", [fixture.team1, fixture.team2])
    .get();

  const validPlayers = squadSnapshot.docs.map(doc =>
    String(doc.data().name || "").trim()
  );

  if (!validPlayers.includes(impactPlayer)) {
    return res.status(400).json({
      error: "Select an Impact Player from one of the two match squads."
    });
  }

  updates.impactPlayer = impactPlayer;
}
    
 if (Object.prototype.hasOwnProperty.call(body, "powerplay")) {
  if (body.powerplay !== true) {
    return res.status(400).json({
      error: "Powerplay can only be submitted as Yes."
    });
  }

  const usageDoc = await db
    .collection("playerPowerplayUsage")
    .doc(decoded.playerId)
    .get();

  const powerplayUsed = usageDoc.exists
  ? Number(usageDoc.data().usedCount || 0)
  : 0;

const settingsDoc = await db
  .collection("leagueSettings")
  .doc("points")
  .get();

const powerplayLimit = settingsDoc.exists
  ? Number(settingsDoc.data().powerplayLimit ?? 5)
  : 5;

if (powerplayUsed >= powerplayLimit) {
  return res.status(400).json({
    error: `You have already used all ${powerplayLimit} Powerplays.`
  });
}

  updates.powerplay = true;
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

    const response = { message: "Prediction saved successfully." };

    if (Object.prototype.hasOwnProperty.call(updates, "winner")) {
      response.winner = updates.winner;
    }

    if (Object.prototype.hasOwnProperty.call(updates, "mom")) {
      response.mom = updates.mom;
    }

    if (Object.prototype.hasOwnProperty.call(updates, "impactPlayer")) {
  response.impactPlayer = updates.impactPlayer;
    }
    
    if (Object.prototype.hasOwnProperty.call(updates, "score")) {
      response.score = updates.score;
    }

  if (Object.prototype.hasOwnProperty.call(updates, "powerplay")) {
  response.powerplay = updates.powerplay;
    }
    return res.status(200).json(response);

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
