
const { getAdmin } = require("./_lib/firebaseAdmin");

module.exports = async (req, res) => {
  res.setHeader(
    "Access-Control-Allow-Origin",
    process.env.ALLOWED_ORIGIN || "*"
  );
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed." });
  }

  try {
    const admin = getAdmin();
    const db = admin.firestore();

    const snapshot = await db
      .collection("players")
      .where("active", "==", true)
      .get();

    const players = snapshot.docs
      .map(doc => String(doc.data().name || "").trim())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));

    return res.status(200).json({ players });
  } catch (error) {
    console.error("Player list error:", error);
    return res.status(500).json({
      error: "Unable to load players."
    });
  }
};
