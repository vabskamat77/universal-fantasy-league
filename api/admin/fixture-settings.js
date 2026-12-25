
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

const collections = {
  teams: "fixtureTeams",
  venues: "fixtureVenues",
  startTimes: "fixtureStartTimes",
  squads: "teamSquads"
};

function clean(value) {
  return String(value || "").trim();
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
    "GET, POST, PUT, DELETE, OPTIONS"
  );

  if (req.method === "OPTIONS") return res.status(204).end();

  try {
    const admin = getAdmin();
    await requireAdmin(req, admin);

    const db = admin.firestore();

    // GET ALL SETTINGS
    if (req.method === "GET") {
      const result = {};

      for (const [type, collectionName] of Object.entries(collections)) {
        const snapshot = await db.collection(collectionName).get();

        result[type] = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
      }

      return res.status(200).json(result);
    }

    const body = req.body || {};
    const type = clean(body.type);
    const collectionName = collections[type];

    if (!collectionName) {
      return res.status(400).json({ error: "Invalid settings category." });
    }

    const collection = db.collection(collectionName);

    // ADD
    if (req.method === "POST") {
      const value = clean(body.value);
      const team = clean(body.team);

      if (!value) {
        return res.status(400).json({ error: "Enter a value." });
      }

      if (type === "squads" && !team) {
        return res.status(400).json({ error: "Select a team." });
      }

      if (type === "squads") {
        const teamSnapshot = await db.collection("fixtureTeams")
          .where("name", "==", team).limit(1).get();

        if (teamSnapshot.empty) {
          return res.status(400).json({ error: "Select a saved team." });
        }
      }

      const existing = await collection.get();

      const duplicate = existing.docs.some(doc => {
        const data = doc.data();
        const sameValue = clean(type === "startTimes" ? data.time : data.name)
          .toLowerCase() === value.toLowerCase();

        return sameValue &&
          (type !== "squads" || clean(data.team) === team);
      });

      if (duplicate) {
        return res.status(409).json({ error: "This entry already exists." });
      }

      const data = type === "startTimes"
        ? { time: value }
        : type === "squads"
          ? { name: value, team }
          : { name: value };

      const ref = await collection.add({
        ...data,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      });

      return res.status(201).json({
        id: ref.id,
        message: "Entry added successfully."
      });
    }

    // EDIT
    if (req.method === "PUT") {
      const id = clean(body.id);
      const value = clean(body.value);
      const team = clean(body.team);

      if (!id || !value) {
        return res.status(400).json({ error: "Entry ID and value are required." });
      }

      const ref = collection.doc(id);
      const existing = await ref.get();

      if (!existing.exists) {
        return res.status(404).json({ error: "Entry not found." });
      }

      const oldData = existing.data();
      const field = type === "startTimes" ? "time" : "name";

      const all = await collection.get();
      const duplicate = all.docs.some(doc =>
        doc.id !== id &&
        clean(doc.data()[field]).toLowerCase() === value.toLowerCase() &&
        (type !== "squads" || clean(doc.data().team) === team)
      );

      if (duplicate) {
        return res.status(409).json({ error: "This entry already exists." });
      }

      if (type === "squads") {
        const teamSnapshot = await db.collection("fixtureTeams")
          .where("name", "==", team).limit(1).get();

        if (!team || teamSnapshot.empty) {
          return res.status(400).json({ error: "Select a saved team." });
        }
      }

      const updated = type === "startTimes"
        ? { time: value }
        : type === "squads"
          ? { name: value, team }
          : { name: value };

      await ref.update({
        ...updated,
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      });

      // Keep existing fixture references in sync when a team is renamed.
      if (type === "teams" && oldData.name !== value) {
        const fixtures = await db.collection("fixtures").get();
        const squads = await db.collection("teamSquads").get();

        const operations = [];

        fixtures.docs.forEach(doc => {
          const data = doc.data();
          const changes = {};

          if (data.team1 === oldData.name) changes.team1 = value;
          if (data.team2 === oldData.name) changes.team2 = value;
          if (data.winningTeam === oldData.name) changes.winningTeam = value;
          if (data.innings1?.team === oldData.name) {
            changes["innings1.team"] = value;
          }
          if (data.innings2?.team === oldData.name) {
            changes["innings2.team"] = value;
          }

          if (Object.keys(changes).length) {
            operations.push({ ref: doc.ref, changes });
          }
        });

        squads.docs.forEach(doc => {
          if (doc.data().team === oldData.name) {
            operations.push({
              ref: doc.ref,
              changes: { team: value }
            });
          }
        });

        for (let i = 0; i < operations.length; i += 400) {
          const batch = db.batch();
          operations.slice(i, i + 400).forEach(item => {
            batch.update(item.ref, item.changes);
          });
          await batch.commit();
        }
      }

      return res.status(200).json({ message: "Entry updated successfully." });
    }

    // DELETE
    if (req.method === "DELETE") {
      const id = clean(body.id);

      if (!id) {
        return res.status(400).json({ error: "Entry ID is required." });
      }

      const ref = collection.doc(id);
      const existing = await ref.get();

      if (!existing.exists) {
        return res.status(404).json({ error: "Entry not found." });
      }

      const data = existing.data();

      if (type === "teams") {
        const [fixtures, squads] = await Promise.all([
          db.collection("fixtures").get(),
          db.collection("teamSquads").get()
        ]);

        const usedInFixture = fixtures.docs.some(doc => {
          const f = doc.data();
          return f.team1 === data.name ||
            f.team2 === data.name ||
            f.winningTeam === data.name ||
            f.innings1?.team === data.name ||
            f.innings2?.team === data.name;
        });

        const usedInSquad = squads.docs.some(doc =>
          doc.data().team === data.name
        );

        if (usedInFixture || usedInSquad) {
          return res.status(409).json({
            error: "This team is in use. Remove its fixture and squad references before deleting it."
          });
        }
      }

      if (type === "venues" || type === "startTimes") {
        const fixtures = await db.collection("fixtures").get();
        const field = type === "venues" ? "venue" : "startTime";

        const used = fixtures.docs.some(doc =>
          clean(doc.data()[field]) === clean(
            type === "startTimes" ? data.time : data.name
          )
        );

        if (used) {
          return res.status(409).json({
            error: "This option is used by an existing fixture and cannot be deleted."
          });
        }
      }

      await ref.delete();

      return res.status(200).json({ message: "Entry deleted successfully." });
    }

    return res.status(405).json({ error: "Method not allowed." });

  } catch (error) {
    console.error("Fixture settings API error:", error);

    const status =
      error.message === "UNAUTHORIZED" ? 401 :
      error.message === "FORBIDDEN" ? 403 : 500;

    return res.status(status).json({
      error: status === 500
        ? "Unable to complete settings request."
        : error.message
    });
  }
};
