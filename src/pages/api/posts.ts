import type { APIRoute } from "astro";
import { getEmDashCollection } from "emdash";
import { estimateReadingTime } from "../../lib/reading-time";

export const GET: APIRoute = async ({ url }) => {
  const category = url.searchParams.get("category") ?? undefined;
  const cursor = url.searchParams.get("cursor") ?? undefined;

  const { entries, nextCursor, error } = await getEmDashCollection("posts", {
    ...(category ? { where: { category } } : {}),
    orderBy: { published_at: "desc" },
    limit: 12,
    ...(cursor ? { cursor } : {}),
  });

  if (error) {
    return Response.json({ error: "Failed to load posts" }, { status: 500 });
  }

  return Response.json({
    ngo: {
      name: process.env.NGO_NAME ?? "NGO Blog",
      brandColor: process.env.NGO_BRAND_COLOR ?? "#0f766e",
    },
    nextCursor: nextCursor ?? null,
    posts: entries.map((post) => ({
      id: post.data.id,
      slug: post.id,
      title: post.data.title,
      excerpt: post.data.excerpt ?? null,
      authorName: post.data.author_name ?? null,
      featuredImage: post.data.featured_image ?? null,
      publishedAt: post.data.publishedAt?.toISOString() ?? null,
      readingTimeMinutes: parseInt(estimateReadingTime(post.data.content), 10) || 1,
      categories: post.data.terms?.category ?? [],
      tags: post.data.terms?.tag ?? [],
    })),
  });
};
