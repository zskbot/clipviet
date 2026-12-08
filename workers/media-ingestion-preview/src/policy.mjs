const future = (value, now) => Number.isFinite(Date.parse(value)) && Date.parse(value) > now;

export function evaluateIngestionEligibility({ provider, connector, rights, now = Date.now() }) {
  const deny = reason => ({ allowed: false, reason });
  if (!provider || !connector || !rights) return deny("provider_connector_or_rights_missing");
  if (provider.status !== "ENABLED") return deny("provider_not_enabled");
  if (connector.status !== "APPROVED") return deny("connector_not_approved");
  if (rights.status !== "APPROVED") return deny("content_rights_not_approved");
  if (!future(provider.license_expires_at, now) || !future(rights.license_expires_at, now)) return deny("license_expired");
  if (rights.source_verified !== 1 || rights.ownership_verified !== 1 ||
      rights.performer_age_verified !== 1 || rights.performer_consent_verified !== 1) {
    return deny("provenance_age_or_consent_unverified");
  }
  if (rights.can_download !== 1 || rights.can_store !== 1) return deny("download_and_storage_rights_required");
  if (connector.playback_mode !== "owner_hosted_stream") return deny("connector_mode_not_compatible");
  let providerRegions = [], connectorRegions = [], contentRegions = [];
  try {
    providerRegions = JSON.parse(provider.media_hosts_json || "[]");
    connectorRegions = JSON.parse(connector.regions_json || "[]");
    contentRegions = JSON.parse(rights.regions_json || "[]");
  } catch { return deny("rights_or_connector_metadata_invalid"); }
  if (!Array.isArray(providerRegions) || providerRegions.length === 0 ||
      !Array.isArray(connectorRegions) || connectorRegions.length === 0 ||
      !Array.isArray(contentRegions) || contentRegions.length === 0) return deny("allowlist_or_territory_missing");
  return { allowed: true, providerId: provider.id, rightsId: rights.id, connectorId: connector.connector_id };
}

export function validateConnectorMediaUrl(value, allowedHosts) {
  if (typeof value !== "string" || !Array.isArray(allowedHosts) || !allowedHosts.length) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return null;
    if (url.hostname !== url.hostname.toLowerCase()) return null;
    if (!allowedHosts.includes(url.hostname)) return null;
    if (url.hostname === "localhost" || url.hostname.endsWith(".local") ||
        url.hostname.endsWith(".internal") || /^\d+(?:\.\d+){3}$/.test(url.hostname)) return null;
    return url;
  } catch { return null; }
}

export function enforceMediaResponse(response, maxBytes = 512 * 1024 * 1024) {
  if (!response || response.status !== 200 || response.redirected) return { allowed: false, reason: "upstream_status_or_redirect_rejected" };
  const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!["video/mp4", "video/webm", "video/quicktime", "video/x-matroska"].includes(type)) return { allowed: false, reason: "unsupported_media_type" };
  const length = Number(response.headers.get("content-length") || 0);
  if (!Number.isSafeInteger(length) || length <= 0 || length > maxBytes) return { allowed: false, reason: "media_size_missing_or_over_limit" };
  return { allowed: true, contentType: type, byteSize: length };
}
