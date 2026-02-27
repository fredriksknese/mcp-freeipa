import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { FreeIPAClient, extractScalar } from "../freeipa-client.js";

function toolResult(text: string, isError = false) {
  return { content: [{ type: "text" as const, text }], isError };
}

function normalizeHbacRule(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const scalar = (key: string) => extractScalar(raw[key]);
  const arr = (key: string): unknown[] =>
    Array.isArray(raw[key]) ? (raw[key] as unknown[]) : [];

  return {
    cn: scalar("cn"),
    description: scalar("description"),
    enabled: scalar("ipaenabledflag") !== false && scalar("ipaenabledflag") !== "FALSE",
    // Who the rule applies to
    memberUser: arr("memberuser_user"),
    memberGroup: arr("memberuser_group"),
    userCategory: scalar("usercategory"),
    // Which hosts
    memberHost: arr("memberhost_host"),
    memberHostGroup: arr("memberhost_hostgroup"),
    hostCategory: scalar("hostcategory"),
    // Which services
    memberService: arr("memberservice_hbacsvc"),
    memberServiceGroup: arr("memberservice_hbacsvcgroup"),
    serviceCategory: scalar("servicecategory"),
    // Source hosts (deprecated but may still be present)
    sourceHost: arr("sourcehost_host"),
    sourceHostGroup: arr("sourcehost_hostgroup"),
    sourceHostCategory: scalar("sourcehostcategory"),
  };
}

export function registerHbacTools(server: McpServer, client: FreeIPAClient) {
  // ── List HBAC Rules ──────────────────────────────────────────────────
  server.tool(
    "list_hbac_rules",
    "List all Host-Based Access Control (HBAC) rules in FreeIPA. HBAC rules control which users can access which hosts and services.",
    {
      cn: z
        .string()
        .optional()
        .describe("Filter by rule name (cn) — substring match"),
    },
    async ({ cn }) => {
      const options: Record<string, unknown> = { all: true };
      if (cn) options["cn"] = cn;

      try {
        const rules = await client.find("hbacrule_find", [], options);
        const normalized = rules.map(normalizeHbacRule);
        return toolResult(JSON.stringify(normalized, null, 2));
      } catch (error) {
        return toolResult(`Error listing HBAC rules: ${error}`, true);
      }
    },
  );

  // ── Get HBAC Rule ────────────────────────────────────────────────────
  server.tool(
    "get_hbac_rule",
    "Get detailed information about a specific FreeIPA HBAC rule by its name.",
    {
      cn: z
        .string()
        .describe("The common name (cn) of the HBAC rule to retrieve"),
    },
    async ({ cn }) => {
      try {
        const rule = await client.show("hbacrule_show", [cn], { all: true });
        const normalized = normalizeHbacRule(rule);
        return toolResult(JSON.stringify(normalized, null, 2));
      } catch (error) {
        return toolResult(
          `Error getting HBAC rule '${cn}': ${error}`,
          true,
        );
      }
    },
  );
}
