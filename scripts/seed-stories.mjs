import crypto from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import pg from "pg";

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
    // .env is optional when DATABASE_URL is injected externally
  }
}

const seedPath = process.argv[2];
if (!seedPath || !existsSync(seedPath)) {
  console.error("Usage: ENV_FILE=.env.<slug> node scripts/seed-stories.mjs <seed-file.json>");
  process.exit(1);
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

const uploadsDir = process.env.UPLOADS_DIR ?? "./uploads";

function makeId(prefix) {
  return `${prefix}_${crypto.randomBytes(10).toString("hex")}`;
}

function toPortableText(paragraphs) {
  return paragraphs.map((p) => ({
    _type: "block",
    _key: crypto.randomBytes(6).toString("hex"),
    style: p.type ?? "normal",
    children: [
      {
        _type: "span",
        _key: crypto.randomBytes(6).toString("hex"),
        text: p.text,
        marks: [],
      },
    ],
    markDefs: [],
  }));
}

async function ensureMedia(client, image, publishedAt) {
  if (!image?.file) return null;
  const fullPath = path.join(uploadsDir, image.file);
  if (!existsSync(fullPath)) {
    console.warn(`  Warning: image file not found: ${fullPath}`);
    return null;
  }

  const existing = await client.query(
    "SELECT id FROM media WHERE storage_key = $1 LIMIT 1",
    [image.file]
  );
  let mediaId;
  if (existing.rowCount && existing.rowCount > 0) {
    mediaId = existing.rows[0].id;
  } else {
    const stat = statSync(fullPath);
    const hash = crypto.createHash("sha256").update(readFileSync(fullPath)).digest("hex");
    mediaId = makeId("med");
    await client.query(
      `INSERT INTO media (
         id, filename, mime_type, size, width, height, alt, caption,
         storage_key, content_hash, created_at, status
       )
       VALUES ($1, $2, 'image/jpeg', $3, 1376, 768, $4, NULL, $2, $5, $6, 'ready')`,
      [mediaId, image.file, stat.size, image.alt ?? null, hash, publishedAt]
    );
  }

  return JSON.stringify({
    id: mediaId,
    alt: image.alt ?? "",
    width: 1376,
    height: 768,
    meta: { storageKey: image.file },
  });
}

const seed = JSON.parse(readFileSync(seedPath, "utf8"));
const client = new Client({ connectionString: databaseUrl });

try {
  await client.connect();
  const termIdByKey = new Map();

  let termsCreated = 0;
  for (const group of seed.taxonomies ?? []) {
    for (const term of group.terms ?? []) {
      const existing = await client.query(
        "SELECT id FROM taxonomies WHERE name = $1 AND slug = $2 AND locale = 'en' LIMIT 1",
        [group.name, term.slug]
      );
      if (existing.rowCount && existing.rowCount > 0) {
        termIdByKey.set(`${group.name}:${term.slug}`, existing.rows[0].id);
      } else {
        const id = makeId("tax");
        await client.query(
          `INSERT INTO taxonomies (id, name, slug, label, locale, translation_group, sort_order)
           VALUES ($1, $2, $3, $4, 'en', $1, $5)`,
          [id, group.name, term.slug, term.label, term.sortOrder ?? 0]
        );
        termIdByKey.set(`${group.name}:${term.slug}`, id);
        termsCreated += 1;
      }
    }
  }

  let postsCreated = 0;
  let postsSkipped = 0;
  let imagesAttached = 0;
  let linksCreated = 0;

  for (const story of seed.stories ?? []) {
    const publishedAt = story.publishedAt ?? new Date().toISOString();
    const featuredImageJson = await ensureMedia(client, story.image, publishedAt);

    const existingPost = await client.query(
      "SELECT id, featured_image FROM ec_posts WHERE slug = $1 LIMIT 1",
      [story.slug]
    );

    let postId;
    if (existingPost.rowCount && existingPost.rowCount > 0) {
      postId = existingPost.rows[0].id;
      postsSkipped += 1;
      if (featuredImageJson && !existingPost.rows[0].featured_image) {
        await client.query(
          "UPDATE ec_posts SET featured_image = $1 WHERE id = $2",
          [featuredImageJson, postId]
        );
        imagesAttached += 1;
      }
    } else {
      postId = makeId("01M");
      await client.query(
        `INSERT INTO ec_posts (
           id, slug, status, locale, title, excerpt, author_name, featured_image, content,
           published_at, created_at, updated_at
         )
         VALUES ($1, $2, 'published', 'en', $3, $4, $5, $6, $7, $8, $8, $8)`,
        [
          postId,
          story.slug,
          story.title,
          story.excerpt ?? null,
          story.authorName ?? null,
          featuredImageJson,
          JSON.stringify(toPortableText(story.paragraphs ?? [])),
          publishedAt,
        ]
      );
      postsCreated += 1;
      if (featuredImageJson) imagesAttached += 1;
    }

    const keys = [
      ...(story.categories ?? []).map((slug) => `category:${slug}`),
      ...(story.tags ?? []).map((slug) => `tag:${slug}`),
    ];

    for (const key of keys) {
      const taxId = termIdByKey.get(key);
      if (!taxId) continue;

      const res = await client.query(
        `INSERT INTO content_taxonomies (
           collection, entry_id, taxonomy_id, status, locale, published_at, created_at
         )
         VALUES ('posts', $1, $2, 'published', 'en', $3, $3)
         ON CONFLICT (collection, entry_id, taxonomy_id) DO NOTHING`,
        [postId, taxId, publishedAt]
      );
      linksCreated += res.rowCount ?? 0;
    }
  }

  console.log(
    `Seeded ${seedPath}: ${postsCreated} posts created, ${postsSkipped} skipped, ${imagesAttached} images attached, ${termsCreated} terms created, ${linksCreated} term links created.`
  );
} finally {
  await client.end();
}
