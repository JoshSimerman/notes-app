// The Cloudflare Access settings the Worker needs. The deploy check runs in
// plain Node, so this file is JavaScript that both it and the Worker can load.
export const isTeamDomain = (/** @type {unknown} */ value) =>
  typeof value === "string" &&
  /^[a-z0-9-]+\.cloudflareaccess\.com$/.test(value);
export const isAudienceTag = (/** @type {unknown} */ value) =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
