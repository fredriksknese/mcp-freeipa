import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { FreeIPAClient, extractScalar } from "../freeipa-client.js";

function toolResult(text: string, isError = false) {
  return { content: [{ type: "text" as const, text }], isError };
}

function normalizeGroup(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const scalar = (key: string) => extractScalar(raw[key]);
  const arr = (key: string): unknown[] =>
    Array.isArray(raw[key]) ? (raw[key] as unknown[]) : [];

  return {
    cn: scalar("cn"),
    description: scalar("description"),
    gidnumber: scalar("gidnumber"),
    member_user: arr("member_user"),
    member_group: arr("member_group"),
  };
}

export function registerGroupTools(server: McpServer, client: FreeIPAClient) {
  // ── List Groups ─────────────────────────────────────────────────────
  server.tool(
    "list_groups",
    "List groups in FreeIPA. Returns name, description, GID, and member lists.",
    {
      cn: z
        .string()
        .optional()
        .describe("Filter by group name — substring match"),
      limit: z
        .number()
        .optional()
        .default(100)
        .describe("Maximum number of groups to return (default 100)"),
    },
    async ({ cn, limit }) => {
      const options: Record<string, unknown> = {
        all: false,
        sizelimit: limit,
      };
      if (cn) options["cn"] = cn;

      try {
        const groups = await client.find("group_find", [], options);
        const normalized = groups.map(normalizeGroup);
        return toolResult(JSON.stringify(normalized, null, 2));
      } catch (error) {
        return toolResult(`Error listing groups: ${error}`, true);
      }
    },
  );

  // ── Get Group ───────────────────────────────────────────────────────
  server.tool(
    "get_group",
    "Get detailed information about a specific FreeIPA group by its name (cn).",
    {
      cn: z
        .string()
        .describe("The common name (cn) of the group to retrieve"),
    },
    async ({ cn }) => {
      try {
        const group = await client.show("group_show", [cn], { all: true });
        const normalized = normalizeGroup(group);
        return toolResult(JSON.stringify(normalized, null, 2));
      } catch (error) {
        return toolResult(`Error getting group '${cn}': ${error}`, true);
      }
    },
  );

  // ── Add User to Group ───────────────────────────────────────────────
  server.tool(
    "add_user_to_group",
    "Add one or more users to a FreeIPA group.",
    {
      group_cn: z
        .string()
        .describe("The common name (cn) of the group"),
      uid: z
        .union([z.string(), z.array(z.string())])
        .describe(
          "UID or list of UIDs to add to the group",
        ),
    },
    async ({ group_cn, uid }) => {
      const users = Array.isArray(uid) ? uid : [uid];

      try {
        const result = await client.execute(
          "group_add_member",
          [group_cn],
          { user: users },
        );
        return toolResult(
          `User(s) ${users.join(", ")} added to group '${group_cn}'.\nSummary: ${result.summary}`,
        );
      } catch (error) {
        return toolResult(
          `Error adding user(s) to group '${group_cn}': ${error}`,
          true,
        );
      }
    },
  );

  // ── Remove User from Group ──────────────────────────────────────────
  server.tool(
    "remove_user_from_group",
    "Remove one or more users from a FreeIPA group.",
    {
      group_cn: z
        .string()
        .describe("The common name (cn) of the group"),
      uid: z
        .union([z.string(), z.array(z.string())])
        .describe(
          "UID or list of UIDs to remove from the group",
        ),
    },
    async ({ group_cn, uid }) => {
      const users = Array.isArray(uid) ? uid : [uid];

      try {
        const result = await client.execute(
          "group_remove_member",
          [group_cn],
          { user: users },
        );
        return toolResult(
          `User(s) ${users.join(", ")} removed from group '${group_cn}'.\nSummary: ${result.summary}`,
        );
      } catch (error) {
        return toolResult(
          `Error removing user(s) from group '${group_cn}': ${error}`,
          true,
        );
      }
    },
  );
}
