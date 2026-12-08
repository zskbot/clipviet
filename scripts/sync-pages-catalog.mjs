import { access, readFile } from "node:fs/promises";
import { Script } from "node:vm";
import { spawnSync } from "node:child_process";

const CATALOG_API_BASE = "https://clipviet-catalog-api-preview.huynhthuongg2505-f9b.workers.dev";
const REQUIRED_CATALOG_FILES = ["site/app.js", "site/browse/browse.js"];

const contractTests = spawnSync(process.execPath, [
  "--test",
  "tests/jasna-integration.test.mjs",
  "tests/maccms-provider.test.mjs",
  "tests/provider-registry-rights-migration.test.mjs",
  "tests/video-rights-importer.test.mjs"
], { encoding: "utf8", timeout: 30000 });
if (contractTests.stdout) process.stdout.write(contractTests.stdout);
if (contractTests.stderr) process.stderr.write(contractTests.stderr);
if (contractTests.error || contractTests.status !== 0) {
  throw new Error("Preview contract tests failed; refusing to publish the Pages build.");
}

for (const path of REQUIRED_CATALOG_FILES) {
  const source = await readFile(path, "utf8");
  if (!source.includes(CATALOG_API_BASE)) {
    throw new Error("Refusing Pages build: " + path + " is not connected to the live AppleCMS catalog Worker.");
  }
  if (source.includes("../data/catalog.json")) {
    throw new Error("Refusing Pages build: " + path + " still depends on the retired static catalog.");
  }
}

const playerPage = await readFile("site/watch/source.html", "utf8");
const playerSource = await readFile("site/watch/source-player.js", "utf8");
const featuredPlayer = await readFile("site/player-controls.js", "utf8");
new Script(playerSource, { filename: "site/watch/source-player.js" });
new Script(featuredPlayer.replace(/^export\\s+\\{[^}]+\\};?\\s*$/m, ""), { filename: "site/player-controls.js" });

if (!playerSource.includes(CATALOG_API_BASE) ||
    !playerSource.includes("/api/providers/") ||
    !playerSource.includes("function isPlaybackAvailable") ||
    !playerSource.includes('url.protocol === "https:"')) {
  throw new Error("Refusing Pages build: direct source player is not wired to provider HLS/MP4 URLs.");
}
if (!featuredPlayer.includes("function hasPlayableSource") ||
    !featuredPlayer.includes('parsed.protocol !== "https:"')) {
  throw new Error("Refusing Pages build: featured player must accept real HTTPS streams and reject unsafe URLs.");
}
if (!playerPage.includes('id="play-now"') || !playerPage.includes('id="diagnostics"')) {
  throw new Error("Refusing Pages build: player controls are missing.");
}
if (playerSource.includes("PLAYBACK_API") ||
    playerSource.includes("rightsVerified === true") ||
    playerSource.includes('rightsStatus === "APPROVED"') ||
    playerSource.includes("playbackRightsApproved === true")) {
  throw new Error("Refusing Pages build: the browser player still contains an application-level playback approval gate.");
}

try {
  await access("site/data/catalog.json");
  throw new Error("Refusing Pages build: stale site/data/catalog.json exists. Runtime Worker API is the only catalog source.");
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}

console.log(JSON.stringify({
  mode: "direct-provider-catalog-and-playback",
  catalogApiBase: CATALOG_API_BASE,
  catalogFilesVerified: REQUIRED_CATALOG_FILES,
  playbackFilesVerified: ["site/watch/source-player.js", "site/player-controls.js"],
  playerFormats: ["HLS", "MP4", "WebM"],
  appApprovalGate: "removed",
  result: "PASS"
}, null, 2));
console.log("Preview build verifies provider-returned stream URLs and secure HTTPS handling. Actual playback still requires a real browser/device smoke test.");
