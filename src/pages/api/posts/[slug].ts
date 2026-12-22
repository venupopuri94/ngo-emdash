import type { APIRoute } from "astro";
import { decodeSlug, getEmDashEntry } from "emdash";
import { estimateReadingTime } from "../../../lib/reading-time";

export const GET: APIRoute = async ({ params }) => {
  const slug = decodeSlug(params.slug);
  if (!slug) {
    return Response.json({ error: "Invalid post slug" }, { status: 400 });
  }

  const { entry: post, error } = await getEmDashEntry("posts", slug);
  if (error) {
    return Response.json({ error: "Failed to load post" }, { status: 500 });
  }
  if (!post) {
    return Response.json({ error: "Post not found" }, { status: 404 });
  }

  return Response.json({
    ngo: {
      name: process.env.NGO_NAME ?? "NGO Blog",
      brandColor: process.env.NGO_BRAND_COLOR ?? "#0f766e",
    },
    post: {
      id: post.data.id,
      slug: post.id,
      title: post.data.title,
      excerpt: post.data.excerpt ?? null,
      authorName: post.data.author_name ?? null,
      featuredImage: post.data.featured_image ?? null,
      publishedAt: post.data.publishedAt?.toISOString() ?? null,
      readingTimeMinutes: parseInt(estimateReadingTime(post.data.content), 10) || 1,
      content: Array.isArray(post.data.content) ? post.data.content : [],
      categories: post.data.terms?.category ?? [],
      tags: post.data.terms?.tag ?? [],
    },
  });
};
