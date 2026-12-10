import test from "node:test";
import assert from "node:assert/strict";
import { parsePlayUrls, listProviders } from "../workers/catalog-api/applecms.js";

test("catalog Worker uses shared parser and keeps route/episode groups intact", () => {
  const lines = parsePlayUrls(
    "HD$alternate$https://media.example.test/a.m3u8#Tập 2$https://media.example.test/b.m3u8$$$Backup$https://backup.example.test/a.m3u8",
    "main$$$backup"
  );
  assert.equal(lines.length, 2);
  assert.equal(lines[0].lineName, "main");
  assert.equal(lines[0].episodes[0].url, "https://media.example.test/a.m3u8");
  assert.equal(lines[0].episodes[0].name, "HD$alternate");
  assert.equal(lines[1].lineName, "backup");
  assert.equal(lines[1].episodes[0].name, "Backup");
});

test("all five providers remain PENDING_RIGHTS and are never probed without approval", () => {
  const providers = listProviders({
    APPLECMS_SOUAVZY_URL: "https://api.souavzy.vip/api.php/provide/vod/",
    APPLECMS_APIYUTU_URL: "https://apiyutu.com/api.php/provide/vod/",
    APPLECMS_LBAPI9_URL: "https://lbapi9.com/api.php/provide/vod/",
    APPLECMS_SLAPIBF_URL: "https://slapibf.com/api.php/provide/vod/",
    APPLECMS_JIPINVIP1_URL: "https://jipinvip1.com/api.php/provide/vod/"
  });
  assert.equal(providers.length, 5);
  assert.ok(providers.every(provider => provider.status === "PENDING_RIGHTS"));
  assert.ok(providers.every(provider => provider.operationalState === "NOT_CHECKED"));
});
