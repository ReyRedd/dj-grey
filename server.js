"use strict";
require("dotenv").config();
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const multer = require("multer");
const fs = require("fs");
const crypto = require("crypto");

// ============================================================
// ENVIRONMENT VALIDATION — fail fast if critical vars missing
// ============================================================
const JWT_SECRET = process.env.JWT_SECRET;
const DATABASE_URL = process.env.DATABASE_URL;
if (!JWT_SECRET) { console.error("FATAL: JWT_SECRET environment variable is not set."); process.exit(1); }
if (!DATABASE_URL) { console.error("FATAL: DATABASE_URL environment variable is not set."); process.exit(1); }

const PUBLIC_URL = process.env.PUBLIC_URL || "http://localhost:3000";
const PORT = process.env.PORT || 3000;
const STUN_URLS = (process.env.STUN_URLS || "stun:stun.l.google.com:19302").split(",").map(s => s.trim()).filter(Boolean);
const TURN_URL = process.env.TURN_URL || "";
const TURN_USERNAME = process.env.TURN_USERNAME || "";
const TURN_CREDENTIAL = process.env.TURN_CREDENTIAL || "";
const FLW_TEST_MODE = process.env.FLW_TEST_MODE === "true" || !process.env.FLW_SECRET_KEY;
const FLW_WEBHOOK_HASH = process.env.FLW_WEBHOOK_HASH || "";

// Resend email (optional — gracefully degrade)
let resend = null;
try {
  if (process.env.RESEND_API_KEY) {
    const { Resend } = require("resend");
    resend = new Resend(process.env.RESEND_API_KEY);
  }
} catch (_) {}
const RESEND_FROM = process.env.RESEND_FROM_EMAIL || process.env.MAIL_FROM || "DJ Grey Exclusive <vip@djgrey.wezer.me>";

// Emoji whitelist for reactions
const REACTION_EMOJI_WHITELIST = ["👍", "🔥", "❤️", "😂", "😮", "👏", "🎧"];

// ============================================================
// EXPRESS + MIDDLEWARE SETUP
// ============================================================
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

// Security headers with CSP allowing actual CDNs
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", "https://cdn.jsdelivr.net", "https://cdn.socket.io", "https://cdnjs.cloudflare.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://cdnjs.cloudflare.com", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://cdnjs.cloudflare.com", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:", "blob:", "https:", "http:"],
      mediaSrc: ["'self'", "blob:", "https:", "http:"],
      connectSrc: ["'self'", "wss:", "ws:", "https:"],
      frameSrc: ["'self'", "https://open.spotify.com"],
      workerSrc: ["'self'", "blob:"],
      // The UI uses inline onclick handlers; helmet blocks them by default.
      scriptSrcAttr: ["'unsafe-inline'"],
      // Only force HTTPS sub-resources when the public URL is HTTPS.
      upgradeInsecureRequests: (process.env.PUBLIC_URL || "").startsWith("https://") ? [] : null,
    },
  },
  crossOriginEmbedderPolicy: false,
}));

app.use(cors());
app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: true, limit: "5mb" }));

// Rate limiting on auth routes
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: { error: "Too many authentication attempts. Please try again later." },
  standardHeaders: true,
  legacyHeaders: false,
});

// Serve static files
app.use(express.static(path.join(__dirname, "public")));
app.use("/media", express.static(path.join(__dirname, "media")));

// ============================================================
// DATABASE
// ============================================================
const useSsl = process.env.PGSSL === "true";
const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: useSsl ? { rejectUnauthorized: false } : false,
  max: 15,
  idleTimeoutMillis: 20000,
  connectionTimeoutMillis: 10000,
});

// Run migrations on startup
async function runMigrations() {
  const sql = fs.readFileSync(path.join(__dirname, "migrations", "init.sql"), "utf8");
  try {
    await pool.query(sql);
    console.log("✅ Database schema initialised.");
  } catch (err) {
    console.error("⚠️  Migration warning:", err.message);
  }
}
runMigrations();

// ============================================================
// MULTER — FILE UPLOAD CONFIG
// ============================================================
const AUDIO_MAX = 200 * 1024 * 1024;
const IMAGE_MAX = 5 * 1024 * 1024;
const AUDIO_MIMES = ["audio/mpeg", "audio/mp3", "audio/wav", "audio/ogg", "audio/aac", "audio/mp4", "audio/x-m4a"];
const IMAGE_MIMES = ["image/jpeg", "image/png", "image/webp"];
const AUDIO_EXTS = [".mp3", ".m4a", ".wav", ".ogg"];
const IMAGE_EXTS = [".jpg", ".jpeg", ".png", ".webp"];

// Ensure media dirs exist
["media/audio", "media/covers"].forEach(d => {
  const p = path.join(__dirname, d);
  if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
});

const audioStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, path.join(__dirname, "media", "audio")),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${path.extname(file.originalname).toLowerCase()}`),
});

const coverStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, path.join(__dirname, "media", "covers")),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${path.extname(file.originalname).toLowerCase()}`),
});

function validateAudioFile(req, file, cb) {
  const ext = path.extname(file.originalname).toLowerCase();
  if (AUDIO_MIMES.includes(file.mimetype) && AUDIO_EXTS.includes(ext)) cb(null, true);
  else cb(new Error("Only audio files (MP3, M4A, WAV, OGG) are permitted."));
}

function validateImageFile(req, file, cb) {
  const ext = path.extname(file.originalname).toLowerCase();
  if (IMAGE_MIMES.includes(file.mimetype) && IMAGE_EXTS.includes(ext)) cb(null, true);
  else cb(new Error("Only image files (JPG, PNG, WebP) are permitted."));
}

const uploadAudio = multer({ storage: audioStorage, limits: { fileSize: AUDIO_MAX }, fileFilter: validateAudioFile });
const uploadCover = multer({ storage: coverStorage, limits: { fileSize: IMAGE_MAX }, fileFilter: validateImageFile });

// ============================================================
// AUTHENTICATION MIDDLEWARE
// ============================================================
async function verifySession(token) {
  const decoded = jwt.verify(token, JWT_SECRET);
  if (!Number.isInteger(decoded.id)) throw new Error("Invalid session");
  const result = await pool.query("SELECT id, username, email, role, status, token_version FROM users WHERE id = $1", [decoded.id]);
  const user = result.rows[0];
  if (!user || user.status !== "approved" || (decoded.version ?? 0) !== user.token_version) throw new Error("Session revoked");
  return user;
}

async function authenticateUser(req, res, next) {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) return res.status(401).json({ error: "Please log in to perform this action." });
  try { req.user = await verifySession(token); next(); }
  catch (_) { res.status(401).json({ error: "Session expired or revoked. Please log in again." }); }
}

function authenticateAdmin(req, res, next) {
  authenticateUser(req, res, () => {
    if (req.user.role !== "admin") return res.status(403).json({ error: "Admin privileges required." });
    next();
  });
}

function authenticateDJOrAdmin(req, res, next) {
  authenticateUser(req, res, () => {
    if (!["dj", "admin"].includes(req.user.role)) return res.status(403).json({ error: "DJ or Admin privileges required." });
    next();
  });
}

async function optionalAuth(req, res, next) {
  const token = req.headers.authorization?.split(" ")[1];
  if (token) { try { req.user = await verifySession(token); } catch (_) {} }
  next();
}

require("./password-routes")(app, { pool, authenticateUser, authLimiter, resend, sender: RESEND_FROM, publicUrl: PUBLIC_URL,
  revokeSessions: (userId) => {
    if (broadcasterUserId === userId && broadcaster) io.sockets.sockets.get(broadcaster)?.disconnect(true);
  }
});

// ============================================================
// HELPER: safe email send
// ============================================================
async function sendEmail(to, subject, html) {
  if (!resend) {
    console.log(`[Email skip] No RESEND_API_KEY. Would send to ${to}: ${subject}`);
    return;
  }
  try {
    await resend.emails.send({ from: RESEND_FROM, to, subject, html });
  } catch (err) {
    console.error("Email send error:", err.message);
  }
}

// ============================================================
// HELPER: track daily analytics
// ============================================================
async function incrementDailyAnalytics(field) {
  const validFields = ["plays", "likes", "downloads", "comments", "new_users", "uploads"];
  if (!validFields.includes(field)) return;
  try {
    await pool.query(
      `INSERT INTO daily_analytics (date, ${field}) VALUES (CURRENT_DATE, 1)
       ON CONFLICT (date) DO UPDATE SET ${field} = daily_analytics.${field} + 1`
    );
  } catch (_) {}
}

// ============================================================
// HELPER: get platform setting
// ============================================================
async function getSetting(key, fallback) {
  try {
    const r = await pool.query("SELECT value FROM platform_settings WHERE key = $1", [key]);
    return r.rows.length > 0 ? r.rows[0].value : fallback;
  } catch (_) { return fallback; }
}

// ============================================================
// AUTH ROUTES
// ============================================================
app.post("/api/auth/register", authLimiter, async (req, res) => {
  const { username, email, password, dj_request } = req.body;
  if (!username || !email || !password)
    return res.status(400).json({ error: "All fields are required." });
  if (password.length < 6)
    return res.status(400).json({ error: "Password must be at least 6 characters." });

  try {
    const existing = await pool.query(
      "SELECT id FROM users WHERE username = $1 OR email = $2", [username, email]
    );
    if (existing.rows.length > 0)
      return res.status(409).json({ error: "Username or email already registered." });

    const hashedPassword = await bcrypt.hash(password, 10);
    await pool.query(
      "INSERT INTO users (username, email, password_hash, role, status, email_verified, dj_request) VALUES ($1, $2, $3, 'user', 'pending', false, $4)",
      [username, email, hashedPassword, dj_request === true]
    );
    incrementDailyAnalytics("new_users");

    // Send verification email
    const verificationToken = jwt.sign({ email }, JWT_SECRET, { expiresIn: "1h" });
    const verifyLink = `${PUBLIC_URL}/api/auth/verify/${verificationToken}`;

    if (!resend) {
      console.log(`\n📧 Verification link for ${email}:\n   ${verifyLink}\n`);
    }

    await sendEmail(email, "Verify your Account — DJ Grey",
      `<div style="font-family:sans-serif;text-align:center;padding:20px;background:#0a0a0c;color:#fff;">
        <h2 style="color:#00a8ff;">Welcome to Greatness, ${username}! 🎧</h2>
        <p style="color:#a0a0a0;">Click below to verify your email address.</p>
        <a href="${verifyLink}" style="display:inline-block;padding:12px 24px;background:#00a8ff;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold;margin-top:20px;">Verify My Account</a>
        <p style="color:#666;margin-top:30px;font-size:0.85rem;">After verification, an administrator will review and approve your account.</p>
      </div>`
    );

    res.status(201).json({ message: "Registration successful! Please check your email to verify your account." });
  } catch (err) {
    console.error("Register error:", err.message);
    res.status(500).json({ error: "Registration failed. Please try again." });
  }
});

app.get("/api/auth/verify/:token", async (req, res) => {
  try {
    const decoded = jwt.verify(req.params.token, JWT_SECRET);
    await pool.query(
      "UPDATE users SET email_verified = true, status = 'verified' WHERE email = $1 AND status = 'pending'",
      [decoded.email]
    );
    res.redirect(`${PUBLIC_URL}/login.html?verified=1`);
  } catch (err) {
    res.status(400).send(
      `<body style="background:#0a0a0c;color:#fff;font-family:sans-serif;display:flex;justify-content:center;align-items:center;height:100vh;margin:0;"><div style="text-align:center;padding:40px;background:#1a1a20;border-radius:12px;border-top:4px solid #ff4d4d;"><h1 style="color:#ff4d4d;">Verification Failed</h1><p style="color:#a0a0a0;">The link may have expired. Please register again.</p><a href="${PUBLIC_URL}/login.html" style="color:#00a8ff;">Back to Login</a></div></body>`
    );
  }
});

app.post("/api/auth/login", authLimiter, async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password)
    return res.status(400).json({ error: "Username and password are required." });
  try {
    const result = await pool.query("SELECT * FROM users WHERE username = $1", [username]);
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash)))
      return res.status(401).json({ error: "Invalid username or password." });

    if (!user.email_verified)
      return res.status(403).json({ error: "Please verify your email first. Check your inbox for the verification link." });

    if (user.status === "verified")
      return res.status(403).json({ error: "Email verified — awaiting admin approval. You will be notified once your account is approved." });

    if (user.status === "rejected")
      return res.status(403).json({ error: "Your account application has been declined." });

    if (user.status !== "approved")
      return res.status(403).json({ error: "Your account is awaiting admin approval." });

    const token = jwt.sign(
      { id: user.id, username: user.username, email: user.email, role: user.role, version: user.token_version },
      JWT_SECRET,
      { expiresIn: "24h" }
    );
    res.json({ token, username: user.username, role: user.role, id: user.id });
  } catch (err) {
    console.error("Login error:", err.message);
    res.status(500).json({ error: "Server error during login." });
  }
});

// Request DJ role (authenticated user)
app.post("/api/auth/request-dj", authenticateUser, async (req, res) => {
  try {
    if (req.user.role === "dj" || req.user.role === "admin")
      return res.status(400).json({ error: "You already have DJ or admin privileges." });
    await pool.query("UPDATE users SET dj_request = true WHERE id = $1", [req.user.id]);
    res.json({ success: true, message: "DJ role request submitted. An admin will review it shortly." });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ============================================================
// ADMIN: USER MANAGEMENT & APPROVAL
// ============================================================
app.get("/api/admin/users", authenticateAdmin, async (req, res) => {
  try {
    const r = await pool.query(
      "SELECT id, username, email, role, status, email_verified, dj_request, sub_status, created_at FROM users ORDER BY CASE status WHEN 'verified' THEN 1 WHEN 'pending' THEN 2 ELSE 3 END, id DESC"
    );
    res.json(r.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.put("/api/admin/users/:id/approve", authenticateAdmin, async (req, res) => {
  try {
    const r = await pool.query(
      "UPDATE users SET status = 'approved' WHERE id = $1 AND status IN ('verified','pending') RETURNING username, email",
      [req.params.id]
    );
    if (r.rows.length === 0) return res.status(404).json({ error: "User not found or already approved." });
    const u = r.rows[0];
    await sendEmail(u.email, "Account Approved — DJ Grey",
      `<div style="font-family:sans-serif;text-align:center;padding:20px;background:#0a0a0c;color:#fff;"><h2 style="color:#00a8ff;">Welcome, ${u.username}!</h2><p style="color:#a0a0a0;">Your account has been approved. You can now log in.</p><a href="${PUBLIC_URL}/login.html" style="display:inline-block;padding:12px 24px;background:#00a8ff;color:#fff;text-decoration:none;border-radius:8px;margin-top:20px;">Log In Now</a></div>`
    );
    res.json({ success: true, message: `${u.username} approved.` });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.put("/api/admin/users/:id/reject", authenticateAdmin, async (req, res) => {
  try {
    await pool.query("UPDATE users SET status = 'rejected' WHERE id = $1", [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.put("/api/admin/users/:id/role", authenticateAdmin, async (req, res) => {
  const { role } = req.body;
  if (!["user", "dj", "admin"].includes(role))
    return res.status(400).json({ error: "Invalid role." });
  try {
    await pool.query("UPDATE users SET role = $1 WHERE id = $2", [role, req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Approve DJ request
app.put("/api/admin/users/:id/approve-dj", authenticateAdmin, async (req, res) => {
  try {
    const r = await pool.query(
      "UPDATE users SET role = 'dj', dj_request = false WHERE id = $1 AND dj_request = true RETURNING username, email",
      [req.params.id]
    );
    if (r.rows.length === 0) return res.status(404).json({ error: "No pending DJ request found." });
    const u = r.rows[0];
    await sendEmail(u.email, "DJ Role Approved — DJ Grey",
      `<div style="font-family:sans-serif;text-align:center;padding:20px;background:#0a0a0c;color:#fff;"><h2 style="color:#00a8ff;">Congratulations, ${u.username}!</h2><p style="color:#a0a0a0;">Your DJ role has been approved. You can now upload mixes and go live.</p></div>`
    );
    res.json({ success: true, message: `${u.username} promoted to DJ.` });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Decline DJ request
app.put("/api/admin/users/:id/decline-dj", authenticateAdmin, async (req, res) => {
  try {
    await pool.query("UPDATE users SET dj_request = false WHERE id = $1", [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete("/api/admin/users/:id", authenticateAdmin, async (req, res) => {
  try {
    await pool.query("DELETE FROM users WHERE id = $1", [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Bulk approve
app.post("/api/admin/users/bulk-approve", authenticateAdmin, async (req, res) => {
  try {
    const r = await pool.query(
      "UPDATE users SET status = 'approved' WHERE status = 'verified' RETURNING id, email, username"
    );
    // Send emails
    for (const u of r.rows) {
      sendEmail(u.email, "Account Approved — DJ Grey",
        `<div style="font-family:sans-serif;text-align:center;padding:20px;background:#0a0a0c;color:#fff;"><h2 style="color:#00a8ff;">Welcome, ${u.username}!</h2><p>Your account has been approved.</p><a href="${PUBLIC_URL}/login.html" style="display:inline-block;padding:12px 24px;background:#00a8ff;color:#fff;text-decoration:none;border-radius:8px;margin-top:20px;">Log In Now</a></div>`
      ).catch(() => {});
    }
    res.json({ success: true, count: r.rows.length });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ============================================================
// PUBLIC MUSIC ROUTES
// ============================================================
app.get("/api/mixes", async (req, res) => {
  try {
    const search = req.query.q || "";
    let query = `SELECT m.*, u.username as dj_username FROM mixes m LEFT JOIN users u ON m.user_id = u.id WHERE m.is_active = true`;
    const params = [];
    if (search.trim()) {
      query += " AND (LOWER(m.title) LIKE $1 OR LOWER(m.tags) LIKE $1)";
      params.push(`%${search.trim().toLowerCase()}%`);
    }
    query += " ORDER BY m.id DESC";
    res.json((await pool.query(query, params)).rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get("/api/mixes/:id", async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT m.*, u.username as dj_username FROM mixes m LEFT JOIN users u ON m.user_id = u.id WHERE m.id = $1`,
      [req.params.id]
    );
    if (r.rows.length === 0) return res.status(404).json({ error: "Mix not found." });
    res.json(r.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post("/api/mixes/:id/play", optionalAuth, async (req, res) => {
  try {
    const r = await pool.query(
      "UPDATE mixes SET plays_count = plays_count + 1 WHERE id = $1 RETURNING plays_count",
      [req.params.id]
    );
    incrementDailyAnalytics("plays");
    // Record play history if logged in
    if (req.user) {
      await pool.query(
        "INSERT INTO play_history (user_id, mix_id) VALUES ($1, $2)",
        [req.user.id, req.params.id]
      ).catch(() => {});
    }
    res.json({ success: true, newPlays: r.rows[0]?.plays_count || 0 });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post("/api/mixes/:id/like", authenticateUser, async (req, res) => {
  try {
    const mixId = parseInt(req.params.id);
    const userId = req.user.id;
    const existing = await pool.query("SELECT id FROM mix_likes WHERE mix_id = $1 AND user_id = $2", [mixId, userId]);
    let liked;
    if (existing.rows.length > 0) {
      await pool.query("DELETE FROM mix_likes WHERE mix_id = $1 AND user_id = $2", [mixId, userId]);
      await pool.query("UPDATE mixes SET likes_count = GREATEST(likes_count - 1, 0) WHERE id = $1", [mixId]);
      liked = false;
    } else {
      await pool.query("INSERT INTO mix_likes (mix_id, user_id) VALUES ($1, $2)", [mixId, userId]);
      await pool.query("UPDATE mixes SET likes_count = likes_count + 1 WHERE id = $1", [mixId]);
      liked = true;
      incrementDailyAnalytics("likes");
    }
    const updated = await pool.query("SELECT likes_count FROM mixes WHERE id = $1", [mixId]);
    res.json({ success: true, newLikes: updated.rows[0]?.likes_count || 0, liked });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post("/api/mixes/:id/download", authenticateUser, async (req, res) => {
  try {
    const r = await pool.query(
      "UPDATE mixes SET downloads_count = downloads_count + 1 WHERE id = $1 RETURNING downloads_count",
      [req.params.id]
    );
    await pool.query(
      "INSERT INTO user_downloads (user_id, mix_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [req.user.id, req.params.id]
    );
    incrementDailyAnalytics("downloads");
    res.json({ success: true, newDownloads: r.rows[0]?.downloads_count || 0 });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get("/api/users/me/downloads", authenticateUser, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT m.*, ud.downloaded_at FROM user_downloads ud JOIN mixes m ON ud.mix_id = m.id WHERE ud.user_id = $1 ORDER BY ud.downloaded_at DESC`,
      [req.user.id]
    );
    res.json(r.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ============================================================
// USER PROFILE ROUTES
// ============================================================
// Play history
app.get("/api/me/history", authenticateUser, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT DISTINCT ON (m.id) m.*, ph.played_at, u.username as dj_username
       FROM play_history ph JOIN mixes m ON ph.mix_id = m.id LEFT JOIN users u ON m.user_id = u.id
       WHERE ph.user_id = $1 ORDER BY m.id, ph.played_at DESC`,
      [req.user.id]
    );
    // Re-sort by most recent play
    r.rows.sort((a, b) => new Date(b.played_at) - new Date(a.played_at));
    res.json(r.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Liked mixes
app.get("/api/me/liked", authenticateUser, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT m.*, ml.created_at as liked_at, u.username as dj_username
       FROM mix_likes ml JOIN mixes m ON ml.mix_id = m.id LEFT JOIN users u ON m.user_id = u.id
       WHERE ml.user_id = $1 ORDER BY ml.created_at DESC`,
      [req.user.id]
    );
    res.json(r.rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ============================================================
// CHANNELS (DJ profiles)
// ============================================================
app.get("/api/channels/:username", async (req, res) => {
  try {
    const userRes = await pool.query(
      "SELECT id, username, role, created_at FROM users WHERE username = $1 AND role IN ('dj','admin')",
      [req.params.username]
    );
    if (userRes.rows.length === 0) return res.status(404).json({ error: "Channel not found." });
    const dj = userRes.rows[0];
    const mixesRes = await pool.query(
      "SELECT * FROM mixes WHERE user_id = $1 AND is_active = true ORDER BY id DESC",
      [dj.id]
    );
    res.json({ dj: { username: dj.username, role: dj.role, joined: dj.created_at }, mixes: mixesRes.rows });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ============================================================
// COMMENTS
// ============================================================
app.get("/api/mixes/:mixId/comments", async (req, res) => {
  try {
    const sort = req.query.sort === "top" ? "likes_count DESC" : "c.created_at DESC";
    const r = await pool.query(
      `SELECT c.id, c.mix_id, c.user_id, c.parent_id, c.content, c.created_at, u.username,
       COUNT(cl.id)::int AS likes_count
       FROM comments c JOIN users u ON c.user_id = u.id
       LEFT JOIN comment_likes cl ON c.id = cl.comment_id
       WHERE c.mix_id = $1 GROUP BY c.id, u.username ORDER BY ${sort}`,
      [req.params.mixId]
    );
    // Also fetch reaction counts per comment
    const commentIds = r.rows.map(c => c.id);
    let reactionCounts = {};
    if (commentIds.length > 0) {
      const rc = await pool.query(
        `SELECT target_id, emoji, COUNT(*)::int as cnt FROM reactions
         WHERE target_type = 'comment' AND target_id = ANY($1) GROUP BY target_id, emoji`,
        [commentIds]
      );
      rc.rows.forEach(row => {
        if (!reactionCounts[row.target_id]) reactionCounts[row.target_id] = {};
        reactionCounts[row.target_id][row.emoji] = row.cnt;
      });
    }
    const enriched = r.rows.map(c => ({ ...c, reactions: reactionCounts[c.id] || {} }));
    res.json(enriched);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post("/api/mixes/:mixId/comments", authenticateUser, async (req, res) => {
  const content = (req.body.content || "").trim();
  if (!content) return res.status(400).json({ error: "Comment cannot be empty." });
  if (content.length > 2000) return res.status(400).json({ error: "Comment is too long (max 2000 characters)." });
  try {
    const r = await pool.query(
      `INSERT INTO comments (mix_id, user_id, parent_id, content) VALUES ($1, $2, $3, $4) RETURNING id, mix_id, parent_id, content, created_at`,
      [req.params.mixId, req.user.id, req.body.parent_id || null, content]
    );
    incrementDailyAnalytics("comments");
    res.status(201).json({ ...r.rows[0], username: req.user.username, likes_count: 0, reactions: {} });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete("/api/comments/:id", authenticateUser, async (req, res) => {
  try {
    const c = await pool.query("SELECT user_id FROM comments WHERE id = $1", [req.params.id]);
    if (c.rows.length === 0) return res.status(404).json({ error: "Comment not found." });
    if (c.rows[0].user_id !== req.user.id && req.user.role !== "admin")
      return res.status(403).json({ error: "Not authorised to delete this comment." });
    await pool.query("DELETE FROM comments WHERE id = $1 OR parent_id = $1", [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post("/api/comments/:id/like", authenticateUser, async (req, res) => {
  try {
    const commentId = parseInt(req.params.id);
    const userId = req.user.id;
    const existing = await pool.query("SELECT id FROM comment_likes WHERE comment_id = $1 AND user_id = $2", [commentId, userId]);
    if (existing.rows.length > 0) {
      await pool.query("DELETE FROM comment_likes WHERE comment_id = $1 AND user_id = $2", [commentId, userId]);
    } else {
      await pool.query("INSERT INTO comment_likes (comment_id, user_id) VALUES ($1, $2)", [commentId, userId]);
    }
    const count = await pool.query("SELECT COUNT(*)::int AS cnt FROM comment_likes WHERE comment_id = $1", [commentId]);
    res.json({ success: true, likes_count: count.rows[0]?.cnt || 0 });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ============================================================
// REACTIONS (emoji reactions on mixes and comments)
// ============================================================
app.post("/api/reactions/toggle", authenticateUser, async (req, res) => {
  const { target_type, target_id, emoji } = req.body;
  if (!["mix", "comment"].includes(target_type))
    return res.status(400).json({ error: "Invalid target type." });
  if (!target_id) return res.status(400).json({ error: "Target ID required." });
  if (!REACTION_EMOJI_WHITELIST.includes(emoji))
    return res.status(400).json({ error: "Invalid emoji. Allowed: " + REACTION_EMOJI_WHITELIST.join(" ") });
  try {
    const existing = await pool.query(
      "SELECT id FROM reactions WHERE target_type = $1 AND target_id = $2 AND user_id = $3 AND emoji = $4",
      [target_type, target_id, req.user.id, emoji]
    );
    let toggled;
    if (existing.rows.length > 0) {
      await pool.query("DELETE FROM reactions WHERE id = $1", [existing.rows[0].id]);
      toggled = false;
    } else {
      await pool.query(
        "INSERT INTO reactions (target_type, target_id, user_id, emoji) VALUES ($1, $2, $3, $4)",
        [target_type, target_id, req.user.id, emoji]
      );
      toggled = true;
    }
    // Return updated counts
    const counts = await pool.query(
      "SELECT emoji, COUNT(*)::int as cnt FROM reactions WHERE target_type = $1 AND target_id = $2 GROUP BY emoji",
      [target_type, target_id]
    );
    const reactionMap = {};
    counts.rows.forEach(r => { reactionMap[r.emoji] = r.cnt; });
    res.json({ success: true, toggled, reactions: reactionMap });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Get reactions for a mix
app.get("/api/mixes/:id/reactions", async (req, res) => {
  try {
    const counts = await pool.query(
      "SELECT emoji, COUNT(*)::int as cnt FROM reactions WHERE target_type = 'mix' AND target_id = $1 GROUP BY emoji",
      [req.params.id]
    );
    const reactionMap = {};
    counts.rows.forEach(r => { reactionMap[r.emoji] = r.cnt; });
    res.json(reactionMap);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ============================================================
// FLUTTERWAVE PAYMENT ROUTES
// ============================================================
app.post("/api/submissions/flutterwave/create", authenticateDJOrAdmin, async (req, res) => {
  try {
    const { title, audio_url, spotify_url, artwork_url, description, tags } = req.body;
    if (!title) return res.status(400).json({ error: "Mix title is required." });

    const userId = req.user.id;
    const userQuery = await pool.query("SELECT email, username FROM users WHERE id = $1", [userId]);
    if (userQuery.rows.length === 0) return res.status(404).json({ error: "User not found." });

    const userEmail = userQuery.rows[0].email;
    const userName = userQuery.rows[0].username;
    const txRef = `DJGREY_SUB_${Date.now()}_${userId}`;

    // Get configurable fee (USD only)
    const feeUSD = parseFloat(await getSetting("posting_fee_usd", "0.50"));

    await pool.query(
      `INSERT INTO mix_submissions (user_id, dj_name, title, description, tags, audio_url, spotify_url, artwork_url, tx_ref, status, fee_paid)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [userId, userName, title, description || "", tags || "", audio_url || "", spotify_url || "", artwork_url || "", txRef,
       feeUSD <= 0 ? "paid" : "awaiting_payment", feeUSD]
    );

    incrementDailyAnalytics("uploads");

    // If fee is 0, skip payment entirely
    if (feeUSD <= 0) {
      return res.json({ success: true, message: "Submission created (no fee). Awaiting admin approval." });
    }

    // TEST MODE: return mock checkout URL
    if (FLW_TEST_MODE) {
      return res.json({ url: `${PUBLIC_URL}/pay/mock?tx_ref=${encodeURIComponent(txRef)}&amount=${feeUSD}` });
    }

    // LIVE MODE: Flutterwave Standard
    if (!process.env.FLW_SECRET_KEY) {
      return res.status(500).json({ error: "Payment gateway not configured. Contact the administrator." });
    }

    const flwResponse = await fetch("https://api.flutterwave.com/v3/payments", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.FLW_SECRET_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        tx_ref: txRef,
        amount: feeUSD,
        currency: "USD",
        payment_options: "card, mpesa",
        redirect_url: `${PUBLIC_URL}/api/submissions/flutterwave/callback`,
        customer: { email: userEmail, name: userName },
        customizations: {
          title: "DJ Grey — Mix Posting Fee",
          description: `Posting fee for "${title}"`,
          logo: `${PUBLIC_URL}/assets/logo.png`,
        },
      }),
    });
    const data = await flwResponse.json();
    if (data.status === "success" && data.data?.link) {
      res.json({ url: data.data.link });
    } else {
      console.error("Flutterwave error:", data);
      res.status(400).json({ error: data.message || "Failed to generate checkout link." });
    }
  } catch (err) {
    console.error("Payment init error:", err.message);
    res.status(500).json({ error: "Server error initialising checkout." });
  }
});

// Mock payment page (test mode)
app.get("/pay/mock", (req, res) => {
  const { tx_ref, amount } = req.query;
  if (!tx_ref) return res.status(400).send("Missing tx_ref");
  res.send(`<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sandbox Payment</title>
<style>*{margin:0;box-sizing:border-box}body{background:#0a0a0c;color:#fff;font-family:sans-serif;display:flex;justify-content:center;align-items:center;height:100vh}
.card{background:#1a1a20;border:1px solid rgba(255,255,255,0.1);border-radius:16px;padding:40px;max-width:420px;width:90%;text-align:center}
h2{color:#f5a623;margin-bottom:10px}p{color:#a0a0a0;margin-bottom:30px;line-height:1.5}
.amount{font-size:2rem;color:#00a8ff;font-weight:bold;margin-bottom:30px}
.btn{display:inline-block;padding:14px 30px;border:none;border-radius:8px;font-size:1rem;font-weight:bold;cursor:pointer;margin:5px;text-decoration:none}
.pay{background:#00a8ff;color:#fff}.cancel{background:#333;color:#a0a0a0}
.badge{display:inline-block;background:rgba(245,166,35,0.2);color:#f5a623;padding:4px 12px;border-radius:12px;font-size:0.8rem;margin-bottom:20px}
</style></head><body><div class="card">
<div class="badge">🧪 SANDBOX MODE</div>
<h2>DJ Grey Platform</h2>
<p>Sandbox payment — no money is taken. This simulates the Flutterwave checkout for testing.</p>
<div class="amount">$${parseFloat(amount || 0).toFixed(2)} USD</div>
<div>
<a class="btn pay" href="${PUBLIC_URL}/api/submissions/flutterwave/callback?status=successful&tx_ref=${encodeURIComponent(tx_ref)}&transaction_id=MOCK_${Date.now()}">✓ Pay (Simulate)</a>
<a class="btn cancel" href="${PUBLIC_URL}/admin.html">✕ Cancel</a>
</div></div></body></html>`);
});

// Flutterwave callback (handles both live and mock)
app.get("/api/submissions/flutterwave/callback", async (req, res) => {
  const { status, tx_ref, transaction_id } = req.query;
  if ((status === "successful" || status === "completed") && tx_ref) {
    try {
      // Mock transactions are only honoured in test mode; in live mode every
      // callback is verified server-side against Flutterwave.
      const isMock = FLW_TEST_MODE && String(transaction_id || "").startsWith("MOCK_");

      if (FLW_TEST_MODE && !isMock) {
        return res.redirect(`${PUBLIC_URL}/admin.html?upload=failed`);
      }
      if (!FLW_TEST_MODE) {
        const verifyRes = await fetch(
          `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(tx_ref)}`,
          { headers: { Authorization: `Bearer ${process.env.FLW_SECRET_KEY}` } }
        );
        const verifyData = await verifyRes.json();
        const feeUSD = parseFloat(await getSetting("posting_fee_usd", "0.50"));
        if (
          verifyData.status !== "success" ||
          verifyData.data?.status !== "successful" ||
          parseFloat(verifyData.data?.amount || 0) < feeUSD ||
          verifyData.data?.currency !== "USD"
        ) {
          console.error("Payment verification failed:", verifyData);
          return res.redirect(`${PUBLIC_URL}/admin.html?upload=failed`);
        }
      }

      // Mark submission as paid (NOT auto-promoted to DJ, NOT auto-approved)
      const upd = await pool.query(
        "UPDATE mix_submissions SET status = 'paid', flw_transaction_id = $2 WHERE tx_ref = $1 AND status = 'awaiting_payment'",
        [tx_ref, transaction_id || null]
      );
      if (upd.rowCount === 0) {
        return res.redirect(`${PUBLIC_URL}/admin.html?upload=failed`);
      }

      res.redirect(`${PUBLIC_URL}/admin.html?upload=success`);
    } catch (err) {
      console.error("Callback error:", err.message);
      res.redirect(`${PUBLIC_URL}/admin.html?upload=failed`);
    }
  } else {
    res.redirect(`${PUBLIC_URL}/admin.html?upload=cancelled`);
  }
});

// Optional Flutterwave webhook
app.post("/api/webhooks/flutterwave", express.raw({ type: "application/json" }), async (req, res) => {
  // Webhook is disabled unless FLW_WEBHOOK_HASH is configured and matches.
  if (!FLW_WEBHOOK_HASH) return res.status(503).json({ error: "Webhook not configured." });
  if (req.headers["verif-hash"] !== FLW_WEBHOOK_HASH) return res.status(401).json({ error: "Invalid webhook hash." });
  try {
    const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : req.body;
    const payload = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (payload?.event === "charge.completed" && payload?.data?.status === "successful") {
      const txRef = payload.data.tx_ref;
      let verified = FLW_TEST_MODE;
      if (!verified && txRef && process.env.FLW_SECRET_KEY) {
        const vr = await fetch(`https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRef)}`,
          { headers: { Authorization: `Bearer ${process.env.FLW_SECRET_KEY}` } });
        const vd = await vr.json();
        const feeUSD = parseFloat(await getSetting("posting_fee_usd", "0.50"));
        verified = vd.status === "success" && vd.data?.status === "successful" &&
          parseFloat(vd.data?.amount || 0) >= feeUSD && vd.data?.currency === "USD";
      }
      if (txRef && verified) {
        await pool.query(
          "UPDATE mix_submissions SET status = 'paid', flw_transaction_id = $2 WHERE tx_ref = $1 AND status = 'awaiting_payment'",
          [txRef, String(payload.data.id)]
        );
      }
    }
    res.status(200).json({ received: true });
  } catch (err) {
    console.error("Webhook error:", err.message);
    res.status(200).json({ received: true });
  }
});

// DJ File Upload Route (DJ/admin only)
app.post("/api/submissions/upload", authenticateDJOrAdmin,
  uploadAudio.single("audio"),
  async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Audio file is required." });
      const audioUrl = `/media/audio/${req.file.filename}`;
      res.json({ success: true, audio_url: audioUrl });
    } catch (err) {
      res.status(500).json({ error: "Upload failed." });
    }
  }
);

app.post("/api/submissions/upload-cover", authenticateDJOrAdmin,
  uploadCover.single("cover"),
  async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Cover image is required." });
      const coverUrl = `/media/covers/${req.file.filename}`;
      res.json({ success: true, artwork_url: coverUrl });
    } catch (err) {
      res.status(500).json({ error: "Upload failed." });
    }
  }
);

// Multer error handler
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: "File too large." });
    return res.status(400).json({ error: err.message });
  }
  if (err.message && (err.message.includes("Only") || err.message.includes("permitted")))
    return res.status(400).json({ error: err.message });
  next(err);
});

// ============================================================
// ADMIN: MIXES (CRUD)
// ============================================================
app.post("/api/mixes", authenticateAdmin, async (req, res) => {
  let { title, audio_url, artwork_url, description, tags } = req.body;
  if (!title || !audio_url) return res.status(400).json({ error: "Title and audio URL are required." });
  audio_url = audio_url.replace("dl=0", "raw=1");
  artwork_url = artwork_url ? artwork_url.replace("dl=0", "raw=1") : "";
  try {
    const r = await pool.query(
      "INSERT INTO mixes (title, audio_url, artwork_url, description, tags) VALUES ($1, $2, $3, $4, $5) RETURNING *",
      [title, audio_url, artwork_url || "", description || "", tags || ""]
    );
    res.status(201).json(r.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.put("/api/mixes/:id", authenticateAdmin, async (req, res) => {
  const { title, description, tags, is_active } = req.body;
  try {
    await pool.query(
      "UPDATE mixes SET title = COALESCE($1, title), description = COALESCE($2, description), tags = COALESCE($3, tags), is_active = COALESCE($4, is_active) WHERE id = $5",
      [title, description, tags, is_active, req.params.id]
    );
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete("/api/mixes/:id", authenticateAdmin, async (req, res) => {
  try {
    await pool.query("DELETE FROM mixes WHERE id = $1", [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ============================================================
// ADMIN: SUBMISSIONS QUEUE
// ============================================================
app.get("/api/admin/submissions", authenticateAdmin, async (req, res) => {
  try {
    res.json((await pool.query("SELECT * FROM mix_submissions ORDER BY id DESC")).rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DJ's own submissions
app.get("/api/submissions/mine", authenticateUser, async (req, res) => {
  try {
    res.json((await pool.query("SELECT * FROM mix_submissions WHERE user_id = $1 ORDER BY id DESC", [req.user.id])).rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post("/api/admin/submissions/:id/approve", authenticateAdmin, async (req, res) => {
  try {
    const sub = (await pool.query("SELECT * FROM mix_submissions WHERE id = $1", [req.params.id])).rows[0];
    if (!sub) return res.status(404).json({ error: "Submission not found." });
    if (sub.status !== "paid" && sub.status !== "pending")
      return res.status(400).json({ error: "Only paid submissions can be approved." });
    await pool.query("UPDATE mix_submissions SET status = 'approved' WHERE id = $1", [req.params.id]);
    await pool.query(
      "INSERT INTO mixes (title, audio_url, artwork_url, description, tags, likes_count, downloads_count, user_id, is_active) VALUES ($1, $2, $3, $4, $5, 0, 0, $6, true)",
      [sub.title, sub.audio_url || sub.spotify_url, sub.artwork_url || "", sub.description || "", sub.tags || "", sub.user_id]
    );
    res.json({ success: true, message: "Mix published!" });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post("/api/admin/submissions/:id/reject", authenticateAdmin, async (req, res) => {
  try {
    await pool.query("UPDATE mix_submissions SET status = 'rejected' WHERE id = $1", [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete("/api/admin/submissions/:id", authenticateAdmin, async (req, res) => {
  try {
    await pool.query("DELETE FROM mix_submissions WHERE id = $1", [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ============================================================
// ADMIN: ANALYTICS
// ============================================================
app.get("/api/admin/analytics", authenticateAdmin, async (req, res) => {
  try {
    const days = parseInt(req.query.days) || 30;
    const totals = await pool.query(
      `SELECT COUNT(*) as count, COALESCE(SUM(plays_count),0) as plays,
       COALESCE(SUM(likes_count),0) as likes, COALESCE(SUM(downloads_count),0) as downloads FROM mixes`
    );
    const comments = await pool.query("SELECT COUNT(*) as count FROM comments");

    // Fill missing days with zeros
    const dailyData = await pool.query(
      `SELECT date, plays, likes, downloads, comments, new_users, uploads FROM daily_analytics
       WHERE date >= CURRENT_DATE - ($1 || ' days')::interval ORDER BY date ASC`,
      [days]
    );

    // Build complete date range
    const filled = [];
    const dataMap = {};
    dailyData.rows.forEach(r => { dataMap[r.date.toISOString().slice(0, 10)] = r; });
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      filled.push(dataMap[key] || { date: key, plays: 0, likes: 0, downloads: 0, comments: 0, new_users: 0, uploads: 0 });
    }

    res.json({
      totalMixes: parseInt(totals.rows[0].count),
      totalPlays: parseInt(totals.rows[0].plays),
      totalLikes: parseInt(totals.rows[0].likes),
      totalDownloads: parseInt(totals.rows[0].downloads),
      totalComments: parseInt(comments.rows[0].count || 0),
      daily: filled,
    });
  } catch (err) { res.status(500).json({ error: "Analytics error." }); }
});

// ============================================================
// ADMIN: SETTINGS
// ============================================================
app.get("/api/admin/settings", authenticateAdmin, async (req, res) => {
  try {
    const r = await pool.query("SELECT key, value FROM platform_settings");
    const settings = {};
    r.rows.forEach(row => { settings[row.key] = row.value; });
    // Always include test mode indicator
    settings.flw_test_mode = FLW_TEST_MODE ? "true" : "false";
    res.json(settings);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.put("/api/admin/settings", authenticateAdmin, async (req, res) => {
  try {
    const allowed = ["posting_fee_usd"];
    const entries = Object.entries(req.body).filter(([k]) => allowed.includes(k));
    for (const [key, value] of entries) {
      await pool.query(
        "INSERT INTO platform_settings (key, value, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()",
        [key, String(value)]
      );
    }
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Public fee endpoint (for DJ Studio display)
app.get("/api/settings/fee", async (req, res) => {
  try {
    const fee = await getSetting("posting_fee_usd", "0.50");
    res.json({ posting_fee_usd: parseFloat(fee), test_mode: FLW_TEST_MODE });
  } catch (_) { res.json({ posting_fee_usd: 0.50, test_mode: FLW_TEST_MODE }); }
});

// ============================================================
// SUBSCRIPTIONS
// ============================================================
app.get("/api/admin/subscriptions", authenticateAdmin, async (req, res) => {
  try {
    res.json((await pool.query(
      "SELECT id, username, email, sub_status, sub_end_date FROM users WHERE sub_status != 'none' ORDER BY sub_end_date ASC"
    )).rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post("/api/admin/users/:id/extend-sub", authenticateAdmin, async (req, res) => {
  try {
    const subEnd = new Date(); subEnd.setDate(subEnd.getDate() + 30);
    await pool.query(
      `UPDATE users SET sub_status = 'active', sub_end_date = $1 WHERE id = $2`,
      [subEnd, req.params.id]
    );
    await pool.query("UPDATE mixes SET is_active = true WHERE user_id = $1", [req.params.id]);
    res.json({ success: true, message: "Subscription extended by 30 days." });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post("/api/admin/users/:id/revoke-sub", authenticateAdmin, async (req, res) => {
  try {
    await pool.query("UPDATE users SET sub_status = 'expired' WHERE id = $1", [req.params.id]);
    await pool.query("UPDATE mixes SET is_active = false WHERE user_id = $1", [req.params.id]);
    res.json({ success: true, message: "Subscription revoked." });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post("/api/admin/subscriptions/engine", authenticateAdmin, async (req, res) => {
  try {
    const expired = await pool.query(
      "UPDATE users SET sub_status = 'expired' WHERE sub_end_date < NOW() AND sub_status = 'active' RETURNING id, email, username"
    );
    for (const u of expired.rows) {
      await pool.query("UPDATE mixes SET is_active = false WHERE user_id = $1", [u.id]);
      sendEmail(u.email, "Subscription Expired — DJ Grey",
        `<h2>Your subscription has expired.</h2><p>Your mixes have been temporarily hidden. Please renew to reactivate.</p>`
      ).catch(() => {});
    }
    const expiring = await pool.query(
      "UPDATE users SET sub_status = 'expiring' WHERE sub_end_date BETWEEN NOW() AND NOW() + INTERVAL '3 days' AND sub_status = 'active' RETURNING email, username"
    );
    for (const u of expiring.rows) {
      sendEmail(u.email, "Subscription Expiring Soon — DJ Grey",
        `<h2>Expiring in 3 Days</h2><p>Hi ${u.username}, renew soon to keep your mixes live.</p>`
      ).catch(() => {});
    }
    res.json({ success: true, expired_processed: expired.rows.length, expiring_processed: expiring.rows.length });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ============================================================
// LIVESTREAM ROUTES
// ============================================================
app.post("/api/admin/livestream", authenticateDJOrAdmin, async (req, res) => {
  const { title, is_active } = req.body;
  try {
    await pool.query("UPDATE livestreams SET is_active = false, ended_at = NOW() WHERE is_active = true");
    if (is_active) {
      const r = await pool.query(
        "INSERT INTO livestreams (title, is_active, broadcaster_user_id) VALUES ($1, true, $2) RETURNING id",
        [title || "LIVE SESSION", req.user.id]
      );
      res.json({ success: true, message: "Livestream launched!", stream_id: r.rows[0].id });
    } else {
      res.json({ success: true, message: "Livestream ended." });
    }
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get("/api/livestream/active", async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT ls.*, u.username as broadcaster_username FROM livestreams ls
       LEFT JOIN users u ON ls.broadcaster_user_id = u.id
       WHERE ls.is_active = true ORDER BY ls.id DESC LIMIT 1`
    );
    if (r.rows.length > 0) {
      const stream = r.rows[0];
      // Get accurate like count
      const likeCount = await pool.query("SELECT COUNT(*)::int as cnt FROM live_likes WHERE stream_id = $1", [stream.id]);
      stream.like_count = likeCount.rows[0]?.cnt || 0;
      res.json({ active: true, stream });
    } else {
      res.json({ active: false, stream: null });
    }
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get("/api/livestream/chat", async (req, res) => {
  try {
    // Get chat for active stream
    const stream = await pool.query("SELECT id FROM livestreams WHERE is_active = true ORDER BY id DESC LIMIT 1");
    if (stream.rows.length === 0) return res.json([]);
    const r = await pool.query(
      "SELECT * FROM live_chat WHERE stream_id = $1 ORDER BY id DESC LIMIT 50",
      [stream.rows[0].id]
    );
    res.json(r.rows.reverse());
  } catch (_) { res.json([]); }
});

app.post("/api/livestream/chat", authenticateUser, async (req, res) => {
  const message = (req.body.message || "").trim();
  if (!message) return res.status(400).json({ error: "Empty message." });
  if (message.length > 500) return res.status(400).json({ error: "Message too long." });
  try {
    const stream = await pool.query("SELECT id FROM livestreams WHERE is_active = true ORDER BY id DESC LIMIT 1");
    const streamId = stream.rows[0]?.id;
    if (!streamId) return res.status(400).json({ error: "No active stream." });
    const r = await pool.query(
      "INSERT INTO live_chat (stream_id, user_id, username, message) VALUES ($1, $2, $3, $4) RETURNING *",
      [streamId, req.user.id, req.user.username, message]
    );
    io.emit("live-chat-message", r.rows[0]);
    res.status(201).json(r.rows[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post("/api/livestream/reaction", authenticateUser, async (req, res) => {
  const emoji = (req.body.emoji || "").trim();
  if (!emoji) return res.status(400).json({ error: "Emoji required." });
  try {
    const stream = await pool.query("SELECT id FROM livestreams WHERE is_active = true ORDER BY id DESC LIMIT 1");
    const streamId = stream.rows[0]?.id;
    if (!streamId) return res.status(400).json({ error: "No active stream." });
    await pool.query("INSERT INTO live_reactions (stream_id, user_id, emoji) VALUES ($1, $2, $3)", [streamId, req.user.id, emoji]);
    io.emit("live-reaction", { emoji, username: req.user.username });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Live like (one per user per stream)
app.post("/api/livestream/like", authenticateUser, async (req, res) => {
  try {
    const stream = await pool.query("SELECT id FROM livestreams WHERE is_active = true ORDER BY id DESC LIMIT 1");
    const streamId = stream.rows[0]?.id;
    if (!streamId) return res.status(400).json({ error: "No active stream." });
    await pool.query(
      "INSERT INTO live_likes (stream_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [streamId, req.user.id]
    );
    const count = await pool.query("SELECT COUNT(*)::int as cnt FROM live_likes WHERE stream_id = $1", [streamId]);
    const likeCount = count.rows[0]?.cnt || 0;
    await pool.query("UPDATE livestreams SET like_count = $1 WHERE id = $2", [likeCount, streamId]);
    io.emit("live-like-count", likeCount);
    res.json({ success: true, like_count: likeCount });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// RTC config endpoint
app.get("/api/rtc-config", (req, res) => {
  const iceServers = STUN_URLS.map(url => ({ urls: url }));
  if (TURN_URL) {
    iceServers.push({ urls: TURN_URL, username: TURN_USERNAME, credential: TURN_CREDENTIAL });
  }
  res.json({ iceServers });
});

// ============================================================
// HEARTHIS & SPOTIFY SYNC
// ============================================================
app.get("/api/hearthis/sync/:username", async (req, res) => {
  try {
    const username = req.params.username || "george-grey";
    const response = await fetch(`https://api-v2.hearthis.at/${encodeURIComponent(username)}/?type=tracks&count=30`);
    if (!response.ok) return res.json({ success: true, mixes: [] });
    const textData = await response.text();
    if (!textData) return res.json({ success: true, mixes: [] });
    let tracks = [];
    try { tracks = JSON.parse(textData); } catch (_) { return res.json({ success: true, mixes: [] }); }

    const syncedMixes = [];
    const seenIds = new Set();
    for (const track of tracks) {
      const title = track.title || "Unknown";
      const audio_url = track.stream_url || "";
      const artwork_url = track.artwork_url || track.thumb || "";
      if (!audio_url) continue;
      let dbCheck = await pool.query("SELECT * FROM mixes WHERE title = $1 OR audio_url = $2", [title, audio_url]);
      let currentMix;
      if (dbCheck.rows.length === 0) {
        const ins = await pool.query(
          "INSERT INTO mixes (title, audio_url, artwork_url, likes_count, downloads_count) VALUES ($1, $2, $3, 0, 0) RETURNING *",
          [title, audio_url, artwork_url]
        );
        currentMix = ins.rows[0];
      } else { currentMix = dbCheck.rows[0]; }
      if (!seenIds.has(currentMix.id)) { seenIds.add(currentMix.id); syncedMixes.push(currentMix); }
    }
    res.json({ success: true, mixes: syncedMixes });
  } catch (err) { res.status(500).json({ error: "Hearthis sync error." }); }
});

require("./spotify-routes")(app, { pool, authenticateAdmin, getSetting });

// ============================================================
// SEARCH
// ============================================================
app.get("/api/search", async (req, res) => {
  const q = (req.query.q || "").trim();
  if (!q) return res.json([]);
  try {
    const r = await pool.query(
      "SELECT id, title, artwork_url, plays_count, likes_count FROM mixes WHERE is_active = true AND (LOWER(title) LIKE $1 OR LOWER(tags) LIKE $1) ORDER BY plays_count DESC LIMIT 20",
      [`%${q.toLowerCase()}%`]
    );
    res.json(r.rows);
  } catch (err) { res.json([]); }
});

// ============================================================
// WEBRTC SIGNALLING (Socket.IO) — proper watcher tracking
// ============================================================
let broadcaster = null;
let broadcasterUserId = null;
const watchers = new Set();

io.on("connection", (socket) => {
  socket.on("broadcaster", async (data) => {
    // Verify JWT for broadcaster — only DJ/admin can broadcast
    const token = data?.token;
    if (!token) return;
    try {
      const decoded = await verifySession(token);
      if (decoded.role !== "dj" && decoded.role !== "admin") return;
      broadcaster = socket.id;
      broadcasterUserId = decoded.id;
      watchers.clear();
      io.emit("viewer-count", 0);
      socket.broadcast.emit("broadcaster");
    } catch (_) {
      // Invalid token — ignore
    }
  });

  socket.on("watcher", () => {
    if (broadcaster) {
      watchers.add(socket.id);
      io.emit("viewer-count", watchers.size);
      socket.to(broadcaster).emit("watcher", socket.id);
    }
  });

  socket.on("offer", (id, message) => socket.to(id).emit("offer", socket.id, message));
  socket.on("answer", (id, message) => socket.to(id).emit("answer", socket.id, message));
  socket.on("candidate", (id, message) => socket.to(id).emit("candidate", socket.id, message));

  socket.on("disconnect", () => {
    socket.broadcast.emit("disconnectPeer", socket.id);
    if (socket.id === broadcaster) {
      broadcaster = null;
      broadcasterUserId = null;
      watchers.clear();
      io.emit("viewer-count", 0);
      io.emit("broadcast-ended");
      pool.query("UPDATE livestreams SET is_active = false, ended_at = NOW() WHERE is_active = true").catch(() => {});
    } else if (watchers.has(socket.id)) {
      watchers.delete(socket.id);
      io.emit("viewer-count", watchers.size);
    }
  });
});

// ============================================================
// SPA FALLBACK — serve index.html for unknown routes
// ============================================================
app.get("*", (req, res) => {
  if (req.path.startsWith("/api/")) return res.status(404).json({ error: "Not found." });
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

// Global error handler
app.use((err, req, res, _next) => {
  console.error("Unhandled error:", err.message);
  res.status(500).json({ error: "Internal server error." });
});

// ============================================================
// START
// ============================================================
server.listen(PORT, () => {
  console.log(`🔥 DJ Grey v2 running on port ${PORT}`);
  console.log(`   Public URL: ${PUBLIC_URL}`);
  console.log(`   Flutterwave: ${FLW_TEST_MODE ? "TEST MODE" : "LIVE"}`);
});
