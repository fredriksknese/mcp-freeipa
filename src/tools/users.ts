import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { FreeIPAClient, extractScalar } from "../freeipa-client.js";

function toolResult(text: string, isError = false) {
  return { content: [{ type: "text" as const, text }], isError };
}

/**
 * Normalize a FreeIPA user record into a clean, flat object.
 * FreeIPA returns all attribute values as arrays; we extract scalars where
 * appropriate and keep list fields as arrays.
 */
function normalizeUser(raw: Record<string, unknown>): Record<string, unknown> {
  const scalar = (key: string) => extractScalar(raw[key]);
  const arr = (key: string): unknown[] =>
    Array.isArray(raw[key]) ? (raw[key] as unknown[]) : [];

  return {
    uid: scalar("uid"),
    cn: scalar("cn"),
    givenname: scalar("givenname"),
    sn: scalar("sn"),
    mail: scalar("mail"),
    title: scalar("title"),
    telephoneNumber: scalar("telephoneNumber"),
    mobile: scalar("mobile"),
    department: scalar("departmentnumber") ?? scalar("ou"),
    manager: scalar("manager"),
    disabled: scalar("nsaccountlock") === true || scalar("nsaccountlock") === "TRUE",
    passwordExpiration: scalar("krbpasswordexpiration"),
    groups: arr("memberof_group"),
  };
}

export function registerUserTools(server: McpServer, client: FreeIPAClient) {
  // ── List Users ──────────────────────────────────────────────────────
  server.tool(
    "list_users",
    "List users in FreeIPA. Optionally filter by UID, full name (cn), or email address.",
    {
      uid: z
        .string()
        .optional()
        .describe("Filter by UID (login name) — substring match"),
      cn: z
        .string()
        .optional()
        .describe("Filter by full name — substring match"),
      mail: z
        .string()
        .optional()
        .describe("Filter by email address — substring match"),
      limit: z
        .number()
        .optional()
        .default(100)
        .describe("Maximum number of users to return (default 100)"),
    },
    async ({ uid, cn, mail, limit }) => {
      const options: Record<string, unknown> = {
        all: false,
        sizelimit: limit,
      };
      if (uid) options["uid"] = uid;
      if (cn) options["cn"] = cn;
      if (mail) options["mail"] = mail;

      try {
        const users = await client.find("user_find", [], options);
        const normalized = users.map(normalizeUser);
        return toolResult(JSON.stringify(normalized, null, 2));
      } catch (error) {
        return toolResult(`Error listing users: ${error}`, true);
      }
    },
  );

  // ── Get User ────────────────────────────────────────────────────────
  server.tool(
    "get_user",
    "Get detailed information about a specific FreeIPA user by their UID (login name).",
    {
      uid: z
        .string()
        .describe("The UID (login name) of the user to retrieve"),
    },
    async ({ uid }) => {
      try {
        const user = await client.show("user_show", [uid], { all: true });
        const normalized = normalizeUser(user);
        return toolResult(JSON.stringify(normalized, null, 2));
      } catch (error) {
        return toolResult(`Error getting user '${uid}': ${error}`, true);
      }
    },
  );

  // ── Enable User ─────────────────────────────────────────────────────
  server.tool(
    "enable_user",
    "Enable a disabled FreeIPA user account.",
    {
      uid: z
        .string()
        .describe("The UID (login name) of the user to enable"),
    },
    async ({ uid }) => {
      try {
        const result = await client.execute("user_enable", [uid], {});
        return toolResult(
          `User '${uid}' enabled successfully.\nSummary: ${result.summary}`,
        );
      } catch (error) {
        return toolResult(`Error enabling user '${uid}': ${error}`, true);
      }
    },
  );

  // ── Disable User ────────────────────────────────────────────────────
  server.tool(
    "disable_user",
    "Disable a FreeIPA user account (locks it without deleting).",
    {
      uid: z
        .string()
        .describe("The UID (login name) of the user to disable"),
    },
    async ({ uid }) => {
      try {
        const result = await client.execute("user_disable", [uid], {});
        return toolResult(
          `User '${uid}' disabled successfully.\nSummary: ${result.summary}`,
        );
      } catch (error) {
        return toolResult(`Error disabling user '${uid}': ${error}`, true);
      }
    },
  );

  // ── Add User ─────────────────────────────────────────────────────────
  server.tool(
    "add_user",
    "Create a new FreeIPA user account.",
    {
      uid: z
        .string()
        .describe("Login name (UID) for the new user"),
      givenname: z
        .string()
        .describe("First name of the user"),
      sn: z
        .string()
        .describe("Last name (surname) of the user"),
      cn: z
        .string()
        .optional()
        .describe(
          "Full display name — defaults to 'givenname sn' if not provided",
        ),
      userpassword: z
        .string()
        .optional()
        .describe("Initial password for the user"),
      mail: z
        .string()
        .optional()
        .describe("Email address"),
      title: z
        .string()
        .optional()
        .describe("Job title"),
      department: z
        .string()
        .optional()
        .describe("Department or organisational unit"),
    },
    async ({ uid, givenname, sn, cn, userpassword, mail, title, department }) => {
      const options: Record<string, unknown> = {
        givenname,
        sn,
        cn: cn ?? `${givenname} ${sn}`,
      };
      if (userpassword) options["userpassword"] = userpassword;
      if (mail) options["mail"] = mail;
      if (title) options["title"] = title;
      if (department) options["departmentnumber"] = department;

      try {
        const result = await client.execute("user_add", [uid], options);
        return toolResult(
          `User '${uid}' created successfully.\nSummary: ${result.summary}`,
        );
      } catch (error) {
        return toolResult(`Error creating user '${uid}': ${error}`, true);
      }
    },
  );

  // ── Delete User ──────────────────────────────────────────────────────
  server.tool(
    "delete_user",
    "Permanently delete a FreeIPA user account.",
    {
      uid: z
        .string()
        .describe("The UID (login name) of the user to delete"),
    },
    async ({ uid }) => {
      try {
        const result = await client.execute("user_del", [uid], {});
        return toolResult(
          `User '${uid}' deleted successfully.\nSummary: ${result.summary}`,
        );
      } catch (error) {
        return toolResult(`Error deleting user '${uid}': ${error}`, true);
      }
    },
  );

  // ── Reset Password ───────────────────────────────────────────────────
  server.tool(
    "reset_password",
    "Reset a FreeIPA user's password. Requires the current password unless called by an admin with sufficient privileges using the admin API flow.",
    {
      uid: z
        .string()
        .describe("The UID (login name) of the user whose password to reset"),
      new_password: z
        .string()
        .describe("The new password to set"),
      current_password: z
        .string()
        .optional()
        .describe(
          "The user's current password (required when resetting your own password; admins may omit this)",
        ),
    },
    async ({ uid, new_password, current_password }) => {
      const options: Record<string, unknown> = {
        password: new_password,
      };
      if (current_password) options["current_password"] = current_password;

      try {
        const result = await client.execute("passwd", [uid], options);
        return toolResult(
          `Password for '${uid}' reset successfully.\nSummary: ${result.summary}`,
        );
      } catch (error) {
        return toolResult(
          `Error resetting password for '${uid}': ${error}`,
          true,
        );
      }
    },
  );
}
