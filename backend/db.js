const path = require('path');
const fs = require('fs');
const knex = require('knex');
const knexConfig = require('./knexfile');

let knexInstance = null;

function getDb() {
  if (!knexInstance) {
    knexInstance = knex(knexConfig);
  }
  return knexInstance;
}

async function fallbackToSqlite() {
  if (knexInstance) {
    try {
      await knexInstance.destroy();
    } catch (_) {}
  }

  const sqlitePath = process.env.SQLITE_PATH || (
    process.env.NODE_ENV === 'production'
      ? '/tmp/data.sqlite'
      : path.join(__dirname, 'data', 'child_safety.sqlite')
  );
  const sqliteDir = path.dirname(sqlitePath);
  if (!fs.existsSync(sqliteDir)) {
    fs.mkdirSync(sqliteDir, { recursive: true });
  }

  process.env.DB_CLIENT = 'better-sqlite3';
  knexConfig.client = 'better-sqlite3';
  knexConfig.connection = { filename: sqlitePath };
  knexConfig.useNullAsDefault = true;
  knexConfig.pool = {
    afterCreate: (conn, cb) => {
      try {
        conn.pragma('journal_mode = WAL');
        conn.pragma('foreign_keys = ON');
      } catch (e) {}
      cb();
    }
  };

  knexInstance = knex(knexConfig);
  return knexInstance;
}

// Transparent lazy Proxy for knex instance
const dbProxy = new Proxy(function() {}, {
  apply(target, thisArg, argArray) {
    const instance = getDb();
    return instance(...argArray);
  },
  get(target, prop) {
    const instance = getDb();
    const val = instance[prop];
    return typeof val === 'function' ? val.bind(instance) : val;
  }
});

async function runMigrations() {
  const instance = getDb();
  try {
    await instance.migrate.latest();
  } catch (err) {
    const requirePg = process.env.REQUIRE_PG === 'true';
    if (!requirePg && knexConfig.client === 'pg') {
      console.warn('⚠️ PostgreSQL ulanishi muvaffaqiyatsiz, SQLite rejimiga avtomatik o‘tilmoqda:', err.message);
      const sqliteInstance = await fallbackToSqlite();
      await sqliteInstance.migrate.latest();
      return;
    }
    throw err;
  }
}

module.exports = {
  db: dbProxy,
  getDb,
  runMigrations,
  knexConfig
};
