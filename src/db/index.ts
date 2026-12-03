import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import type BetterSqlite3 from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";

export type AppDatabase = BetterSQLite3Database<typeof schema>;

export interface DatabaseHandle {
  db: AppDatabase;
  sqlite: BetterSqlite3.Database;
}

/**
 * Idempotently initializes SQLite pragmas, tables, and indexes matching `src/db/schema.ts`.
 */
export function ensureSchema(sqlite: BetterSqlite3.Database): void {
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS children (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      birthdate TEXT NOT NULL,
      notes TEXT,
      is_default INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      why_it_fits TEXT NOT NULL,
      time_bucket TEXT NOT NULL CHECK (time_bucket IN ('quick', 'one_hour', 'two_hours', 'half_full_day')),
      min_age_months INTEGER NOT NULL,
      max_age_months INTEGER NOT NULL,
      setting TEXT NOT NULL CHECK (setting IN ('indoor', 'outdoor', 'either')),
      energy_level TEXT NOT NULL CHECK (energy_level IN ('calm', 'moderate', 'active')),
      prep_minutes INTEGER NOT NULL DEFAULT 0,
      materials_json TEXT NOT NULL DEFAULT '[]',
      weather_fit_json TEXT NOT NULL DEFAULT '[]',
      tags_json TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS places_cache (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      area_key TEXT NOT NULL,
      category TEXT NOT NULL,
      google_place_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      address TEXT,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      rating REAL,
      user_rating_count INTEGER,
      opening_hours_json TEXT,
      is_open_now INTEGER,
      distance_meters INTEGER,
      raw_payload_json TEXT,
      fetched_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS places_cache_area_category_idx
      ON places_cache (area_key, category);

    CREATE TABLE IF NOT EXISTS recommendation_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      child_id INTEGER NOT NULL REFERENCES children(id) ON DELETE CASCADE,
      child_age_months INTEGER NOT NULL,
      time_of_day TEXT NOT NULL,
      lat REAL,
      lng REAL,
      weather_json TEXT,
      refinement_prompt TEXT,
      preference_summary_snapshot TEXT,
      provider TEXT NOT NULL DEFAULT 'fallback',
      results_json TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      child_id INTEGER NOT NULL REFERENCES children(id) ON DELETE CASCADE,
      session_id INTEGER REFERENCES recommendation_sessions(id) ON DELETE SET NULL,
      source_type TEXT NOT NULL CHECK (source_type IN ('generic', 'place', 'custom')),
      activity_id INTEGER REFERENCES activities(id) ON DELETE SET NULL,
      place_cache_id INTEGER REFERENCES places_cache(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      time_bucket TEXT NOT NULL CHECK (time_bucket IN ('quick', 'one_hour', 'two_hours', 'half_full_day')),
      rating INTEGER CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5)),
      note TEXT,
      completed_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS preference_summaries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      child_id INTEGER NOT NULL UNIQUE REFERENCES children(id) ON DELETE CASCADE,
      summary_text TEXT NOT NULL,
      top_tags_json TEXT NOT NULL DEFAULT '[]',
      avoid_tags_json TEXT NOT NULL DEFAULT '[]',
      rated_count INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
  `);
}

export function createDatabase(dbPath: string): DatabaseHandle {
  if (dbPath !== ":memory:") {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const sqlite = new Database(dbPath);
  ensureSchema(sqlite);
  const db = drizzle(sqlite, { schema });

  return { db, sqlite };
}

const globalForDb = globalThis as typeof globalThis & {
  __littleHoursDbHandle?: DatabaseHandle;
  __littleHoursDbPath?: string;
};

export function getDb(): AppDatabase {
  const dbPath =
    process.env.DATABASE_PATH ??
    path.join(process.cwd(), "data", "littlehours.db");

  if (
    !globalForDb.__littleHoursDbHandle ||
    globalForDb.__littleHoursDbPath !== dbPath
  ) {
    globalForDb.__littleHoursDbHandle = createDatabase(dbPath);
    globalForDb.__littleHoursDbPath = dbPath;
  }

  return globalForDb.__littleHoursDbHandle.db;
}

export * from "./schema";
