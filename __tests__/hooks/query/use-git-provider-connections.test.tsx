import React from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useGitProviderHosts } from "#/hooks/query/use-git-provider-connections";

const mocks = vi.hoisted(() => ({
  kind: "local" as "local" | "cloud",
  settings: {} as Record<string, unknown>,
}));

vi.mock("#/contexts/active-backend-context", () => ({
  useActiveBackend: () => ({
    backend: { id: "test-backend", kind: mocks.kind },
    orgId: null,
  }),
}));

vi.mock("#/hooks/query/use-settings", () => ({
  useSettings: () => ({ data: mocks.settings }),
}));

function wrapper({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      {children}
    </QueryClientProvider>
  );
}

beforeEach(() => {
  mocks.kind = "local";
  mocks.settings = {};
});

describe("useGitProviderHosts", () => {
  it("reads a local provider's instance URL from the setting", () => {
    mocks.settings = {
      git_provider_instances: { gitlab: "https://git.example.com/prefix" },
    };

    const { result } = renderHook(() => useGitProviderHosts(), { wrapper });

    expect(result.current.hosts.gitlab).toBe("https://git.example.com/prefix");
  });

  it("keeps the cloud instance's reported host", () => {
    mocks.kind = "cloud";
    mocks.settings = {
      provider_tokens_set: { gitlab: "https://cloud.example.com" },
      git_provider_instances: { gitlab: "https://local.example.com" },
    };

    const { result } = renderHook(() => useGitProviderHosts(), { wrapper });

    expect(result.current.hosts.gitlab).toBe("https://cloud.example.com");
  });

  it("ignores an empty setting entry", () => {
    mocks.settings = { git_provider_instances: { gitlab: null } };

    const { result } = renderHook(() => useGitProviderHosts(), { wrapper });

    expect(result.current.hosts.gitlab).toBeUndefined();
  });
});
