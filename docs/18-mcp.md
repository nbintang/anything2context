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

Use get_project_instructions with a registered project ID to list native instructions. Add agent to filter, offset to page, or path to read a listed file. Instructions stay separate from resolved Context and Skills.

## Project to Context

Enable conversion for one absolute repository root. Add these arguments to the MCP client's launch configuration and reconnect.

```sh
a2c mcp --project-root /absolute/path/to/repository
```

Ask the agent “Convert this repository into Anything2Context context” or “Update its generated context using the current repository.” An unregistered repository is registered when you approve the first save. The connected agent does the synthesis using its own model. Anything2Context does not need a provider or an API key for this workflow.

- `analyze_project` starts with the intended absolute repository path in projectRoot. The server checks it against the launch root before scanning. It returns a small inventory and the built-in instructions. The `structure` stage selects candidates using an optional topic or module. The `evidence` stage takes candidate IDs and optional topics or line numbers. Each follow-up uses the returned analysis ID.
- `save_project_context` takes that analysis ID and named Markdown drafts. Factual and inferred sections cite evidence IDs delivered by the analysis. Use the read-only `get_project_context` tool to inspect saved context.
- The built-in skill is also available at `a2c://builtins/skills/project-to-context` and as `dist/skills/project-to-context/SKILL.md` in the published package. Copy the package directory to your agent's skills folder if the agent supports native skills.

### Review a save

The default review opens locally. Run the command in your own interactive terminal while the MCP connection remains open.

```sh
a2c review <proposal-id>
```

If MCP was launched with a custom home, use the same `--home` for review. A pending review expires in five minutes. The command shows the complete diff and the project registration or initialization if needed. Declining ends the review without applying it.

Enable `--client-review` only for an interactive host you have verified displays the entire form and requires your confirmation. Disable automatic approval settings and hooks for this workflow. Form support alone does not establish those guarantees. Small reviews use form elicitation on capable hosts. Large reviews and clients without form support use the terminal. The agent can request terminal review explicitly with `review: "local"`.

Approved documents appear under `.a2c/generated/` and in the Dashboard after refresh. Existing user documents and edited generated files are preserved. If a generated destination contains manual edits, choose a new name or reconcile the edits in the editor. Obsolete generated documents remain available for review.

After an interrupted write, run `a2c recover-context --dir /absolute/path/to/repository` and review the rollback diff. If a target changed after the interruption, recovery stops and keeps the journal under the project's private A2C directory.

### Evidence and privacy

Conversion uses the configured root and skips nested projects, sensitive paths, dependencies, build output, links, and files excluded by nested `.gitignore` rules. It does not execute repository code. The client may send disclosed evidence to its model provider. Known-secret scanning is heuristic. Keep undisclosable material outside the authorized tree or exclude it with repository ignore rules.

Discovery is bounded separately from disclosure. The first response targets at most 2,000 estimated tokens and each follow-up at most 1,500. The session allowance is 12,000. These are model-independent estimates. The tool reports omitted coverage and truncation. A rebuildable private cache reuses sanitized facts and fingerprints. File metadata comparisons still require enumerating the eligible tree, and cited evidence is rechecked before saving.

See [Project to Context benchmarks](20-project-to-context-benchmarks.md) for fixture measurements.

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
