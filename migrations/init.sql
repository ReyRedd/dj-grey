-- =============================================
-- DJ Grey v2 — Idempotent Schema Initialisation
-- =============================================
-- Safe to run multiple times (IF NOT EXISTS / ADD COLUMN IF NOT EXISTS).

-- Users
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(100) UNIQUE NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role VARCHAR(20) DEFAULT 'user' CHECK (role IN ('user','dj','admin')),
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending','verified','approved','rejected')),
    email_verified BOOLEAN DEFAULT false,
    dj_request BOOLEAN DEFAULT false,
    sub_status VARCHAR(20) DEFAULT 'none',
    sub_end_date TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS dj_request BOOLEAN DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS sub_status VARCHAR(20) DEFAULT 'none';
ALTER TABLE users ADD COLUMN IF NOT EXISTS sub_end_date TIMESTAMP;

-- Password recovery and session revocation: existing accounts remain usable.
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_reset_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_reset_expires TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS users_password_reset_hash_idx ON users(password_reset_hash) WHERE password_reset_hash IS NOT NULL;

-- Mixes
CREATE TABLE IF NOT EXISTS mixes (
    id SERIAL PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    description TEXT DEFAULT '',
    audio_url TEXT NOT NULL,
    artwork_url TEXT DEFAULT '',
    duration_seconds INT DEFAULT 0,
    tags TEXT DEFAULT '',
    plays_count INT DEFAULT 0,
    likes_count INT DEFAULT 0,
    downloads_count INT DEFAULT 0,
    user_id INT REFERENCES users(id) ON DELETE SET NULL,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE mixes ADD COLUMN IF NOT EXISTS user_id INT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE mixes ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
ALTER TABLE mixes ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';
ALTER TABLE mixes ADD COLUMN IF NOT EXISTS duration_seconds INT DEFAULT 0;
ALTER TABLE mixes ADD COLUMN IF NOT EXISTS tags TEXT DEFAULT '';

-- Mix Likes
CREATE TABLE IF NOT EXISTS mix_likes (
    id SERIAL PRIMARY KEY,
    mix_id INT REFERENCES mixes(id) ON DELETE CASCADE,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(mix_id, user_id)
);

-- User Downloads
CREATE TABLE IF NOT EXISTS user_downloads (
    id SERIAL PRIMARY KEY,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    mix_id INT REFERENCES mixes(id) ON DELETE CASCADE,
    downloaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, mix_id)
);

-- Play History (per-user)
CREATE TABLE IF NOT EXISTS play_history (
    id SERIAL PRIMARY KEY,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    mix_id INT REFERENCES mixes(id) ON DELETE CASCADE,
    played_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Mix Submissions (DJ upload queue)
CREATE TABLE IF NOT EXISTS mix_submissions (
    id SERIAL PRIMARY KEY,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    dj_name VARCHAR(100) NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT DEFAULT '',
    tags TEXT DEFAULT '',
    audio_url TEXT NOT NULL,
    artwork_url TEXT DEFAULT '',
    spotify_url TEXT DEFAULT '',
    fee_paid NUMERIC(10,2) DEFAULT 0,
    status VARCHAR(30) DEFAULT 'awaiting_payment',
    tx_ref VARCHAR(255),
    flw_transaction_id VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE mix_submissions ADD COLUMN IF NOT EXISTS tx_ref VARCHAR(255);
ALTER TABLE mix_submissions ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';
ALTER TABLE mix_submissions ADD COLUMN IF NOT EXISTS tags TEXT DEFAULT '';
ALTER TABLE mix_submissions ADD COLUMN IF NOT EXISTS flw_transaction_id VARCHAR(255);
-- Migrate old stripe_session_id column to tx_ref
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='mix_submissions' AND column_name='stripe_session_id') THEN
    UPDATE mix_submissions SET tx_ref = stripe_session_id WHERE tx_ref IS NULL AND stripe_session_id IS NOT NULL;
  END IF;
END $$;

-- Comments
CREATE TABLE IF NOT EXISTS comments (
    id SERIAL PRIMARY KEY,
    mix_id INT REFERENCES mixes(id) ON DELETE CASCADE,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    parent_id INT REFERENCES comments(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Comment Likes
CREATE TABLE IF NOT EXISTS comment_likes (
    id SERIAL PRIMARY KEY,
    comment_id INT REFERENCES comments(id) ON DELETE CASCADE,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(comment_id, user_id)
);

-- Reactions (emoji reactions on mixes and comments)
CREATE TABLE IF NOT EXISTS reactions (
    id SERIAL PRIMARY KEY,
    target_type VARCHAR(10) NOT NULL CHECK (target_type IN ('mix','comment')),
    target_id INT NOT NULL,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    emoji VARCHAR(10) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(target_type, target_id, user_id, emoji)
);

-- Livestreams
CREATE TABLE IF NOT EXISTS livestreams (
    id SERIAL PRIMARY KEY,
    title VARCHAR(255) DEFAULT 'DJ GREY LIVE SESSION',
    is_active BOOLEAN DEFAULT false,
    viewer_count INT DEFAULT 0,
    like_count INT DEFAULT 0,
    broadcaster_user_id INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    ended_at TIMESTAMP
);

ALTER TABLE livestreams ADD COLUMN IF NOT EXISTS viewer_count INT DEFAULT 0;
ALTER TABLE livestreams ADD COLUMN IF NOT EXISTS like_count INT DEFAULT 0;
ALTER TABLE livestreams ADD COLUMN IF NOT EXISTS broadcaster_user_id INT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE livestreams ADD COLUMN IF NOT EXISTS ended_at TIMESTAMP;

-- Live Chat
CREATE TABLE IF NOT EXISTS live_chat (
    id SERIAL PRIMARY KEY,
    stream_id INT REFERENCES livestreams(id) ON DELETE CASCADE,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    username VARCHAR(100) NOT NULL,
    message TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE live_chat ADD COLUMN IF NOT EXISTS stream_id INT REFERENCES livestreams(id) ON DELETE CASCADE;

-- Live Reactions (floating emojis)
CREATE TABLE IF NOT EXISTS live_reactions (
    id SERIAL PRIMARY KEY,
    stream_id INT REFERENCES livestreams(id) ON DELETE CASCADE,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    emoji VARCHAR(10) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Live Likes (one per user per stream)
CREATE TABLE IF NOT EXISTS live_likes (
    id SERIAL PRIMARY KEY,
    stream_id INT REFERENCES livestreams(id) ON DELETE CASCADE,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(stream_id, user_id)
);

-- Daily Analytics
CREATE TABLE IF NOT EXISTS daily_analytics (
    id SERIAL PRIMARY KEY,
    date DATE NOT NULL UNIQUE,
    plays INT DEFAULT 0,
    likes INT DEFAULT 0,
    downloads INT DEFAULT 0,
    comments INT DEFAULT 0,
    new_users INT DEFAULT 0,
    uploads INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE daily_analytics ADD COLUMN IF NOT EXISTS uploads INT DEFAULT 0;

-- Platform Settings (admin-configurable)
CREATE TABLE IF NOT EXISTS platform_settings (
    key VARCHAR(100) PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Default settings — USD only, remove legacy KES rows
INSERT INTO platform_settings (key, value) VALUES ('posting_fee_usd', '0.50') ON CONFLICT (key) DO NOTHING;
DELETE FROM platform_settings WHERE key IN ('posting_fee_currency', 'posting_fee_amount');

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_mixes_active ON mixes(is_active);
CREATE INDEX IF NOT EXISTS idx_mixes_user ON mixes(user_id);
CREATE INDEX IF NOT EXISTS idx_comments_mix ON comments(mix_id);
CREATE INDEX IF NOT EXISTS idx_comments_parent ON comments(parent_id);
CREATE INDEX IF NOT EXISTS idx_mix_likes_mix ON mix_likes(mix_id);
CREATE INDEX IF NOT EXISTS idx_mix_likes_user ON mix_likes(user_id);
CREATE INDEX IF NOT EXISTS idx_live_chat_stream ON live_chat(stream_id);
CREATE INDEX IF NOT EXISTS idx_daily_analytics_date ON daily_analytics(date);
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);
CREATE INDEX IF NOT EXISTS idx_submissions_status ON mix_submissions(status);
CREATE INDEX IF NOT EXISTS idx_reactions_target ON reactions(target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_reactions_user ON reactions(user_id);
CREATE INDEX IF NOT EXISTS idx_play_history_user ON play_history(user_id);
CREATE INDEX IF NOT EXISTS idx_play_history_mix ON play_history(mix_id);
CREATE INDEX IF NOT EXISTS idx_live_likes_stream ON live_likes(stream_id);
