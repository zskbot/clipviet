const safeHttps = (value) => {
  if (typeof value !== "string" || value.length > 2048) return "";
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
};

/**
 * Parse AppleCMS playlist syntax:
 *   route $$$ route
 *   episode#episode
 *   label$url
 * Use the final "$" delimiter as required by the supplied AppleCMS source specification.
 */
export function parseAppleCmsPlayLines(raw, playFrom = "") {
  if (typeof raw !== "string" || !raw.trim()) return [];
  const routeNames = String(playFrom || "").split("$$$");
  return raw.split("$$$").map((route, routeIndex) => ({
    lineName: routeNames[routeIndex]?.trim() || `线路${routeIndex + 1}`,
    episodes: route.split("#").filter(Boolean).flatMap((segment, episodeIndex) => {
      const separator = segment.lastIndexOf("$");
      const label = separator >= 0 ? segment.slice(0, separator).trim() : "";
      const candidate = separator >= 0 ? segment.slice(separator + 1).trim() : segment.trim();
      const url = safeHttps(candidate);
      if (!url) return [];
      return [{
        index: episodeIndex,
        routeIndex,
        name: label || `Tập ${episodeIndex + 1}`,
        url
      }];
    })
  })).filter((line) => line.episodes.length > 0);
}

/** Keep only leaf categories; parents remain available as grouping labels upstream. */
export function filterAppleCmsLeafCategories(rows) {
  const all = (Array.isArray(rows) ? rows : []).map((row) => ({
    id: Number(row?.type_id),
    parentId: Number(row?.type_pid) || 0,
    name: String(row?.type_name || "").trim()
  })).filter((item) => Number.isInteger(item.id) && item.id > 0 && item.name);
  const parentIds = new Set(all.map((item) => item.parentId).filter(Boolean));
  return all.filter((item) => item.parentId !== 0 && !parentIds.has(item.id));
}

export function appleCmsProviderUid(providerId, vodId) {
  const source = String(providerId || "").trim();
  const id = String(vodId ?? "").trim();
  return source && id ? source + ":" + id : "";
}
