
const { getAdmin } = require("../_lib/firebaseAdmin");
const {
  recalculateFixtureScores
} = require("./fixtures");

async function requireAdmin(req, admin) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";

  if (!token) throw new Error("UNAUTHORIZED");

  const decoded = await admin.auth().verifyIdToken(token);

  if (decoded.admin !== true && decoded.role !== "admin") {
    throw new Error("FORBIDDEN");
  }
}

const DEFAULT_SETTINGS = {
  // League scoring (Matches 1–70)
  winnerCorrect: 20,
  winnerIncorrect: -10,
  winnerNoPrediction: -10,

  momCorrect: 50,
  momIncorrect: 0,
  momNoPrediction: 0,

  scoreExact: 50,
  scoreRange5: 20,
  scoreRange10: 10,
  scoreRange15: 5,
  scoreOutside: 0,
  scoreNoPrediction: 0,

  perfectPredictionBonus: 250,

  // Playoff scoring (Matches 71–74)
  playoffWinnerCorrect: 40,
  playoffWinnerIncorrect: -20,
  playoffWinnerNoPrediction: -20,

  playoffMomCorrect: 100,
  playoffMomIncorrect: 0,
  playoffMomNoPrediction: 0,

  playoffScoreExact: 100,
  playoffScoreRange5: 40,
  playoffScoreRange10: 20,
  playoffScoreRange15: 10,
  playoffScoreOutside: 0,
  playoffScoreNoPrediction: 0,

  playoffPerfectPredictionBonus: 250,

  // Playoff Impact Player scoring
  playoffImpactPlayerCorrect: 25,
  playoffImpactPlayerRuns: 30,
  playoffImpactPlayerWickets: 30,
  playoffImpactPlayerMom: 50,

  // Powerplay settings (shared by League and Playoffs)
  powerplayLimit: 5,
  powerplayMultiplier: 2
};

const SETTINGS_COLLECTION = "leagueSettings";
const SETTINGS_DOCUMENT = "points";

function validateSettings(body) {
  const settings = {};

  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    const value = body[key];

    if (
      value === undefined ||
      value === null ||
      value === "" ||
      !Number.isFinite(Number(value))
    ) {
      throw new Error("INVALID_SETTINGS");
    }

    settings[key] = Number(value);
  }

  if (
    !Number.isInteger(settings.powerplayLimit) ||
    settings.powerplayLimit < 0 ||
    !Number.isInteger(settings.powerplayMultiplier) ||
    settings.powerplayMultiplier < 1
  ) {
    throw new Error("INVALID_SETTINGS");
  }

  return settings;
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

  try {
    const admin = getAdmin();
    await requireAdmin(req, admin);

    const db = admin.firestore();
    const ref = db.collection(SETTINGS_COLLECTION)
      .doc(SETTINGS_DOCUMENT);

    // LOAD POINTS SETTINGS
    if (req.method === "GET") {
      const snapshot = await ref.get();

      const settings = snapshot.exists
        ? { ...DEFAULT_SETTINGS, ...snapshot.data() }
        : DEFAULT_SETTINGS;

      return res.status(200).json({ settings });
    }

    // SAVE POINTS SETTINGS
    if (req.method === "PUT") {
      const settings = validateSettings(req.body || {});

      await ref.set({
        ...settings,
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      });

// Recalculate all completed fixture scores using the updated settings.
const fixturesSnapshot = await db
  .collection("fixtures")
  .where("status", "==", "Completed")
  .get();

for (const fixtureDoc of fixturesSnapshot.docs) {
  await recalculateFixtureScores(
    db,
    fixtureDoc.id,
    fixtureDoc.data()
  );
}
      
      return res.status(200).json({
        message: "Points settings saved successfully.",
        settings
      });
    }

    return res.status(405).json({
      error: "Method not allowed."
    });

  } catch (error) {
    console.error("Points settings API error:", error);

    const status =
      error.message === "UNAUTHORIZED" ? 401 :
      error.message === "FORBIDDEN" ? 403 :
      error.message === "INVALID_SETTINGS" ? 400 : 500;

    return res.status(status).json({
      error: status === 500
        ? "Unable to complete points settings request."
        : error.message
    });
  }
};
