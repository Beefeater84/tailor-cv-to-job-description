/** The only address the UI server listens on. */
export const UI_ADDRESS = "127.0.0.1";

/**
 * Whether a Host header names this server. A site that points its own domain at 127.0.0.1 (DNS rebinding) reaches
 * the server with its own name in Host, so any other name is refused.
 */
export function isAllowedHost(host: string | undefined, port: number): boolean {
  if (!host) return false;
  const names = [UI_ADDRESS, "localhost"];
  const allowed = names.map((name) => `${name}:${port}`);
  if (port === 80) allowed.push(...names);
  return allowed.includes(host.toLowerCase());
}
