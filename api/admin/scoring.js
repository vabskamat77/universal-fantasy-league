
const { getAdmin } = require("../_lib/firebaseAdmin");

async function requireAdmin(req, admin) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";

  if (!token) throw new Error("UNAUTHORIZED");

  const decoded = await admin.auth().verifyIdToken(token);

  if (decoded.admin !== true && decoded.role !== "admin") {
    throw new Error("FORBIDDEN");
  }
}

function badRequest(message) {
  const error = new Error(message);
  error.statusCode = 400;
  throw error;
}

function setting(points, key, fallback) {
  const value = Number(points[key]);
  return Number.isFinite(value) ? value : fallback;
}

function isPlayoffMatch(fixture) {
  const matchNumber = Number(fixture.matchNumber);
  return matchNumber >= 71 && matchNumber <= 74;
}


function calculateScore(prediction, fixture, points, manualOverrides) {
  prediction = prediction || {};
  manualOverrides = manualOverrides || {};

  const playoff = isPlayoffMatch(fixture);

  const predictedWinner = String(prediction.winner || "").trim();
  const predictedMom = String(prediction.mom || "").trim();
  const predictedImpactPlayer = String(prediction.impactPlayer || "").trim();

  const predictedScore =
    prediction.score === "" || prediction.score == null
      ? null
      : Number(prediction.score);

  const actualWinner = String(fixture.winningTeam || "").trim();
  const actualMom = String(fixture.manOfTheMatch || "").trim();
  const actualScore = Number(fixture.innings1.runs);

  const winnerCorrect =
    !!predictedWinner && predictedWinner === actualWinner;

  const momCorrect =
    !!predictedMom && predictedMom === actualMom;

  const hasScore =
    predictedScore !== null && Number.isFinite(predictedScore);

  const exactScore =
    hasScore && predictedScore === actualScore;

  const difference = hasScore
    ? Math.abs(predictedScore - actualScore)
    : null;

  let winnerPoints = playoff
    ? (winnerCorrect ? 40 : -20)
    : !predictedWinner
      ? setting(points, "winnerNoPrediction", -10)
      : winnerCorrect
        ? setting(points, "winnerCorrect", 20)
        : setting(points, "winnerIncorrect", -10);

  let momPoints = playoff
    ? (momCorrect ? 100 : 0)
    : !predictedMom
      ? setting(points, "momNoPrediction", 0)
      : momCorrect
        ? setting(points, "momCorrect", 50)
        : setting(points, "momIncorrect", 0);

  let scorePoints = 0;

  if (!hasScore) {
    scorePoints = playoff ? 0 : setting(points, "scoreNoPrediction", 0);
  } else if (difference === 0) {
    scorePoints = playoff ? 100 : setting(points, "scoreExact", 50);
  } else if (difference <= 5) {
    scorePoints = playoff ? 40 : setting(points, "scoreRange5", 20);
  } else if (difference <= 10) {
    scorePoints = playoff ? 20 : setting(points, "scoreRange10", 10);
  } else if (difference <= 15) {
    scorePoints = playoff ? 10 : setting(points, "scoreRange15", 5);
  } else {
    scorePoints = playoff ? 0 : setting(points, "scoreOutside", 0);
  }

  let bonusPoints =
    winnerCorrect && momCorrect && exactScore
      ? (playoff ? 250 : setting(points, "perfectPredictionBonus", 250))
      : 0;

  if (manualOverrides.winner !== null && manualOverrides.winner !== undefined) {
    winnerPoints = Number(manualOverrides.winner);
  }

  if (manualOverrides.mom !== null && manualOverrides.mom !== undefined) {
    momPoints = Number(manualOverrides.mom);
  }

  if (manualOverrides.score !== null && manualOverrides.score !== undefined) {
    scorePoints = Number(manualOverrides.score);
  }

  if (manualOverrides.bonus !== null && manualOverrides.bonus !== undefined) {
    bonusPoints = Number(manualOverrides.bonus);
  }

  let impactPlayerPoints = 0;
  let impactPlayerCorrect = false;
  let impactPlayerRunsPoints = 0;
  let impactPlayerWicketsPoints = 0;
  let impactPlayerMomPoints = 0;

  if (playoff && predictedImpactPlayer) {
    const actualImpactPlayers = [
      fixture.impactPlayer1,
      fixture.impactPlayer2
    ].filter(result => result && result.player);

    const correctImpactPlayer = actualImpactPlayers.find(
      result => result.player === predictedImpactPlayer
    );

    impactPlayerCorrect = !!correctImpactPlayer;

    if (impactPlayerCorrect) {
  impactPlayerPoints = 25;

  if (Number(correctImpactPlayer.runs) >= 50) {
    impactPlayerRunsPoints = 30;
  }

  if (Number(correctImpactPlayer.wickets) >= 3) {
    impactPlayerWicketsPoints = 30;
  }

  if (predictedImpactPlayer === actualMom) {
    impactPlayerMomPoints = 50;
  }
}
  }

  const powerplay = prediction.powerplay === true;

  const multiplier = powerplay
    ? setting(points, "powerplayMultiplier", 2)
    : 1;

  const totalPoints =
  (
    winnerPoints +
    momPoints +
    scorePoints +
    bonusPoints +
    impactPlayerPoints +
    impactPlayerRunsPoints +
    impactPlayerWicketsPoints +
    impactPlayerMomPoints
  ) * multiplier;

  return {
    winnerPoints,
    momPoints,
    scorePoints,
    bonusPoints,

    impactPlayerPoints,
    impactPlayerCorrect,
    impactPlayerRunsPoints,
    impactPlayerWicketsPoints,
    impactPlayerMomPoints,

    powerplay,
    multiplier,
    totalPoints,
    winnerCorrect,
    momCorrect,
    exactScore,
    manualOverrides
  };
}


async function cleanPrediction(value, existingPrediction, fixture, db) {
  const prediction = value || {};

  const winner = String(prediction.winner || "").trim();
  const mom = String(prediction.mom || "").trim();
  const impactPlayer = String(
  prediction.impactPlayer !== undefined
    ? prediction.impactPlayer
    : existingPrediction.impactPlayer || ""
).trim();

if (impactPlayer && !isPlayoffMatch(fixture)) {
  badRequest("Impact Player predictions are only allowed for playoff matches.");
}  

if (impactPlayer) {
  const squadSnapshot = await db
    .collection("teamSquads")
    .where("team", "in", [fixture.team1, fixture.team2])
    .get();

  const validPlayers = squadSnapshot.docs.map(doc =>
    String(doc.data().name || "").trim()
  );

  if (!validPlayers.includes(impactPlayer)) {
    badRequest("Select an Impact Player from one of the two match squads.");
  }
}
  
  const rawScore = prediction.score;

  const score =
    rawScore === "" || rawScore === null || rawScore === undefined
      ? null
      : Number(rawScore);

  if (winner && ![fixture.team1, fixture.team2].includes(winner)) {
    badRequest("Predicted winner must be one of the fixture teams.");
  }

  if (score !== null &&
      (!Number.isInteger(score) || score < 0)) {
    badRequest("Predicted first-innings score must be a valid whole number.");
  }

  return {
    winner,
    mom,
    impactPlayer,
    score,
    // Powerplay is deliberately preserved; this endpoint cannot
    // consume, refund, or change a player's Powerplay use.
    powerplay: existingPrediction.powerplay === true
  };
}

function cleanManualOverrides(value, existingOverrides) {
  const allowed = ["winner", "mom", "score", "bonus"];

  const overrides = {
    ...(existingOverrides || {})
  };

  if (value === undefined) return overrides;

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    badRequest("Invalid manual score overrides.");
  }

  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      badRequest("Invalid manual score override field.");
    }

    const raw = value[key];

    if (raw === null || raw === "") {
      overrides[key] = null;
      continue;
    }

    const number = Number(raw);

    if (!Number.isFinite(number)) {
      badRequest(`Invalid ${key} points override.`);
    }

    overrides[key] = number;
  }

  return overrides;
}

module.exports = async (req, res) => {
  res.setHeader(
    "Access-Control-Allow-Origin",
    process.env.ALLOWED_ORIGIN || "*"
  );
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization"
  );
  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, OPTIONS"
  );

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  try {
    const admin = getAdmin();
    await requireAdmin(req, admin);

    const db = admin.firestore();

    // GET: LOAD SCORING DATA
    if (req.method === "GET") {
      const [
        playersSnapshot,
        fixturesSnapshot,
        predictionsSnapshot,
        scoresSnapshot,
        pointsSnapshot
      ] = await Promise.all([
        db.collection("players").get(),
        db.collection("fixtures").get(),
        db.collection("predictions").get(),
        db.collection("playerScores").get(),
        db.collection("leagueSettings").doc("points").get()
      ]);

      const players = playersSnapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));

      const fixtures = fixturesSnapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));

      const predictions = predictionsSnapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));

      const scores = scoresSnapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));

      const pointsSettings = pointsSnapshot.exists
        ? pointsSnapshot.data()
        : {};

      return res.status(200).json({
        players,
        fixtures,
        predictions,
        scores,
        pointsSettings
      });
    }

    // POST: SAVE ONE PLAYER'S SCORING CHANGES
    if (req.method === "POST") {
      const body = req.body || {};

      const playerId = String(body.playerId || "").trim();
      const matchId = String(body.matchId || "").trim();

      if (!playerId || !matchId) {
        badRequest("Player and fixture are required.");
      }

      if (!body.prediction ||
          typeof body.prediction !== "object" ||
          Array.isArray(body.prediction)) {
        badRequest("Prediction details are required.");
      }

      const playerRef = db.collection("players").doc(playerId);
      const fixtureRef = db.collection("fixtures").doc(matchId);
      const predictionRef = db.collection("predictions")
        .doc(`${matchId}_${playerId}`);
      const scoreRef = db.collection("playerScores")
        .doc(`${matchId}_${playerId}`);
      const pointsRef = db.collection("leagueSettings").doc("points");

      const result = await db.runTransaction(async transaction => {
        const [
          playerSnapshot,
          fixtureSnapshot,
          predictionSnapshot,
          scoreSnapshot,
          pointsSnapshot
        ] = await Promise.all([
          transaction.get(playerRef),
          transaction.get(fixtureRef),
          transaction.get(predictionRef),
          transaction.get(scoreRef),
          transaction.get(pointsRef)
        ]);

        if (!playerSnapshot.exists) {
          badRequest("Player not found.");
        }

        if (!fixtureSnapshot.exists) {
          badRequest("Fixture not found.");
        }

        const fixture = fixtureSnapshot.data();

        if (fixture.status !== "Completed" ||
            !fixture.winningTeam ||
            !fixture.manOfTheMatch ||
            !fixture.innings1 ||
            fixture.innings1.runs === null ||
            fixture.innings1.runs === undefined) {
          badRequest("Scoring can only be edited for completed fixtures with complete results.");
        }

        if (isPlayoffMatch(fixture)) {
  for (const [label, result] of [
    ["Team 1", fixture.impactPlayer1],
    ["Team 2", fixture.impactPlayer2]
  ]) {
    if (
      !result ||
      !result.player ||
      result.runs === null ||
      result.runs === undefined ||
      result.wickets === null ||
      result.wickets === undefined
    ) {
      badRequest(
        `${label} Impact Player result is incomplete. Update the fixture results first.`
      );
    }
  }
}
        
        const existingPrediction = predictionSnapshot.exists
          ? predictionSnapshot.data()
          : {};

        const existingScore = scoreSnapshot.exists
          ? scoreSnapshot.data()
          : {};

        const points = pointsSnapshot.exists
          ? pointsSnapshot.data()
          : {};

        const prediction = await cleanPrediction(
        body.prediction,
        existingPrediction,
        fixture,
        db
        );

        const manualOverrides = cleanManualOverrides(
          body.manualOverrides,
          existingScore.manualOverrides || {}
        );

        const calculated = calculateScore(
          prediction,
          fixture,
          points,
          manualOverrides
        );

        const timestamp =
          admin.firestore.FieldValue.serverTimestamp();

        transaction.set(predictionRef, {
          matchId,
          playerId,
          ...prediction,
          updatedAt: timestamp
        }, { merge: true });

        transaction.set(scoreRef, {
          playerId,
          matchId,
          ...calculated,
          updatedAt: timestamp
        }, { merge: true });

        return {
          prediction,
          score: calculated
        };
      });

      return res.status(200).json({
        message: "Player scoring changes saved.",
        ...result
      });
    }

    return res.status(405).json({
      error: "Method not allowed."
    });

  } catch (error) {
    console.error("Scoring API error:", error);

    const status =
      error.message === "UNAUTHORIZED" ? 401 :
      error.message === "FORBIDDEN" ? 403 :
      error.statusCode || 500;

    return res.status(status).json({
      error: status === 500
        ? "Unable to complete scoring request."
        : error.message
    });
  }
};
