import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useSaveGitProviderConnection } from "#/hooks/mutation/use-save-git-provider-connection";
import { SETTINGS_QUERY_KEYS } from "#/hooks/query/query-keys";

const mocks = vi.hoisted(() => ({
  saveProviderHost: vi.fn(),
  saveProviderToken: vi.fn(),
}));

vi.mock("#/api/git-provider-integrations-service", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("#/api/git-provider-integrations-service")
    >();
  return {
    ...actual,
    saveProviderHost: mocks.saveProviderHost,
    saveProviderToken: mocks.saveProviderToken,
  };
});

vi.mock("#/utils/custom-toast-handlers", () => ({
  displaySuccessToast: vi.fn(),
  displayErrorToast: vi.fn(),
}));

let queryClient: QueryClient;
function wrapper({ children }: { children: React.ReactNode }) {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.saveProviderHost.mockResolvedValue(undefined);
  mocks.saveProviderToken.mockResolvedValue(undefined);
});

describe("useSaveGitProviderConnection", () => {
  it("writes the instance URL setting and not a host secret", async () => {
    const { result } = renderHook(() => useSaveGitProviderConnection(), {
      wrapper,
    });
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");

    result.current.mutate({
      provider: "gitlab",
      token: "",
      host: "https://git.example.com",
      savedHost: null,
    });

    await waitFor(() =>
      expect(mocks.saveProviderHost).toHaveBeenCalledWith(
        "gitlab",
        "https://git.example.com",
      ),
    );
    expect(mocks.saveProviderToken).not.toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: SETTINGS_QUERY_KEYS.all,
    });
  });

  it("does not rewrite an unchanged instance URL", async () => {
    const { result } = renderHook(() => useSaveGitProviderConnection(), {
      wrapper,
    });

    result.current.mutate({
      provider: "gitlab",
      token: "glpat-new",
      host: "https://git.example.com/",
      savedHost: "https://git.example.com",
    });

    await waitFor(() =>
      expect(mocks.saveProviderToken).toHaveBeenCalledWith(
        "gitlab",
        "glpat-new",
      ),
    );
    expect(mocks.saveProviderHost).not.toHaveBeenCalled();
  });

  it("does not write the token when the instance URL is rejected", async () => {
    const { result } = renderHook(() => useSaveGitProviderConnection(), {
      wrapper,
    });

    result.current.mutate({
      provider: "gitlab",
      token: "glpat-new",
      host: "git.example.com",
      savedHost: null,
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(mocks.saveProviderToken).not.toHaveBeenCalled();
    expect(mocks.saveProviderHost).not.toHaveBeenCalled();
  });
});
