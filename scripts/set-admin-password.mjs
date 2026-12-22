import { randomBytes, scryptSync } from "node:crypto";
import { readdirSync } from "node:fs";
import { createDialect } from "emdash/db/postgres";

const kyselyDir = readdirSync("node_modules/.pnpm").find((entry) => entry.startsWith("kysely@"));
if (!kyselyDir) {
  console.error("Could not locate kysely in node_modules/.pnpm");
  process.exit(1);
}
const { Kysely } = await import(`../node_modules/.pnpm/${kyselyDir}/node_modules/kysely/dist/index.js`);
const envFile = process.env.ENV_FILE;
if (envFile) {
  process.loadEnvFile(envFile);
} else if (!process.env.DATABASE_URL) {
  try {
    process.loadEnvFile();
  } catch {}
}

const [, , emailArg, passwordArg, nameArg] = process.argv;
if (!emailArg || !passwordArg) {
  console.error("Usage: ENV_FILE=.env.hope-foundation node scripts/set-admin-password.mjs <email> <password> [name]");
  process.exit(1);
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

const email = emailArg.trim().toLowerCase();
const name = nameArg?.trim() || "Admin";
const salt = randomBytes(16).toString("hex");
const hash = scryptSync(passwordArg, salt, 64).toString("hex");
const passwordHash = `scrypt:${salt}:${hash}`;
const now = new Date().toISOString();

const db = new Kysely({ dialect: createDialect({ connectionString: databaseUrl }) });

try {
  let user = await db.selectFrom("users").select(["id"]).where("email", "=", email).executeTakeFirst();
  if (!user) {
    const id = "USR_" + randomBytes(11).toString("hex").toUpperCase();
    await db.insertInto("users").values({
      id,
      email,
      name,
      role: 50,
      email_verified: 1,
      created_at: now,
      updated_at: now,
    }).execute();
    user = { id };
    console.log(`Created admin user: ${email}`);
  } else {
    await db.updateTable("users").set({ name, role: 50, disabled: 0, updated_at: now }).where("id", "=", user.id).execute();
    console.log(`Updated admin user: ${email}`);
  }

  const existingPw = await db
    .selectFrom("admin_passwords")
    .select(["user_id"])
    .where("user_id", "=", user.id)
    .executeTakeFirst();

  if (existingPw) {
    await db
      .updateTable("admin_passwords")
      .set({ password_hash: passwordHash, approved: true, updated_at: now })
      .where("user_id", "=", user.id)
      .execute();
  } else {
    await db
      .insertInto("admin_passwords")
      .values({ user_id: user.id, password_hash: passwordHash, approved: true, updated_at: now })
      .execute();
  }

  const setupOpt = await db
    .selectFrom("options")
    .select(["name"])
    .where("name", "=", "emdash:setup_complete")
    .executeTakeFirst();
  if (setupOpt) {
    await db.updateTable("options").set({ value: "true" }).where("name", "=", "emdash:setup_complete").execute();
  } else {
    await db.insertInto("options").values({ name: "emdash:setup_complete", value: "true" }).execute();
  }

  console.log("Password set and setup marked complete.");
} finally {
  await db.destroy();
}
