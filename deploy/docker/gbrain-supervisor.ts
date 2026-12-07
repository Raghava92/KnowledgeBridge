/**
 * Runs GBrain's search service and a small group-admin endpoint inside the GBrain container.
 *
 * GBrain on PGLite allows one writer, so creating or removing a group's source must stop the search service first.
 * This supervisor owns that service: POST /groups/<create|remove>/<group-id> on port 3132 stops it, runs
 * gbrain-group.sh, starts it again (always, even on failure) and returns the script's stdout ("TOKEN=..." on create).
 * Port 3132 is not published; callers also need the admin token that the entrypoint wrote to the shared token volume,
 * which only the backend mounts (read-only). Requests are handled one at a time and the token is never logged.
 */
import { timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";

const SERVE = ["gbrain", "serve", "--http", "--port", "3131", "--bind", "0.0.0.0", "--suppress-bootstrap-token"];
const GROUP_ID = /^[a-z][a-z0-9-]{1,30}$/;
const ADMIN_TOKEN = readFileSync("/shared/gbrain/admin.token", "utf8").trim();

let service: ReturnType<typeof Bun.spawn> | null = null;
let maintenance = false;
let queue: Promise<unknown> = Promise.resolve();

/** Starts the search service; if it stops on its own, the container exits so Docker restarts it. */
function startService(): void {
  const child = Bun.spawn(SERVE, { stdout: "inherit", stderr: "inherit" });
  service = child;
  child.exited.then((code) => {
    if (!maintenance && service === child) {
      console.error(`gbrain serve stopped (exit ${code})`);
      process.exit(code || 1);
    }
  });
}

/** Stops the search service and waits until it has released the database. */
async function stopService(): Promise<void> {
  const child = service;
  if (!child) return;
  child.kill("SIGTERM");
  const stopped = await Promise.race([child.exited.then(() => true), Bun.sleep(20_000).then(() => false)]);
  if (!stopped) {
    child.kill("SIGKILL");
    await child.exited;
  }
  service = null;
}

/** Waits up to 45 seconds for the restarted service to answer its health check. */
async function waitHealthy(): Promise<void> {
  for (let i = 0; i < 45; i++) {
    try {
      if ((await fetch("http://127.0.0.1:3131/health")).ok) return;
    } catch {
      // not listening yet
    }
    await Bun.sleep(1000);
  }
  console.error("gbrain serve did not report healthy within 45 seconds");
}

/** Runs one group change with the search service stopped; stderr is logged, stdout (the token) never is. */
async function changeGroup(action: string, id: string): Promise<Response> {
  maintenance = true;
  try {
    await stopService();
    const run = Bun.spawn(["sh", "/usr/local/bin/gbrain-group.sh", action, id], { stdout: "pipe", stderr: "pipe" });
    const [out, err, code] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text(), run.exited]);
    if (code !== 0) {
      console.error(`group ${action} ${id} failed (exit ${code}): ${err.replace(/\s+/g, " ").trim()}`);
      return new Response("group script failed", { status: 500 });
    }
    return new Response(out, { headers: { "content-type": "text/plain" } });
  } finally {
    startService();
    maintenance = false;
    await waitHealthy();
  }
}

/** True when the request carries the admin token, compared in constant time. */
function authorized(request: Request): boolean {
  const given = Buffer.from((request.headers.get("authorization") ?? "").replace(/^Bearer /, ""));
  const expected = Buffer.from(ADMIN_TOKEN);
  return ADMIN_TOKEN.length >= 32 && given.length === expected.length && timingSafeEqual(given, expected);
}

/** Handles POST /groups/<action>/<id>; everything else is 404. */
function handle(request: Request): Promise<Response> | Response {
  const parts = new URL(request.url).pathname.split("/").filter(Boolean);
  if (request.method !== "POST" || parts.length !== 3 || parts[0] !== "groups") return new Response(null, { status: 404 });
  if (!authorized(request)) return new Response(null, { status: 401 });
  const [, action, id] = parts;
  if (!["create", "remove"].includes(action) || !GROUP_ID.test(id) || id === "kb-all") {
    return new Response("invalid request", { status: 400 });
  }
  const result = queue.then(() => changeGroup(action, id));
  queue = result.catch(() => undefined);
  return result;
}

startService();
// A group change stops and restarts the search service, which takes longer than Bun's 10-second idle default.
Bun.serve({ port: 3132, hostname: "0.0.0.0", idleTimeout: 240, fetch: handle });
