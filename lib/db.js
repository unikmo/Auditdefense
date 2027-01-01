'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

let db = null;

function dataDir() {
  return process.env.HEAUDE_DATA_DIR || '/home/unikmoadmin/heaude-data';
}

function dbPath() {
  return path.join(dataDir(), 'heaude.sqlite');
}

function addColumn(database, table, column, spec) {
  const cols = database.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((col) => col.name === column)) {
    database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${spec}`);
  }
}

function migrate(database) {
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('provider','attorney','admin')),
      created_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      verify_token_hash TEXT,
      verify_code_hash TEXT,
      verify_expires_at TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS triage_cases (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      workspace_id TEXT,
      exposure REAL,
      audit_known_at TEXT,
      known_audit INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      payload TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS memberships (
      user_id TEXT PRIMARY KEY,
      plan TEXT,
      status TEXT NOT NULL,
      started_at TEXT,
      stripe_customer_id TEXT,
      stripe_subscription_id TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stripe_webhook_events (
      id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      payload_summary TEXT,
      processed_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS records (
      collection TEXT NOT NULL,
      id TEXT NOT NULL,
      owner_id TEXT,
      data TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (collection, id)
    );
  `);
  addColumn(database, 'users', 'status', "TEXT NOT NULL DEFAULT 'active'");
  addColumn(database, 'users', 'verify_token_hash', 'TEXT');
  addColumn(database, 'users', 'verify_code_hash', 'TEXT');
  addColumn(database, 'users', 'verify_expires_at', 'TEXT');
}

function getDb() {
  if (db) return db;
  fs.mkdirSync(dataDir(), { recursive: true });
  db = new DatabaseSync(dbPath());
  migrate(db);
  return db;
}

function closeDb() {
  if (!db) return;
  db.close();
  db = null;
}

function nowIso() {
  return new Date().toISOString();
}

module.exports = { dataDir, dbPath, getDb, closeDb, nowIso };
