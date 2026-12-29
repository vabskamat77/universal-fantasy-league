
const { getAdmin } = require("./_lib/firebaseAdmin");

function getMatchTimestampIST(date, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) {
    return null;
  }

  if (!/^\d{2}:\d{2}$/.test(String(time || ""))) {
    return null;
  }

  const [year, month, day] = date.split("-").map(Number);
  const [hours, minutes] = time.split(":").map(Number);

  if (
    month < 1 || month > 12 ||
    day < 1 || day > 31 ||
    hours < 0 || hours > 23 ||
    minutes < 0 || minutes > 59
  ) {
    return null;
  }

  const check = new Date(Date.UTC(year, month - 1, day));

  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  // IST is UTC+05:30.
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

    const playerRef = db.collection("players").doc(decoded.playerId);
    const playerDoc = await playerRef.get();

    if (!playerDoc.exists || !playerDoc.data().active) {
      return res.status(403).json({
        error: "Your player account is inactive."
      });
    }

    const player = playerDoc.data();

    const [fixturesSnapshot, squadsSnapshot] = await Promise.all([
      db.collection("fixtures").get(),
      db.collection("teamSquads").get()
    ]);

    const now = Date.now();

    const fixtures = fixturesSnapshot.docs.map(doc => {
      const fixture = doc.data();

      const startTimestamp = getMatchTimestampIST(
        fixture.date,
        fixture.startTime
      );

      return {
        id: doc.id,
        ...fixture,
        startTimestamp
      };
    });

const scheduledFixtures = fixtures
  .filter(fixture =>
    fixture.status === "Scheduled" &&
    fixture.startTimestamp !== null
  )
  .sort((a, b) =>
    Number(a.matchNumber) - Number(b.matchNumber)
  );

const upcomingFixtures = scheduledFixtures
  .filter(fixture => fixture.startTimestamp >= now);

const nextFixture = upcomingFixtures[0] || null;

function getFixtureSquads(fixture) {
  const result = {
    team1: [],
    team2: []
  };

  if (!fixture) {
    return result;
  }

  for (const doc of squadsSnapshot.docs) {
    const squad = doc.data();

    if (squad.team === fixture.team1) {
      result.team1.push(squad.name);
    }

    if (squad.team === fixture.team2) {
      result.team2.push(squad.name);
    }
  }

  result.team1.sort();
  result.team2.sort();

  return result;
}

const fixturesWithSquads = scheduledFixtures.map(fixture => ({
  id: fixture.id,
  matchNumber: fixture.matchNumber,
  team1: fixture.team1,
  team2: fixture.team2,
  date: fixture.date,
  startTime: fixture.startTime,
  venue: fixture.venue,
  startTimestamp: fixture.startTimestamp,
  squads: getFixtureSquads(fixture)
}));

const squads = getFixtureSquads(nextFixture);

return res.status(200).json({
  player: {
    id: decoded.playerId,
    name: player.name
  },
  nextFixture: nextFixture ? {
    id: nextFixture.id,
    matchNumber: nextFixture.matchNumber,
    team1: nextFixture.team1,
    team2: nextFixture.team2,
    date: nextFixture.date,
    startTime: nextFixture.startTime,
    venue: nextFixture.venue,
    startTimestamp: nextFixture.startTimestamp
  } : null,
  fixtures: fixturesWithSquads,
  squads
});

  } catch (error) {
    console.error("Player dashboard API error:", error);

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
      error: "Unable to load your dashboard."
    });
  }
};
