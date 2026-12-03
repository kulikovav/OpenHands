import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SettingsService from "#/api/settings-service/settings-service.api";
import {
  __resetActiveStoreForTests,
  setActiveSelection,
  setRegisteredBackends,
} from "#/api/backend-registry/active-store";
import { __resetHealthStoreForTests } from "#/api/backend-registry/health-store";
import type { Backend } from "#/api/backend-registry/types";
import { ActiveBackendProvider } from "#/contexts/active-backend-context";
import { MOCK_DEFAULT_USER_SETTINGS } from "#/mocks/handlers";
import RuntimeSettingsScreen from "#/routes/runtime-settings";
import type { SettingsValue } from "#/types/settings";

const mockUseConversationWorkspace = vi.hoisted(() => vi.fn());
vi.mock("#/hooks/query/use-conversation-workspace", () => ({
  useConversationWorkspace: () => mockUseConversationWorkspace(),
}));

vi.mock("#/hooks/query/use-discovered-backends", () => ({
  useDiscoveredBackends: () => ({
    data: [],
    isLoading: false,
    isError: false,
  }),
}));

const RUNTIME_OPTION_IDS = [
  "sdk-settings-worktree_base",
  "sdk-settings-worktree_base_ref",
  "sdk-settings-worktree_branch_prefix",
  "sdk-settings-container_memory",
  "sdk-settings-container_cpus",
  "sdk-settings-container_browser",
];

async function renderRuntimeOptions(
  conversationSettings: Record<string, SettingsValue>,
) {
  vi.spyOn(SettingsService, "getSettings").mockResolvedValue({
    ...MOCK_DEFAULT_USER_SETTINGS,
    conversation_settings: conversationSettings,
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(<RuntimeSettingsScreen />, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>
        <ActiveBackendProvider>{children}</ActiveBackendProvider>
      </QueryClientProvider>
    ),
  });
  await screen.findByTestId("sdk-settings-default_runtime");
  return RUNTIME_OPTION_IDS.filter((id) => screen.queryByTestId(id));
}

const localBackend: Backend = {
  id: "local-1",
  name: "Local 1",
  host: "http://localhost:9000",
  apiKey: "k",
  kind: "local",
};

const cloudBackend: Backend = {
  id: "cloud-1",
  name: "Production",
  host: "https://app.all-hands.dev",
  apiKey: "k",
  kind: "cloud",
};

describe("RuntimeSettingsScreen", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    __resetHealthStoreForTests();
    __resetActiveStoreForTests();
    mockUseConversationWorkspace.mockReturnValue({
      dockerSelectable: true,
      governed: false,
      serverInfoLoading: false,
    });
  });

  afterEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    __resetHealthStoreForTests();
    __resetActiveStoreForTests();
  });

  it("shows the backends configuration on a local backend", async () => {
    setRegisteredBackends([localBackend]);
    setActiveSelection({ backendId: localBackend.id });

    await renderRuntimeOptions({ default_runtime: "local" });

    expect(screen.getByTestId("backends-settings-section")).toBeInTheDocument();
  });

  it("hides the backends configuration on a cloud backend", async () => {
    setRegisteredBackends([cloudBackend]);
    setActiveSelection({ backendId: cloudBackend.id });

    await renderRuntimeOptions({ default_runtime: "local" });

    expect(
      screen.queryByTestId("backends-settings-section"),
    ).not.toBeInTheDocument();
  });

  it.each<[string, Record<string, SettingsValue>, string[]]>([
    ["local", { default_runtime: "local" }, []],
    [
      "worktree",
      { default_runtime: "worktree" },
      ["sdk-settings-worktree_base", "sdk-settings-worktree_branch_prefix"],
    ],
    [
      "worktree from a ref",
      { default_runtime: "worktree", worktree_base: "ref" },
      [
        "sdk-settings-worktree_base",
        "sdk-settings-worktree_base_ref",
        "sdk-settings-worktree_branch_prefix",
      ],
    ],
    [
      "docker",
      { default_runtime: "docker" },
      [
        "sdk-settings-container_memory",
        "sdk-settings-container_cpus",
        "sdk-settings-container_browser",
      ],
    ],
  ])("shows only the %s runtime's options", async (_, settings, expected) => {
    expect(await renderRuntimeOptions(settings)).toEqual(expected);
  });

  describe("on a control-plane backend", () => {
    beforeEach(() => {
      mockUseConversationWorkspace.mockReturnValue({
        dockerSelectable: false,
        executionDisabled: true,
        governed: false,
        serverInfoLoading: false,
      });
    });

    it("explains that the backend does not run conversations", async () => {
      setRegisteredBackends([localBackend]);
      setActiveSelection({ backendId: localBackend.id });
      vi.spyOn(SettingsService, "getSettings").mockResolvedValue({
        ...MOCK_DEFAULT_USER_SETTINGS,
        conversation_settings: { default_runtime: "local" },
      });
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });

      render(<RuntimeSettingsScreen />, {
        wrapper: ({ children }) => (
          <QueryClientProvider client={queryClient}>
            <ActiveBackendProvider>{children}</ActiveBackendProvider>
          </QueryClientProvider>
        ),
      });

      expect(
        await screen.findByTestId("runtime-execution-disabled"),
      ).toBeInTheDocument();
      expect(
        screen.queryByTestId("sdk-settings-default_runtime"),
      ).not.toBeInTheDocument();
      expect(
        screen.getByTestId("backends-settings-section"),
      ).toBeInTheDocument();
    });
  });

  describe("on a governed backend", () => {
    beforeEach(() => {
      mockUseConversationWorkspace.mockReturnValue({
        dockerSelectable: false,
        governed: true,
        serverInfoLoading: false,
      });
    });

    it("shows a disabled OpenShell runtime and hides the other choices", async () => {
      await renderRuntimeOptions({ default_runtime: "local" });

      const runtime = screen.getByTestId("sdk-settings-default_runtime");
      expect(runtime).toBeDisabled();
      expect(runtime).toHaveValue("SETTINGS$RUNTIME_GOVERNED_OPENSHELL");
      expect(
        screen.getByText("SETTINGS$RUNTIME_GOVERNED_DESCRIPTION"),
      ).toBeInTheDocument();
      expect(
        screen.queryByTestId("runtime-docker-unavailable"),
      ).not.toBeInTheDocument();
    });

    it("keeps the runtime out of the save payload", async () => {
      await renderRuntimeOptions({ default_runtime: "local" });

      expect(screen.getByTestId("save-button")).toBeDisabled();
    });
  });

  describe("on a server that cannot run Docker", () => {
    beforeEach(() => {
      mockUseConversationWorkspace.mockReturnValue({
        dockerSelectable: false,
        serverInfoLoading: false,
      });
    });

    it("does not offer Docker as the default runtime", async () => {
      await renderRuntimeOptions({ default_runtime: "local" });
      await userEvent.click(screen.getByTestId("sdk-settings-default_runtime"));
      expect(
        screen.getAllByRole("option").map((option) => option.textContent),
      ).toEqual([
        "SCHEMA$DEFAULT_RUNTIME$CHOICE$LOCAL",
        "SCHEMA$DEFAULT_RUNTIME$CHOICE$WORKTREE",
      ]);
      expect(
        screen.queryByTestId("runtime-docker-unavailable"),
      ).not.toBeInTheDocument();
    });

    it("hides the container options and explains a saved Docker default", async () => {
      expect(await renderRuntimeOptions({ default_runtime: "docker" })).toEqual(
        [],
      );
      expect(
        screen.getByTestId("runtime-docker-unavailable"),
      ).toBeInTheDocument();
    });
  });
});
