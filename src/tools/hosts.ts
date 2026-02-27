import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { FreeIPAClient, extractScalar } from "../freeipa-client.js";

function toolResult(text: string, isError = false) {
  return { content: [{ type: "text" as const, text }], isError };
}

function normalizeHost(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const scalar = (key: string) => extractScalar(raw[key]);
  const arr = (key: string): unknown[] =>
    Array.isArray(raw[key]) ? (raw[key] as unknown[]) : [];

  return {
    fqdn: scalar("fqdn"),
    description: scalar("description"),
    os: scalar("nshardwareplatform") ?? scalar("nsosversion"),
    ipaddress: scalar("managedby_host") ?? scalar("l"),
    enrolled: scalar("has_keytab") === true,
    platform: scalar("nshardwareplatform"),
    osVersion: scalar("nsosversion"),
    macAddress: scalar("macaddress"),
    sshPublicKey: arr("ipasshpubkey"),
    memberOfHostGroup: arr("memberof_hostgroup"),
    managedBy: scalar("managedby_host"),
    principalName: scalar("krbprincipalname"),
  };
}

export function registerHostTools(server: McpServer, client: FreeIPAClient) {
  // ── List Hosts ──────────────────────────────────────────────────────
  server.tool(
    "list_hosts",
    "List hosts enrolled in FreeIPA. Returns FQDN, OS, enrollment status, and group memberships.",
    {
      fqdn: z
        .string()
        .optional()
        .describe("Filter by FQDN — substring match (e.g. '.example.com')"),
      limit: z
        .number()
        .optional()
        .default(100)
        .describe("Maximum number of hosts to return (default 100)"),
    },
    async ({ fqdn, limit }) => {
      const options: Record<string, unknown> = {
        all: false,
        sizelimit: limit,
      };
      if (fqdn) options["fqdn"] = fqdn;

      try {
        const hosts = await client.find("host_find", [], options);
        const normalized = hosts.map(normalizeHost);
        return toolResult(JSON.stringify(normalized, null, 2));
      } catch (error) {
        return toolResult(`Error listing hosts: ${error}`, true);
      }
    },
  );

  // ── Get Host ────────────────────────────────────────────────────────
  server.tool(
    "get_host",
    "Get detailed information about a specific FreeIPA-enrolled host by its FQDN.",
    {
      fqdn: z
        .string()
        .describe("The fully-qualified domain name (FQDN) of the host"),
    },
    async ({ fqdn }) => {
      try {
        const host = await client.show("host_show", [fqdn], { all: true });
        const normalized = normalizeHost(host);
        return toolResult(JSON.stringify(normalized, null, 2));
      } catch (error) {
        return toolResult(`Error getting host '${fqdn}': ${error}`, true);
      }
    },
  );
}
