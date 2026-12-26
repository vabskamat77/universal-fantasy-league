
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

      if (!Number.isInteger(matchNumber) || matchNumber < 1) {
        badRequest("Enter a valid match number.");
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

      // Validate against saved Fixture Settings.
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
