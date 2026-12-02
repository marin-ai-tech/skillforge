// Acceptance test of change `site-icon`, written by the team lead BEFORE the implementation; the executor does not
// change it. Requires `npm run build` (the server serves the built web app).
//
// The web app declares an SVG icon and the server serves it: the customer's choice (02.12.2026) is a white four-point
// spark on a rounded square of the brand color #be4a18. Negative cases: no script and no external link in the icon.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./lib/client.mjs";

let srv;

before(async () => {
  srv = await startServer({}, { prefix: "skillforge-site-icon-" });
  assert.ok(srv.up, srv.stderr);
});

after(async () => {
  if (srv?.up) await srv.stop();
});

test("the page declares the icon and the server serves it", async () => {
  const page = await (await fetch(`${srv.base}/`)).text();
  assert.match(page, /<link[^>]+rel="icon"[^>]+href="\/favicon\.svg"|<link[^>]+href="\/favicon\.svg"[^>]+rel="icon"/, "no icon link in the page");
  assert.match(page, /type="image\/svg\+xml"/);

  const r = await fetch(`${srv.base}/favicon.svg`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type") ?? "", /^image\/svg\+xml/);
  const svg = await r.text();
  assert.match(svg, /<svg[\s>]/);
  assert.match(svg, /#be4a18/i);
  assert.doesNotMatch(svg, /<script/i);
  assert.doesNotMatch(svg, /href="http/i);
});
