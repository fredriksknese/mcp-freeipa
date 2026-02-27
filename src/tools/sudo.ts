import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { FreeIPAClient, extractScalar } from "../freeipa-client.js";

function toolResult(text: string, isError = false) {
  return { content: [{ type: "text" as const, text }], isError };
}

function normalizeSudoRule(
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
    // On which hosts
    memberHost: arr("memberhost_host"),
    memberHostGroup: arr("memberhost_hostgroup"),
    // What commands
    allowCommand: arr("memberallowcmd_sudocmd"),
    allowCommandGroup: arr("memberallowcmd_sudocmdgroup"),
    denyCommand: arr("memberdenycmd_sudocmd"),
    denyCommandGroup: arr("memberdenycmd_sudocmdgroup"),
    // As which user/group
    runAsUser: arr("ipasudorunas_user"),
    runAsGroup: arr("ipasudorunas_group"),
    // Options
    options: arr("ipasudoopt"),
    // Scope flags
    hostCategory: scalar("hostcategory"),
    userCategory: scalar("usercategory"),
    cmdCategory: scalar("cmdcategory"),
    runAsUserCategory: scalar("ipasudorunasusercategory"),
    runAsGroupCategory: scalar("ipasudorunasgroupcategory"),
  };
}

export function registerSudoTools(server: McpServer, client: FreeIPAClient) {
  // ── List Sudo Rules ──────────────────────────────────────────────────
  server.tool(
    "list_sudo_rules",
    "List all sudo rules defined in FreeIPA. Returns who each rule applies to, which hosts, and what commands are allowed or denied.",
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
        const rules = await client.find("sudorule_find", [], options);
        const normalized = rules.map(normalizeSudoRule);
        return toolResult(JSON.stringify(normalized, null, 2));
      } catch (error) {
        return toolResult(`Error listing sudo rules: ${error}`, true);
      }
    },
  );

  // ── Get Sudo Rule ────────────────────────────────────────────────────
  server.tool(
    "get_sudo_rule",
    "Get detailed information about a specific FreeIPA sudo rule by its name.",
    {
      cn: z
        .string()
        .describe("The common name (cn) of the sudo rule to retrieve"),
    },
    async ({ cn }) => {
      try {
        const rule = await client.show("sudorule_show", [cn], { all: true });
        const normalized = normalizeSudoRule(rule);
        return toolResult(JSON.stringify(normalized, null, 2));
      } catch (error) {
        return toolResult(
          `Error getting sudo rule '${cn}': ${error}`,
          true,
        );
      }
    },
  );
}
