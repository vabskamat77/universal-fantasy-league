
const { getAdmin } = require("./_lib/firebaseAdmin");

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

    // Verify that the logged-in player is active.
    const loggedInPlayer = await db
      .collection("players")
      .doc(decoded.playerId)
      .get();

    if (!loggedInPlayer.exists || !loggedInPlayer.data().active) {
      return res.status(403).json({
        error: "Your player account is inactive."
      });
    }

    // Load players, fixtures and scores.
    const [
      playersSnapshot,
      fixturesSnapshot,
      scoresSnapshot,
      powerplaySnapshot
    ] = await Promise.all([
      db.collection("players").get(),
      db.collection("fixtures").get(),
      db.collection("playerScores").get(),
      db.collection("playerPowerplayUsage").get()
    ]);

    // Use all completed fixtures, matching Admin Standings.
    const completedFixtures = fixturesSnapshot.docs
      .filter(doc => doc.data().status === "Completed")
      .map(doc => ({
        id: doc.id,
        matchNumber: doc.data().matchNumber
      }))
      .sort((a, b) =>
        Number(a.matchNumber) - Number(b.matchNumber)
      );

    const includedFixtureIds = new Set(
      completedFixtures.map(fixture => fixture.id)
    );

    const scores = scoresSnapshot.docs.map(doc => doc.data());
    const powerplayUsageByPlayer = new Map(
  powerplaySnapshot.docs.map(doc => [
    doc.id,
    Number(doc.data().usedCount || 0)
  ])
);

    // Calculate aggregate standings for every player.
    const rows = playersSnapshot.docs
      .map(doc => {
        const player = doc.data();

        const playerScores = scores.filter(score =>
          score.playerId === doc.id &&
          includedFixtureIds.has(score.matchId)
        );

        const totalPoints = playerScores.reduce(
          (sum, score) =>
            sum + Number(score.totalPoints || 0),
          0
        );

        const bingo = playerScores.filter(
          score => score.exactScore === true
        ).length;

        const mom = playerScores.filter(
          score => score.momCorrect === true
        ).length;

        const wins = playerScores.filter(
          score => score.winnerCorrect === true
        ).length;

        return {
  id: doc.id,
  name: player.name || "",
  active: player.active === true,
  totalPoints,
  bingo,
  mom,
  wins,
  powerplayUsed: powerplayUsageByPlayer.get(doc.id) || 0
};
      })
      .filter(player => player.name);

    // Use the exact Admin Standings ranking order.
    rows.sort((a, b) =>
      b.totalPoints - a.totalPoints ||
      b.bingo - a.bingo ||
      b.mom - a.mom ||
      b.wins - a.wins ||
      a.name.localeCompare(b.name)
    );

    return res.status(200).json({
      standings: rows.map((player, index) => ({
        rank: index + 1,
        name: player.name,
        active: player.active,
        totalPoints: player.totalPoints,
        bingo: player.bingo,
        mom: player.mom,
        wins: player.wins,
        powerplayUsed: player.powerplayUsed
      })),
      lastCompletedMatch: completedFixtures.length
        ? completedFixtures[completedFixtures.length - 1].matchNumber
        : null
    });

  } catch (error) {
    console.error("Player Standings API error:", error);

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
      error: "Unable to load standings."
    });
  }
};
