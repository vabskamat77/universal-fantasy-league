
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

function calculateSeasonRevisionPenalty(p1, r1, settings = {}) {
  const teamChangeRate = Number(
    settings.seasonTeamChangePenalty ?? 50
  );

  const positionShuffleRate = Number(
    settings.seasonPositionShufflePenalty ?? 50
  );

  const finalWinnerChangeRate = Number(
    settings.seasonFinalWinnerChangePenalty ?? 50
  );

  const p1Teams = new Set(p1.topFour);
  const r1Teams = new Set(r1.topFour);

  const teamChanges = [...p1Teams].filter(
    team => !r1Teams.has(team)
  ).length;

  const positionShuffled = p1.topFour.some((team, index) => {
    const newPosition = r1.topFour.indexOf(team);

    return newPosition !== -1 && newPosition !== index;
  });

  const finalWinnerChanged =
    p1.finalWinner !== r1.finalWinner;

  const teamChangePenalty =
    teamChanges * teamChangeRate;

  const positionShufflePenalty =
    positionShuffled ? positionShuffleRate : 0;

  const finalWinnerChangePenalty =
    finalWinnerChanged ? finalWinnerChangeRate : 0;

  return {
    teamChanges,
    teamChangePenalty,
    positionShuffled,
    positionShufflePenalty,
    finalWinnerChanged,
    finalWinnerChangePenalty,
    totalPenalty:
      teamChangePenalty +
      positionShufflePenalty +
      finalWinnerChangePenalty
  };
}

function calculateScore(prediction, fixture, points) {
  prediction = prediction || {};
  points = points || {};

  const playoff = isPlayoffMatch(fixture);

  const predictedWinner = String(prediction.winner || "").trim();
  const predictedMom = String(prediction.mom || "").trim();
  const predictedImpactPlayer = String(
    prediction.impactPlayer || ""
  ).trim();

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

  // MATCH WINNER
  const winnerPoints = playoff
    ? !predictedWinner
      ? setting(points, "playoffWinnerNoPrediction", -20)
      : winnerCorrect
        ? setting(points, "playoffWinnerCorrect", 40)
        : setting(points, "playoffWinnerIncorrect", -20)
    : !predictedWinner
      ? setting(points, "winnerNoPrediction", -10)
      : winnerCorrect
        ? setting(points, "winnerCorrect", 20)
        : setting(points, "winnerIncorrect", -10);

  // MAN OF THE MATCH
  const momPoints = playoff
    ? !predictedMom
      ? setting(points, "playoffMomNoPrediction", 0)
      : momCorrect
        ? setting(points, "playoffMomCorrect", 100)
        : setting(points, "playoffMomIncorrect", 0)
    : !predictedMom
      ? setting(points, "momNoPrediction", 0)
      : momCorrect
        ? setting(points, "momCorrect", 50)
        : setting(points, "momIncorrect", 0);

  // FIRST INNINGS SCORE
  let scorePoints = 0;

  if (!hasScore) {
    scorePoints = playoff
      ? setting(points, "playoffScoreNoPrediction", 0)
      : setting(points, "scoreNoPrediction", 0);
  } else if (difference === 0) {
    scorePoints = playoff
      ? setting(points, "playoffScoreExact", 100)
      : setting(points, "scoreExact", 50);
  } else if (difference <= 5) {
    scorePoints = playoff
      ? setting(points, "playoffScoreRange5", 40)
      : setting(points, "scoreRange5", 20);
  } else if (difference <= 10) {
    scorePoints = playoff
      ? setting(points, "playoffScoreRange10", 20)
      : setting(points, "scoreRange10", 10);
  } else if (difference <= 15) {
    scorePoints = playoff
      ? setting(points, "playoffScoreRange15", 10)
      : setting(points, "scoreRange15", 5);
  } else {
    scorePoints = playoff
      ? setting(points, "playoffScoreOutside", 0)
      : setting(points, "scoreOutside", 0);
  }

  // PERFECT PREDICTION BONUS
  const bonusPoints =
    winnerCorrect && momCorrect && exactScore
      ? playoff
        ? setting(points, "playoffPerfectPredictionBonus", 250)
        : setting(points, "perfectPredictionBonus", 250)
      : 0;

  // IMPACT PLAYER POINTS — PLAYOFFS ONLY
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
      impactPlayerPoints = setting(
        points,
        "playoffImpactPlayerCorrect",
        25
      );

      if (Number(correctImpactPlayer.runs) >= 50) {
        impactPlayerRunsPoints = setting(
          points,
          "playoffImpactPlayerRuns",
          30
        );
      }

      if (Number(correctImpactPlayer.wickets) >= 3) {
        impactPlayerWicketsPoints = setting(
          points,
          "playoffImpactPlayerWickets",
          30
        );
      }

      if (predictedImpactPlayer === actualMom) {
        impactPlayerMomPoints = setting(
          points,
          "playoffImpactPlayerMom",
          50
        );
      }
    }
  }

  // POWERPLAY MULTIPLIER
  const powerplay = prediction.powerplay === true;

  const multiplier = powerplay
    ? setting(points, "powerplayMultiplier", 2)
    : 1;

  const totalPoints = (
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
    exactScore
  };
}

async function cleanPrediction(value, existingPrediction, fixture, db) {
  const prediction = value || {};
  existingPrediction = existingPrediction || {};

  const winner = String(prediction.winner || "").trim();
  const mom = String(prediction.mom || "").trim();

  const impactPlayer = String(
    prediction.impactPlayer !== undefined
      ? prediction.impactPlayer
      : existingPrediction.impactPlayer || ""
  ).trim();

  if (impactPlayer && !isPlayoffMatch(fixture)) {
    badRequest(
      "Impact Player predictions are only allowed for playoff matches."
    );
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
      badRequest(
        "Select an Impact Player from one of the two match squads."
      );
    }
  }

  const rawScore = prediction.score;

  const score =
    rawScore === "" || rawScore === null || rawScore === undefined
      ? null
      : Number(rawScore);

  if (winner && ![fixture.team1, fixture.team2].includes(winner)) {
    badRequest(
      "Predicted winner must be one of the fixture teams."
    );
  }

  if (
    score !== null &&
    (!Number.isInteger(score) || score < 0)
  ) {
    badRequest(
      "Predicted first-innings score must be a valid whole number."
    );
  }

  return {
    winner,
    mom,
    impactPlayer,
    score,

    // Powerplay is preserved.
    // This endpoint cannot consume, refund or change Powerplay usage.
    powerplay: existingPrediction.powerplay === true
  };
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
  pointsSnapshot,
  seasonPredictionsSnapshot
] = await Promise.all([
  db.collection("players").get(),
  db.collection("fixtures").get(),
  db.collection("predictions").get(),
  db.collection("playerScores").get(),
  db.collection("leagueSettings").doc("points").get(),
  db.collection("seasonPredictions").get()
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

const seasonPredictions = seasonPredictionsSnapshot.docs.map(doc => {
  const record = {
    id: doc.id,
    ...doc.data()
  };

  if (record.p1 && record.r1) {
    record.r1Penalty = calculateSeasonRevisionPenalty(
      record.p1,
      record.r1,
      pointsSettings
    );
  }

  return record;
});

     return res.status(200).json({
       players,
       fixtures,
       predictions,
       scores,
       pointsSettings,
       seasonPredictions
   });  
}

    // POST: SAVE ONE PLAYER'S PREDICTION AND CALCULATE SCORE
    if (req.method === "POST") {
      const body = req.body || {};

      const playerId = String(body.playerId || "").trim();
      const matchId = String(body.matchId || "").trim();

      if (req.method === "POST") {
  const body = req.body || {};

  // ADMIN SEASON PREDICTION EDIT
  if (body.type === "seasonPredictions") {
    const playerId = String(body.playerId || "").trim();
    const stage = String(body.stage || "").toLowerCase();

    if (!playerId) {
      badRequest("Player is required.");
    }

    if (!["p1", "r1"].includes(stage)) {
      badRequest("Select a valid prediction stage.");
    }

    const topFour = body.topFour;
    const finalWinner = String(body.finalWinner || "").trim();

    if (
      !Array.isArray(topFour) ||
      topFour.length !== 4 ||
      topFour.some(team => typeof team !== "string" || !team.trim())
    ) {
      badRequest("Select all four teams in finishing order.");
    }

    const cleanTopFour = topFour.map(team => team.trim());

    if (new Set(cleanTopFour).size !== 4) {
      badRequest("Each finishing position must have a different team.");
    }

    if (!finalWinner) {
      badRequest("Select the predicted Final winner.");
    }

    const teamsSnapshot = await db.collection("fixtureTeams").get();

    const validTeams = new Set(
      teamsSnapshot.docs
        .map(doc => String(doc.data().name || "").trim())
        .filter(Boolean)
    );

    if (
      cleanTopFour.some(team => !validTeams.has(team)) ||
      !validTeams.has(finalWinner)
    ) {
      badRequest("One or more selected teams are not valid league teams.");
    }

    const playerRef = db.collection("players").doc(playerId);
    const seasonRef = db.collection("seasonPredictions").doc(playerId);
    const pointsRef = db.collection("leagueSettings").doc("points");

    const result = await db.runTransaction(async transaction => {
      const [
        playerSnapshot,
        seasonSnapshot,
        pointsSnapshot
      ] = await Promise.all([
        transaction.get(playerRef),
        transaction.get(seasonRef),
        transaction.get(pointsRef)
      ]);

      if (!playerSnapshot.exists) {
        badRequest("Player not found.");
      }

      const existing = seasonSnapshot.exists
        ? seasonSnapshot.data()
        : {};

      const prediction = {
        topFour: cleanTopFour,
        finalWinner
      };

      const updated = {
        playerId,
        [stage]: prediction,
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      };

      const p1 = stage === "p1" ? prediction : existing.p1;
      const r1 = stage === "r1" ? prediction : existing.r1;

      let penalty = null;

      if (r1) {
        if (!p1) {
          badRequest("P1 predictions are required before R1.");
        }

        const points = pointsSnapshot.exists
          ? pointsSnapshot.data()
          : {};

        penalty = calculateSeasonRevisionPenalty(
          p1,
          r1,
          points
        );

        updated.r1Penalty = penalty;
      } else if (existing.r1Penalty) {
        updated.r1Penalty =
          admin.firestore.FieldValue.delete();
      }

      transaction.set(seasonRef, updated, { merge: true });

      return {
        prediction,
        penalty
      };
    });

    return res.status(200).json({
      message: `${stage.toUpperCase()} prediction updated successfully.`,
      stage,
      ...result
    });
  }

  const playerId = String(body.playerId || "").trim();
  const matchId = String(body.matchId || "").trim();

      if (!playerId || !matchId) {
        badRequest("Player and fixture are required.");
      }

      if (
        !body.prediction ||
        typeof body.prediction !== "object" ||
        Array.isArray(body.prediction)
      ) {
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
          pointsSnapshot
        ] = await Promise.all([
          transaction.get(playerRef),
          transaction.get(fixtureRef),
          transaction.get(predictionRef),
          transaction.get(pointsRef)
        ]);

        if (!playerSnapshot.exists) {
          badRequest("Player not found.");
        }

        if (!fixtureSnapshot.exists) {
          badRequest("Fixture not found.");
        }

        const fixture = fixtureSnapshot.data();

        if (
          fixture.status !== "Completed" ||
          !fixture.winningTeam ||
          !fixture.manOfTheMatch ||
          !fixture.innings1 ||
          fixture.innings1.runs === null ||
          fixture.innings1.runs === undefined
        ) {
          badRequest(
            "Scoring can only be edited for completed fixtures with complete results."
          );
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

        const points = pointsSnapshot.exists
          ? pointsSnapshot.data()
          : {};

        const prediction = await cleanPrediction(
          body.prediction,
          existingPrediction,
          fixture,
          db
        );

        const calculated = calculateScore(
          prediction,
          fixture,
          points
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
  manualOverrides: admin.firestore.FieldValue.delete(),
  updatedAt: admin.firestore.FieldValue.serverTimestamp()
}, { merge: true });
        return {
          prediction,
          score: calculated
        };
      });

      return res.status(200).json({
        message: "Player prediction saved and score calculated.",
        ...result
      });
    }

    return res.status(405).json({
      error: "Method not allowed."
    });
    }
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
