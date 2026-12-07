#!/usr/bin/env node
import { setTimeout as delay } from "node:timers/promises";

const SOURCES = [
  { id: "souavzy", base: "https://api.souavzy.vip/api.php/provide/vod/" },
  { id: "apiyutu", base: "https://apiyutu.com/api.php/provide/vod/" },
  { id: "lbapi9", base: "https://lbapi9.com/api.php/provide/vod/" },
  { id: "slapibf", base: "https://slapibf.com/api.php/provide/vod/" },
  { id: "jipinvip1", base: "https://jipinvip1.com/api.php/provide/vod/" }
];
const TIMEOUT_MS = 15_000;
const RETRIES = 1;
const USER_AGENT = "Mozilla/5.0 (compatible; ClipViet-AppleCMS-Diagnostics/1.0)";
const SEARCH_TERM = "中文";

function summarizePayload(payload) {
  return {
    code: payload?.code ?? null,
    page: payload?.page ?? null,
    pagecount: payload?.pagecount ?? null,
    limit: payload?.limit ?? null,
    total: payload?.total ?? null,
    listCount: Array.isArray(payload?.list) ? payload.list.length : null,
    classCount: Array.isArray(payload?.class) ? payload.class.length : null,
    listFields: Array.isArray(payload?.list) && payload.list[0] && typeof payload.list[0] === "object"
      ? Object.keys(payload.list[0]).sort()
      : [],
    classFields: Array.isArray(payload?.class) && payload.class[0] && typeof payload.class[0] === "object"
      ? Object.keys(payload.class[0]).sort()
      : []
  };
}

async function requestJson(source, params) {
  const url = new URL(source.base);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && String(value) !== "") {
      url.searchParams.set(key, String(value));
    }
  }
  let lastError;
  for (let attempt = 0; attempt <= RETRIES; attempt += 1) {
    try {
      const response = await fetch(url, {
        method: "GET",
        headers: { Accept: "application/json", "User-Agent": USER_AGENT },
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      const contentType = response.headers.get("content-type") || "";
      if (!response.ok) throw new Error("HTTP_" + response.status);
      if (!/json/i.test(contentType)) {
        const body = await response.text();
        if (!body.trimStart().startsWith("{")) throw new Error("NON_JSON_CONTENT_TYPE_" + (contentType || "missing"));
        const payload = JSON.parse(body);
        if (Number(payload?.code) !== 1) throw new Error("MACCMS_CODE_" + String(payload?.code));
        return payload;
      }
      const payload = await response.json();
      if (!payload || typeof payload !== "object" || Number(payload.code) !== 1) {
        throw new Error("INVALID_MACCMS_JSON_CODE_" + String(payload?.code));
      }
      return payload;
    } catch (error) {
      lastError = error;
      if (attempt < RETRIES && (error?.name === "TimeoutError" || error?.name === "AbortError" || error instanceof TypeError)) {
        await delay(500);
        continue;
      }
      break;
    }
  }
  throw lastError || new Error("REQUEST_FAILED");
}

async function check(source, operation, params, validate, keepPayload = false) {
  const started = Date.now();
  try {
    const payload = await requestJson(source, params);
    const summary = summarizePayload(payload);
    const valid = validate(payload);
    return {
      operation,
      ...(keepPayload ? { _payload: payload } : {}),
      ok: valid.ok,
      httpAndJson: "ok",
      elapsedMs: Date.now() - started,
      ...summary,
      ...(valid.details || {}),
      ...(valid.ok ? {} : { error: valid.error || "RESPONSE_SHAPE_INVALID" })
    };
  } catch (error) {
    return {
      operation,
      ok: false,
      elapsedMs: Date.now() - started,
      error: String(error?.message || error).slice(0, 240)
    };
  }
}

async function probeSource(source) {
  const results = [];
  const categories = await check(source, "categories", { ac: "list" }, payload => ({
    ok: Array.isArray(payload.class),
    details: {
      leafCategoryCount: (() => {
        const rows = Array.isArray(payload.class) ? payload.class : [];
        const parentIds = new Set(rows.map(row => Number(row?.type_pid) || 0).filter(Boolean));
        return rows.filter(row => Number(row?.type_pid) !== 0 && !parentIds.has(Number(row?.type_id)) && row?.type_name).length;
      })()
    },
    error: "MISSING_CLASS_ARRAY"
  }), true);
  results.push(categories);
  await delay(250);

  const listing = await check(source, "catalog", { ac: "detail", pg: 1 }, payload => ({
    ok: Array.isArray(payload.list),
    details: {
      firstItemId: Array.isArray(payload.list) && payload.list[0]?.vod_id != null
        ? String(payload.list[0].vod_id)
        : null,
      firstItemHasPoster: Boolean(payload.list?.[0]?.vod_pic)
    },
    error: "MISSING_DETAIL_LIST_ARRAY"
  }));
  results.push(listing);
  await delay(250);

  const classRows = Array.isArray(categories._payload?.class) ? categories._payload.class : [];
  const parentIds = new Set(classRows.map(row => Number(row?.type_pid) || 0).filter(Boolean));
  const leaf = classRows.find(row => Number(row?.type_pid) !== 0 && !parentIds.has(Number(row?.type_id)) && row?.type_id != null) || null;
  if (leaf) {
    results.push(await check(source, "category_filter", {
      ac: "detail", t: leaf.type_id, pg: 1
    }, payload => ({
      ok: Array.isArray(payload.list),
      details: { categoryId: String(leaf.type_id), categoryName: String(leaf.type_name || "") },
      error: "MISSING_CATEGORY_RESULT_LIST"
    })));
  } else {
    results.push({ operation: "category_filter", ok: false, skipped: true, error: "NO_LEAF_CATEGORY_ID" });
  }
  await delay(250);

  results.push(await check(source, "search", {
    ac: "detail", wd: SEARCH_TERM, pg: 1
  }, payload => ({
    ok: Array.isArray(payload.list),
    details: { keyword: SEARCH_TERM },
    error: "MISSING_SEARCH_RESULT_LIST"
  })));
  await delay(250);

  const firstId = listing.firstItemId;
  if (firstId) {
    results.push(await check(source, "item_detail", {
      ac: "detail", ids: firstId
    }, payload => ({
      ok: Array.isArray(payload.list) && payload.list.some(row => String(row?.vod_id) === firstId),
      details: { requestedId: firstId },
      error: "REQUESTED_ID_NOT_RETURNED"
    })));
  } else {
    results.push({ operation: "item_detail", ok: false, skipped: true, error: "NO_CATALOG_ITEM_ID" });
  }

  delete categories._payload;
  return {
    sourceId: source.id,
    baseHost: new URL(source.base).hostname,
    overall: results.every(result => result.ok),
    operations: results
  };
}

const report = {
  generatedAt: new Date().toISOString(),
  protocol: "AppleCMS V10",
  scope: "read-only API metadata diagnostics; no media URLs fetched; no playback",
  sources: []
};
for (const source of SOURCES) {
  report.sources.push(await probeSource(source));
  await delay(300);
}
report.summary = {
  sourceCount: report.sources.length,
  healthySources: report.sources.filter(source => source.overall).length,
  operationsPassed: report.sources.reduce((sum, source) => sum + source.operations.filter(operation => operation.ok).length, 0),
  operationsTotal: report.sources.reduce((sum, source) => sum + source.operations.length, 0)
};
process.stdout.write(JSON.stringify(report, null, 2) + "\n");
if (report.summary.healthySources !== report.summary.sourceCount) process.exitCode = 1;
