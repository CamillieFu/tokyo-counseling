import { createHmac } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";

// The per-network rate-limit key (03 §11): IPv4 as is, IPv6 by its /64 block (rotating addresses
// inside one connection doesn't reset the limit), then HMAC-hashed with a secret key so no address
// is ever stored (03 §12).

/** The address part that identifies a network, or "unknown" when the value isn't an IP address. */
export function networkOf(address: string): string {
  const ip = address.trim().replace(/^\[|\]$/g, "");
  if (isIPv4(ip)) return ip;
  if (!isIPv6(ip)) return "unknown";
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped?.[1]) return mapped[1];
  const [head = "", tail = ""] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = ip.includes("::")
    ? [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right]
    : left;
  return `${groups
    .slice(0, 4)
    .map((group) => group.padStart(4, "0"))
    .join(":")}::/64`;
}

/**
 * The client address from CloudFront's `CloudFront-Viewer-Address` header, which carries `address:port`
 * (`[v6]:port` or `v6:port`). The port is dropped; anything unparseable becomes "unknown".
 */
export function addressFromViewerHeader(value: string): string {
  const bracketed = /^\[([^\]]+)\]:\d+$/.exec(value);
  if (bracketed?.[1]) return bracketed[1];
  const lastColon = value.lastIndexOf(":");
  const withoutPort = lastColon > 0 ? value.slice(0, lastColon) : value;
  if (isIPv4(withoutPort) || isIPv6(withoutPort)) return withoutPort;
  return isIPv4(value) || isIPv6(value) ? value : "unknown";
}

export function createNetworkKeyer(secret: Buffer): (address: string) => string {
  return (address) =>
    createHmac("sha256", secret)
      .update(`net:v1:${networkOf(address)}`)
      .digest("base64url");
}
