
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

  const check = new Date(Date.UTC(year, month - 1, day));

  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error("Invalid match date.");
  }

  return Date.UTC(year, month - 1, day, hours - 5, minutes - 30);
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
    "GET, OPTIONS"
  );

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method !== "GET") {
    return res.status(405).json({
      error: "Method not allowed."
    });
  }

  try {
    const admin = getAdmin();

    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ")
      ? header.slice(7)
      : "";

    if (!token) {
      return res.status(401).json({
        error: "Please sign in again."
      });
    }

    const decoded = await admin.auth().verifyIdToken(token);

    if (
      decoded.role !== "player" ||
      !decoded.playerId
    ) {
      return res.status(403).json({
        error: "Player access required."
      });
    }

    const db = admin.firestore();

    const loggedInPlayer = await db
      .collection("players")
      .doc(decoded.playerId)
      .get();

    if (!loggedInPlayer.exists || !loggedInPlayer.data().active) {
      return res.status(403).json({
        error: "Your player account is inactive."
      });
    }

    const { fixtureId, playerId } = req.query || {};

    // -----------------------------------------
    // ALL-PLAYER MATCH PREDICTIONS
    // -----------------------------------------

    if (req.query?.view === "allPredictions") {

      // Load fixtures and active players for the dropdown.
      const [fixturesSnapshot, playersSnapshot] = await Promise.all([
        db.collection("fixtures").get(),
        db.collection("players").where("active", "==", true).get()
      ]);

      const fixtures = fixturesSnapshot.docs
        .filter(doc =>
          ["Scheduled", "Completed"].includes(doc.data().status)
        )
        .map(doc => {
          const fixture = doc.data();

          return {
            id: doc.id,
            matchNumber: fixture.matchNumber,
            team1: fixture.team1,
            team2: fixture.team2,
            date: fixture.date,
            status: fixture.status
          };
        })
        .sort((a, b) =>
          Number(a.matchNumber) - Number(b.matchNumber)
        );

      const players = playersSnapshot.docs
        .map(doc => ({
          id: doc.id,
          name: doc.data().name
        }))
        .filter(player => player.name)
        .sort((a, b) => a.name.localeCompare(b.name));

      // Return dropdown options when no match is selected.
           if (!fixtureId) {
        return res.status(200).json({
          fixtures,
          players
        });
      }

      // Verify selected fixture.
      const fixtureDoc = await db
        .collection("fixtures")
        .doc(String(fixtureId))
        .get();

      if (!fixtureDoc.exists) {
        return res.status(404).json({
          error: "Fixture not found."
        });
      }

      const fixture = fixtureDoc.data();

      if (!["Scheduled", "Completed"].includes(fixture.status)) {
        return res.status(403).json({
          error: "Predictions are unavailable for this fixture."
        });
      }

      // Determine Winner, MOM and PP visibility.
      const override = fixture.lockWinnerMomPPOverride;
      const startTimestamp = getMatchTimestampIST(
        fixture.date,
        fixture.startTime
      );

      const manuallyUnlocked =
        override === "unlocked" &&
        ["Scheduled", "Live"].includes(fixture.status);

      const manuallyLocked = override === "locked";

      const winnerMomPPLocked =
        fixture.status === "Completed" ||
        manuallyLocked ||
        (
          !manuallyUnlocked &&
          (
            fixture.lockWinnerMomPP === true ||
            fixture.status !== "Scheduled" ||
            Date.now() >= startTimestamp
          )
        );

      // Score has its own independent lock.
      // It also becomes visible automatically when the match is completed.
      const scoreLocked =
        fixture.lockScore === true ||
        fixture.status === "Completed";

      // Retrieve every active player's prediction.
      const predictionRefs = players.map(player =>
        db.collection("predictions").doc(
          `${fixtureId}_${player.id}`
        )
      );

      const predictionDocs = predictionRefs.length
        ? await db.getAll(...predictionRefs)
        : [];

      const predictionMap = new Map(
        predictionDocs.map(doc => [
          doc.id,
          doc.exists ? doc.data() : {}
        ])
      );

      const results = players.map(player => {
        const prediction =
          predictionMap.get(`${fixtureId}_${player.id}`) || {};

        return {
          playerId: player.id,
          playerName: player.name,

          winner: winnerMomPPLocked
            ? prediction.winner || null
            : null,

          mom: winnerMomPPLocked
            ? prediction.mom || null
            : null,

          powerplay: winnerMomPPLocked
            ? prediction.powerplay === true
              ? true
              : prediction.powerplay === false
                ? false
                : null
            : null,

          score: scoreLocked
            ? Number.isInteger(prediction.score)
              ? prediction.score
              : null
            : null
        };
      });

      return res.status(200).json({
        fixture: {
          id: fixtureDoc.id,
          matchNumber: fixture.matchNumber,
          team1: fixture.team1,
          team2: fixture.team2,
          date: fixture.date,
          status: fixture.status
        },

        visibility: {
          winner: winnerMomPPLocked,
          mom: winnerMomPPLocked,
          powerplay: winnerMomPPLocked,
          score: scoreLocked
        },

        players: results
      });

    } 

    // Load dropdown options when no fixture/player is selected.
    if (!fixtureId && !playerId) {
      const [fixturesSnapshot, playersSnapshot] = await Promise.all([
        db.collection("fixtures").get(),
        db.collection("players").get()
      ]);

      const fixtures = fixturesSnapshot.docs
        .filter(doc => doc.data().status === "Completed")
        .map(doc => {
          const fixture = doc.data();

          return {
            id: doc.id,
            matchNumber: fixture.matchNumber,
            team1: fixture.team1,
            team2: fixture.team2,
            date: fixture.date
          };
        })
        .sort((a, b) =>
          Number(a.matchNumber) - Number(b.matchNumber)
        );

      const players = playersSnapshot.docs
        .map(doc => ({
          id: doc.id,
          name: doc.data().name
        }))
        .filter(player => player.name)
        .sort((a, b) =>
          a.name.localeCompare(b.name)
        );

      return res.status(200).json({
        fixtures,
        players
      });
    }

    if (!fixtureId || !playerId) {
      return res.status(400).json({
        error: "Select both a completed fixture and a player."
      });
    }

    // Verify that the requested fixture is completed.
    const fixtureRef = db.collection("fixtures").doc(String(fixtureId));
    const fixtureDoc = await fixtureRef.get();

    if (!fixtureDoc.exists) {
      return res.status(404).json({
        error: "Fixture not found."
      });
    }

    const fixture = fixtureDoc.data();

    if (fixture.status !== "Completed") {
      return res.status(403).json({
        error: "Past results are available only for completed fixtures."
      });
    }

    // Verify that the selected player exists.
    const selectedPlayerDoc = await db
      .collection("players")
      .doc(String(playerId))
      .get();

    if (!selectedPlayerDoc.exists) {
      return res.status(404).json({
        error: "Player not found."
      });
    }

    const selectedPlayer = selectedPlayerDoc.data();

    const documentId = `${fixtureId}_${playerId}`;

    const [predictionDoc, scoreDoc] = await Promise.all([
      db.collection("predictions").doc(documentId).get(),
      db.collection("playerScores").doc(documentId).get()
    ]);

    const prediction = predictionDoc.exists
      ? predictionDoc.data()
      : {};

    const score = scoreDoc.exists
      ? scoreDoc.data()
      : {};

    return res.status(200).json({
      fixture: {
        id: fixtureDoc.id,
        matchNumber: fixture.matchNumber,
        team1: fixture.team1,
        team2: fixture.team2,
        date: fixture.date,
        status: fixture.status,
        winningTeam: fixture.winningTeam,
        manOfTheMatch: fixture.manOfTheMatch,
        innings1: fixture.innings1 || {},
        impactPlayer1: fixture.impactPlayer1 || null,
        impactPlayer2: fixture.impactPlayer2 || null
      },

      player: {
        id: String(playerId),
        name: selectedPlayer.name
      },

      prediction: {
        winner: prediction.winner || "",
        mom: prediction.mom || "",
        impactPlayer: prediction.impactPlayer || "",
        score: prediction.score ?? null,
        powerplay: prediction.powerplay === true
      },

      score: {
        winnerPoints: score.winnerPoints ?? 0,
        momPoints: score.momPoints ?? 0,
        scorePoints: score.scorePoints ?? 0,
        bonusPoints: score.bonusPoints ?? 0,
        impactPlayerPoints: score.impactPlayerPoints ?? 0,
        impactPlayerRunsPoints: score.impactPlayerRunsPoints ?? 0,
        impactPlayerWicketsPoints: score.impactPlayerWicketsPoints ?? 0,
        impactPlayerMomPoints: score.impactPlayerMomPoints ?? 0,
        multiplier: score.multiplier ?? 1,
        totalPoints: score.totalPoints ?? 0,
        winnerCorrect: score.winnerCorrect ?? false,
        momCorrect: score.momCorrect ?? false,
        exactScore: score.exactScore ?? false,
        manualOverrides: score.manualOverrides || {}
      }
    });

  } catch (error) {
    console.error("Player Past Results API error:", error);

    if (
      error.code === "auth/id-token-expired" ||
      error.code === "auth/argument-error" ||
      error.code === "auth/invalid-id-token"
    ) {
      return res.status(401).json({
        error: "Your session has expired. Please sign in again."
      });
    }

    return res.status(500).json({
      error: "Unable to load past results."
    });
  }
};
