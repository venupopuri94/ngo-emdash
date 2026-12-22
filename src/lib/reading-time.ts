const WORDS_PER_MINUTE = 200;

function extractText(node: unknown): string {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(extractText).join(" ");
  if (typeof node === "object") {
    const obj = node as Record<string, unknown>;
    if (typeof obj.text === "string") return obj.text;
    if (Array.isArray(obj.children)) return extractText(obj.children);
  }
  return "";
}

export function estimateReadingTime(content: unknown): string {
  const words = extractText(content).trim().split(/\s+/).filter(Boolean).length;
  const minutes = Math.max(1, Math.ceil(words / WORDS_PER_MINUTE));
  return `${minutes} min read`;
}

export function getMediaAbsoluteUrl(
  image: { id?: string; src?: string; meta?: Record<string, unknown> } | null | undefined,
  origin: string
): string | undefined {
  if (!image) return undefined;
  if (typeof image.src === "string" && image.src.length > 0) {
    return image.src.startsWith("http") ? image.src : new URL(image.src, origin).toString();
  }
  const storageKey = image.meta?.storageKey;
  if (typeof storageKey === "string" && storageKey.length > 0) {
    return new URL(`/_emdash/api/media/file/${storageKey}`, origin).toString();
  }
  if (image.id) {
    return new URL(`/_emdash/api/media/file/${image.id}`, origin).toString();
  }
  return undefined;
}
