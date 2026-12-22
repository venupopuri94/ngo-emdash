import type { APIRoute } from "astro";
import { getEmDashCollection, getTaxonomyTerms } from "emdash";

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export const GET: APIRoute = async ({ url }) => {
  const origin = url.origin;
  const [{ entries: posts, error }, categories] = await Promise.all([
    getEmDashCollection("posts", { orderBy: { published_at: "desc" }, limit: 500 }),
    getTaxonomyTerms("category", { includeCounts: false }),
  ]);
  if (error) {
    return new Response("Failed to generate sitemap", { status: 500 });
  }

  const urls = [
    `  <url><loc>${escapeXml(`${origin}/`)}</loc></url>`,
    ...categories.map((cat) => `  <url><loc>${escapeXml(`${origin}/category/${cat.slug}`)}</loc></url>`),
    ...posts.map((post) => {
      const lastmod = post.data.publishedAt
        ? `<lastmod>${post.data.publishedAt.toISOString()}</lastmod>`
        : "";
      return `  <url><loc>${escapeXml(`${origin}/${post.id}`)}</loc>${lastmod}</url>`;
    }),
  ].join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>`;

  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
};
