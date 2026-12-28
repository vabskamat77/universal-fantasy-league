
const { getAdmin } = require("../_lib/firebaseAdmin");

async function requireAdmin(req, admin) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7)
    : "";

  if (!token) {
    throw new Error("UNAUTHORIZED");
  }

  const decoded = await admin.auth().verifyIdToken(token);

  if (decoded.admin !== true && decoded.role !== "admin") {
    throw new Error("FORBIDDEN");
  }

  return decoded;
}

module.exports = async function handler(req, res) {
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
      error: "Method not allowed"
    });
  }

  try {
    const admin = getAdmin();
    await requireAdmin(req, admin);

    const db = admin.firestore();
    const FieldValue = admin.firestore.FieldValue;

    // GET: Retrieve Season Predictions lock statuses.
    if (req.method === "GET") {
      const settingsRef = db
        .collection("leagueSettings")
        .doc("seasonPredictions");

      const snapshot = await settingsRef.get();
      const settings = snapshot.exists
        ? snapshot.data()
        : {};

      return res.status(200).json({
        p1Locked: settings.p1Locked === true,
        r1Locked: settings.r1Locked === true
      });
    }

    const body = req.body || {};

    // Season Predictions manual lock handling.
    if (body.type === "seasonPrediction") {
      const stage = String(body.stage || "").trim().toLowerCase();
      const locked = body.locked;

      if (!["p1", "r1"].includes(stage)) {
        return res.status(400).json({
          error: "Stage must be either p1 or r1."
        });
      }

      if (typeof locked !== "boolean") {
        return res.status(400).json({
          error: "Lock status must be true or false."
        });
      }

      const field = stage === "p1"
        ? "p1Locked"
        : "r1Locked";

      const settingsRef = db
        .collection("leagueSettings")
        .doc("seasonPredictions");

      await settingsRef.set({
        [field]: locked,
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });

      const updatedSnapshot = await settingsRef.get();
      const settings = updatedSnapshot.data() || {};

      return res.status(200).json({
        success: true,
        p1Locked: settings.p1Locked === true,
        r1Locked: settings.r1Locked === true
      });
    }

    // Existing fixture lock handling.
    const id = String(body.id || "").trim();
    const field = String(body.field || "").trim();
    const locked = body.locked;

    const allowedFields = [
      "lockWinnerMomPP",
      "lockScore"
    ];

    if (!id) {
      return res.status(400).json({
        error: "Fixture ID is required."
      });
    }

    if (!allowedFields.includes(field)) {
      return res.status(400).json({
        error: "Invalid lock field."
      });
    }

    if (typeof locked !== "boolean") {
      return res.status(400).json({
        error: "Lock status must be true or false."
      });
    }

    const fixtureRef = db.collection("fixtures").doc(id);

    const result = await db.runTransaction(async transaction => {
      const fixtureSnapshot = await transaction.get(fixtureRef);

      if (!fixtureSnapshot.exists) {
        throw new Error("FIXTURE_NOT_FOUND");
      }

      const fixtureData = fixtureSnapshot.data();

      // Handle ordinary lock changes and unlocking.
      if (field !== "lockWinnerMomPP" || !locked) {
        transaction.update(fixtureRef, {
          [field]: locked,
          updatedAt: FieldValue.serverTimestamp()
        });

        return {
          powerplaysConsumed: 0,
          powerplaysDisabled: 0
        };
      }

      // Do not consume Powerplays again if already locked.
      if (fixtureData.lockWinnerMomPP === true) {
        return {
          powerplaysConsumed: 0,
          powerplaysDisabled: 0
        };
      }

      const predictionsQuery = db
        .collection("predictions")
        .where("matchId", "==", id);

      const predictionsSnapshot = await transaction.get(
        predictionsQuery
      );

      const selectedPredictions = predictionsSnapshot.docs
        .filter(doc => {
          const data = doc.data();
          return data.powerplay === true && data.playerId;
        });

      const usageRefs = selectedPredictions.map(doc =>
        db.collection("playerPowerplayUsage").doc(
          String(doc.data().playerId)
        )
      );

      const usageSnapshots = [];

      // Read all usage documents before performing any writes.
      for (const usageRef of usageRefs) {
        usageSnapshots.push(
          await transaction.get(usageRef)
        );
      }

      let powerplaysConsumed = 0;
      let powerplaysDisabled = 0;

      for (let i = 0; i < selectedPredictions.length; i++) {
        const predictionDoc = selectedPredictions[i];
        const usageRef = usageRefs[i];
        const usageSnapshot = usageSnapshots[i];

        const usageData = usageSnapshot.exists
          ? usageSnapshot.data()
          : {};

        const usedCount = Number(usageData.usedCount || 0);
        const fixtureIds = Array.isArray(usageData.fixtureIds)
          ? usageData.fixtureIds
          : [];

        // Avoid consuming the same fixture twice.
        if (fixtureIds.includes(id)) {
          continue;
        }

        // The player has already used all five Powerplays.
        if (usedCount >= 5) {
          transaction.update(predictionDoc.ref, {
            powerplay: false,
            updatedAt: FieldValue.serverTimestamp()
          });

          powerplaysDisabled++;
          continue;
        }

        transaction.set(usageRef, {
          playerId: predictionDoc.data().playerId,
          usedCount: usedCount + 1,
          fixtureIds: [...fixtureIds, id],
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });

        powerplaysConsumed++;
      }

      transaction.update(fixtureRef, {
        lockWinnerMomPP: true,
        updatedAt: FieldValue.serverTimestamp()
      });

      return {
        powerplaysConsumed,
        powerplaysDisabled
      };
    });

    return res.status(200).json({
      success: true,
      id,
      field,
      locked,
      ...result
    });

  } catch (error) {
    console.error("Fixture lock error:", error);

    if (error.message === "UNAUTHORIZED") {
      return res.status(401).json({
        error: "Unauthorized"
      });
    }

    if (error.message === "FORBIDDEN") {
      return res.status(403).json({
        error: "Admin access required"
      });
    }

    if (error.message === "FIXTURE_NOT_FOUND") {
      return res.status(404).json({
        error: "Fixture not found."
      });
    }

    return res.status(500).json({
      error: "Unable to update lock."
    });
  }
};
