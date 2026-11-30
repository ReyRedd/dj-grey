"use strict";
require("dotenv").config();
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSL === "true" ? { rejectUnauthorized: false } : false,
});

async function seed() {
  console.log("Seeding demo data...");

  // Demo admin
  const adminHash = await bcrypt.hash("Admin@2026!", 10);
  await pool.query(
    `INSERT INTO users (username, email, password_hash, role, status, email_verified)
     VALUES ($1, $2, $3, 'admin', 'approved', true)
     ON CONFLICT (username) DO UPDATE SET password_hash = $3, role = 'admin', status = 'approved', email_verified = true`,
    ["dj_grey", "admin@djgrey.wezer.me", adminHash]
  );
  console.log("  \u2714 Admin: dj_grey / Admin@2026!");

  // Demo DJ (approved, with active sub)
  const djHash = await bcrypt.hash("DjDemo@2026!", 10);
  await pool.query(
    `INSERT INTO users (username, email, password_hash, role, status, email_verified, sub_status, sub_end_date)
     VALUES ($1, $2, $3, 'dj', 'approved', true, 'active', NOW() + INTERVAL '30 days')
     ON CONFLICT (username) DO UPDATE SET password_hash = $3, role = 'dj', status = 'approved', email_verified = true`,
    ["dj_demo", "dj@djgrey.wezer.me", djHash]
  );
  console.log("  \u2714 DJ:    dj_demo / DjDemo@2026!");

  // Demo fan (approved)
  const fanHash = await bcrypt.hash("FanDemo@2026!", 10);
  await pool.query(
    `INSERT INTO users (username, email, password_hash, role, status, email_verified)
     VALUES ($1, $2, $3, 'user', 'approved', true)
     ON CONFLICT (username) DO UPDATE SET password_hash = $3`,
    ["fan_one", "fan@djgrey.wezer.me", fanHash]
  );
  console.log("  \u2714 Fan:   fan_one / FanDemo@2026!");

  // Demo pending user with DJ request
  const pendingHash = await bcrypt.hash("Pending@2026!", 10);
  await pool.query(
    `INSERT INTO users (username, email, password_hash, role, status, email_verified, dj_request)
     VALUES ($1, $2, $3, 'user', 'verified', true, true)
     ON CONFLICT (username) DO UPDATE SET status = 'verified', dj_request = true`,
    ["pending_fan", "pending@djgrey.wezer.me", pendingHash]
  );
  console.log("  \u2714 Pending: pending_fan (verified, DJ request pending)");

  // Get user IDs
  const adminUser = (await pool.query("SELECT id FROM users WHERE username = 'dj_grey'")).rows[0];
  const djUser = (await pool.query("SELECT id FROM users WHERE username = 'dj_demo'")).rows[0];

  // Sample mixes (assigned to DJ user)
  const sampleMixes = [
    { title: "BASHMENT TOURS #ALUTA SESSION | Afrobeats, Dancehall, Kenyan & Hip-Hop", artwork: "https://i1.sndcdn.com/artworks-cLlePaGawj6Mr4Nd-Y2PAgg-t500x500.jpg", tags: "afrobeats,dancehall,kenyan" },
    { title: "BASHMENT TOURS #ALUTA PARTY JAMDOWN", artwork: "https://i.ytimg.com/vi/j7JgqlL-Kv4/maxresdefault.jpg", tags: "bashment,party,jamdown" },
    { title: "BASHMENT TOURS #THROWBACK PARTY", artwork: "https://image.isu.pub/190813094003-dcc830490f7e444ede73f9d4fd3b8533/jpg/page_1_social_preview.jpg", tags: "throwback,party" },
    { title: "BASHMENT TOURS #DANCEHALL CHILL SESSION", artwork: "https://i1.sndcdn.com/artworks-cLlePaGawj6Mr4Nd-Y2PAgg-t500x500.jpg", tags: "dancehall,chill" },
    { title: "BASHMENT TOURS #DANCEHALL CHECK INN", artwork: "https://i1.sndcdn.com/artworks-cLlePaGawj6Mr4Nd-Y2PAgg-t240x240.jpg", tags: "dancehall" },
    { title: "BASHMENT TOURS #dancehall aluta jugglin", artwork: "https://i1.sndcdn.com/artworks-cLlePaGawj6Mr4Nd-Y2PAgg-t500x500.jpg", tags: "dancehall,jugglin" },
    { title: "BASHMENT TOURS #saturday 13th dec party ft dj grey", artwork: "https://i.ytimg.com/vi/j7JgqlL-Kv4/maxresdefault.jpg", tags: "party,saturday" },
    { title: "BASHMENT TOURS #PARTY JAMMSESSION", artwork: "https://i1.sndcdn.com/artworks-cLlePaGawj6Mr4Nd-Y2PAgg-t500x500.jpg", tags: "party,jam" },
    { title: "BASHMENT TOURS @throwback riddim party", artwork: "https://image.isu.pub/190813094003-dcc830490f7e444ede73f9d4fd3b8533/jpg/page_1_social_preview.jpg", tags: "throwback,riddim" },
    { title: "BASHMENT TOURS #dancehall pregame party mix ft dj grey", artwork: "https://i1.sndcdn.com/artworks-cLlePaGawj6Mr4Nd-Y2PAgg-t240x240.jpg", tags: "dancehall,pregame" },
    { title: "BASHMENT TOURS #AFRO FUSION VIBES", artwork: "https://i.ytimg.com/vi/j7JgqlL-Kv4/maxresdefault.jpg", tags: "afro,fusion" },
    { title: "BASHMENT TOURS #REGGAE ROOTS SESSION", artwork: "https://i1.sndcdn.com/artworks-cLlePaGawj6Mr4Nd-Y2PAgg-t500x500.jpg", tags: "reggae,roots" },
  ];

  const userId = djUser ? djUser.id : (adminUser ? adminUser.id : null);
  for (const mix of sampleMixes) {
    await pool.query(
      `INSERT INTO mixes (title, audio_url, artwork_url, tags, plays_count, likes_count, downloads_count, is_active, user_id, duration_seconds)
       VALUES ($1, $2, $3, $4, $5, $6, $7, true, $8, $9)
       ON CONFLICT DO NOTHING`,
      [mix.title, "https://hearthis.at/george-grey/", mix.artwork, mix.tags || "",
       Math.floor(Math.random() * 100) + 5, Math.floor(Math.random() * 30), Math.floor(Math.random() * 10), userId, 2700 + Math.floor(Math.random() * 2700)]
    );
  }
  console.log("  \u2714 Sample mixes seeded (" + sampleMixes.length + ").");

  // Seed daily analytics (30 days)
  for (let i = 29; i >= 0; i--) {
    await pool.query(
      `INSERT INTO daily_analytics (date, plays, likes, downloads, comments, new_users, uploads)
       VALUES (CURRENT_DATE - ($1 || ' days')::interval, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (date) DO NOTHING`,
      [i, Math.floor(Math.random() * 50 + 5), Math.floor(Math.random() * 20),
       Math.floor(Math.random() * 10), Math.floor(Math.random() * 8),
       Math.floor(Math.random() * 3), Math.floor(Math.random() * 2)]
    );
  }
  console.log("  \u2714 Daily analytics seeded (30 days).");

  // Sample comments with emoji
  const firstMix = (await pool.query("SELECT id FROM mixes LIMIT 1")).rows[0];
  if (adminUser && firstMix) {
    await pool.query(
      `INSERT INTO comments (mix_id, user_id, content) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [firstMix.id, adminUser.id, "Ni mbayaa \ud83d\udd25\ud83d\udd25\ud83d\udd25"]
    );
    await pool.query(
      `INSERT INTO comments (mix_id, user_id, content) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [firstMix.id, adminUser.id, "This mix is absolutely fire! \u2764\ufe0f\ud83c\udfa7"]
    );
    console.log("  \u2714 Sample comments with emoji seeded.");
  }

  // Sample reactions on first mix
  if (firstMix && adminUser) {
    await pool.query(
      `INSERT INTO reactions (target_type, target_id, user_id, emoji) VALUES ('mix', $1, $2, '\ud83d\udd25') ON CONFLICT DO NOTHING`,
      [firstMix.id, adminUser.id]
    );
    await pool.query(
      `INSERT INTO reactions (target_type, target_id, user_id, emoji) VALUES ('mix', $1, $2, '\u2764\ufe0f') ON CONFLICT DO NOTHING`,
      [firstMix.id, adminUser.id]
    );
    if (djUser) {
      await pool.query(
        `INSERT INTO reactions (target_type, target_id, user_id, emoji) VALUES ('mix', $1, $2, '\ud83d\udc4d') ON CONFLICT DO NOTHING`,
        [firstMix.id, djUser.id]
      );
    }
    console.log("  \u2714 Sample reactions seeded.");
  }

  // Sample paid submission awaiting approval
  if (djUser) {
    const txRef = 'DJGREY_SUB_SEED_' + Date.now();
    await pool.query(
      `INSERT INTO mix_submissions (user_id, dj_name, title, description, audio_url, artwork_url, tx_ref, status, fee_paid, flw_transaction_id)
       VALUES ($1, 'dj_demo', 'BASHMENT TOURS #SEED TEST MIX', 'A test submission with paid status', 'https://hearthis.at/george-grey/', '', $2, 'paid', 0.50, 'MOCK_SEED')
       ON CONFLICT DO NOTHING`,
      [djUser.id, txRef]
    );
    console.log("  \u2714 Paid submission seeded (awaiting admin approval).");
  }

  console.log("\n\u2705 Seeding complete!");
  await pool.end();
}

seed().catch(err => { console.error(err); process.exit(1); });
