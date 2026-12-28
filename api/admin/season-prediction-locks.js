
const { getAdmin } = require("../_lib/firebaseAdmin");

async function requireAdmin(req, admin) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ")
    ? header.slice(7)
    : "";

  if (!token) {
    throw new Error("UNAUTHORIZED");
  }

  const decoded = await admin.auth().verifyIdToken(token);

  if (decoded.admin !== true && decoded.role !== "admin") {
    throw new Error("UNAUTHORIZED");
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
    "GET, PUT, OPTIONS"
  );

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (!["GET", "PUT"].includes(req.method)) {
    return res.status(405).json({
      error: "Method not allowed."
    });
  }

  try {
    const admin = getAdmin();

    await requireAdmin(req, admin);

    const db = admin.firestore();

    const settingsRef = db
      .collection("leagueSettings")
      .doc("seasonPredictions");

    // GET: Retrieve both manual lock statuses.
    if (req.method === "GET") {
      const snapshot = await settingsRef.get();

      const settings = snapshot.exists
        ? snapshot.data()
        : {};

      return res.status(200).json({
        p1Locked: settings.p1Locked === true,
        r1Locked: settings.r1Locked === true
      });
    }

    // PUT: Update one stage's manual lock status.
    const { stage, locked } = req.body || {};

    if (!["p1", "r1"].includes(stage)) {
      return res.status(400).json({
        error: "Stage must be either p1 or r1."
      });
    }

    if (typeof locked !== "boolean") {
      return res.status(400).json({
        error: "Locked must be true or false."
      });
    }

    const field = stage === "p1"
      ? "p1Locked"
      : "r1Locked";

    await settingsRef.set(
      {
        [field]: locked,
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      },
      { merge: true }
    );

    // Return the latest status of both stages.
    const updatedSnapshot = await settingsRef.get();
    const updatedSettings = updatedSnapshot.data() || {};

    return res.status(200).json({
      p1Locked: updatedSettings.p1Locked === true,
      r1Locked: updatedSettings.r1Locked === true
    });

  } catch (error) {
    console.error(
      "Season Prediction Locks API error:",
      error
    );

    if (error.message === "UNAUTHORIZED") {
      return res.status(401).json({
        error: "Unauthorized. Administrator access required."
      });
    }

    return res.status(500).json({
      error: "Unable to update Season Predictions lock settings."
    });
  }
};
