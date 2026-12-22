import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import pg from "pg";
import { createDialect } from "emdash/db/postgres";

const { Client } = pg;

const envFile = process.env.ENV_FILE;
if (envFile) {
  if (!existsSync(envFile)) {
    console.error(`Missing env file "${envFile}".`);
    process.exit(1);
  }
  process.loadEnvFile(envFile);
} else if (!process.env.DATABASE_URL) {
  try {
    process.loadEnvFile();
  } catch {
    // .env is optional when DATABASE_URL is set externally
  }
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

const parsedUrl = new URL(databaseUrl);
const dbName = parsedUrl.pathname.replace(/^\//, "");
if (!dbName || !/^[a-zA-Z0-9_-]+$/.test(dbName)) {
  console.error(`Invalid database name in DATABASE_URL: "${dbName}"`);
  process.exit(1);
}

const maintenanceUrl = new URL(databaseUrl);
maintenanceUrl.pathname = "/postgres";

const adminClient = new Client({ connectionString: maintenanceUrl.toString() });
let created = false;

try {
  await adminClient.connect();
  const check = await adminClient.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
  if (check.rowCount && check.rowCount > 0) {
    console.log(`Database "${dbName}" already exists.`);
    process.exit(0);
  }

  console.log(`Database "${dbName}" does not exist. Creating...`);
  await adminClient.query(`CREATE DATABASE "${dbName.replaceAll('"', '""')}"`);
  created = true;
} finally {
  await adminClient.end();
}

if (!created) process.exit(0);

const migrateEnv = { ...process.env };
console.log(`Running EmDash migrations on "${dbName}"...`);
const statusOut = execFileSync(
  "npx",
  ["emdash", "migrate", "--from-config", "--status", "--json"],
  { env: migrateEnv, encoding: "utf8" }
);
const jsonLine = statusOut.trim().split("\n").find((line) => line.startsWith("{"));
if (!jsonLine) {
  throw new Error("Could not parse migration status JSON.");
}
const { target } = JSON.parse(jsonLine);

execFileSync(
  "npx",
  [
    "emdash",
    "migrate",
    "--from-config",
    `--expected-target-fingerprint=${target.fingerprint}`,
  ],
  { env: migrateEnv, stdio: "inherit" }
);

console.log("Creating auth tables (admin_passwords, login_attempts)...");
const sql = readFileSync("scripts/admin-passwords.sql", "utf8");
const dbClient = new Client({ connectionString: databaseUrl });
try {
  await dbClient.connect();
  await dbClient.query(sql);

  const ngoName = process.env.NGO_NAME ?? dbName;
  const port = process.env.PORT ?? "4321";
  const siteUrl = process.env.SITE_URL ?? `http://localhost:${port}`;
  await dbClient.query(
    `INSERT INTO options (name, value) VALUES
       ('emdash:setup_complete', 'true'),
       ('emdash:site_title', $1),
       ('emdash:site_url', $2)
     ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value`,
    [JSON.stringify(ngoName), JSON.stringify(siteUrl)]
  );
} finally {
  await dbClient.end();
}

console.log("Seeding base schema (posts collection & taxonomies)...");
const kyselyDir = readdirSync("node_modules/.pnpm").find((entry) => entry.startsWith("kysely@"));
const applyFile = readdirSync("node_modules/emdash/dist").find(
  (entry) => entry.startsWith("apply-") && entry.endsWith(".mjs")
);
if (!kyselyDir || !applyFile) {
  throw new Error("Could not locate kysely or EmDash applySeed module.");
}
const { Kysely } = await import(
  `../node_modules/.pnpm/${kyselyDir}/node_modules/kysely/dist/index.js`
);
const { n: applySeed } = await import(`../node_modules/emdash/dist/${applyFile}`);
const seed = JSON.parse(readFileSync("seed/seed.json", "utf8"));
const db = new Kysely({ dialect: createDialect({ connectionString: databaseUrl }) });
try {
  await applySeed(db, seed, { includeContent: false, onConflict: "skip" });
} finally {
  await db.destroy();
}

console.log(`Database "${dbName}" is ready.`);
