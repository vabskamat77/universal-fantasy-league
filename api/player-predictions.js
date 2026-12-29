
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

 function getPowerplayLimit(settings = {}) {
  const configuredLimit = Number(settings.powerplayLimit);

  return Number.isInteger(configuredLimit) && configuredLimit >= 0
    ? configuredLimit
    : 5;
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

  // Count teams removed from the original P1 top four.
  const p1Teams = new Set(p1.topFour);
  const r1Teams = new Set(r1.topFour);

  const teamChanges = [...p1Teams].filter(
    team => !r1Teams.has(team)
  ).length;

  // Detect whether any team appearing in both predictions
  // has moved to a different finishing position.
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


    // -----------------------------------------
    // SEASON PREDICTIONS (P1 / R1)
    // -----------------------------------------

    const seasonRequest =
      req.method === "GET"
        ? req.query.type === "seasonPredictions"
        : req.body?.type === "seasonPredictions";

    if (seasonRequest) {
      const playerId = decoded.playerId;

      const seasonRef = db
        .collection("seasonPredictions")
        .doc(playerId);

      const lockRef = db
        .collection("leagueSettings")
        .doc("seasonPredictions");

      // GET: Return this player's own predictions and league teams.
      if (req.method === "GET") {

        const pointsRef = db
  .collection("leagueSettings")
  .doc("points");

const [seasonDoc, lockDoc, teamsSnapshot, pointsDoc] =
  await Promise.all([
    seasonRef.get(),
    lockRef.get(),
    db.collection("fixtureTeams").get(),
    pointsRef.get()
  ]);

const teams = teamsSnapshot.docs
  .map(doc => String(doc.data().name || "").trim())
  .filter(Boolean);

const uniqueTeams = [...new Set(teams)].sort();

        const locks = lockDoc.exists ? lockDoc.data() : {};
        const saved = seasonDoc.exists ? seasonDoc.data() : {};

     const points = pointsDoc.exists ? pointsDoc.data() : {};

return res.status(200).json({
  teams: uniqueTeams,
  p1Locked: locks.p1Locked === true,
  r1Locked: locks.r1Locked === true,
  p1: saved.p1 || null,
  r1: saved.r1 || null,
  penaltySettings: {
    teamChange: Number(points.seasonTeamChangePenalty ?? 50),
    positionShuffle: Number(points.seasonPositionShufflePenalty ?? 50),
    finalWinnerChange: Number(points.seasonFinalWinnerChangePenalty ?? 50)
  }
});
      }

      // POST: Submit or update P1 / R1.
      const body = req.body || {};
      const stage = String(body.stage || "").toLowerCase();

      if (!["p1", "r1"].includes(stage)) {
        return res.status(400).json({
          error: "Select a valid prediction stage."
        });
      }

      const topFour = body.topFour;
      const finalWinner = String(body.finalWinner || "").trim();

      if (
        !Array.isArray(topFour) ||
        topFour.length !== 4 ||
        topFour.some(team => typeof team !== "string" || !team.trim())
      ) {
        return res.status(400).json({
          error: "Select all four teams in finishing order."
        });
      }

      const cleanTopFour = topFour.map(team => team.trim());

      if (new Set(cleanTopFour).size !== 4) {
        return res.status(400).json({
          error: "Each of the four positions must have a different team."
        });
      }

      if (!finalWinner) {
        return res.status(400).json({
          error: "Select your predicted Final winner."
        });
      }

      // Verify selections against the actual league teams.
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
        return res.status(400).json({
          error: "One or more selected teams are not valid league teams."
        });
      }

      // Check administrator locks and calculate penalties atomically.
const pointsRef = db
  .collection("leagueSettings")
  .doc("points");

const saveResult = await db.runTransaction(async transaction => {
  const [lockDoc, seasonDoc, pointsDoc] = await Promise.all([
    transaction.get(lockRef),
    transaction.get(seasonRef),
    transaction.get(pointsRef)
  ]);

  const locks = lockDoc.exists ? lockDoc.data() : {};

  const locked = stage === "p1"
    ? locks.p1Locked === true
    : locks.r1Locked === true;

  if (locked) {
    throw new Error(
      stage === "p1"
        ? "P1 submissions are locked by the administrator."
        : "R1 submissions are locked by the administrator."
    );
  }

  const existing = seasonDoc.exists ? seasonDoc.data() : {};

  // R1 requires an original P1 submission.
  if (stage === "r1" && !existing.p1) {
    throw new Error(
      "Please submit your P1 predictions before submitting R1."
    );
  }

  const prediction = {
    topFour: cleanTopFour,
    finalWinner,
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  };

  let penalty = null;

  if (stage === "r1") {
    const settings = pointsDoc.exists ? pointsDoc.data() : {};

    penalty = calculateSeasonRevisionPenalty(
      existing.p1,
      prediction,
      settings
    );
  }

  transaction.set(
    seasonRef,
    {
      playerId,
      [stage]: prediction
    },
    { merge: true }
  );

  return {
    prediction,
    penalty
  };
});


    return res.status(200).json({
  message: `${stage.toUpperCase()} prediction saved successfully.`,
  stage,
  topFour: saveResult.prediction.topFour,
  finalWinner: saveResult.prediction.finalWinner,
  penalty: saveResult.penalty
});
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

const powerplayLimit = getPowerplayLimit(
  settingsDoc.exists ? settingsDoc.data() : {}
);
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
  
  lockWinnerMomPP: (() => {
    const override = fixture.lockWinnerMomPPOverride;
    const startTimestamp = getMatchTimestampIST(
      fixture.date,
      fixture.startTime
    );

    if (fixture.status === "Completed") return true;
    if (override === "locked") return true;

    if (
      override === "unlocked" &&
      ["Scheduled", "Live"].includes(fixture.status)
    ) {
      return false;
    }

    return (
      fixture.lockWinnerMomPP === true ||
      fixture.status !== "Scheduled" ||
      Date.now() >= startTimestamp
    );
  })(),
  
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

// Enforce automatic scheduled-time lock and administrator overrides.
if (includesWinnerMomPP) {
  const override = fixture.lockWinnerMomPPOverride;

  const startTimestamp = getMatchTimestampIST(
    fixture.date,
    fixture.startTime
  );

  const manuallyUnlocked =
    override === "unlocked" &&
    ["Scheduled", "Live"].includes(fixture.status);

  const manuallyLocked = override === "locked";

  const automaticallyLocked =
    fixture.lockWinnerMomPP === true ||
    fixture.status !== "Scheduled" ||
    Date.now() >= startTimestamp;

  if (
    fixture.status === "Completed" ||
    manuallyLocked ||
    (!manuallyUnlocked && automaticallyLocked)
  ) {
    return res.status(400).json({
      error: "Winner, Man of the Match, Impact Player and Powerplay predictions are locked."
    });
  }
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

const powerplayLimit = getPowerplayLimit(
  settingsDoc.exists ? settingsDoc.data() : {}
);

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

// Save atomically while rechecking the latest fixture lock.
const saveResult = await db.runTransaction(async transaction => {
  const latestFixtureDoc = await transaction.get(
    db.collection("fixtures").doc(matchId)
  );

  if (!latestFixtureDoc.exists) {
    return { error: "Match not found." };
  }

  const latestFixture = latestFixtureDoc.data();

  if (includesWinnerMomPP) {
    const override = latestFixture.lockWinnerMomPPOverride;

    const startTimestamp = getMatchTimestampIST(
      latestFixture.date,
      latestFixture.startTime
    );

    const manuallyUnlocked =
      override === "unlocked" &&
      ["Scheduled", "Live"].includes(latestFixture.status);

    const manuallyLocked = override === "locked";

    const automaticallyLocked =
      latestFixture.lockWinnerMomPP === true ||
      latestFixture.status !== "Scheduled" ||
      Date.now() >= startTimestamp;

    if (
      latestFixture.status === "Completed" ||
      manuallyLocked ||
      (!manuallyUnlocked && automaticallyLocked)
    ) {
      return {
        error: "Winner, Man of the Match, Impact Player and Powerplay predictions are locked."
      };
    }
  }

  transaction.set(predictionRef, updates, { merge: true });

  return { saved: true };
});

if (saveResult.error) {
  return res.status(400).json({ error: saveResult.error });
}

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
  error.message === "Invalid match start time." ||
  error.message === "P1 submissions are locked by the administrator." ||
  error.message === "R1 submissions are locked by the administrator." ||
  error.message === "Please submit your P1 predictions before submitting R1."
) {
  return res.status(400).json({ error: error.message });
}

    return res.status(500).json({
      error: "Unable to process your prediction right now."
    });
  }
};
