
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

function getMatchTimestampIST(date, time) {
  if (
    typeof date !== "string" ||
    typeof time !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !/^\d{2}:\d{2}$/.test(time)
  ) {
    return null;
  }

  const [year, month, day] = date.split("-").map(Number);
  const [hours, minutes] = time.split(":").map(Number);

  if (
    month < 1 || month > 12 ||
    day < 1 || day > 31 ||
    hours > 23 || minutes > 59
  ) {
    return null;
  }

  return Date.UTC(
    year,
    month - 1,
    day,
    hours - 5,
    minutes - 30
  );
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
    "GET, PUT, POST, OPTIONS"
  );

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (!["GET", "PUT", "POST"].includes(req.method)) {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  try {
    const admin = getAdmin();

if (req.method === "POST") {
  const cronSecret = process.env.UFL_CRON_SECRET;
  const suppliedSecret = req.headers["x-ufl-cron-secret"];

  if (
    !cronSecret ||
    typeof suppliedSecret !== "string" ||
    suppliedSecret !== cronSecret
  ) {
    return res.status(401).json({
      error: "Invalid scheduler authentication."
    });
  }
} else {
  await requireAdmin(req, admin);
}

const db = admin.firestore();
    const FieldValue = admin.firestore.FieldValue;

        // POST: Automatically lock due fixtures.
    if (req.method === "POST") {
      const now = Date.now();

      const fixturesSnapshot = await db
        .collection("fixtures")
        .get();

      let fixturesChecked = 0;
      let fixturesLocked = 0;
      let manualUnlocksRespected = 0;
      let powerplaysConsumed = 0;
      let powerplaysDisabled = 0;

      for (const fixtureDoc of fixturesSnapshot.docs) {
        const fixtureData = fixtureDoc.data();

        // Only process fixtures that are scheduled or live.
        if (!["Scheduled", "Live"].includes(fixtureData.status)) {
          continue;
        }

        const startTimestamp = getMatchTimestampIST(
          fixtureData.date,
          fixtureData.startTime
        );

        if (startTimestamp === null || now < startTimestamp) {
          continue;
        }

        fixturesChecked++;

        const fixtureRef = fixtureDoc.ref;

        const result = await db.runTransaction(async transaction => {
          const currentSnapshot = await transaction.get(fixtureRef);

          if (!currentSnapshot.exists) {
            return {
              locked: false,
              manualUnlock: false,
              consumed: 0,
              disabled: 0
            };
          }

          const currentFixture = currentSnapshot.data();

          const pointsSettingsRef = db
  .collection("leagueSettings")
  .doc("points");

const pointsSettingsSnapshot = await transaction.get(
  pointsSettingsRef
);

const pointsSettings = pointsSettingsSnapshot.exists
  ? pointsSettingsSnapshot.data()
  : {};

const configuredPowerplayLimit = Number(
  pointsSettings.powerplayLimit
);

const powerplayLimit =
  Number.isInteger(configuredPowerplayLimit) &&
  configuredPowerplayLimit >= 0
    ? configuredPowerplayLimit
    : 5;

          // Respect an administrator's explicit manual unlock.
          if (
            currentFixture.lockWinnerMomPPOverride === "unlocked"
          ) {
            return {
              locked: false,
              manualUnlock: true,
              consumed: 0,
              disabled: 0
            };
          }

          // Do not process a fixture that is already locked.
          if (currentFixture.lockWinnerMomPP === true) {
            return {
              locked: false,
              manualUnlock: false,
              consumed: 0,
              disabled: 0
            };
          }

          const predictionsQuery = db
            .collection("predictions")
            .where("matchId", "==", fixtureDoc.id);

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

          // Read all usage documents before performing writes.
          for (const usageRef of usageRefs) {
            usageSnapshots.push(
              await transaction.get(usageRef)
            );
          }

          let consumed = 0;
          let disabled = 0;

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

            // Prevent duplicate consumption for this fixture.
            if (fixtureIds.includes(fixtureDoc.id)) {
              continue;
            }

            // Disable Powerplay if the player has used all five.
            if (usedCount >= powerplayLimit) {
              transaction.update(predictionDoc.ref, {
                powerplay: false,
                updatedAt: FieldValue.serverTimestamp()
              });

              disabled++;
              continue;
            }

            transaction.set(usageRef, {
              playerId: predictionDoc.data().playerId,
              usedCount: usedCount + 1,
              fixtureIds: [...fixtureIds, fixtureDoc.id],
              updatedAt: FieldValue.serverTimestamp()
            }, { merge: true });

            consumed++;
          }

          // Automatic lock: do not set a manual override.
          transaction.update(fixtureRef, {
            lockWinnerMomPP: true,
            updatedAt: FieldValue.serverTimestamp()
          });

          return {
            locked: true,
            manualUnlock: false,
            consumed,
            disabled
          };
        });

        if (result.locked) {
          fixturesLocked++;
        }

        if (result.manualUnlock) {
          manualUnlocksRespected++;
        }

        powerplaysConsumed += result.consumed;
        powerplaysDisabled += result.disabled;
      }

      return res.status(200).json({
        success: true,
        fixturesChecked,
        fixturesLocked,
        manualUnlocksRespected,
        powerplaysConsumed,
        powerplaysDisabled
      });
    }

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
      const pointsSettingsRef = db
  .collection("leagueSettings")
  .doc("points");

const pointsSettingsSnapshot = await transaction.get(
  pointsSettingsRef
);

const pointsSettings = pointsSettingsSnapshot.exists
  ? pointsSettingsSnapshot.data()
  : {};

const configuredPowerplayLimit = Number(
  pointsSettings.powerplayLimit
);

const powerplayLimit =
  Number.isInteger(configuredPowerplayLimit) &&
  configuredPowerplayLimit >= 0
    ? configuredPowerplayLimit
    : 5;

      // Handle the separate Score lock.
if (field === "lockScore") {
  transaction.update(fixtureRef, {
    lockScore: locked,
    updatedAt: FieldValue.serverTimestamp()
  });

  return {
    powerplaysConsumed: 0,
    powerplaysDisabled: 0
  };
}

// Record an explicit manual unlock.
if (!locked) {
  transaction.update(fixtureRef, {
    lockWinnerMomPP: false,
    lockWinnerMomPPOverride: "unlocked",
    updatedAt: FieldValue.serverTimestamp()
  });

  return {
    powerplaysConsumed: 0,
    powerplaysDisabled: 0
  };
}

// Do not consume Powerplays again if already locked.
// Still record the administrator's explicit manual lock.
if (fixtureData.lockWinnerMomPP === true) {
  transaction.update(fixtureRef, {
    lockWinnerMomPPOverride: "locked",
    updatedAt: FieldValue.serverTimestamp()
  });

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
        if (usedCount >= powerplayLimit) {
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
  lockWinnerMomPPOverride: "locked",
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
