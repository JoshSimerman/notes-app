import { Jwt } from "hono/utils/jwt";
import type { HonoJsonWebKey } from "hono/utils/jwt/jws";
import { isAudienceTag, isTeamDomain } from "../shared/access.mjs";
import type { Env } from "./env";

export function isLocal(env: Env, url: URL) {
  return (
    env.ENVIRONMENT === "development" &&
    ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
  );
}
export function configured(env: Env, local: boolean) {
  return (
    local ||
    (isTeamDomain(env.ACCESS_TEAM_DOMAIN) && isAudienceTag(env.ACCESS_AUD))
  );
}
// Vite's dev server adds inline scripts and styles and uses a web socket. The
// built app needs none of them: React sets styles through the DOM.
export function contentSecurityPolicy(local: boolean) {
  const inline = local ? " 'unsafe-inline'" : "";
  return [
    "default-src 'self'",
    `script-src 'self'${inline}`,
    `style-src 'self'${inline}`,
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self'${local ? " ws: wss:" : ""}`,
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
// Access signing keys rotate every few weeks; cache them per isolate for an
// hour and refetch early (at most once a minute) when a token names an unknown
// key. If they can't be fetched, keys already seen keep working for a day.
const MINUTE = 60000;
const HOUR = 60 * MINUTE;
let certs: {
  team: string;
  keys: HonoJsonWebKey[];
  fetchedAt: number;
  triedAt: number;
} | null = null;
async function accessKeys(team: string, kid: string) {
  const saved = certs?.team === team ? certs : null;
  const known = saved?.keys.some((key) => key.kid === kid);
  const age = saved ? Date.now() - saved.fetchedAt : Infinity;
  if (saved && known && age < HOUR) return saved.keys;
  const usable = known ? age < 24 * HOUR : age < HOUR;
  if (saved && usable && Date.now() - saved.triedAt < MINUTE) return saved.keys;
  try {
    return await fetchKeys(team);
  } catch (error) {
    if (!saved || !known || !usable) throw error;
    console.error("Using saved Access keys", String(error));
    saved.triedAt = Date.now();
    return saved.keys;
  }
}
async function fetchKeys(team: string) {
  const response = await fetch(`https://${team}/cdn-cgi/access/certs`, {
    signal: AbortSignal.timeout(10000),
  });
  const data = response.ok
    ? ((await response.json()) as { keys?: unknown })
    : null;
  if (!Array.isArray(data?.keys))
    throw new Error("Cloudflare Access certificates are unavailable.");
  const now = Date.now();
  certs = { team, keys: data.keys, fetchedAt: now, triedAt: now };
  return certs.keys;
}
export function clearAccessKeys() {
  certs = null;
}
// Verifies the token Cloudflare Access adds to every request it allows, so the
// Worker stays closed even if the Access application is removed or misconfigured.
export async function accessIdentity(
  request: Request,
  env: Env,
  local: boolean,
): Promise<{ email: string | null } | null> {
  if (local) return { email: null };
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token || !configured(env, local)) return null;
  let kid: unknown;
  try {
    kid = Jwt.decode(token).header.kid;
  } catch {
    return null;
  }
  if (typeof kid !== "string") return null;
  const keys = await accessKeys(env.ACCESS_TEAM_DOMAIN, kid);
  try {
    const payload = await Jwt.verifyWithJwks(token, {
      keys,
      allowedAlgorithms: ["RS256"],
      verification: {
        iss: `https://${env.ACCESS_TEAM_DOMAIN}`,
        aud: env.ACCESS_AUD,
      },
    });
    if (typeof payload.exp !== "number") return null;
    return { email: typeof payload.email === "string" ? payload.email : null };
  } catch {
    return null;
  }
}
