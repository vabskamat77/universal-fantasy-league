
const crypto = require("crypto");
const { getAdmin } = require("./_lib/firebaseAdmin");

function normalizeName(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function hashCode(code, salt) {
  return crypto.scryptSync(code, salt, 64).toString("hex");
}

function safeEqual(a, b) {
  const aa = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", process.env.ALLOWED_ORIGIN || "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");

  if (req.method === "OPTIONS") return res.status(204).end();

  try {
    const admin = getAdmin();
    const db = admin.firestore();

    // Return active player names for the login dropdown.
    if (req.method === "GET") {
      const snapshot = await db.collection("players")
        .where("active", "==", true)
        .get();

      const players = snapshot.docs
        .map(doc => ({
          id: doc.id,
          name: doc.data().name
        }))
        .filter(player => player.name)
        .sort((a, b) => a.name.localeCompare(b.name));

      return res.status(200).json({ players });
    }

    if (req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed." });
    }

    const name = String(req.body?.name || "").trim().replace(/\s+/g, " ");
    const code = String(req.body?.code || "");

    if (!name || name.length > 60 || !/^\d{4}$/.test(code)) {
      return res.status(400).json({
        error: "Select your name and enter your 4-digit code."
      });
    }

    const normalized = normalizeName(name);

    const snapshot = await db.collection("players")
      .where("normalizedName", "==", normalized)
      .limit(2)
      .get();

    if (snapshot.size !== 1) {
      return res.status(401).json({
        error: "Name or access code is incorrect."
      });
    }

    const doc = snapshot.docs[0];
    const player = doc.data();

    if (!player.active || !player.codeSalt || !player.codeHash) {
      return res.status(401).json({
        error: "Name or access code is incorrect."
      });
    }

    const candidate = hashCode(code, player.codeSalt);

    if (!safeEqual(candidate, player.codeHash)) {
      return res.status(401).json({
        error: "Name or access code is incorrect."
      });
    }

    const uid = `player_${doc.id}`;

    const customToken = await admin.auth().createCustomToken(uid, {
      role: "player",
      playerId: doc.id
    });

    await doc.ref.update({
      lastLoginAt: admin.firestore.FieldValue.serverTimestamp()
    });

    return res.status(200).json({
      customToken,
      playerName: player.name
    });

  } catch (error) {
    console.error("Player login error", error);
    return res.status(500).json({
      error: "Unable to sign in right now."
    });
  }
};
