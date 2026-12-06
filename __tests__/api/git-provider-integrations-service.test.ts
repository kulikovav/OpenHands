import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Backend } from "#/api/backend-registry/types";
import {
  __resetActiveStoreForTests,
  setActiveSelection,
  setRegisteredBackends,
} from "#/api/backend-registry/active-store";
import {
  disconnectGitProvider,
  listGitProviderConnections,
  saveProviderHost,
  saveProviderToken,
  validateProviderInstanceUrl,
} from "#/api/git-provider-integrations-service";
import type { CustomSecretWithoutValue } from "#/api/secrets-service.types";

const { mockDeleteSecret, mockGetMiscSettings, mockSaveMiscSettings } =
  vi.hoisted(() => ({
    mockDeleteSecret: vi.fn(),
    mockGetMiscSettings: vi.fn(),
    mockSaveMiscSettings: vi.fn(),
  }));

vi.mock("#/api/secrets-service", () => ({
  SecretsService: {
    getSecretsOrThrow: vi.fn(),
    createSecret: vi.fn(),
    updateSecret: vi.fn(),
    deleteSecret: mockDeleteSecret,
  },
}));

vi.mock("#/api/settings-service/settings-service.api", () => ({
  default: {
    getMiscSettings: mockGetMiscSettings,
    saveMiscSettings: mockSaveMiscSettings,
  },
}));

import { SecretsService } from "#/api/secrets-service";

const localBackend: Backend = {
  id: "local",
  name: "Local",
  host: "http://127.0.0.1:8000",
  apiKey: "",
  kind: "local",
};

type MockedFn = ReturnType<typeof vi.fn>;

function setStoredSecrets(entries: CustomSecretWithoutValue[]): void {
  (SecretsService.getSecretsOrThrow as MockedFn).mockResolvedValue(entries);
}

beforeEach(() => {
  window.localStorage.clear();
  __resetActiveStoreForTests();
  setRegisteredBackends([localBackend]);
  setActiveSelection({ backendId: localBackend.id });
  vi.resetAllMocks();
  mockGetMiscSettings.mockResolvedValue({});
  mockSaveMiscSettings.mockResolvedValue(true);
  setStoredSecrets([]);
  (SecretsService.createSecret as MockedFn).mockResolvedValue(undefined);
  (SecretsService.updateSecret as MockedFn).mockResolvedValue(undefined);
  mockDeleteSecret.mockResolvedValue(undefined);
});

afterEach(() => {
  __resetActiveStoreForTests();
});

describe("listGitProviderConnections", () => {
  it("reads the instance URL from the settings, not a secret", async () => {
    setStoredSecrets([
      { name: "GITLAB_TOKEN", description: "self-hosted" },
      { name: "GITLAB_HOST" },
    ]);
    mockGetMiscSettings.mockResolvedValue({
      git_providers: { gitlab: "https://git.uzum.io" },
    });

    await expect(listGitProviderConnections()).resolves.toContainEqual({
      provider: "gitlab",
      isConnected: true,
      host: "https://git.uzum.io",
    });
  });

  it("reports no host when only the legacy host secret remains", async () => {
    setStoredSecrets([{ name: "GITLAB_TOKEN" }, { name: "GITLAB_HOST" }]);

    await expect(listGitProviderConnections()).resolves.toContainEqual({
      provider: "gitlab",
      isConnected: true,
      host: null,
    });
  });

  it("resolves a token saved under either name spelling", async () => {
    setStoredSecrets([{ name: "github_token" }]);

    await expect(listGitProviderConnections()).resolves.toContainEqual({
      provider: "github",
      isConnected: true,
      host: null,
    });
  });
});

describe("saveProviderToken", () => {
  it("creates the secret under the uppercase convention when absent", async () => {
    setStoredSecrets([]);

    await saveProviderToken("gitlab", " glpat-value ");

    expect(SecretsService.createSecret).toHaveBeenCalledWith(
      "GITLAB_TOKEN",
      "glpat-value",
    );
    expect(SecretsService.updateSecret).not.toHaveBeenCalled();
  });

  it("rotates a stored token keeping its stored name and description", async () => {
    setStoredSecrets([{ name: "gitlab_token", description: "Uzum GitLab" }]);

    await saveProviderToken("gitlab", "glpat-next");

    expect(SecretsService.updateSecret).toHaveBeenCalledWith(
      "gitlab_token",
      "gitlab_token",
      "Uzum GitLab",
      "glpat-next",
    );
    expect(SecretsService.createSecret).not.toHaveBeenCalled();
  });

  it("refuses to rotate when two spellings of the name exist", async () => {
    setStoredSecrets([
      { name: "gitlab_token", description: "stale" },
      { name: "GITLAB_TOKEN", description: "current" },
    ]);

    await expect(saveProviderToken("gitlab", "glpat-next")).rejects.toThrow(
      /differ only in case/,
    );
    expect(SecretsService.updateSecret).not.toHaveBeenCalled();
    expect(SecretsService.createSecret).not.toHaveBeenCalled();
  });

  it("rejects an empty token", async () => {
    setStoredSecrets([]);

    await expect(saveProviderToken("gitlab", "   ")).rejects.toThrow();
    expect(SecretsService.createSecret).not.toHaveBeenCalled();
  });
});

describe("validateProviderInstanceUrl", () => {
  it("canonicalizes the scheme, host, port, and path", () => {
    expect(
      validateProviderInstanceUrl(" https://Git.Example.COM:8443/prefix/ "),
    ).toBe("https://git.example.com:8443/prefix");
  });

  it("returns null for a blank value", () => {
    expect(validateProviderInstanceUrl("  ")).toBeNull();
  });

  it.each([
    "git.example.com",
    "ftp://git.example.com",
    "https://user:token@git.example.com",
    "https://git.example.com?x=1",
    "https://git.example.com#fragment",
  ])("rejects %s", (value) => {
    expect(() => validateProviderInstanceUrl(value)).toThrow();
  });
});

describe("saveProviderHost", () => {
  it("writes the instance URL as a settings diff", async () => {
    await saveProviderHost("gitlab", " https://git.uzum.io/ ");

    expect(mockSaveMiscSettings).toHaveBeenCalledWith({
      git_providers: { gitlab: "https://git.uzum.io" },
    });
    expect(SecretsService.createSecret).not.toHaveBeenCalled();
  });

  it("clears only the named provider with a nested null", async () => {
    mockGetMiscSettings.mockResolvedValue({
      git_providers: {
        github: "https://ghe.example.com",
        gitlab: "https://git.uzum.io",
      },
    });

    await saveProviderHost("gitlab", "  ");

    expect(mockSaveMiscSettings).toHaveBeenCalledWith({
      git_providers: { gitlab: null, github: "https://ghe.example.com" },
    });
  });

  it("keeps a blank no-op silent when no setting exists", async () => {
    await saveProviderHost("gitlab", "  ");

    expect(mockSaveMiscSettings).not.toHaveBeenCalled();
  });

  it("rejects an invalid URL before writing", async () => {
    await expect(saveProviderHost("gitlab", "git.uzum.io")).rejects.toThrow();

    expect(mockSaveMiscSettings).not.toHaveBeenCalled();
  });

  it("removes the legacy host secret once the setting reads back", async () => {
    setStoredSecrets([{ name: "GITLAB_HOST" }]);
    mockGetMiscSettings.mockResolvedValueOnce({}).mockResolvedValueOnce({
      git_providers: { gitlab: "https://git.uzum.io" },
    });

    await saveProviderHost("gitlab", "https://git.uzum.io");

    expect(mockDeleteSecret).toHaveBeenCalledWith("GITLAB_HOST");
  });

  it("keeps the legacy host secret when the setting did not read back", async () => {
    setStoredSecrets([{ name: "GITLAB_HOST" }]);
    mockGetMiscSettings
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ git_providers: {} });

    await saveProviderHost("gitlab", "https://git.uzum.io");

    expect(mockDeleteSecret).not.toHaveBeenCalled();
  });

  it("keeps an ambiguous legacy pair for the operator to resolve", async () => {
    setStoredSecrets([{ name: "GITLAB_HOST" }, { name: "gitlab_host" }]);
    mockGetMiscSettings.mockResolvedValueOnce({}).mockResolvedValueOnce({
      git_providers: { gitlab: "https://git.uzum.io" },
    });

    await saveProviderHost("gitlab", "https://git.uzum.io");

    expect(mockDeleteSecret).not.toHaveBeenCalled();
  });
});

describe("disconnectGitProvider", () => {
  it("deletes the token, the legacy host secret, and the setting", async () => {
    setStoredSecrets([{ name: "GITLAB_TOKEN" }, { name: "GITLAB_HOST" }]);
    mockGetMiscSettings
      .mockResolvedValueOnce({
        git_providers: { gitlab: "https://git.uzum.io" },
      })
      .mockResolvedValueOnce({ git_providers: {} });

    await disconnectGitProvider("gitlab");

    expect(mockDeleteSecret).toHaveBeenCalledTimes(2);
    expect(mockDeleteSecret).toHaveBeenCalledWith("GITLAB_TOKEN");
    expect(mockDeleteSecret).toHaveBeenCalledWith("GITLAB_HOST");
    expect(mockSaveMiscSettings).toHaveBeenCalledWith({
      git_providers: { gitlab: null },
    });
  });

  it("refuses to disconnect when two spellings of the name exist", async () => {
    setStoredSecrets([{ name: "gitlab_token" }, { name: "GITLAB_TOKEN" }]);

    await expect(disconnectGitProvider("gitlab")).rejects.toThrow(
      /differ only in case/,
    );
    expect(mockDeleteSecret).not.toHaveBeenCalled();
  });
});
