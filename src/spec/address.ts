/**
 * Which addresses our server may call (P7.8). Pure, with no DNS: the AI
 * settings form checks a service address in the browser (P3.7a), and the site
 * importer checks every address it fetches, and every address a name resolves
 * to, on the server (`src/scrape`). One list, shared by both.
 *
 * - An IP address is public only when it is in no special-purpose block
 *   (the IANA IPv4 and IPv6 Special-Purpose Address Registries, RFC 6890 and
 *   later): private, loopback, link-local (cloud metadata), shared, unique
 *   local, documentation, benchmarking, multicast, reserved and the rest.
 * - IPv6 is allowed only inside global unicast (`2000::/3`), less its
 *   special blocks. An IPv6 form that carries an IPv4 address (mapped
 *   `::ffff:a.b.c.d`, the NAT64 prefix `64:ff9b::/96`, 6to4 `2002::/16`) is
 *   judged by that IPv4 address.
 * - A name is internal when it can only point inside a network: `localhost`
 *   and its subdomains, a single label (completed by local search domains),
 *   and the suffixes kept for private or non-public use.
 */

/** The four bytes of a dotted-quad IPv4 address, or `null`. No leading zeros. */
export function parseIpv4(text: string): number[] | null {
  const parts = text.split(".");
  if (parts.length !== 4) return null;
  const bytes: number[] = [];
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const value = Number(part);
    if (value > 255) return null;
    bytes.push(value);
  }
  return bytes;
}

/**
 * The eight 16-bit groups of an IPv6 address (brackets allowed), or `null`.
 * Accepts `::` and a dotted IPv4 tail; refuses a zone (`%eth0`).
 */
export function parseIpv6(text: string): number[] | null {
  let rest = text;
  if (rest.startsWith("[") && rest.endsWith("]")) rest = rest.slice(1, -1);
  if (!rest.includes(":") || rest.includes("%")) return null;

  const tail: number[] = [];
  const lastColon = rest.lastIndexOf(":");
  const last = rest.slice(lastColon + 1);
  if (last.includes(".")) {
    const v4 = parseIpv4(last);
    if (!v4) return null;
    tail.push((v4[0]! << 8) | v4[1]!, (v4[2]! << 8) | v4[3]!);
    rest = rest.slice(0, lastColon + 1) + "0:0";
  }

  const halves = rest.split("::");
  if (halves.length > 2) return null;
  const read = (half: string): number[] | null => {
    if (half === "") return [];
    const groups: number[] = [];
    for (const group of half.split(":")) {
      if (!/^[0-9a-f]{1,4}$/i.test(group)) return null;
      groups.push(parseInt(group, 16));
    }
    return groups;
  };
  const head = read(halves[0]!);
  const back = halves.length === 2 ? read(halves[1]!) : [];
  if (!head || !back) return null;

  let groups: number[];
  if (halves.length === 2) {
    const missing = 8 - head.length - back.length;
    if (missing < 1) return null;
    groups = [...head, ...new Array<number>(missing).fill(0), ...back];
  } else {
    groups = head;
  }
  if (groups.length !== 8) return null;
  if (tail.length) groups.splice(6, 2, tail[0]!, tail[1]!);
  return groups;
}

function inV4(
  bytes: number[],
  prefix: [number, number, number, number],
  bits: number,
): boolean {
  const value =
    ((bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!) >>>
    0;
  const base =
    ((prefix[0] << 24) | (prefix[1] << 16) | (prefix[2] << 8) | prefix[3]) >>>
    0;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (value & mask) >>> 0 === (base & mask) >>> 0;
}

/** Special-purpose IPv4 blocks: none of them is a public website. */
const IPV4_BLOCKED: [[number, number, number, number], number][] = [
  [[0, 0, 0, 0], 8], // "this network"
  [[10, 0, 0, 0], 8], // private
  [[100, 64, 0, 0], 10], // shared (carrier-grade NAT), some cloud metadata
  [[127, 0, 0, 0], 8], // loopback
  [[169, 254, 0, 0], 16], // link-local, cloud metadata
  [[172, 16, 0, 0], 12], // private
  [[192, 0, 0, 0], 24], // IETF protocol assignments
  [[192, 0, 2, 0], 24], // documentation
  [[192, 88, 99, 0], 24], // 6to4 relay anycast (deprecated)
  [[192, 168, 0, 0], 16], // private
  [[198, 18, 0, 0], 15], // benchmarking
  [[198, 51, 100, 0], 24], // documentation
  [[203, 0, 113, 0], 24], // documentation
  [[224, 0, 0, 0], 4], // multicast
  [[240, 0, 0, 0], 4], // reserved, and the broadcast address
];

function isPublicIpv4(bytes: number[]): boolean {
  return !IPV4_BLOCKED.some(([prefix, bits]) => inV4(bytes, prefix, bits));
}

/** The IPv4 address in two 16-bit groups. */
function v4Of(high: number, low: number): number[] {
  return [high >> 8, high & 0xff, low >> 8, low & 0xff];
}

function isPublicIpv6(g: number[]): boolean {
  // IPv4-mapped ::ffff:a.b.c.d: the IPv4 address decides.
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) {
    return isPublicIpv4(v4Of(g[6]!, g[7]!));
  }
  // NAT64 well-known prefix 64:ff9b::/96: the IPv4 address decides.
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
    return isPublicIpv4(v4Of(g[6]!, g[7]!));
  }
  // Only global unicast 2000::/3; everything else (::, ::1, the IPv4-
  // compatible and translated forms, 64:ff9b:1::/48, 100::/64, fc00::/7,
  // fe80::/10, fec0::/10, ff00::/8...) is not a public website.
  if ((g[0]! & 0xe000) !== 0x2000) return false;
  // 2001::/23: IETF protocol assignments (Teredo, ORCHID, benchmarking...).
  if (g[0] === 0x2001 && g[1]! < 0x200) return false;
  // 2001:db8::/32 and 3fff::/20: documentation.
  if (g[0] === 0x2001 && g[1] === 0xdb8) return false;
  if ((g[0]! & 0xfff0) === 0x3ff0) return false;
  // 5f00::/16 is outside 2000::/3 already; 2002::/16 6to4: its IPv4 decides.
  if (g[0] === 0x2002) return isPublicIpv4(v4Of(g[1]!, g[2]!));
  return true;
}

/** True for an IPv4 or IPv6 address (brackets allowed), not a name. */
export function isIpAddress(text: string): boolean {
  return parseIpv4(text) !== null || parseIpv6(text) !== null;
}

/**
 * True only for an IP address our server may call: in no special-purpose
 * block. False for a name, or anything that is not an address.
 */
export function isPublicIp(text: string): boolean {
  const v4 = parseIpv4(text);
  if (v4) return isPublicIpv4(v4);
  const v6 = parseIpv6(text);
  return v6 ? isPublicIpv6(v6) : false;
}

/** Suffixes for private or non-public use (RFC 6761, 6762, 8375, ICANN SAC113 `.internal`, and common in-house ones). */
const INTERNAL_SUFFIX =
  /\.(localhost|internal|local|localdomain|lan|intranet|corp|home\.arpa|invalid)$/;

/**
 * True for a host name that can only point inside a network: `localhost` and
 * its subdomains, a single label (no dot), and the private-use suffixes. An
 * IP address is not a name: check it with `isPublicIp`.
 */
export function isInternalHostName(host: string): boolean {
  const name = host.toLowerCase().replace(/\.$/, "");
  return (
    name === "localhost" || !name.includes(".") || INTERNAL_SUFFIX.test(name)
  );
}
