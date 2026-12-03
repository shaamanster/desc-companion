BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS labels (
 id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE,
 created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
 id INTEGER PRIMARY KEY, task TEXT NOT NULL, label_id INTEGER REFERENCES labels(id),
 mode TEXT NOT NULL CHECK(mode IN ('timer','watch')),
 started_at INTEGER NOT NULL, ended_at INTEGER,
 status TEXT NOT NULL CHECK(status IN ('running','paused','completed','stopped')),
 imported INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS segments (
 id INTEGER PRIMARY KEY, session_id INTEGER NOT NULL REFERENCES sessions(id),
 started_at INTEGER NOT NULL, ended_at INTEGER, deadline INTEGER,
 CHECK(ended_at IS NULL OR ended_at >= started_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_segment ON segments(session_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS segments_session ON segments(session_id);
CREATE INDEX IF NOT EXISTS sessions_started ON sessions(started_at);
CREATE INDEX IF NOT EXISTS sessions_label ON sessions(label_id);
CREATE TABLE IF NOT EXISTS app_state (
 id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL,
 mode TEXT NOT NULL, duration INTEGER NOT NULL, trun INTEGER NOT NULL, tend INTEGER NOT NULL,
 trem INTEGER NOT NULL, finished INTEGER NOT NULL, wrun INTEGER NOT NULL, wstart INTEGER NOT NULL,
 welapsed INTEGER NOT NULL, task TEXT NOT NULL, label_id INTEGER REFERENCES labels(id),
 timer_session INTEGER REFERENCES sessions(id), watch_session INTEGER REFERENCES sessions(id)
);
PRAGMA user_version=1;
COMMIT;
