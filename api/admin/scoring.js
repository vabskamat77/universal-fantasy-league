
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

  try {
    const admin = getAdmin();
    await requireAdmin(req, admin);

    if (req.method !== "GET") {
      return res.status(405).json({
        error: "Method not allowed."
      });
    }

    const db = admin.firestore();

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

  } catch (error) {
    console.error("Scoring API error:", error);

    const status =
      error.message === "UNAUTHORIZED" ? 401 :
      error.message === "FORBIDDEN" ? 403 :
      500;

    return res.status(status).json({
      error: status === 500
        ? "Unable to load scoring data."
        : error.message
    });
  }
};
