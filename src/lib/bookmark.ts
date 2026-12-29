import { Resolver } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";

export function webAddress(raw: string, base?: URL) {
  if (typeof raw !== "string" || raw.length > 2048 || !raw.trim() || /[\u0000-\u001f]/.test(raw)) return null;
  const url = URL.parse(raw, base);
  if (!url || url.href.length > 2048 || !["https:", "http:"].includes(url.protocol) ||
    url.port || url.username || url.password || !url.hostname.includes(".") || isIP(url.hostname) ||
    url.hostname.startsWith("[") || /\.(local|localhost|internal)\.?$/i.test(url.hostname)) return null;
  return url;
}

export function publicAddress(ip: string) {
  const [a, b, c] = ip.split(".").map(Number);
  return isIP(ip) === 4 && a > 0 && a < 224 && a !== 10 && a !== 127 &&
    !(a === 100 && b >= 64 && b <= 127) && !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b <= 31) &&
    !(a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) &&
    !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) &&
    !(a === 203 && b === 0 && c === 113);
}

function decode(value: string) {
  const names: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return value.replace(/&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[\da-f]{1,6});/gi, (_, code: string) => {
    if (!code.startsWith("#")) return names[code.toLowerCase()];
    const n = Number(code.slice(1).replace(/^x/i, "0x"));
    return n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
  }).replace(/[\x00-\x1f\s]+/g, " ").trim();
}

export function bookmarkMetadata(url: URL, html: string) {
  const meta = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\b[^<>]{1,4096}>/gi)) {
    const attrs = new Map<string, string>();
    for (const [, key, double, single, plain] of tag.matchAll(/\s(property|name|content)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
      attrs.set(key.toLowerCase(), decode(double ?? single ?? plain));
    }
    const key = attrs.get("property") || attrs.get("name");
    const value = attrs.get("content");
    if (key && value) meta.set(key.toLowerCase(), value);
  }
  const title = meta.get("og:title") || meta.get("twitter:title") || decode(html.match(/<title\b[^<>]*>([^<]*)/i)?.[1] ?? "");
  const description = meta.get("og:description") || meta.get("description") || meta.get("twitter:description") || "";
  const image = webAddress(meta.get("og:image") || meta.get("twitter:image") || "", url);
  return { url: url.href, title: (title || url.hostname).slice(0, 200).toWellFormed(), description: description.slice(0, 500).toWellFormed(),
    image: image?.protocol === "https:" ? image.href : "" };
}

export async function fetchBookmark(raw: string) {
  let url = webAddress(raw);
  if (!url) return null;
  const original = url.href;
  const signal = AbortSignal.timeout(6000);
  const resolver = new Resolver({ timeout: 1500, tries: 1 });
  signal.addEventListener("abort", () => resolver.cancel(), { once: true });
  for (let hop = 0; hop <= 3; hop++) {
    signal.throwIfAborted();
    const address = (await resolver.resolve4(url.hostname)).find(publicAddress);
    if (!address) return null;
    // Connect to the checked IP directly, keeping the hostname for Host and TLS validation.
    const options = { hostname: address, servername: url.hostname, path: url.pathname + url.search,
      headers: { host: url.hostname, accept: "text/html", "accept-encoding": "identity" }, agent: false, signal };
    const get = url.protocol === "https:" ? https.get : http.get;
    const response = await new Promise<http.IncomingMessage>((resolve, reject) => {
      get(options, resolve).on("error", reject);
    });
    try {
      const status = response.statusCode ?? 0;
      if ([301, 302, 303, 307, 308].includes(status)) {
        url = webAddress(response.headers.location ?? "", url);
        if (!url) return null;
        continue;
      }
      const chunks: Buffer[] = [];
      if (status === 200 && /^text\/html\b/i.test(response.headers["content-type"] ?? "")) {
        let remaining = 256 * 1024;
        for await (const chunk of response) {
          chunks.push(chunk.subarray(0, remaining));
          remaining -= chunk.length;
          if (remaining <= 0 || chunk.includes("</head>")) break;
        }
      }
      const metadata = bookmarkMetadata(url, Buffer.concat(chunks).toString());
      if (metadata.image && new URL(metadata.image).hostname !== url.hostname) {
        signal.throwIfAborted();
        const addresses = await resolver.resolve4(new URL(metadata.image).hostname).catch(() => []);
        if (!addresses.length || !addresses.every(publicAddress)) metadata.image = "";
      }
      return { ...metadata, url: original };
    } finally {
      response.destroy();
    }
  }
  return null;
}
