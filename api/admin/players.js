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
  if (decoded.admin !== true && decoded.role !== "admin") throw new Error("FORBIDDEN");
  return decoded;
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", process.env.ALLOWED_ORIGIN || "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  if (req.method === "OPTIONS") return res.status(204).end();
  try {
    const admin = getAdmin();
    await requireAdmin(req, admin);
    const db = admin.firestore();

    if (req.method === "GET") {
      const snapshot = await db.collection("players").orderBy("name").get();
      const players = snapshot.docs.map(d => {
        const p = d.data();
        return { id: d.id, name: p.name, active: !!p.active, createdAt: p.createdAt?.toDate?.().toISOString() || null };
      });
      return res.status(200).json({ players });
    }

    if (req.method === "POST") {
      const name = String(req.body?.name || "").trim().replace(/\s+/g, " ");
      const code = String(req.body?.code || "");
      if (!name || name.length > 60 || !/^\d{4}$/.test(code)) {
        return res.status(400).json({ error: "Enter a player name and a 4-digit code." });
      }
      const normalizedName = normalizeName(name);
      const existing = await db.collection("players").where("normalizedName", "==", normalizedName).limit(1).get();
      if (!existing.empty) return res.status(409).json({ error: "A player with this name already exists." });

      const salt = crypto.randomBytes(16).toString("hex");
      const ref = await db.collection("players").add({
        name, normalizedName, codeSalt: salt, codeHash: hashCode(code, salt),
        active: true, createdAt: admin.firestore.FieldValue.serverTimestamp()
      });
      return res.status(201).json({ id: ref.id, name, active: true });
    }
    return res.status(405).json({ error: "Method not allowed." });
  } catch (error) {
    const status = error.message === "UNAUTHORIZED" ? 401 : error.message === "FORBIDDEN" ? 403 : 500;
    return res.status(status).json({ error: status === 500 ? "Unable to complete request." : error.message });
  }
};
