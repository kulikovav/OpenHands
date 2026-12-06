import { SecretsService } from "#/api/secrets-service";
import type { CustomSecretWithoutValue } from "#/api/secrets-service.types";
import SettingsService from "#/api/settings-service/settings-service.api";
import {
  GIT_PROVIDER_INTEGRATIONS,
  gitProviderIntegration,
  type GitProviderIntegration,
} from "#/constants/git-provider-integrations";
import type { Provider } from "#/types/settings";
import {
  findSecretIgnoringCase,
  findSecretsIgnoringCase,
} from "#/utils/secret-name";

/**
 * Git provider connections adapted from the OpenHands Enterprise git settings
 * page: per provider a token secret and an instance URL. The token
 * authenticates the automation clone; the URL tells the agent server which
 * instance the provider serves, so the agent can name its host to the CLI. The
 * token is read by name and case-insensitively, because the SDK looks its
 * provider tokens up under the provider-name spelling (`gitlab_token`).
 *
 * The instance URL is not a credential. It lives in the agent-server's
 * `misc_settings.git_providers`, never in the secrets store, so the agent can
 * see the host and the SDK's output masking never hides repository links.
 *
 * Callers gate this on a local backend: a cloud backend manages its git
 * providers on the cloud instance, and its `provider_tokens_set` already
 * carries the hosts.
 */
export interface GitProviderConnection {
  provider: Provider;
  /** The token secret exists in the store, under either name spelling. */
  isConnected: boolean;
  host: string | null;
}

function requireIntegration(provider: Provider): GitProviderIntegration {
  const integration = gitProviderIntegration(provider);
  if (!integration) {
    throw new Error(`Unknown git provider: ${provider}`);
  }
  return integration;
}

async function findStoredSecret(
  name: string,
): Promise<CustomSecretWithoutValue | null> {
  const secrets = await SecretsService.getSecretsOrThrow();
  const matches = findSecretsIgnoringCase(secrets, name);
  if (matches.length > 1) {
    // Rotating or removing one of them would leave the clone reading the
    // other spelling, so every write refuses until the store is unambiguous.
    throw new Error(
      `Multiple secrets named "${name.trim().toUpperCase()}" differ only in case; remove or rename the duplicates first.`,
    );
  }
  return matches[0] ?? null;
}

async function upsertStoredSecret(
  recordName: string,
  value: string,
): Promise<void> {
  const stored = await findStoredSecret(recordName);
  if (stored) {
    await SecretsService.updateSecret(
      stored.name,
      stored.name,
      stored.description,
      value,
    );
    return;
  }
  await SecretsService.createSecret(recordName, value);
}

/** The stored form of a host: trimmed, without a trailing slash. */
export function normalizeProviderHost(host: string | null | undefined): string {
  return (host ?? "").trim().replace(/\/+$/, "");
}

/**
 * Validate and canonicalize an instance URL, or null when it is blank.
 *
 * The agent server accepts only scheme, host, optional port, and optional
 * path, without a trailing slash. It rejects user information, queries, and
 * fragments because a provider instance URL has no use for them.
 */
export function validateProviderInstanceUrl(
  host: string | null | undefined,
): string | null {
  const value = normalizeProviderHost(host);
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(
      "Enter the instance URL with http:// or https:// and a host name.",
    );
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("The instance URL must start with http:// or https://.");
  }
  if (!url.hostname) {
    throw new Error("The instance URL must name a host.");
  }
  if (url.username || url.password) {
    throw new Error(
      "The instance URL must not include a user name or password.",
    );
  }
  if (url.search) {
    throw new Error("The instance URL must not include a query string.");
  }
  if (url.hash) {
    throw new Error("The instance URL must not include a fragment.");
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

export async function listGitProviderConnections(): Promise<
  GitProviderConnection[]
> {
  const [secrets, misc] = await Promise.all([
    SecretsService.getSecretsOrThrow(),
    SettingsService.getMiscSettings(),
  ]);
  const instances = misc.git_providers ?? {};
  return GIT_PROVIDER_INTEGRATIONS.map((integration) => ({
    provider: integration.provider,
    isConnected: Boolean(
      findSecretIgnoringCase(secrets, integration.tokenSecretName),
    ),
    host: instances[integration.provider] ?? null,
  }));
}

/**
 * Save the token: rotate the stored secret's value when it exists, keeping its
 * stored name and description; create it under the uppercase convention
 * otherwise.
 */
export async function saveProviderToken(
  provider: Provider,
  token: string,
): Promise<void> {
  const integration = requireIntegration(provider);
  const value = token.trim();
  if (!value) {
    throw new Error("A git provider token must not be empty.");
  }
  await upsertStoredSecret(integration.tokenSecretName, value);
}

/**
 * Save the instance URL setting, or clear it when the URL is blank.
 *
 * A blank value means "the provider's hosted service". The diff names a
 * removed provider with `null` so the deep-merge drops just that entry, and
 * leaves the other provider untouched.
 */
export async function saveProviderHost(
  provider: Provider,
  host: string,
): Promise<void> {
  const integration = requireIntegration(provider);
  const value = validateProviderInstanceUrl(host);
  const misc = await SettingsService.getMiscSettings();
  const current: Partial<Record<Provider, string>> = {};
  for (const [key, stored] of Object.entries(misc.git_providers ?? {})) {
    if (typeof stored === "string" && stored) {
      current[key as Provider] = stored;
    }
  }

  const next: Partial<Record<Provider, string>> = { ...current };
  if (value) {
    next[provider] = value;
  } else {
    delete next[provider];
  }

  const diff: Partial<Record<Provider, string | null>> = {};
  for (const key of Object.keys(current)) {
    if (!(key in next)) diff[key as Provider] = null;
  }
  Object.assign(diff, next);
  if (Object.keys(diff).length > 0) {
    await SettingsService.saveMiscSettings({ git_providers: diff });
  }
  await removeLegacyHostSecret(integration, value ?? undefined);
}

/**
 * Delete the legacy host secret once the setting holds the saved value. The
 * agent server migrates that secret at startup and skips an ambiguous or
 * invalid one; a save from this page then resolves it without a restart, so
 * the old value stops being masked in the agent output.
 */
async function removeLegacyHostSecret(
  integration: GitProviderIntegration,
  expected: string | undefined,
): Promise<void> {
  const matches = findSecretsIgnoringCase(
    await SecretsService.getSecretsOrThrow(),
    integration.legacyHostSecretName,
  );
  if (matches.length !== 1) return;
  const misc = await SettingsService.getMiscSettings();
  if ((misc.git_providers?.[integration.provider] ?? undefined) === expected) {
    await SecretsService.deleteSecret(matches[0].name);
  }
}

/**
 * Remove a provider's token and instance URL setting, and with the setting a
 * legacy host secret that is still present.
 */
export async function disconnectGitProvider(provider: Provider): Promise<void> {
  const integration = requireIntegration(provider);
  const token = await findStoredSecret(integration.tokenSecretName);
  if (token) await SecretsService.deleteSecret(token.name);
  await saveProviderHost(provider, "");
}
