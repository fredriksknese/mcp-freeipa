import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { FreeIPAClient, extractScalar } from "../freeipa-client.js";

function toolResult(text: string, isError = false) {
  return { content: [{ type: "text" as const, text }], isError };
}

function normalizeDnsZone(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const scalar = (key: string) => extractScalar(raw[key]);
  return {
    name: scalar("idnsname"),
    active: scalar("idnszoneactive"),
    serial: scalar("idnssoaserial"),
    refresh: scalar("idnssoarefresh"),
    retry: scalar("idnssoaretry"),
    expire: scalar("idnssoaexpire"),
    minimum: scalar("idnssoaminimum"),
    nameserver: scalar("idnssoamname"),
    adminEmail: scalar("idnssoaremail"),
    allowQuery: scalar("idnsallowquery"),
    allowTransfer: scalar("idnsallowtransfer"),
  };
}

/** DNS record types that FreeIPA may return as attributes on a dnsrecord object. */
const DNS_RECORD_ATTRS = [
  "arecord",
  "aaaarecord",
  "cnamerecord",
  "mxrecord",
  "nsrecord",
  "ptrrecord",
  "srvrecord",
  "txtrecord",
  "sshfprecord",
  "naptr",
  "locrecord",
  "certrecord",
] as const;

function normalizeDnsRecord(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const scalar = (key: string) => extractScalar(raw[key]);
  const arr = (key: string): unknown[] =>
    Array.isArray(raw[key]) ? (raw[key] as unknown[]) : [];

  const record: Record<string, unknown> = {
    name: scalar("idnsname"),
    ttl: scalar("dnsttl"),
  };

  for (const attr of DNS_RECORD_ATTRS) {
    const values = arr(attr);
    if (values.length > 0) {
      record[attr] = values;
    }
  }

  return record;
}

export function registerDnsTools(server: McpServer, client: FreeIPAClient) {
  // ── List DNS Zones ──────────────────────────────────────────────────
  server.tool(
    "list_dns_zones",
    "List all DNS zones managed by FreeIPA. Returns zone names and active status.",
    {
      name_filter: z
        .string()
        .optional()
        .describe("Optional name filter — substring match on the zone name"),
    },
    async ({ name_filter }) => {
      const options: Record<string, unknown> = { all: false };
      if (name_filter) options["idnsname"] = name_filter;

      try {
        const zones = await client.find("dnszone_find", [], options);
        const normalized = zones.map(normalizeDnsZone);
        return toolResult(JSON.stringify(normalized, null, 2));
      } catch (error) {
        return toolResult(`Error listing DNS zones: ${error}`, true);
      }
    },
  );

  // ── List DNS Records ────────────────────────────────────────────────
  server.tool(
    "list_dns_records",
    "List DNS records within a specific zone in FreeIPA. Returns all record types (A, AAAA, CNAME, MX, etc.).",
    {
      zone: z
        .string()
        .describe(
          "DNS zone name to query (e.g., 'example.com' or 'example.com.')",
        ),
      limit: z
        .number()
        .optional()
        .default(200)
        .describe("Maximum number of records to return (default 200)"),
    },
    async ({ zone, limit }) => {
      try {
        const records = await client.find(
          "dnsrecord_find",
          [zone],
          { all: true, sizelimit: limit },
        );
        const normalized = records.map(normalizeDnsRecord);
        return toolResult(JSON.stringify(normalized, null, 2));
      } catch (error) {
        return toolResult(
          `Error listing DNS records in zone '${zone}': ${error}`,
          true,
        );
      }
    },
  );

  // ── Get DNS Record ──────────────────────────────────────────────────
  server.tool(
    "get_dns_record",
    "Get detailed DNS information for a specific record name within a zone.",
    {
      zone: z
        .string()
        .describe("DNS zone name (e.g., 'example.com')"),
      name: z
        .string()
        .describe(
          "Record name relative to the zone (e.g., 'www' for www.example.com, or '@' for the zone apex)",
        ),
    },
    async ({ zone, name }) => {
      try {
        const record = await client.show(
          "dnsrecord_show",
          [zone, name],
          { all: true },
        );
        const normalized = normalizeDnsRecord(record);
        return toolResult(JSON.stringify(normalized, null, 2));
      } catch (error) {
        return toolResult(
          `Error getting DNS record '${name}' in zone '${zone}': ${error}`,
          true,
        );
      }
    },
  );
}
