import type { Provider } from "#/types/settings";

/**
 * The git providers the Settings → Integrations page manages, adapted from the
 * OpenHands Enterprise git settings page: each provider carries a token secret
 * and an instance URL.
 *
 * The token names follow the environment-variable convention; the SDK fetches
 * provider tokens by the provider-name spelling (`gitlab_token`), and the
 * agent-server image patch (`agent-server-1.61.0-token-case-insensitive.patch`)
 * makes that fetch find `GITLAB_TOKEN` too. A name in neither all-case
 * spelling stays invisible to the fetch, so the store must not keep one.
 *
 * The instance URL is not a secret. It lives in the agent-server's
 * `misc_settings.git_providers` set by the Integrations page, so the agent
 * server can name the provider's host in the conversation context and the
 * SDK's secret masking never hides repository links. The legacy host secret
 * (`GITHUB_HOST` / `GITLAB_HOST`) is only a migration source: the agent server
 * moves it into the setting at startup and deletes it.
 *
 * Bitbucket, Bitbucket Data Center and Azure DevOps stay out of the page on
 * this deployment's request. The SDK accepts them as clone providers; their
 * hosted-service URLs still auto-detect, while a URL on any other instance
 * gets no provider without a matching instance setting.
 */
export interface GitProviderIntegration {
  provider: Provider;
  tokenSecretName: string;
  /** The pre-setting secret the agent server migrates, then deletes. */
  legacyHostSecretName: string;
}

export const GIT_PROVIDER_INTEGRATIONS: readonly GitProviderIntegration[] = [
  {
    provider: "github",
    tokenSecretName: "GITHUB_TOKEN",
    legacyHostSecretName: "GITHUB_HOST",
  },
  {
    provider: "gitlab",
    tokenSecretName: "GITLAB_TOKEN",
    legacyHostSecretName: "GITLAB_HOST",
  },
];

export function gitProviderIntegration(
  provider: Provider,
): GitProviderIntegration | null {
  return (
    GIT_PROVIDER_INTEGRATIONS.find(
      (integration) => integration.provider === provider,
    ) ?? null
  );
}
