import { describe, expect, it } from "vitest";

import { buildAutomationFormUpdateClientTool } from "./automation-form-client-tool";
import type { DeploymentCapabilities } from "#/manifests/types";

const BASE_CAPABILITIES: DeploymentCapabilities = {
  ready: true,
  maxAutomationTimeoutSeconds: 600,
  features: [],
  eventSources: [],
  eventTypes: [],
  eventTypesBySource: {},
  triggers: {},
  triggerKinds: ["cron"],
  automationKinds: ["prompt", "custom"],
  defaultKinds: ["prompt"],
  bundleKinds: [],
};

describe("buildAutomationFormUpdateClientTool", () => {
  it("lists the deployment's execution targets in the description", () => {
    const tool = buildAutomationFormUpdateClientTool({
      ...BASE_CAPABILITIES,
      targets: [
        { id: "g1", name: "g1 governed", origin: "https://g1.example" },
      ],
    });

    expect(tool.description).toContain("targetId values");
    expect(tool.description).toContain("- g1 (g1 governed)");
    expect(tool.description).toContain(
      "Leave empty for the deployment default",
    );
  });

  it("omits the target section when the deployment lists none", () => {
    const tool = buildAutomationFormUpdateClientTool(BASE_CAPABILITIES);

    expect(tool.description).not.toContain("targetId values");
  });

  it("accepts targetId in the parameters schema", () => {
    const tool = buildAutomationFormUpdateClientTool(BASE_CAPABILITIES);
    const fields = (
      tool.parameters as {
        properties: { fields: { properties: Record<string, unknown> } };
      }
    ).properties.fields.properties;

    expect(fields.targetId).toEqual({
      type: "string",
      description: expect.stringContaining("Execution target id"),
    });
  });
});
