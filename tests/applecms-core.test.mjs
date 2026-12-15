import test from "node:test";
import assert from "node:assert/strict";
import { parseAppleCmsPlayLines, filterAppleCmsLeafCategories, appleCmsProviderUid } from "../lib/applecms-core.mjs";

test("AppleCMS parser splits on the final dollar delimiter as specified by the source contract", () => {
  const lines = parseAppleCmsPlayLines(
    "HD$mirror$https://cdn.example.test/a.m3u8#第二集$https://cdn.example.test/b.m3u8",
    "primary"
  );
  assert.equal(lines[0].episodes[0].url, "https://cdn.example.test/a.m3u8");
  assert.equal(lines[0].episodes[0].name, "HD$mirror");
  assert.equal(lines[0].episodes[1].name, "第二集");
});

test("AppleCMS parser preserves multiple routes and route names", () => {
  const lines = parseAppleCmsPlayLines(
    "$https://cdn.example.test/a.m3u8$$$backup$https://backup.example.test/a.m3u8",
    "main$$$backup"
  );
  assert.deepEqual(lines.map((line) => line.lineName), ["main", "backup"]);
  assert.equal(lines[0].episodes[0].name, "Tập 1");
  assert.equal(lines.length, 2);
});

test("AppleCMS parser rejects malformed and non-HTTPS media URLs", () => {
  assert.deepEqual(parseAppleCmsPlayLines("broken#bad$http://cdn.example.test/a.m3u8"), []);
});

test("AppleCMS category normalization removes parent categories with children", () => {
  const categories = filterAppleCmsLeafCategories([
    { type_id: 10, type_pid: 0, type_name: "Parent" },
    { type_id: 11, type_pid: 10, type_name: "Child" },
    { type_id: 12, type_pid: 11, type_name: "Nested parent" },
    { type_id: 13, type_pid: 12, type_name: "Leaf" }
  ]);
  assert.deepEqual(categories, [{ id: 13, parentId: 12, name: "Leaf" }]);
});

test("AppleCMS IDs are namespaced by provider", () => {
  assert.equal(appleCmsProviderUid("primary", 42), "primary:42");
  assert.notEqual(appleCmsProviderUid("primary", 42), appleCmsProviderUid("backup", 42));
});
