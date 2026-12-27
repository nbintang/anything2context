# Connect Anything2Context to an MCP client

Run `a2c mcp` to start a local, read-only MCP server over STDIO. The MCP client starts and stops this process. Register projects through the dashboard or with `a2c projects --dir <directory>` after initializing them.

**Connect only clients you trust with your registered projects.** A connection can read eligible data from every project registered in the selected A2C home, regardless of the working directory. A client may send portions of tool results to its model provider. Eligible files with legacy visibility labels can appear in the results. A2C filters restricted paths and known secret patterns. Keep credentials and material you do not want agents to read outside registered Context and skill sources.

## Launch command

Use `a2c mcp` when the installed executable is on the client's PATH. Use `a2c mcp --home <directory>` to select a specific registry. You can also set `A2C_HOME` in the client's environment.

From a source checkout, build the CLI and launch it directly.

```sh
pnpm --filter anything2context... run build
node packages/anything2context/dist/cli.js mcp
```

The published package can also run with `npx anything2context mcp`. For unattended launches, use `npx -y` with an explicit released version or tag if required.

## Client configuration

### Codex

Add this entry to `~/.codex/config.toml`. Check that Codex loads it with `codex mcp list`. [Codex MCP documentation](https://developers.openai.com/codex/mcp)

```toml
[mcp_servers.anything2context]
command = "a2c"
args = ["mcp"]
```

### Claude Code

Register the command, then check its connection in `/mcp`. [Claude Code MCP documentation](https://code.claude.com/docs/en/mcp)

```sh
claude mcp add --transport stdio anything2context -- a2c mcp
```

### Gemini CLI and Cursor

For Gemini CLI, merge this entry into `~/.gemini/settings.json` or the project's `.gemini/settings.json`. [Gemini CLI MCP documentation](https://geminicli.com/docs/tools/mcp-server/)

For Cursor, use `~/.cursor/mcp.json` or the project's `.cursor/mcp.json`. [Cursor MCP setup guide](https://cursor.com/guides/coding-agent-mcp)

```json
{
  "mcpServers": {
    "anything2context": {
      "command": "a2c",
      "args": ["mcp"]
    }
  }
}
```

### Generic STDIO clients

Select the STDIO transport. Set the command to `a2c` and the argument list to `["mcp"]`. If your client cannot spawn npm's Windows command shim or cannot find the command on PATH, use the absolute path to `node.exe` as the command and pass the absolute path to the installed `anything2context/dist/cli.js` followed by `mcp`.

## Tools and resources

| Tool                  | Arguments              | Result                                                                     |
| --------------------- | ---------------------- | -------------------------------------------------------------------------- |
| `list_projects`       | None                   | Registered IDs, names, and availability                                    |
| `get_project`         | `projectId`            | Project metadata and availability of context and skills                    |
| `get_project_context` | `projectId`            | Resolved documents, profile, provenance, diagnostics, and exclusion counts |
| `list_skills`         | `projectId`            | Skills selected by the project, including inactive skills                  |
| `read_skill`          | `projectId`, `skillId` | Manifest and supporting text, with an inventory of omitted files           |

JSON resources use `a2c://projects/{projectId}/overview`, `a2c://projects/{projectId}/context`, `a2c://projects/{projectId}/skills`, and `a2c://projects/{projectId}/skills/{skillId}`. Use the IDs returned by the server.

Context follows the saved profile, inheritance, overrides, and reusable block pins. Skill files are inert text. Packages containing detected credentials or restricted paths are refused. The server lists omitted binary paths. A text skill file or resolved context document can be up to 512 KiB. A logical tool or resource payload can be up to 2 MiB.

## Verify with MCP Inspector

From the repository root, build the CLI and run the Inspector. Its UI lets you list tools and resources, invoke a tool, and read a resource. [Official MCP Inspector guide](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector)

```sh
pnpm --filter anything2context... run build
npx -y @modelcontextprotocol/inspector node packages/anything2context/dist/cli.js mcp
```

For a terminal check, use the Inspector's CLI mode.

```sh
npx -y @modelcontextprotocol/inspector --cli node packages/anything2context/dist/cli.js mcp --method tools/list
npx -y @modelcontextprotocol/inspector --cli node packages/anything2context/dist/cli.js mcp --method tools/call --tool-name list_projects
npx -y @modelcontextprotocol/inspector --cli node packages/anything2context/dist/cli.js mcp --method resources/list
```

- If the client cannot start the process, verify `a2c --version` and check Node and A2C on the client's PATH.
- If the registry is empty, check the client's `A2C_HOME` or pass `--home` explicitly.
- If a project is unavailable, verify that the registered directory exists and still contains its A2C configuration.
- If the protocol handshake fails, check the client's stderr log and launch the executable directly. Startup wrappers should keep stdout reserved for MCP messages.
