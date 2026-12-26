const PARSE_BASE = "https://signspeak.invalid";
const UNSAFE_CHAR = /[\u0000-\u0020\u007f\\]/;

/** @param {unknown} value @param {readonly string[]} protocols */
export function configuredEndpoint(value, protocols) {
  if (typeof value !== "string" || UNSAFE_CHAR.test(value) || value.includes("?") || value.includes("#")) return "";
  const local = value.startsWith("/") && !value.startsWith("//");
  try {
    const url = local ? new URL(value, PARSE_BASE) : new URL(value);
    if (url.username || url.password || (!local && !protocols.includes(url.protocol))) return "";
    return (local ? url.pathname : url.href).replace(/\/$/, "");
  } catch { return ""; }
}

/** @param {unknown} value */
export function safeReturnPath(value) {
  if (typeof value !== "string" || UNSAFE_CHAR.test(value) || !/^\/app(?:\/|$)/.test(value)) return "/app";
  const url = new URL(value, PARSE_BASE);
  return /^\/app(?:\/|$)/.test(url.pathname) ? url.pathname + url.search : "/app";
}

/** @param {unknown} value */
export function googleRegisteredOrigin(value) {
  if (typeof value !== "string" || UNSAFE_CHAR.test(value)) return "";
  try {
    const url = new URL(value);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    return value === url.origin && (url.protocol === "https:" || (local && url.protocol === "http:")) ? url.origin : "";
  } catch { return ""; }
}

/** @param {unknown} value @param {string} registeredOrigin */
export function googleAuthorizationUrl(value, registeredOrigin) {
  if (typeof value !== "string" || UNSAFE_CHAR.test(value) || !googleRegisteredOrigin(registeredOrigin)) return "";
  try {
    const url = new URL(value);
    const callbacks = url.searchParams.getAll("redirect_uri");
    if (url.origin !== "https://accounts.google.com" || url.pathname !== "/o/oauth2/v2/auth"
      || url.username || url.password || url.hash || callbacks.length !== 1
      || callbacks[0] !== `${registeredOrigin}/api/auth/google/callback`) return "";
    return url.href;
  } catch { return ""; }
}
