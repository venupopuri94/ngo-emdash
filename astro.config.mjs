import { existsSync } from "node:fs";
import node from "@astrojs/node";
import react from "@astrojs/react";
import { defineConfig } from "astro/config";
import emdash, { local } from "emdash/astro";
import { postgres } from "emdash/db";

const envFile = process.env.ENV_FILE;
if (envFile) {
  if (!existsSync(envFile)) {
    throw new Error(
      `Missing env file "${envFile}". Create it first with:\n  node scripts/create-ngo.mjs <slug> "<NGO Name>" "" "" "<brandColor>" <port>\nSee README.md for full instructions.`
    );
  }
  process.loadEnvFile(envFile);
} else if (!process.env.DATABASE_URL) {
  try {
    process.loadEnvFile();
  } catch {
    // .env file is optional when env vars are injected externally
  }
}

const sessionSlug = (process.env.NGO_NAME ?? "default")
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, "_")
  .replace(/^_|_$/g, "");

export default defineConfig({
  output: "server",
  adapter: node({ mode: "standalone" }),
  cacheDir: `./.astro-${sessionSlug}`,
  vite: {
    cacheDir: `node_modules/.vite-${sessionSlug}`,
  },
  session: {
    cookie: {
      name: `ngo_session_${sessionSlug}`,
    },
  },
  integrations: [
    react(),
    emdash({
      middleware: { outer: "./src/outer-middleware.ts" },
      database: postgres({ connectionString: process.env.DATABASE_URL }),
      storage: local({
        directory: process.env.UPLOADS_DIR ?? "./uploads",
        baseUrl: "/_emdash/api/media/file",
      }),
    }),
  ],
});
