const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { Server } = require("socket.io");
const http = require("http");
const crypto = require("crypto");

const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer, { cors: { origin: process.env.CORS_ORIGIN || false } });
const PORT = process.env.PORT || 3000;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined });
const JWT_SECRET = process.env.JWT_SECRET;
const production = process.env.NODE_ENV === "production";

app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: process.env.CORS_ORIGIN || false }));
app.use(express.json({ limit: "1mb" }));
app.use("/api/auth", rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false }));
app.use("/api", rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false }));

function requireConfig(req, res, next) {
  if (!process.env.DATABASE_URL || !JWT_SECRET) return res.status(503).json({ error: "Backend configuration is incomplete" });
  next();
}
function auth(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  try { req.user = jwt.verify(token, JWT_SECRET); next(); }
  catch { res.status(401).json({ error: "Authentication required" }); }
}
function validPhone(phone) { return /^\+[1-9]\d{7,14}$/.test(phone || ""); }

app.get("/api/health", async (_req, res) => {
  try { await pool.query("SELECT 1"); res.json({ ok: true, app: "ZOVIX", database: "connected" }); }
  catch { res.status(503).json({ ok: false, app: "ZOVIX", database: "unavailable" }); }
});

// OTP delivery is deliberately disabled until a verified SMS provider is configured.
app.post("/api/auth/request-otp", requireConfig, async (req, res) => {
  const phone = String(req.body.phone || "").trim();
  if (!validPhone(phone)) return res.status(400).json({ error: "Use international phone format, e.g. +249..." });
  if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN || !process.env.TWILIO_VERIFY_SERVICE_SID) {
    return res.status(503).json({ error: "SMS verification is not configured yet" });
  }
  try {
    const twilio = require("twilio")(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
    await twilio.verify.v2.services(process.env.TWILIO_VERIFY_SERVICE_SID).verifications.create({ to: phone, channel: "sms" });
    res.json({ ok: true, message: "Verification code sent" });
  } catch (e) { res.status(502).json({ error: "Could not send verification code" }); }
});

app.post("/api/auth/verify-otp", requireConfig, async (req, res) => {
  const phone = String(req.body.phone || "").trim();
  const code = String(req.body.code || "").trim();
  if (!validPhone(phone) || !/^\d{4,10}$/.test(code)) return res.status(400).json({ error: "Invalid phone or code" });
  if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN || !process.env.TWILIO_VERIFY_SERVICE_SID) return res.status(503).json({ error: "SMS verification is not configured yet" });
  try {
    const twilio = require("twilio")(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
    const check = await twilio.verify.v2.services(process.env.TWILIO_VERIFY_SERVICE_SID).verificationChecks.create({ to: phone, code });
    if (check.status !== "approved") return res.status(401).json({ error: "Incorrect verification code" });
    const result = await pool.query(
      "INSERT INTO users(phone) VALUES($1) ON CONFLICT(phone) DO UPDATE SET phone=EXCLUDED.phone RETURNING id, phone, display_name, avatar_url",
      [phone]
    );
    const user = result.rows[0];
    const token = jwt.sign({ sub: user.id, phone: user.phone }, JWT_SECRET, { expiresIn: "30d", issuer: "zovix" });
    res.json({ token, user });
  } catch { res.status(502).json({ error: "Verification service failed" }); }
});

app.get("/api/me", requireConfig, auth, async (req, res) => {
  const r = await pool.query("SELECT id, phone, display_name, avatar_url, created_at FROM users WHERE id=$1", [req.user.sub]);
  if (!r.rowCount) return res.status(404).json({ error: "User not found" });
  res.json({ user: r.rows[0] });
});
app.patch("/api/me", requireConfig, auth, async (req, res) => {
  const name = String(req.body.displayName || "").trim().slice(0, 60);
  if (name.length < 2) return res.status(400).json({ error: "Display name must be at least 2 characters" });
  const r = await pool.query("UPDATE users SET display_name=$1 WHERE id=$2 RETURNING id, phone, display_name, avatar_url", [name, req.user.sub]);
  res.json({ user: r.rows[0] });
});
app.get("/api/chats", requireConfig, auth, async (req, res) => {
  const r = await pool.query(`
    SELECT c.id, c.kind, c.title, c.created_at,
      (SELECT json_build_object('id',m.id,'body',m.body,'sender_id',m.sender_id,'created_at',m.created_at)
       FROM messages m WHERE m.chat_id=c.id ORDER BY m.created_at DESC LIMIT 1) AS last_message
    FROM chats c JOIN chat_members cm ON cm.chat_id=c.id
    WHERE cm.user_id=$1 ORDER BY c.updated_at DESC`, [req.user.sub]);
  res.json({ chats: r.rows });
});
app.post("/api/chats", requireConfig, auth, async (req, res) => {
  const title = String(req.body.title || "").trim().slice(0, 80);
  const memberIds = Array.isArray(req.body.memberIds) ? [...new Set(req.body.memberIds)].slice(0, 100) : [];
  if (!title && !memberIds.length) return res.status(400).json({ error: "A title or member is required" });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const c = await client.query("INSERT INTO chats(kind,title,created_by) VALUES($1,$2,$3) RETURNING id,kind,title,created_at", [req.body.kind === "group" ? "group" : "direct", title || null, req.user.sub]);
    const ids = [...new Set([req.user.sub, ...memberIds])];
    for (const id of ids) await client.query("INSERT INTO chat_members(chat_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [c.rows[0].id, id, id === req.user.sub ? "owner" : "member"]);
    await client.query("COMMIT");
    res.status(201).json({ chat: c.rows[0] });
  } catch { await client.query("ROLLBACK"); res.status(400).json({ error: "Could not create chat; check member IDs" }); }
  finally { client.release(); }
});
app.get("/api/chats/:id/messages", requireConfig, auth, async (req, res) => {
  const member = await pool.query("SELECT 1 FROM chat_members WHERE chat_id=$1 AND user_id=$2", [req.params.id, req.user.sub]);
  if (!member.rowCount) return res.status(404).json({ error: "Chat not found" });
  const r = await pool.query("SELECT id,chat_id,sender_id,body,created_at FROM messages WHERE chat_id=$1 ORDER BY created_at DESC LIMIT 50", [req.params.id]);
  res.json({ messages: r.rows.reverse() });
});
app.post("/api/chats/:id/messages", requireConfig, auth, async (req, res) => {
  const body = String(req.body.body || "").trim();
  if (!body || body.length > 5000) return res.status(400).json({ error: "Message must be 1–5000 characters" });
  const member = await pool.query("SELECT 1 FROM chat_members WHERE chat_id=$1 AND user_id=$2", [req.params.id, req.user.sub]);
  if (!member.rowCount) return res.status(404).json({ error: "Chat not found" });
  const r = await pool.query("INSERT INTO messages(chat_id,sender_id,body) VALUES($1,$2,$3) RETURNING id,chat_id,sender_id,body,created_at", [req.params.id, req.user.sub, body]);
  await pool.query("UPDATE chats SET updated_at=now() WHERE id=$1", [req.params.id]);
  io.to("chat:" + req.params.id).emit("message:new", r.rows[0]);
  res.status(201).json({ message: r.rows[0] });
});

io.use((socket, next) => {
  try {
    if (!JWT_SECRET) return next(new Error("Server not configured"));
    socket.user = jwt.verify(socket.handshake.auth?.token, JWT_SECRET);
    next();
  } catch { next(new Error("Unauthorized")); }
});
io.on("connection", socket => {
  socket.on("chat:join", async chatId => {
    if (typeof chatId !== "string") return;
    const r = await pool.query("SELECT 1 FROM chat_members WHERE chat_id=$1 AND user_id=$2", [chatId, socket.user.sub]);
    if (r.rowCount) socket.join("chat:" + chatId);
  });
});

app.use((err, _req, res, _next) => {
  console.error(err.message);
  res.status(500).json({ error: "Internal server error" });
});
httpServer.listen(PORT, "0.0.0.0", () => console.log("ZOVIX API listening on " + PORT));
