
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

    // TEMPORARY ESPN TEST - READ ONLY.
    if (
      req.method === "GET" &&
      String(req.query?.testEspn || "") === "1"
    ) {
      const espnUrl =
        "https://www.cricinfo.com/series/new-zealand-in-australia-2026-27-1528680/australia-vs-new-zealand-3rd-test-1528713/full-scorecard";

      const response = await fetch(espnUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
          "Accept":
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9"
        },
        signal: AbortSignal.timeout(20000)
      });

      const html = await response.text();

      if (!response.ok) {
        return res.status(200).json({
          success: false,
          stage: "ESPN_FETCH",
          httpStatus: response.status,
          finalUrl: response.url,
          htmlLength: html.length,
          message: "ESPN rejected the server-side request."
        });
      }

      const scriptMatch = html.match(
        /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i
      );

      if (!scriptMatch) {
        return res.status(200).json({
          success: false,
          stage: "HTML_PARSE",
          httpStatus: response.status,
          htmlLength: html.length,
          message: "__NEXT_DATA__ was not found."
        });
      }

      let pageData;

      try {
        pageData = JSON.parse(scriptMatch[1]);
      } catch (error) {
        return res.status(200).json({
          success: false,
          stage: "JSON_PARSE",
          message: "Unable to parse ESPN embedded JSON."
        });
      }

      const targetId = "1528713";
      const matches = [];
      const seen = new Set();
      let visited = 0;

      function findMatchObjects(obj, path = "$", depth = 0) {
        if (
          !obj ||
          typeof obj !== "object" ||
          seen.has(obj) ||
          depth > 40 ||
          visited > 200000
        ) {
          return;
        }

        seen.add(obj);
        visited++;

        if (!Array.isArray(obj)) {
          const idMatches =
            String(obj.id ?? "") === targetId ||
            String(obj.objectId ?? "") === targetId ||
            String(obj._uid ?? "") === targetId;

          if (idMatches) {
            matches.push({
              path,
              keys: Object.keys(obj),
              id: obj.id ?? null,
              objectId: obj.objectId ?? null,
              name: obj.name ?? null,
              status: obj.status ?? null,
              liveInning: obj.liveInning ?? null,
              liveOvers: obj.liveOvers ?? null,
              liveBalls: obj.liveBalls ?? null,
              teams: Array.isArray(obj.teams)
                ? obj.teams.map(team => ({
                    name: team.name ?? null,
                    score: team.score ?? null,
                    scoreInfo: team.scoreInfo ?? null,
                    inningNumbers: team.inningNumbers ?? null
                  }))
                : null
            });
          }
        }

        if (Array.isArray(obj)) {
          obj.forEach((value, index) => {
            findMatchObjects(value, `${path}[${index}]`, depth + 1);
          });
        } else {
          for (const [key, value] of Object.entries(obj)) {
            findMatchObjects(value, `${path}.${key}`, depth + 1);
          }
        }
      }

      findMatchObjects(pageData);

      return res.status(200).json({
        success: true,
        stage: "ESPN_TEST_COMPLETE",
        httpStatus: response.status,
        finalUrl: response.url,
        htmlLength: html.length,
        nextDataFound: true,
        targetMatchId: targetId,
        matchingRecords: matches.length,
        visitedObjects: visited,
        matches
      });
    }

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
