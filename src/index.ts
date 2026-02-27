#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { FreeIPAClient } from "./freeipa-client.js";
import { registerUserTools } from "./tools/users.js";
import { registerGroupTools } from "./tools/groups.js";
import { registerHostTools } from "./tools/hosts.js";
import { registerDnsTools } from "./tools/dns.js";
import { registerSudoTools } from "./tools/sudo.js";
import { registerHbacTools } from "./tools/hbac.js";

function getConfig() {
  const host = process.env.FREEIPA_HOST;
  const password = process.env.FREEIPA_PASSWORD;

  if (!host || !password) {
    console.error(
      "Missing required environment variables: FREEIPA_HOST, FREEIPA_PASSWORD",
    );
    process.exit(1);
  }

  return {
    host,
    username: process.env.FREEIPA_USERNAME ?? "admin",
    password,
    allowSelfSigned: process.env.FREEIPA_ALLOW_SELF_SIGNED !== "false",
  };
}

async function main() {
  const config = getConfig();
  const client = new FreeIPAClient(config);

  const server = new McpServer({
    name: "freeipa",
    version: "1.0.0",
  });

  registerUserTools(server, client);
  registerGroupTools(server, client);
  registerHostTools(server, client);
  registerDnsTools(server, client);
  registerSudoTools(server, client);
  registerHbacTools(server, client);

  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error("FreeIPA MCP server running");
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
