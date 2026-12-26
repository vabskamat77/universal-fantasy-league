
const { getAdmin } = require("../_lib/firebaseAdmin");

async function requireAdmin(req, admin) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7)
    : "";

  if (!token) {
    const error = new Error("UNAUTHORIZED");
    throw error;
  }

  const decoded = await admin.auth().verifyIdToken(token);

  if (decoded.admin !== true && decoded.role !== "admin") {
    const error = new Error("FORBIDDEN");
    throw error;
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
  res.setHeader("Access-Control-Allow-Methods", "PUT, OPTIONS");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method !== "PUT") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  try {
    const admin = getAdmin();
    await requireAdmin(req, admin);

    const db = admin.firestore();

    const body = req.body || {};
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

    const ref = db.collection("fixtures").doc(id);
    const fixture = await ref.get();

    if (!fixture.exists) {
      return res.status(404).json({
        error: "Fixture not found."
      });
    }

    await ref.update({
      [field]: locked,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });

    return res.status(200).json({
      success: true,
      id,
      field,
      locked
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

    return res.status(500).json({
      error: "Unable to update fixture lock."
    });
  }
};
