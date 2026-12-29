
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
    ? null
    : Number(innings.runs);

  if (runs !== null && (!Number.isInteger(runs) || runs < 0)) {
    badRequest("Invalid innings runs.");
  }

  return {
    team: String(innings.team || "").trim(),
    runs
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


function calculatePlayerScore(prediction, fixture, pointsSettings) {
  prediction = prediction || {};
  pointsSettings = pointsSettings || {};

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

  // MATCH WINNER
  const winnerPoints = playoff
    ? !hasWinnerPrediction
      ? setting(pointsSettings, "playoffWinnerNoPrediction", -20)
      : winnerCorrect
        ? setting(pointsSettings, "playoffWinnerCorrect", 40)
        : setting(pointsSettings, "playoffWinnerIncorrect", -20)
    : !hasWinnerPrediction
      ? setting(pointsSettings, "winnerNoPrediction", -10)
      : winnerCorrect
        ? setting(pointsSettings, "winnerCorrect", 20)
        : setting(pointsSettings, "winnerIncorrect", -10);

  // MAN OF THE MATCH
  const momPoints = playoff
    ? !hasMomPrediction
      ? setting(pointsSettings, "playoffMomNoPrediction", 0)
      : momCorrect
        ? setting(pointsSettings, "playoffMomCorrect", 100)
        : setting(pointsSettings, "playoffMomIncorrect", 0)
    : !hasMomPrediction
      ? setting(pointsSettings, "momNoPrediction", 0)
      : momCorrect
        ? setting(pointsSettings, "momCorrect", 50)
        : setting(pointsSettings, "momIncorrect", 0);

  // FIRST INNINGS SCORE
  let scorePoints = 0;

  if (!hasScorePrediction) {
    scorePoints = playoff
      ? setting(pointsSettings, "playoffScoreNoPrediction", 0)
      : setting(pointsSettings, "scoreNoPrediction", 0);
  } else if (scoreDifference === 0) {
    scorePoints = playoff
      ? setting(pointsSettings, "playoffScoreExact", 100)
      : setting(pointsSettings, "scoreExact", 50);
  } else if (scoreDifference <= 5) {
    scorePoints = playoff
      ? setting(pointsSettings, "playoffScoreRange5", 40)
      : setting(pointsSettings, "scoreRange5", 20);
  } else if (scoreDifference <= 10) {
    scorePoints = playoff
      ? setting(pointsSettings, "playoffScoreRange10", 20)
      : setting(pointsSettings, "scoreRange10", 10);
  } else if (scoreDifference <= 15) {
    scorePoints = playoff
      ? setting(pointsSettings, "playoffScoreRange15", 10)
      : setting(pointsSettings, "scoreRange15", 5);
  } else {
    scorePoints = playoff
      ? setting(pointsSettings, "playoffScoreOutside", 0)
      : setting(pointsSettings, "scoreOutside", 0);
  }

  // PERFECT PREDICTION BONUS
  const bonusPoints =
    winnerCorrect && momCorrect && exactScore
      ? playoff
        ? setting(pointsSettings, "playoffPerfectPredictionBonus", 250)
        : setting(pointsSettings, "perfectPredictionBonus", 250)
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
        pointsSettings,
        "playoffImpactPlayerCorrect",
        25
      );

      if (Number(correctImpactPlayer.runs) >= 50) {
        impactPlayerRunsPoints = setting(
          pointsSettings,
          "playoffImpactPlayerRuns",
          30
        );
      }

      if (Number(correctImpactPlayer.wickets) >= 3) {
        impactPlayerWicketsPoints = setting(
          pointsSettings,
          "playoffImpactPlayerWickets",
          30
        );
      }

      if (predictedImpactPlayer === actualMom) {
        impactPlayerMomPoints = setting(
          pointsSettings,
          "playoffImpactPlayerMom",
          50
        );
      }
    }
  }

  // POWERPLAY MULTIPLIER
  const powerplay = prediction.powerplay === true;

  const multiplier = powerplay
    ? setting(pointsSettings, "powerplayMultiplier", 2)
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
    exactScore,

    updatedAt: require("firebase-admin").firestore.FieldValue.serverTimestamp()
  };
}


async function recalculateFixtureScores(db, fixtureId, fixture) {
  // Remove previously calculated scores if the fixture is no longer completed.
  if (fixture.status !== "Completed") {
    const oldScores = await db
      .collection("playerScores")
      .where("matchId", "==", fixtureId)
      .get();

    for (let start = 0; start < oldScores.docs.length; start += 400) {
      const batch = db.batch();

      oldScores.docs.slice(start, start + 400).forEach(doc => {
        batch.delete(doc.ref);
      });

      await batch.commit();
    }

    return;
  }

  if (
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

   
      const calculated = calculatePlayerScore(
        prediction,
        fixture,
        pointsSettings
      );

      batch.set(scoreRef, {
        playerId,
        matchId: fixtureId,
        ...calculated,
  manualOverrides:
  require("firebase-admin").firestore.FieldValue.delete()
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

  // POST: REFRESH / RESET AN EXISTING FIXTURE
  if (req.method === "POST" && body.action === "refresh") {
    const id = String(body.id || "").trim();

    if (!id) {
      badRequest("Fixture ID is required.");
    }

    const fixtureRef = collection.doc(id);
    const FieldValue = admin.firestore.FieldValue;

    const result = await db.runTransaction(async transaction => {
      const [
        fixtureSnapshot,
        predictionsSnapshot,
        scoresSnapshot,
        usageSnapshot
      ] = await Promise.all([
        transaction.get(fixtureRef),

        transaction.get(
          db.collection("predictions")
            .where("matchId", "==", id)
        ),

        transaction.get(
          db.collection("playerScores")
            .where("matchId", "==", id)
        ),

        transaction.get(
          db.collection("playerPowerplayUsage")
            .where("fixtureIds", "array-contains", id)
        )
      ]);

if (!fixtureSnapshot.exists) {
  const error = new Error("Fixture not found.");
  error.statusCode = 404;
  throw error;
}

      // Keep the transaction safely below Firestore's 500-write limit.
      const totalWrites =
        predictionsSnapshot.size +
        scoresSnapshot.size +
        usageSnapshot.size +
        1; // The fixture document itself.

      if (totalWrites > 450) {
        const error = new Error(
          "This fixture has too many records to refresh in one transaction. Please contact the administrator."
        );
        error.statusCode = 400;
        throw error;
      }
      
      // Delete all predictions belonging to this fixture.
      predictionsSnapshot.docs.forEach(doc => {
        transaction.delete(doc.ref);
      });

      // Delete all calculated scores, including manual overrides.
      scoresSnapshot.docs.forEach(doc => {
        transaction.delete(doc.ref);
      });

      // Refund Powerplay usage consumed by this fixture only.
      let powerplaysRefunded = 0;

      usageSnapshot.docs.forEach(doc => {
        const usage = doc.data();

        const fixtureIds = Array.isArray(usage.fixtureIds)
          ? usage.fixtureIds
          : [];

        if (!fixtureIds.includes(id)) {
          return;
        }

        const usedCount = Number(usage.usedCount || 0);

        transaction.update(doc.ref, {
          usedCount: Math.max(0, usedCount - 1),
          fixtureIds: fixtureIds.filter(
            fixtureId => fixtureId !== id
          ),
          updatedAt: FieldValue.serverTimestamp()
        });

        powerplaysRefunded++;
      });

      // Reset the existing fixture without changing its Match Number.
      transaction.update(fixtureRef, {
        team1: "",
        team2: "",
        date: "",
        startTime: "",
        venue: "",

        status: "Planned",

        winningTeam: "",
        innings1: {
          team: "",
          runs: null
        },
        manOfTheMatch: "",

        impactPlayer1: {
          player: "",
          runs: null,
          wickets: null
        },

        impactPlayer2: {
          player: "",
          runs: null,
          wickets: null
        },

        lockWinnerMomPP: false,
        lockScore: false,

        lockWinnerMomPPOverride: FieldValue.delete(),

        updatedAt: FieldValue.serverTimestamp()
      });

      return {
        predictionsDeleted: predictionsSnapshot.size,
        scoresDeleted: scoresSnapshot.size,
        powerplaysRefunded
      };
    });

    return res.status(200).json({
      success: true,
      id,
      message: "Fixture refreshed successfully.",
      ...result
    });
  }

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
        !["Planned", "Scheduled", "Completed", "Abandoned", "No Result"].includes(status)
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

     // Check the existing fixture before validating match results.
let existingFixtureData = null;
let teamsChanged = false;
let effectiveStatus = status;

if (req.method === "PUT") {
  const existingId = String(body.id || "").trim();

  if (!existingId) {
    badRequest("Fixture ID is required for editing.");
  }

  const existingSnapshot = await collection.doc(existingId).get();

  if (!existingSnapshot.exists) {
    return res.status(404).json({
      error: "Fixture not found."
    });
  }

  existingFixtureData = existingSnapshot.data();

  teamsChanged =
    String(existingFixtureData.team1 || "").trim() !== team1 ||
    String(existingFixtureData.team2 || "").trim() !== team2;

  if (
    teamsChanged &&
    existingFixtureData.status === "Completed"
  ) {
    effectiveStatus = "Planned";
  }
}

const winningTeam = teamsChanged
  ? ""
  : String(body.winningTeam || "").trim();

      if (winningTeam && ![team1, team2].includes(winningTeam)) {
        badRequest("Winning team must be one of the two match teams.");
      }

     const innings1 = teamsChanged
  ? { team: "", runs: null }
  : cleanInnings(body.innings1);

if (innings1.team && ![team1, team2].includes(innings1.team)) {
  badRequest("Innings team must be one of the match teams.");
}

      const manOfTheMatch = teamsChanged
  ? ""
  : String(body.manOfTheMatch || "").trim();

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
const impactPlayer1 = teamsChanged
  ? { player: "", runs: null, wickets: null }
  : cleanImpactPlayerResult(
      body.impactPlayer1,
      "Team 1 Impact Player"
    );

const impactPlayer2 = teamsChanged
  ? { player: "", runs: null, wickets: null }
  : cleanImpactPlayerResult(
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
 if (effectiveStatus === "Completed") {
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
  innings1,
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

// Preserve historical innings fields only when the teams are unchanged.
data.innings1 = teamsChanged
  ? { team: "", runs: null }
  : {
      ...(existingData.innings1 || {}),
      ...data.innings1
    };

const FieldValue = admin.firestore.FieldValue;

const savedData = await db.runTransaction(async transaction => {
  const fixtureSnapshot = await transaction.get(ref);

  if (!fixtureSnapshot.exists) {
    throw new Error("FIXTURE_NOT_FOUND");
  }

  const currentData = fixtureSnapshot.data();

  const teamsChanged =
    String(currentData.team1 || "").trim() !== team1 ||
    String(currentData.team2 || "").trim() !== team2;

  const shouldResetPredictions =
    ["Scheduled", "Completed"].includes(currentData.status) &&
    teamsChanged;

 const updateData = {
  ...data,
  status: teamsChanged && currentData.status === "Completed"
    ? "Planned"
    : data.status,
  lockWinnerMomPP: shouldResetPredictions
    ? false
    : currentData.lockWinnerMomPP === true,
  lockScore: shouldResetPredictions
    ? false
    : currentData.lockScore === true
};
  
  if (shouldResetPredictions) {
    const predictionsQuery = db
      .collection("predictions")
      .where("matchId", "==", id);

    const predictionsSnapshot = await transaction.get(
      predictionsQuery
    );

    // Identify players who actually selected Powerplay.
    const powerplayPlayerIds = [
      ...new Set(
        predictionsSnapshot.docs
          .filter(doc => doc.data().powerplay === true)
          .map(doc => String(doc.data().playerId || "").trim())
          .filter(Boolean)
      )
    ];

    const usageRefs = powerplayPlayerIds.map(playerId =>
      db.collection("playerPowerplayUsage").doc(playerId)
    );

    // Read all usage records before performing any writes.
    const usageSnapshots = await Promise.all(
      usageRefs.map(usageRef => transaction.get(usageRef))
    );

    const usageByPlayer = new Map();

    powerplayPlayerIds.forEach((playerId, index) => {
      usageByPlayer.set(playerId, {
        ref: usageRefs[index],
        snapshot: usageSnapshots[index]
      });
    });

    // Clear only the four predictions affected by a team change.
   for (const predictionDoc of predictionsSnapshot.docs) {
  transaction.update(predictionDoc.ref, {
    winner: FieldValue.delete(),
    mom: FieldValue.delete(),
    score: FieldValue.delete(),
    powerplay: FieldValue.delete(),
    impactPlayer: FieldValue.delete(),
    updatedAt: FieldValue.serverTimestamp()
  });
}

    // Refund only Powerplays recorded as consumed for this fixture.
    for (const playerId of powerplayPlayerIds) {
      const usage = usageByPlayer.get(playerId);

      if (!usage.snapshot.exists) {
        continue;
      }

      const usageData = usage.snapshot.data();
      const fixtureIds = Array.isArray(usageData.fixtureIds)
        ? usageData.fixtureIds
        : [];

      // No fixture ID means this Powerplay was not recorded as consumed.
      if (!fixtureIds.includes(id)) {
        continue;
      }

      const usedCount = Number(usageData.usedCount || 0);

      transaction.set(
        usage.ref,
        {
          usedCount: Math.max(0, usedCount - 1),
          fixtureIds: fixtureIds.filter(fixtureId => fixtureId !== id),
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
    }
  }

  transaction.update(ref, {
    ...updateData,
    updatedAt: FieldValue.serverTimestamp()
  });

  return updateData;
});

// Recalculate scores using the fixture data saved by the transaction.
await recalculateFixtureScores(db, id, savedData);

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
// Export scoring functions for use by the Points API.
module.exports.calculatePlayerScore = calculatePlayerScore;
module.exports.recalculateFixtureScores = recalculateFixtureScores;
