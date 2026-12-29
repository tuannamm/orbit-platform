import assert from "node:assert/strict";
import { test } from "node:test";
import { bookmarkMetadata, publicAddress, webAddress } from "./bookmark.ts";

test("bookmark destinations and redirects accept public web hosts only", () => {
  const origin = new URL("https://example.org/docs");
  assert.equal(webAddress("../a", origin)?.href, "https://example.org/a");
  for (const value of ["file:///tmp/test", "javascript:void(0)", "https://localhost", "https://user:pass@example.org",
    "https://example.org:8000", "//[::1]", "http://2130706433", "//127.0.0.1", "//test.local", "x".repeat(2049)]) {
    assert.equal(webAddress(value, origin), null, value);
  }
  for (const ip of ["0.0.0.0", "127.2.0.1", "10.0.0.2", "172.20.0.1", "169.254.169.254", "192.168.1.1",
    "100.64.0.1", "198.18.0.1", "224.0.0.1", "::ffff:127.0.0.1", "invalid"]) assert.equal(publicAddress(ip), false, ip);
  assert(publicAddress("93.184.216.34"));
});

test("bookmark cards extract public metadata and resolve relative images", () => {
  const url = new URL("https://example.org/docs/");
  const html = `<title>Fallback</title><meta property='og:title' content='Go &amp; SQL'>
    <meta content="Tutorial &#x26; samples" name="description"><meta property="og:image" content="cover.png">`;
  assert.deepEqual(bookmarkMetadata(url, html), {
    url: url.href, title: "Go & SQL", description: "Tutorial & samples", image: "https://example.org/docs/cover.png",
  });
  const fallback = bookmarkMetadata(url, '<title>Hello</title><meta property="og:image" content="javascript:alert(1)">');
  assert.equal(fallback.title, "Hello");
  assert.equal(fallback.image, "");
  assert.equal(bookmarkMetadata(url, "").title, url.hostname);
});
