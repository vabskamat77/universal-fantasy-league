
const crypto = require("crypto");
const { getAdmin } = require("../_lib/firebaseAdmin");

function normalizeName(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function hashCode(code, salt) {
  return crypto.scryptSync(code, salt, 64).toString("hex");
}

async function requireAdmin(req, admin) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";

  if (!token) throw new Error("UNAUTHORIZED");

  const decoded = await admin.auth().verifyIdToken(token);

  if (decoded.admin !== true && decoded.role !== "admin") {
    throw new Error("FORBIDDEN");
  }

  return decoded;
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", process.env.ALLOWED_ORIGIN || "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");

  if (req.method === "OPTIONS") return res.status(204).end();

  try {
    const admin = getAdmin();
    await requireAdmin(req, admin);

    const db = admin.firestore();
    const playersRef = db.collection("players");

    // GET: LIST PLAYERS
    if (req.method === "GET") {
      const snapshot = await playersRef.orderBy("name").get();

      const players = snapshot.docs.map(doc => {
        const p = doc.data();

        return {
          id: doc.id,
          name: p.name,
          active: !!p.active,
          createdAt: p.createdAt?.toDate?.().toISOString() || null
        };
      });

      return res.status(200).json({ players });
    }

    // POST: ADD PLAYER
    if (req.method === "POST") {
      const name = String(req.body?.name || "").trim().replace(/\s+/g, " ");
      const code = String(req.body?.code || "");

      if (!name || name.length > 60 || !/^\d{4}$/.test(code)) {
        return res.status(400).json({
          error: "Enter a player name and a 4-digit code."
        });
      }

      const normalizedName = normalizeName(name);

      const existing = await playersRef
        .where("normalizedName", "==", normalizedName)
        .limit(1)
        .get();

      if (!existing.empty) {
        return res.status(409).json({
          error: "A player with this name already exists."
        });
      }

      const salt = crypto.randomBytes(16).toString("hex");

      const ref = await playersRef.add({
        name,
        normalizedName,
        codeSalt: salt,
        codeHash: hashCode(code, salt),
        active: true,
        createdAt: admin.firestore.FieldValue.serverTimestamp()
      });

      return res.status(201).json({
        id: ref.id,
        name,
        active: true
      });
    }

   
    // PUT: EDIT PLAYER, CHANGE CODE OR REACTIVATE
    if (req.method === "PUT") {
      const id = String(req.body?.id || "").trim();
      const name = String(req.body?.name || "").trim().replace(/\s+/g, " ");
      const code = String(req.body?.code || "");
      const active = req.body?.active;

      if (!id) {
        return res.status(400).json({ error: "Player ID is required." });
      }

      if (!name && !code && typeof active !== "boolean") {
        return res.status(400).json({
          error: "Provide player details or an account status."
        });
      }

      if (name && name.length > 60) {
        return res.status(400).json({
          error: "Player name cannot exceed 60 characters."
        });
      }

      if (code && !/^\d{4}$/.test(code)) {
        return res.status(400).json({
          error: "The access code must contain exactly 4 digits."
        });
      }

      const playerRef = playersRef.doc(id);
      const playerDoc = await playerRef.get();

      if (!playerDoc.exists) {
        return res.status(404).json({ error: "Player not found." });
      }

      const updates = {
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      };

      if (name) {
        const normalizedName = normalizeName(name);

        const duplicate = await playersRef
          .where("normalizedName", "==", normalizedName)
          .limit(2)
          .get();

        const duplicateExists = duplicate.docs.some(doc => doc.id !== id);

        if (duplicateExists) {
          return res.status(409).json({
            error: "Another player already has this name."
          });
        }

        updates.name = name;
        updates.normalizedName = normalizedName;
      }

      if (code) {
        const salt = crypto.randomBytes(16).toString("hex");
        updates.codeSalt = salt;
        updates.codeHash = hashCode(code, salt);
      }

      if (typeof active === "boolean") {
        updates.active = active;

        if (active) {
          updates.reactivatedAt =
            admin.firestore.FieldValue.serverTimestamp();
        } else {
          updates.deactivatedAt =
            admin.firestore.FieldValue.serverTimestamp();
        }
      }

      await playerRef.update(updates);

      return res.status(200).json({
        success: true,
        message: active === true
          ? "Player reactivated successfully."
          : "Player updated successfully."
      });
    }


    // DELETE: DEACTIVATE PLAYER, PRESERVING HISTORY
    if (req.method === "DELETE") {
      const id = String(req.body?.id || "").trim();

      if (!id) {
        return res.status(400).json({ error: "Player ID is required." });
      }

      const playerRef = playersRef.doc(id);
      const playerDoc = await playerRef.get();

      if (!playerDoc.exists) {
        return res.status(404).json({ error: "Player not found." });
      }

      await playerRef.update({
        active: false,
        deactivatedAt: admin.firestore.FieldValue.serverTimestamp()
      });

      return res.status(200).json({
        success: true,
        message: "Player deactivated successfully."
      });
    }

    return res.status(405).json({ error: "Method not allowed." });

  } catch (error) {
    console.error("Admin players API error:", error);

    const status =
      error.message === "UNAUTHORIZED" ? 401 :
      error.message === "FORBIDDEN" ? 403 : 500;

    return res.status(status).json({
      error: status === 500
        ? "Unable to complete request."
        : error.message
    });
  }
};
