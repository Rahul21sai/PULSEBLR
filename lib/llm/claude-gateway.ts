/** One gateway configuration for tagging, event extraction and requested drafts.
 * Never combine credentials from two environments. A partial new configuration
 * disables this tier until it is complete. Direct Anthropic and NVIDIA settings
 * belong to separate clients and are never used as gateway credentials.
 */
export function claudeGatewayConfig(env: NodeJS.ProcessEnv = process.env) {
  const prefix = env.CLAUDE_GATEWAY_PREFIX?.trim() || 'CLAUDE_GATEWAY';
  return {
    apiKey: env[prefix + '_API_KEY']?.trim(),
    baseUrl: env[prefix + '_BASE_URL']?.trim(),
    model: env[prefix + '_MODEL']?.trim(),
  };
}
