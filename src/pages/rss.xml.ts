import type { APIRoute } from "astro";
import { getEmDashCollection } from "emdash";

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export const GET: APIRoute = async ({ url }) => {
  const ngoName = process.env.NGO_NAME ?? "NGO Blog";
  const ngoTagline = process.env.NGO_TAGLINE ?? `Stories and updates from ${ngoName}`;
  const origin = url.origin;

  const { entries: posts, error } = await getEmDashCollection("posts", {
    orderBy: { published_at: "desc" },
    limit: 50,
  });
  if (error) {
    return new Response("Failed to generate RSS feed", { status: 500 });
  }

  const items = posts
    .map((post) => {
      const link = `${origin}/${post.id}`;
      const pubDate = post.data.publishedAt ? `<pubDate>${post.data.publishedAt.toUTCString()}</pubDate>` : "";
      return `    <item>
      <title>${escapeXml(post.data.title)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <description>${escapeXml(post.data.excerpt ?? "")}</description>
      ${pubDate}
    </item>`;
    })
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(ngoName)}</title>
    <link>${escapeXml(origin)}</link>
    <description>${escapeXml(ngoTagline)}</description>
    <atom:link href="${escapeXml(`${origin}/rss.xml`)}" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>`;

  return new Response(xml, {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8" },
  });
};
