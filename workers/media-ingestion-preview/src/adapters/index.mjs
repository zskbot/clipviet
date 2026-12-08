// No third-party adapter is enabled by default.
// Each adapter must be separately reviewed and must:
// - use its official API/SDK and credentials held only in Worker secrets;
// - derive media URLs from the provider response, never from client input;
// - validate every URL against the exact approved provider media-host allowlist;
// - reject redirects and private/reserved IP destinations;
// - expose a bounded response stream and explicit content metadata.
// Do not add a connector until its written download + storage permission is verified.
const ADAPTERS = Object.freeze({});

export function getAdapter(connectorId) {
  return Object.prototype.hasOwnProperty.call(ADAPTERS, connectorId) ? ADAPTERS[connectorId] : null;
}
