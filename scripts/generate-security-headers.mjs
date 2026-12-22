import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// A static export has no request-time nonce. Hash its actual Next hydration and
// theme scripts at build time instead of allowing arbitrary inline JavaScript.
if (process.env.PAPER_STATIC === "1") {
  const hashes = new Set();
  async function collect(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await collect(path);
      else if (entry.name.endsWith(".html")) {
        const html = await readFile(path, "utf8");
        for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
          if (!/\bsrc\s*=/i.test(match[1])) {
            hashes.add(`'sha256-${createHash("sha256").update(match[2], "utf8").digest("base64")}'`);
          }
        }
      }
    }
  }
  await collect("out");
  if (!hashes.size) throw new Error("Static export has no scripts to hash");
  const csp = [
    "default-src 'self'",
    // OpenCV's current Emscripten build uses new Function in its bindings;
    // constrain script origins and inline hashes, but keep this compatibility exception.
    `script-src 'self' 'unsafe-eval' https://static.cloudflareinsights.com ${[...hashes].sort().join(" ")}`,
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
  const cspLine = `  Content-Security-Policy: ${csp}`;
  if (cspLine.length > 2000) throw new Error("CSP exceeds the Cloudflare Pages per-line limit; split route policies");
  const lines = [
    "/*",
    "  Strict-Transport-Security: max-age=31536000",
    "  X-Frame-Options: DENY",
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: strict-origin-when-cross-origin",
    "  Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=(), usb=()",
    cspLine,
    // Hashed Next assets are immutable; recognition assets get a shorter cache
    // so repeat scans on high-latency/VPN connections do not need revalidation.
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
  ];
  await writeFile("out/_headers", lines.join("\n") + "\n", "utf8");
  console.log(`Generated security headers (${hashes.size} inline script hashes; CSP ${cspLine.length} characters)`);
}
