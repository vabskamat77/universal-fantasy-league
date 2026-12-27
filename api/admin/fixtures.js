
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

function cleanInnings(value) {
  const innings = value || {};

  const runs = innings.runs === "" || innings.runs == null
    ? null : Number(innings.runs);

  const wickets = innings.wickets === "" || innings.wickets == null
    ? null : Number(innings.wickets);

  if (runs !== null && (!Number.isInteger(runs) || runs < 0)) {
    badRequest("Invalid innings runs.");
  }

  if (
    wickets !== null &&
    (!Number.isInteger(wickets) || wickets < 0 || wickets > 10)
  ) {
    badRequest("Invalid innings wickets.");
  }

  const overs = String(innings.overs || "").trim();

  if (overs && !/^\d{1,2}(\.\d{1,2})?$/.test(overs)) {
    badRequest("Enter overs in a valid format, e.g. 19.4.");
  }

  return {
    team: String(innings.team || "").trim(),
    runs,
    wickets,
    overs
  };
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function isPlayoffMatch(fixture) {
  const matchNumber = Number(fixture.matchNumber);
  return matchNumber >= 71 && matchNumber <= 74;
}

function cleanImpactPlayerResult(value, fieldName) {
  const result = value || {};

  const player = String(result.player || "").trim();

  const runs = result.runs === "" || result.runs == null
    ? null
    : Number(result.runs);

  const wickets = result.wickets === "" || result.wickets == null
    ? null
    : Number(result.wickets);

  if (runs !== null && (!Number.isInteger(runs) || runs < 0)) {
    badRequest(`${fieldName}: Invalid runs.`);
  }

  if (
    wickets !== null &&
    (!Number.isInteger(wickets) || wickets < 0 || wickets > 10)
  ) {
    badRequest(`${fieldName}: Invalid wickets.`);
  }

  return {
    player,
    runs,
    wickets
  };
}

function setting(points, key, fallback) {
  const value = Number(points[key]);
  return Number.isFinite(value) ? value : fallback;
}


function calculatePlayerScore(prediction, fixture, pointsSettings, existingScore) {
  prediction = prediction || {};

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

  const hasWinnerPrediction = !!predictedWinner;
  const hasMomPrediction = !!predictedMom;

  const hasScorePrediction =
    predictedScore !== null && Number.isFinite(predictedScore);

  const winnerCorrect =
    hasWinnerPrediction && predictedWinner === actualWinner;

  const momCorrect =
    hasMomPrediction && predictedMom === actualMom;

  const exactScore =
    hasScorePrediction && predictedScore === actualScore;

  const scoreDifference = hasScorePrediction
    ? Math.abs(predictedScore - actualScore)
    : null;

  // ------------------------------------------
  // MATCH WINNER POINTS
  // ------------------------------------------

  let winnerPoints;

  if (playoff) {
    winnerPoints = winnerCorrect ? 40 : -20;
  } else {
    winnerPoints = !hasWinnerPrediction
      ? setting(pointsSettings, "winnerNoPrediction", -10)
      : winnerCorrect
        ? setting(pointsSettings, "winnerCorrect", 20)
        : setting(pointsSettings, "winnerIncorrect", -10);
  }

  // ------------------------------------------
  // MAN OF THE MATCH POINTS
  // ------------------------------------------

  let momPoints;

  if (playoff) {
    momPoints = momCorrect ? 100 : 0;
  } else {
    momPoints = !hasMomPrediction
      ? setting(pointsSettings, "momNoPrediction", 0)
      : momCorrect
        ? setting(pointsSettings, "momCorrect", 50)
        : setting(pointsSettings, "momIncorrect", 0);
  }

  // ------------------------------------------
  // FIRST INNINGS SCORE POINTS
  // ------------------------------------------

  let scorePoints = 0;

  if (!hasScorePrediction) {
    scorePoints = playoff
      ? 0
      : setting(pointsSettings, "scoreNoPrediction", 0);

  } else if (scoreDifference === 0) {
    scorePoints = playoff
      ? 100
      : setting(pointsSettings, "scoreExact", 50);

  } else if (scoreDifference <= 5) {
    scorePoints = playoff
      ? 40
      : setting(pointsSettings, "scoreRange5", 20);

  } else if (scoreDifference <= 10) {
    scorePoints = playoff
      ? 20
      : setting(pointsSettings, "scoreRange10", 10);

  } else if (scoreDifference <= 15) {
    scorePoints = playoff
      ? 10
      : setting(pointsSettings, "scoreRange15", 5);

  } else {
    scorePoints = playoff
      ? 0
      : setting(pointsSettings, "scoreOutside", 0);
  }

  // ------------------------------------------
  // PERFECT PREDICTION BONUS
  // ------------------------------------------

 const bonusPoints =
  winnerCorrect && momCorrect && exactScore
    ? (playoff ? 250 : setting(pointsSettings, "perfectPredictionBonus", 250))
    : 0;

  // ------------------------------------------
  // MANUAL SCORING OVERRIDES
  // ------------------------------------------

  const manualOverrides =
    existingScore &&
    existingScore.manualOverrides &&
    typeof existingScore.manualOverrides === "object"
      ? existingScore.manualOverrides
      : {};

  if (
    manualOverrides.winner !== null &&
    manualOverrides.winner !== undefined &&
    Number.isFinite(Number(manualOverrides.winner))
  ) {
    winnerPoints = Number(manualOverrides.winner);
  }

  if (
    manualOverrides.mom !== null &&
    manualOverrides.mom !== undefined &&
    Number.isFinite(Number(manualOverrides.mom))
  ) {
    momPoints = Number(manualOverrides.mom);
  }

  if (
    manualOverrides.score !== null &&
    manualOverrides.score !== undefined &&
    Number.isFinite(Number(manualOverrides.score))
  ) {
    scorePoints = Number(manualOverrides.score);
  }

  let finalBonusPoints = bonusPoints;

  if (
    manualOverrides.bonus !== null &&
    manualOverrides.bonus !== undefined &&
    Number.isFinite(Number(manualOverrides.bonus))
  ) {
    finalBonusPoints = Number(manualOverrides.bonus);
  }

  // ------------------------------------------
  // IMPACT PLAYER POINTS - PLAYOFFS ONLY
  // ------------------------------------------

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
  // Correct Impact Player prediction.
  impactPlayerPoints = 25;

  // 50 or more runs.
  if (Number(correctImpactPlayer.runs) >= 50) {
    impactPlayerRunsPoints = 30;
  }

  // 3 or more wickets.
  if (Number(correctImpactPlayer.wickets) >= 3) {
    impactPlayerWicketsPoints = 30;
  }

  // Correct Impact Player must also be the actual MOM.
  if (predictedImpactPlayer === actualMom) {
    impactPlayerMomPoints = 50;
   }
 }
}

  // ------------------------------------------
  // POWERPLAY MULTIPLIER
  // ------------------------------------------

  const powerplay = prediction.powerplay === true;

  const multiplier = powerplay
    ? setting(pointsSettings, "powerplayMultiplier", 2)
    : 1;

  const totalPoints =
  (
    winnerPoints +
    momPoints +
    scorePoints +
    finalBonusPoints +
    impactPlayerPoints +
    impactPlayerRunsPoints +
    impactPlayerWicketsPoints +
    impactPlayerMomPoints
  ) * multiplier;

  return {
    winnerPoints,
    momPoints,
    scorePoints,
    bonusPoints: finalBonusPoints,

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

    manualOverrides,

    updatedAt: require("firebase-admin").firestore.FieldValue.serverTimestamp()
  };
}

async function recalculateFixtureScores(db, fixtureId, fixture) {
  if (
    fixture.status !== "Completed" ||
    !fixture.winningTeam ||
    !fixture.manOfTheMatch ||
    !fixture.innings1 ||
    fixture.innings1.runs === null ||
    fixture.innings1.runs === undefined
  ) {
    return;
  }

if (isPlayoffMatch(fixture)) {
  const impactPlayerResults = [
    fixture.impactPlayer1,
    fixture.impactPlayer2
  ];

  const completeImpactPlayerResults = impactPlayerResults.every(result =>
    result &&
    result.player &&
    result.runs !== null &&
    result.runs !== undefined &&
    result.wickets !== null &&
    result.wickets !== undefined
  );

  if (!completeImpactPlayerResults) {
    return;
  }
}
  
  const [
    playersSnapshot,
    predictionsSnapshot,
    pointsSnapshot
  ] = await Promise.all([
    db.collection("players").get(),
    db.collection("predictions")
      .where("matchId", "==", fixtureId)
      .get(),
    db.collection("leagueSettings").doc("points").get()
  ]);

  const pointsSettings = pointsSnapshot.exists
    ? pointsSnapshot.data()
    : {};

  const predictionsByPlayer = new Map();

  predictionsSnapshot.docs.forEach(doc => {
    const prediction = doc.data();
    const playerId = String(prediction.playerId || "").trim();

    if (playerId) {
      predictionsByPlayer.set(playerId, prediction);
    }
  });

  const scoresCollection = db.collection("playerScores");
  const playerDocs = playersSnapshot.docs;

  for (let start = 0; start < playerDocs.length; start += 400) {
    const batch = db.batch();

    const currentPlayers = playerDocs.slice(start, start + 400);

    for (const playerDoc of currentPlayers) {
      const playerId = playerDoc.id;

      const prediction = predictionsByPlayer.get(playerId) || {};

      const scoreId = `${fixtureId}_${playerId}`;
      const scoreRef = scoresCollection.doc(scoreId);

      const existingScoreDoc = await scoreRef.get();

      const existingScore = existingScoreDoc.exists
        ? existingScoreDoc.data()
        : {};

      const calculated = calculatePlayerScore(
        prediction,
        fixture,
        pointsSettings,
        existingScore
      );

      batch.set(scoreRef, {
        playerId,
        matchId: fixtureId,
        ...calculated
      }, { merge: true });
    }

    await batch.commit();
  }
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
    "GET, POST, PUT, OPTIONS"
  );

  if (req.method === "OPTIONS") return res.status(204).end();

  try {
    const admin = getAdmin();
    await requireAdmin(req, admin);

    const db = admin.firestore();
    const collection = db.collection("fixtures");

    // GET: LIST FIXTURES
    if (req.method === "GET") {
      const snapshot = await collection.orderBy("matchNumber").get();

      const fixtures = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));

      return res.status(200).json({ fixtures });
    }

    // POST / PUT: CREATE OR UPDATE FIXTURE
    if (req.method === "POST" || req.method === "PUT") {
      const body = req.body || {};

      const matchNumber = Number(body.matchNumber);
      const team1 = String(body.team1 || "").trim();
      const team2 = String(body.team2 || "").trim();
      const date = String(body.date || "").trim();
      const venue = String(body.venue || "").trim();
      const startTime = String(body.startTime || "").trim();
      const status = String(body.status || "Scheduled");

      if (
  !Number.isInteger(matchNumber) ||
  matchNumber < 1 ||
  matchNumber > 74
) {
  badRequest("Match number must be a whole number between 1 and 74.");
}

// Check whether this match number is already scheduled.
const currentFixtureId = String(body.id || "").trim();

const duplicateSnapshot = await collection
  .where("matchNumber", "==", matchNumber)
  .get();

const duplicateFixture = duplicateSnapshot.docs.find(
  doc => doc.id !== currentFixtureId
);

if (duplicateFixture) {
  badRequest(
    `Match ${matchNumber} is already scheduled. Please choose another match number.`
  );
}

      if (
        !team1 ||
        !team2 ||
        team1.toLowerCase() === team2.toLowerCase()
      ) {
        badRequest("Enter two different teams.");
      }

      if (!isValidDate(date)) {
        badRequest("Enter a valid match date.");
      }

      if (!startTime) {
        badRequest("Select a match start time.");
      }

      if (!venue) {
        badRequest("Select a match venue.");
      }

      if (
        !["Scheduled", "Completed", "Abandoned", "No Result"].includes(status)
      ) {
        badRequest("Invalid match status.");
      }

      const [
        teamsSnapshot,
        venuesSnapshot,
        timesSnapshot,
        squadsSnapshot
      ] = await Promise.all([
        db.collection("fixtureTeams").get(),
        db.collection("fixtureVenues").get(),
        db.collection("fixtureStartTimes").get(),
        db.collection("teamSquads").get()
      ]);

      const savedTeams = teamsSnapshot.docs.map(doc =>
        String(doc.data().name || "").trim()
      );

      const savedVenues = venuesSnapshot.docs.map(doc =>
        String(doc.data().name || "").trim()
      );

      const savedStartTimes = timesSnapshot.docs.map(doc =>
        String(doc.data().time || "").trim()
      );

      const savedSquads = squadsSnapshot.docs.map(doc => {
        const squad = doc.data();

        return {
          name: String(squad.name || "").trim(),
          team: String(squad.team || "").trim()
        };
      });

      if (!savedTeams.includes(team1) || !savedTeams.includes(team2)) {
        badRequest("Select teams from the saved Team Names settings.");
      }

      if (!savedVenues.includes(venue)) {
        badRequest("Select a venue from the saved Venue Names settings.");
      }

      if (!savedStartTimes.includes(startTime)) {
        badRequest("Select a start time from the saved Match Start Times settings.");
      }

      const winningTeam = String(body.winningTeam || "").trim();

      if (winningTeam && ![team1, team2].includes(winningTeam)) {
        badRequest("Winning team must be one of the two match teams.");
      }

      const innings1 = cleanInnings(body.innings1);
      const innings2 = cleanInnings(body.innings2);

      for (const innings of [innings1, innings2]) {
        if (innings.team && ![team1, team2].includes(innings.team)) {
          badRequest("Innings team must be one of the match teams.");
        }
      }

      if (
        innings1.team &&
        innings2.team &&
        innings1.team === innings2.team
      ) {
        badRequest("The two innings must have different batting teams.");
      }

      const manOfTheMatch = String(body.manOfTheMatch || "").trim();

      if (manOfTheMatch) {
        const eligiblePlayers = savedSquads
          .filter(player => [team1, team2].includes(player.team))
          .map(player => player.name);

        if (!eligiblePlayers.includes(manOfTheMatch)) {
          badRequest(
            "Man of the Match must be selected from the two teams' saved squads."
          );
        }
      }

    // ACTUAL IMPACT PLAYERS - PLAYOFFS ONLY
const impactPlayer1 = cleanImpactPlayerResult(
  body.impactPlayer1,
  "Team 1 Impact Player"
);

const impactPlayer2 = cleanImpactPlayerResult(
  body.impactPlayer2,
  "Team 2 Impact Player"
);

if (!isPlayoffMatch({ matchNumber })) {
  if (impactPlayer1.player || impactPlayer2.player) {
    badRequest("Impact Player results are only allowed for playoff matches.");
  }
} else {
  // Validate Team 1's actual Impact Player.
  if (impactPlayer1.player) {
    const validTeam1Players = savedSquads
      .filter(player => player.team === team1)
      .map(player => player.name);

    if (!validTeam1Players.includes(impactPlayer1.player)) {
      badRequest("Team 1 Impact Player must belong to Team 1's squad.");
    }
  }

  // Validate Team 2's actual Impact Player.
  if (impactPlayer2.player) {
    const validTeam2Players = savedSquads
      .filter(player => player.team === team2)
      .map(player => player.name);

    if (!validTeam2Players.includes(impactPlayer2.player)) {
      badRequest("Team 2 Impact Player must belong to Team 2's squad.");
    }
  }

  // Both actual Impact Players and their statistics are required
  // when completing a playoff fixture.
  if (status === "Completed") {
    for (const [label, result] of [
      ["Team 1", impactPlayer1],
      ["Team 2", impactPlayer2]
    ]) {
      if (
        !result.player ||
        result.runs === null ||
        result.wickets === null
      ) {
        badRequest(
          `${label}: Enter the actual Impact Player, runs and wickets before completing the playoff match.`
        );
      }
    }
  }
}
      
      const data = {
        matchNumber,
        team1,
        team2,
        date,
        startTime,
        venue,
        status,
        winningTeam,
        resultDescription: String(body.resultDescription || "").trim(),
        innings1,
        innings2,
        manOfTheMatch,
        impactPlayer1,
        impactPlayer2,
        lockWinnerMomPP: false,
        lockScore: false,
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      };

      // CREATE FIXTURE
      if (req.method === "POST") {
        const ref = await collection.add({
          ...data,
          createdAt: admin.firestore.FieldValue.serverTimestamp()
        });

        await recalculateFixtureScores(db, ref.id, data);

        return res.status(201).json({
          id: ref.id,
          message: "Fixture created."
        });
      }

      // UPDATE FIXTURE
      const id = String(body.id || "").trim();

      if (!id) {
        badRequest("Fixture ID is required for editing.");
      }

      const ref = collection.doc(id);
      const existing = await ref.get();

      if (!existing.exists) {
        return res.status(404).json({
          error: "Fixture not found."
        });
      }

      const existingData = existing.data();

      data.lockWinnerMomPP =
        existingData.lockWinnerMomPP === true;

      data.lockScore =
        existingData.lockScore === true;

      await ref.update(data);

      // Recalculate scores whenever completed fixture results are saved.
      await recalculateFixtureScores(db, id, data);

      return res.status(200).json({
        id,
        message: "Fixture updated."
      });
    }

    return res.status(405).json({
      error: "Method not allowed."
    });

  } catch (error) {
    console.error("Fixtures API error:", error);

    const status =
      error.message === "UNAUTHORIZED" ? 401 :
      error.message === "FORBIDDEN" ? 403 :
      error.statusCode || 500;

    return res.status(status).json({
      error: status === 500
        ? "Unable to complete fixture request."
        : error.message
    });
  }
};
