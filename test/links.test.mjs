import test from "node:test";
import assert from "node:assert/strict";
import { cleanLinks, footLinks, strip } from "../server/links.mjs";
const CA = "0x" + "ab".repeat(20), clean = (o) => cleanLinks(o).links;
test("before launch the strip shows every logo as soon and hides the ticker and CA", () => {
  const h = strip(clean({ ca: CA }), { ticker: "TEST", launched: false });
  assert.equal(h.match(/ic soon/g).length, 2);
  assert.ok(!h.includes("TEST") && !h.includes(CA) && !h.includes("Buy"));
});
test("set links become logo links", () => {
  const h = strip(clean({ x: "@name", github: "https://github.com/a/b" }), {});
  for (const u of ["https://x.com/name", "https://github.com/a/b"]) assert.ok(h.includes('href="' + u + '"'));
  assert.ok(!h.includes("ic soon"));
});
test("after launch the CA, copy and buy link appear", () => {
  const h = strip(clean({ ca: CA }), { ticker: "TEST", launched: true });
  assert.ok(h.includes("$TEST CA") && h.includes('data-copy="' + CA + '"') && h.includes("Buy on Pons"));
});
test("a wrong GitHub link is refused and the footer shows only set links", () => {
  assert.ok(cleanLinks({ github: "https://evil.example/a/b" }).error);
  assert.ok(cleanLinks({ github: 'https://github.com/a/b"onload=1' }).error);
  assert.equal(footLinks(clean({})), "");
});
