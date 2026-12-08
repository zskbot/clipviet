import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const api = await readFile(new URL("../functions/api/library.ts", import.meta.url), "utf8");
const page = await readFile(new URL("../site/watch/direct-player.js", import.meta.url), "utf8");
const html = await readFile(new URL("../site/watch/direct.html", import.meta.url), "utf8");
const migration = await readFile(new URL("../migrations/0001_clipviet_library.sql", import.meta.url), "utf8");

test("shared library uses existing D1 and KV bindings, not GitHub credentials", () => {
  assert.match(api, /UNIVERSAL_SOURCES_DB\?: D1Database/);
  assert.match(api, /UNIVERSAL_SOURCES\?: KVNamespace/);
  assert.doesNotMatch(api, /CLIPVIET_LIBRARY_GITHUB_TOKEN|api\.github\.com/);
  assert.doesNotMatch(page, /CLIPVIET_LIBRARY_GITHUB_TOKEN|library-admin-token|Authorization:/);
});

test("imports are bounded, HTTPS-only, and deduplicated by canonical URL", () => {
  assert.match(api, /input\.length > 100/);
  assert.match(api, /u\.protocol !== "https:"/);
  assert.match(migration, /url TEXT NOT NULL UNIQUE/);
  assert.match(api, /INSERT OR IGNORE INTO clipviet_library_videos/);
  assert.match(api, /offset \+= 10/);
  assert.match(api, /UNIVERSAL_SOURCES_DB\.batch\(statements\)/);
  assert.match(api, /Same-origin request required/);
});

test("batch, video and playback tables are created with lookup indexes", () => {
  for (const table of ["clipviet_library_videos", "clipviet_library_batches", "clipviet_library_history"]) {
    assert.match(migration, new RegExp("CREATE TABLE IF NOT EXISTS " + table));
  }
  assert.match(migration, /UNIQUE/);
  assert.match(migration, /idx_clipviet_library_history_time/);
});

test("playback history only marks actual playing as successful", () => {
  assert.match(api, /event\.event === "playing" \|\| event\.event === "ended"/);
  assert.match(api, /INSERT INTO clipviet_library_history/);
  assert.match(page, /video\.addEventListener\("playing"/);
  assert.match(page, /recordSharedPlayback\("playing"\)/);
  assert.match(page, /pendingPlaybackEvents\.push/);
  assert.match(page, /pendingPlaybackEvents\.splice\(0\)/);
});

test("player uses the shared API without asking visitors for credentials", () => {
  assert.match(page, /fetch\("\/api\/library"/);
  assert.match(html, /shared-library/);
  assert.doesNotMatch(html, /admin-token|API key|GitHub token/i);
});
