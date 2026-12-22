import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";

const [, , slugArg, nameArg, emailArg, passwordArg, colorArg = "#0f766e", portArg = "4323"] =
  process.argv;

if (!slugArg || !nameArg) {
  console.error(
    'Usage: node scripts/create-ngo.mjs <slug> "<NGO Name>" [adminEmail] [adminPassword] [brandColor] [port]'
  );
  process.exit(1);
}

const slug = slugArg.trim().toLowerCase();
if (!/^[a-z0-9-]+$/.test(slug)) {
  console.error("Slug must contain only lowercase letters, numbers, and hyphens.");
  process.exit(1);
}

const dbName = `ngo_${slug.replaceAll("-", "_")}`;
const envFile = `.env.${slug}`;
const pgHost = process.env.PGHOST ?? "localhost";
const pgPort = process.env.PGPORT ?? "5433";
const pgUser = process.env.PGUSER ?? process.env.USER ?? "postgres";
const databaseUrl = `postgres://${pgUser}@${pgHost}:${pgPort}/${dbName}`;
const siteUrl = `http://localhost:${portArg}`;

console.log(`1. Creating PostgreSQL database "${dbName}"...`);
try {
  execFileSync("createdb", ["-h", pgHost, "-p", pgPort, "-U", pgUser, dbName], { stdio: "inherit" });
} catch {
  console.log(`   (Database "${dbName}" may already exist, continuing...)`);
}

if (!existsSync(envFile)) {
  console.log(`2. Writing ${envFile}...`);
  writeFileSync(
    envFile,
    [
      `NGO_NAME=${nameArg}`,
      `NGO_TAGLINE=Stories, field updates, and impact reports from ${nameArg}`,
      `NGO_BRAND_COLOR=${colorArg}`,
      `DATABASE_URL=${databaseUrl}`,
      `UPLOADS_DIR=./uploads/${slug}`,
      "",
    ].join("\n")
  );
} else {
  console.log(`2. ${envFile} already exists, keeping it.`);
}

console.log(`3. Running EmDash migrations on ${dbName}...`);
const statusOut = execFileSync(
  "npx",
  ["emdash", "migrate", "--from-config", "--status", "--json"],
  { env: { ...process.env, ENV_FILE: envFile }, encoding: "utf8" }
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
  { env: { ...process.env, ENV_FILE: envFile }, stdio: "inherit" }
);

console.log("4. Ensuring admin_passwords and login_attempts tables exist...");
execFileSync(
  "psql",
  ["-h", pgHost, "-p", pgPort, "-U", pgUser, "-d", dbName, "-f", "scripts/admin-passwords.sql"],
  { stdio: "inherit" }
);

console.log("5. Seeding base schema (posts collection & taxonomies)...");
execFileSync(
  "node",
  [
    "--input-type=module",
    "-e",
    `
import fs from "node:fs";
import { readdirSync } from "node:fs";
import { createDialect } from "emdash/db/postgres";
const kyselyDir = readdirSync("node_modules/.pnpm").find((entry) => entry.startsWith("kysely@"));
const applyFile = readdirSync("node_modules/emdash/dist").find((entry) => entry.startsWith("apply-") && entry.endsWith(".mjs"));
const { Kysely } = await import("./node_modules/.pnpm/" + kyselyDir + "/node_modules/kysely/dist/index.js");
const { n: applySeed } = await import("./node_modules/emdash/dist/" + applyFile);
const seed = JSON.parse(fs.readFileSync("seed/seed.json", "utf8"));
const db = new Kysely({ dialect: createDialect({ connectionString: process.env.DATABASE_URL }) });
await applySeed(db, seed, { includeContent: false, onConflict: "skip" });
await db.destroy();
`,
  ],
  { env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: "inherit" }
);

console.log("6. Configuring site options (marking setup complete)...");
const titleJson = JSON.stringify(nameArg).replaceAll("'", "''");
const urlJson = JSON.stringify(siteUrl).replaceAll("'", "''");
execFileSync(
  "psql",
  [
    "-h",
    pgHost,
    "-p",
    pgPort,
    "-U",
    pgUser,
    "-d",
    dbName,
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    `INSERT INTO options (name, value) VALUES ('emdash:setup_complete', 'true'), ('emdash:site_title', '${titleJson}'), ('emdash:site_url', '${urlJson}') ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value;`,
  ],
  { stdio: "inherit" }
);

if (emailArg && passwordArg) {
  console.log(`6. Creating approved admin user ${emailArg}...`);
  execFileSync(
    "node",
    ["scripts/set-admin-password.mjs", emailArg, passwordArg, `${nameArg} Admin`],
    { env: { ...process.env, ENV_FILE: envFile }, stdio: "inherit" }
  );
}

console.log(`\nDone! Start this NGO instance with:\n  ENV_FILE=${envFile} npx astro dev --port ${portArg}`);
console.log(`Then register at ${siteUrl}/admin/register (approve in pgAdmin) and sign in at ${siteUrl}/admin/login.`);
