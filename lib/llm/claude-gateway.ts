// Dashboard values can retain .env quotes and a copied literal newline suffix.
// Never strip characters inside a credential or change the configured host.
function setting(raw?: string) {
  const value = raw?.trim().replace(/(?:\\r\\n|\\n)$/, '').trim();
  if (value && value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.endsWith(value[0])) {
    return value.slice(1, -1).trim();
  }
  return value;
}

/** One gateway configuration for tagging, event extraction, chat and requested drafts.
 * Never combine credentials from two environments. A partial new configuration
 * disables this tier until it is complete. Direct Anthropic and NVIDIA settings
 * belong to separate clients and are never used as gateway credentials.
 */
export function claudeGatewayConfig(env: NodeJS.ProcessEnv = process.env) {
  const prefix = setting(env.CLAUDE_GATEWAY_PREFIX) || 'CLAUDE_GATEWAY';
  // All callers add their own Authorization scheme and completion path.
  const key = setting(env[prefix + '_API_KEY'])?.replace(/^Bearer[ \t]+/i, '');
  const baseUrl = setting(env[prefix + '_BASE_URL'])?.replace(/\/chat\/completions\/*$/, '');
  return {
    apiKey: key && /^[!-~]+$/.test(key) && !/^Bearer$/i.test(key) ? key : undefined,
    baseUrl,
    model: setting(env[prefix + '_MODEL']),
  };
}

export function isLegacyGateway(url: URL) {
  return /(?:^|[.-])beta(?:[.-]|$)/i.test(url.hostname);
}
