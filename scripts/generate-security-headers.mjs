import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

// A static export has no request-time nonce. Hash the actual inline scripts
// per document so each route stays below Cloudflare Pages' 2,000 byte limit.
if (process.env.PAPER_STATIC === "1") {
  const documents = new Map();
  async function collect(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = join(directory, entry.name);
      if (entry.isDirectory()) await collect(file);
      else if (entry.name.endsWith(".html")) {
        const html = await readFile(file, "utf8");
        const hashes = new Set();
        for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
          if (!/\bsrc\s*=/i.test(match[1])) {
            hashes.add(`'sha256-${createHash("sha256").update(match[2], "utf8").digest("base64")}'`);
          }
        }
        documents.set(relative("out", file).split(sep).join("/"), hashes);
      }
    }
  }
  await collect("out");
  if (!documents.get("index.html")?.size) throw new Error("Static export has no scripts to hash");
  function policy(hashes) {
    const csp = [
      "default-src 'self'",
      // OpenCV's current Emscripten build uses new Function in its bindings.
      `script-src 'self' 'unsafe-eval' https://static.cloudflareinsights.com ${[...hashes].sort().join(" ")}`.trim(),
      "script-src-attr 'none'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "media-src 'self' blob: data:",
      "font-src 'self'",
      "connect-src 'self' https://cloudflareinsights.com",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'none'",
      "frame-src 'none'",
      "frame-ancestors 'none'",
      "form-action 'none'",
    ].join("; ");
    const line = `  Content-Security-Policy: ${csp}`;
    if (line.length > 2000) throw new Error("A route CSP exceeds the Cloudflare Pages per-line limit");
    return line;
  }
  const lines = [
    "/*",
    "  Strict-Transport-Security: max-age=31536000",
    "  X-Frame-Options: DENY",
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: strict-origin-when-cross-origin",
    "  Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=(), usb=()",
    // The global policy also covers unknown URLs (Cloudflare serves 404.html).
    policy(documents.get("404.html") ?? documents.get("index.html")),
  ];
  const aliases = new Map();
  function add(url, hashes) {
    const existing = aliases.get(url) ?? new Set();
    for (const hash of hashes) existing.add(hash);
    aliases.set(url, existing);
  }
  for (const [file, hashes] of documents) {
    add("/" + file, hashes);
    if (file === "index.html") add("/", hashes);
    else if (file.endsWith("/index.html")) {
      const route = "/" + file.slice(0, -"/index.html".length);
      add(route, hashes);
      add(route + "/", hashes);
    } else add("/" + file.slice(0, -".html".length), hashes);
  }
  // Rules are evaluated in order. Detach the fallback before adding the
  // document's own policy, otherwise Cloudflare would combine both policies.
  for (const [url, hashes] of [...aliases].sort(([a],[b]) => a.localeCompare(b))) {
    lines.push(url, "  ! Content-Security-Policy", policy(hashes));
  }
  lines.push(
    "/_next/static/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "/vendor/*",
    "  Cache-Control: public, max-age=86400, must-revalidate",
    "/tessdata/*",
    "  Cache-Control: public, max-age=86400, must-revalidate",
    "/demo-page.webp",
    "  Cache-Control: public, max-age=3600, must-revalidate",
    "/demo-song.webp",
    "  Cache-Control: public, max-age=3600, must-revalidate",
  );
  if (1 + aliases.size + 5 > 100) throw new Error("Too many Cloudflare header rules");
  await writeFile("out/_headers", lines.join("\n") + "\n", "utf8");
  console.log(`Generated ${aliases.size} route CSPs; longest line ${Math.max(...lines.map(line=>line.length))} characters`);
}
