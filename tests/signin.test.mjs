import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { get, noData } from "../tools/watch.mjs";

test("401 signin помечается, прочие 401 — нет", async () => {
  const srv = http.createServer((q, r) => { r.statusCode = 401; r.end(q.url === "/a" ? '{"code":"signin"}' : "{}"); });
  await new Promise((ok) => srv.listen(0, ok));
  const base = `http://127.0.0.1:${srv.address().port}`;
  await assert.rejects(get(base + "/a"), (e) => e.signin === true);
  await assert.rejects(get(base + "/b"), (e) => !e.signin);
  srv.close();
});

test("noData: строка один раз, код 0", () => {
  const st = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "nd-")), "s");
  const out = [];
  assert.equal(noData(st, (t) => out.push(t)), 0);
  assert.equal(noData(st, (t) => out.push(t)), 0);
  assert.equal(out.length, 1);
});
