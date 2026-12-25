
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

function cleanInnings(value) {
  const innings = value || {};
  const runs = innings.runs === "" || innings.runs == null
    ? null : Number(innings.runs);
  const wickets = innings.wickets === "" || innings.wickets == null
    ? null : Number(innings.wickets);

  if (runs !== null && (!Number.isInteger(runs) || runs < 0)) {
    throw new Error("Invalid innings runs.");
  }

  if (wickets !== null &&
      (!Number.isInteger(wickets) || wickets < 0 || wickets > 10)) {
    throw new Error("Invalid innings wickets.");
  }

  const overs = String(innings.overs || "").trim();

  if (overs && !/^\d{1,2}(\.\d{1,2})?$/.test(overs)) {
    throw new Error("Enter overs in a valid format, e.g. 19.4.");
  }

  return {
    team: String(innings.team || "").trim(),
    runs,
    wickets,
    overs
  };
}

module.exports = async (req, res) => {
  res.setHeader(
    "Access-Control-Allow-Origin",
    process.env.ALLOWED_ORIGIN || "*"
  );
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");

  if (req.method === "OPTIONS") return res.status(204).end();

  try {
    const admin = getAdmin();
    await requireAdmin(req, admin);

    const db = admin.firestore();
    const collection = db.collection("fixtures");

    if (req.method === "GET") {
      const snapshot = await collection.orderBy("matchNumber").get();

      const fixtures = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));

      return res.status(200).json({ fixtures });
    }

    if (req.method === "POST" || req.method === "PUT") {
      const body = req.body || {};

      const matchNumber = Number(body.matchNumber);
      const team1 = String(body.team1 || "").trim();
      const team2 = String(body.team2 || "").trim();
      const date = String(body.date || "");
      const venue = String(body.venue || "").trim();
      const status = String(body.status || "Scheduled");

      if (!Number.isInteger(matchNumber) || matchNumber < 1) {
        return res.status(400).json({ error: "Enter a valid match number." });
      }

      if (!team1 || !team2 || team1.toLowerCase() === team2.toLowerCase()) {
        return res.status(400).json({ error: "Enter two different teams." });
      }

      if (!date || Number.isNaN(Date.parse(date))) {
        return res.status(400).json({ error: "Enter a valid match date." });
      }

      if (!["Scheduled", "Completed", "Abandoned", "No Result"].includes(status)) {
        return res.status(400).json({ error: "Invalid match status." });
      }

      const winningTeam = String(body.winningTeam || "").trim();

      if (winningTeam && ![team1, team2].includes(winningTeam)) {
        return res.status(400).json({ error: "Winning team must be one of the two match teams." });
      }

      const innings1 = cleanInnings(body.innings1);
      const innings2 = cleanInnings(body.innings2);

      for (const innings of [innings1, innings2]) {
        if (innings.team && ![team1, team2].includes(innings.team)) {
          return res.status(400).json({ error: "Innings team must be one of the match teams." });
        }
      }

      if (innings1.team && innings2.team && innings1.team === innings2.team) {
        return res.status(400).json({ error: "The two innings must have different batting teams." });
      }

      const data = {
        matchNumber,
        team1,
        team2,
        date,
        venue,
        status,
        winningTeam,
        resultDescription: String(body.resultDescription || "").trim(),
        innings1,
        innings2,
        manOfTheMatch: String(body.manOfTheMatch || "").trim(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      };

      if (req.method === "POST") {
        const ref = await collection.add({
          ...data,
          createdAt: admin.firestore.FieldValue.serverTimestamp()
        });

        return res.status(201).json({ id: ref.id, message: "Fixture created." });
      }

      const id = String(body.id || "").trim();

      if (!id) {
        return res.status(400).json({ error: "Fixture ID is required for editing." });
      }

      const ref = collection.doc(id);
      const existing = await ref.get();

      if (!existing.exists) {
        return res.status(404).json({ error: "Fixture not found." });
      }

      await ref.update(data);

      return res.status(200).json({ id, message: "Fixture updated." });
    }

    return res.status(405).json({ error: "Method not allowed." });

  } catch (error) {
    console.error("Fixtures API error:", error);

    const status =
      error.message === "UNAUTHORIZED" ? 401 :
      error.message === "FORBIDDEN" ? 403 : 500;

    return res.status(status).json({
      error: status === 500 ? "Unable to complete fixture request." : error.message
    });
  }
};
