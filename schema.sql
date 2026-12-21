-- Cloudflare D1 schema (applied via the D1 HTTP API)

CREATE TABLE IF NOT EXISTS links (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    businessName TEXT NOT NULL,
    gmbReviewLink TEXT NOT NULL,
    logoUrl TEXT,
    backgroundImageUrl TEXT,
    createdAt TEXT
);

CREATE TABLE IF NOT EXISTS feedback (
    id TEXT PRIMARY KEY,
    linkId TEXT NOT NULL,
    name TEXT,
    email TEXT,
    comment TEXT,
    rating INTEGER,
    createdAt TEXT
);

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    created_at INTEGER
);

-- Google Business Profile integration

CREATE TABLE IF NOT EXISTS google_tokens (
    id TEXT PRIMARY KEY,          -- 'primary' (single connected account)
    email TEXT,
    refresh_token TEXT NOT NULL,
    access_token TEXT,
    expires_at INTEGER,           -- epoch ms
    created_at TEXT
);

CREATE TABLE IF NOT EXISTS auto_reply_settings (
    location_name TEXT PRIMARY KEY,  -- accounts/{aid}/locations/{lid}
    location_title TEXT,
    enabled INTEGER DEFAULT 0,
    templates TEXT,                  -- JSON: { "1".."5": "reply template" }
    updated_at TEXT
);

CREATE TABLE IF NOT EXISTS replied_reviews (
    review_name TEXT PRIMARY KEY,    -- accounts/{aid}/locations/{lid}/reviews/{rid}
    location_name TEXT,
    star_rating TEXT,
    reply_comment TEXT,
    replied_at TEXT
);

-- App settings editable from /settings (AI API key, base URL, model, relay key).
-- A saved value overrides the environment variable of the same name.
CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT
);

-- Generated post images per day (UTC, as Cloudflare counts its allowance), for the daily cap.
CREATE TABLE IF NOT EXISTS image_usage (
    day TEXT PRIMARY KEY,
    count INTEGER NOT NULL DEFAULT 0
);

-- Users and what each client can see (2026-12-15). role 'admin' sees everything; 'client' sees only
-- the review pages (user_links) and Google locations (user_locations) assigned on /users.
-- ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'admin';
-- ALTER TABLE users ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
CREATE TABLE IF NOT EXISTS user_links (user_id TEXT NOT NULL, link_id TEXT NOT NULL, PRIMARY KEY (user_id, link_id));
CREATE TABLE IF NOT EXISTS user_locations (user_id TEXT NOT NULL, location_name TEXT NOT NULL, PRIMARY KEY (user_id, location_name));

-- Rank heatmap: one row per grid scan of where a business ranks on Google for a keyword.
CREATE TABLE IF NOT EXISTS rank_scans (
    id TEXT PRIMARY KEY,
    location_name TEXT NOT NULL,
    place_id TEXT NOT NULL,
    keyword TEXT NOT NULL,
    center_lat REAL NOT NULL,
    center_lng REAL NOT NULL,
    radius_m INTEGER NOT NULL,
    grid INTEGER NOT NULL,
    points TEXT NOT NULL, -- JSON [{lat,lng,rank}] ; rank 0 = not in the first 20
    avg_rank REAL,
    top3 INTEGER,
    found INTEGER,
    total INTEGER,
    created_by TEXT,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rank_scans_loc ON rank_scans (location_name, created_at);

-- Rank heatmap, part 2: who else ranks at each point, and scans that repeat every week.
-- rank_scans.results: JSON {ids: [place ids], at: [[index into ids, ...] per point, in rank order]}
ALTER TABLE rank_scans ADD COLUMN results TEXT;
ALTER TABLE rank_scans ADD COLUMN schedule_id TEXT; -- the weekly scan that produced it; NULL = run by hand
CREATE TABLE IF NOT EXISTS place_names (place_id TEXT PRIMARY KEY, name TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS rank_schedules (
    id TEXT PRIMARY KEY,
    location_name TEXT NOT NULL,
    keyword TEXT NOT NULL,
    center_lat REAL NOT NULL,
    center_lng REAL NOT NULL,
    radius_m INTEGER NOT NULL,
    grid INTEGER NOT NULL,
    created_by TEXT,
    created_at TEXT NOT NULL,
    last_run_at TEXT,
    last_error TEXT
);
CREATE INDEX IF NOT EXISTS idx_rank_schedules_loc ON rank_schedules (location_name);

-- Paid Google lookups (business names) counted per month, so the app stops before Google's free allowance.
CREATE TABLE IF NOT EXISTS places_usage (month TEXT PRIMARY KEY, name_lookups INTEGER NOT NULL DEFAULT 0);
