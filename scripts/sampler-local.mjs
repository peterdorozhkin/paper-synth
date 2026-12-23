/**
 * Optional development-only importer. Never deploy this service to Pages.
 * Use only where the service and the rights holders permit the download/reuse.
 */
import http from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { existsSync } from "node:fs";

const run = promisify(execFile);
const allowed = new Set(["http://localhost:3000", "http://127.0.0.1:3000"]);
const port = 38479;
const ytdlp = existsSync(join(homedir(), ".local/bin/yt-dlp")) ? join(homedir(), ".local/bin/yt-dlp") : "yt-dlp";
const args = ["--ignore-config", "--no-playlist", "--no-cache-dir", "--no-warnings", "--socket-timeout", "12", "--retries", "1", "--fragment-retries", "1"];
let busy = false;

export function youtubeId(input) {
  let u;
  try { u = new URL(input); } catch { throw new Error("Paste a valid YouTube video link."); }
  if (u.protocol !== "https:" || u.username || u.password || u.port) throw new Error("Use an HTTPS YouTube video link.");
  let id;
  if (u.hostname === "youtu.be") id = u.pathname.slice(1).split("/")[0];
  else if (["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"].includes(u.hostname)) {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else if (/^\/(shorts|embed|live)\//.test(u.pathname)) id = u.pathname.split("/")[2];
  }
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) throw new Error("Only individual YouTube video links are supported.");
  return id;
}

export function clipRange(duration, start, end, random) {
  if (!Number.isFinite(duration) || duration < 0.05 || duration > 4 * 3600) throw new Error("Choose a non-live video under four hours.");
  const length = Math.min(1.5, duration);
  const a = random || (start == null && end == null) ? Math.random() * Math.max(0, duration - length)
    : start ?? Math.max(0, end - length);
  const b = random || end == null ? Math.min(duration, a + length) : Math.min(end, duration);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || a >= duration || b - a < 0.05 || b - a > 8.001) throw new Error("Choose a slice inside the video, 0.05–8 seconds.");
  return [a, b];
}

async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4096) throw new Error("Request too large.");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function sample(input) {
  if (input.permitted !== true) throw new Error("Confirm you are allowed to download and reuse this audio.");
  const id = youtubeId(input.url);
  const url = "https://www.youtube.com/watch?v=" + id;
  for (const value of [input.start, input.end]) if (value != null && typeof value !== "number") throw new Error("Invalid timestamp.");
  const dir = await mkdtemp(join(tmpdir(), "paper-sample-"));
  try {
    const { stdout } = await run(ytdlp, [...args, "--skip-download", "--dump-single-json", "--", url], { timeout: 35000, maxBuffer: 8 * 1024 * 1024 });
    const data = JSON.parse(stdout);
    if (data.is_live || data.live_status === "is_live") throw new Error("Live streams are not supported.");
    const [start, end] = clipRange(data.duration, input.start, input.end, input.random === true);
    await run(ytdlp, [...args, "-f", "bestaudio/best", "--download-sections", "*" + start.toFixed(3) + "-" + end.toFixed(3), "--max-filesize", "40M", "-o", join(dir, "clip.%(ext)s"), "--", url], { timeout: 60000, maxBuffer: 1024 * 1024 });
    const candidates = (await readdir(dir)).filter(n => n.startsWith("clip.") && !n.endsWith(".part") && !n.endsWith(".ytdl"));
    if (!candidates.length) throw new Error("No audio was returned.");
    const wav = join(dir, "sample.wav");
    await run("ffmpeg", ["-nostdin", "-v", "error", "-i", join(dir, candidates[0]), "-vn", "-t", String(end - start), "-ac", "2", "-ar", "44100", "-c:a", "pcm_s16le", wav], { timeout: 15000, maxBuffer: 1024 * 1024 });
    const bytes = await readFile(wav);
    if (bytes.length > 2 * 1024 * 1024 || bytes.length < 100) throw new Error("Invalid audio clip.");
    return { bytes, start, end, title: String(data.title || "YouTube clip").slice(0, 100) };
  } finally { await rm(dir, { recursive: true, force: true }); }
}

if (process.argv[1]?.endsWith("sampler-local.mjs")) {
  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    const respond = (code, message) => {
      res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ error: message }));
    };
    if (req.headers.host !== "127.0.0.1:" + port || !allowed.has(origin)) return respond(403, "Local studio only.");
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Expose-Headers", "X-Sample-Start, X-Sample-End, X-Sample-Title");
    res.setHeader("Access-Control-Allow-Private-Network", "true");
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
    if (req.url !== "/sample" || req.method !== "POST" || !req.headers["content-type"]?.startsWith("application/json")) return respond(404, "Not found.");
    if (busy) return respond(429, "Another clip is importing. Try again shortly.");
    busy = true;
    try {
      const result = await sample(await body(req));
      res.writeHead(200, {
        "Content-Type": "audio/wav", "Content-Length": result.bytes.length, "Cache-Control": "no-store",
        "X-Sample-Start": result.start.toFixed(3), "X-Sample-End": result.end.toFixed(3),
        "X-Sample-Title": encodeURIComponent(result.title)
      });
      res.end(result.bytes);
    } catch (error) {
      // Do not send provider diagnostics or local paths to the page.
      const message = error.killed ? "Import timed out. Try another permitted source or import a file."
        : error.code === "ENOENT" ? "Install yt-dlp and ffmpeg on the local Mac."
        : error.stderr !== undefined ? "YouTube did not return downloadable audio. Try an authorized local audio file instead."
        : error.message;
      respond(422, message || "Import failed.");
    } finally { busy = false; }
  });
  server.requestTimeout = 120000;
  server.headersTimeout = 10000;
  server.listen(port, "127.0.0.1", () => console.log("Paper Synth sampler helper on http://127.0.0.1:" + port));
}
