import { defineMiddleware } from "astro:middleware";
import { getPool } from "./lib/db";

const BLOCKED_AUTH_PREFIXES = [
  "/_emdash/api/setup/dev-bypass",
  "/_emdash/api/auth/dev-bypass",
];

const BFCACHE_GUARD_SCRIPT = `<script>
(function () {
  window.addEventListener("pageshow", function (e) {
    if (e.persisted) {
      document.documentElement.style.visibility = "hidden";
      window.location.reload();
    }
  });
})();
</script>`;

function applyNoCacheHeaders(response: Response): Response {
  try {
    response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    response.headers.set("Pragma", "no-cache");
    response.headers.set("Expires", "0");
    return response;
  } catch {
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    headers.set("Pragma", "no-cache");
    headers.set("Expires", "0");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
}

async function injectBfcacheGuard(response: Response): Promise<Response> {
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/html")) return applyNoCacheHeaders(response);

  const html = await response.text();
  const injected = html.includes("</head>")
    ? html.replace("</head>", `${BFCACHE_GUARD_SCRIPT}</head>`)
    : `${BFCACHE_GUARD_SCRIPT}${html}`;

  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  headers.set("Pragma", "no-cache");
  headers.set("Expires", "0");

  return new Response(injected, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function hasValidSession(context: Parameters<Parameters<typeof defineMiddleware>[0]>[0]): Promise<boolean> {
  if (!context.session) return false;
  const sessionUser = await context.session.get("user");
  if (!sessionUser?.id) return false;

  try {
    const pool = getPool();
    const res = await pool.query(
      "SELECT id, disabled FROM users WHERE id = $1 LIMIT 1",
      [sessionUser.id]
    );
    const user = res.rows[0] as { id: string; disabled: number } | undefined;
    if (!user || user.disabled) {
      context.session.destroy();
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;

  if (BLOCKED_AUTH_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
    return new Response(
      JSON.stringify({
        success: false,
        error: { code: "AUTH_DISABLED", message: "Use /admin/login to sign in." },
      }),
      { status: 403, headers: { "Content-Type": "application/json" } }
    );
  }

  // Ensure EmDash logout responses are never cached
  if (pathname === "/_emdash/api/auth/logout") {
    const response = await next();
    return applyNoCacheHeaders(response);
  }

  // Always route admin login/setup through custom /admin/login
  if (
    pathname === "/_emdash/admin/login" ||
    pathname.startsWith("/_emdash/admin/login/") ||
    pathname === "/_emdash/admin/setup" ||
    pathname.startsWith("/_emdash/admin/setup/")
  ) {
    const valid = await hasValidSession(context);
    return applyNoCacheHeaders(context.redirect(valid ? "/_emdash/admin" : "/admin/login"));
  }

  if (pathname === "/_emdash/admin" || pathname.startsWith("/_emdash/admin/")) {
    const valid = await hasValidSession(context);
    if (!valid) {
      const target = encodeURIComponent(pathname + context.url.search);
      return applyNoCacheHeaders(context.redirect(`/admin/login?next=${target}`));
    }
    const response = await next();
    return injectBfcacheGuard(response);
  }

  return next();
});
