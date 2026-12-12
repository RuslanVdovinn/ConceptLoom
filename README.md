<p align="center">
  <img src="assets/concept-loom-cover.svg" alt="Concept Loom learning workflow: Locate, Weave, Build, Check, and Save" width="100%">
</p>

# Concept Loom

**A portable AI learning workflow for Codex, Claude Code, OpenCode, and DeepSeek Harness.**

Version 1.1.0 · MIT licensed · Node.js 20+

[English](#concept-loom) · [Русский](docs/ru/README.md)

Concept Loom turns a coding agent into a structured learning partner. Instead of immediately producing a long explanation, it helps you define a useful goal, finds the edge of your current understanding, proposes a short dependency path, and teaches one connection at a time.

```text
goal → knowledge frontier → learning map → one connection → check → transfer
```

It works with topics you explore from scratch and with your own books, courses, notes, code, and transcripts.

## Why use it?

- Learn toward a practical outcome instead of surveying an entire field.
- Expose gaps and misconceptions before building on them.
- Check understanding with concealed-answer checkpoints.
- Track mastery levels instead of treating recognition as understanding.
- Diagnose slips, gaps, retrieval failures, and misconceptions.
- Get a deterministic next-step recommendation instead of closing on recognition.
- Separate independent recall from correct-after-feedback; supported answers do not secure a concept.
- Open a session dashboard with topic, phase, route-node status, due reviews, and next actions.
- List pending checkpoints and retry after a validation error without losing the token.
- Reuse what you already know across projects through a shared knowledge map.
- Plan long-term goals as ordered milestones and resume the right one.
- Consolidate duplicate concept names with aliases and a dry-run merge that recomputes due dates.
- Measure recognition, recall, application, and transfer separately.
- Plan short interleaved reviews with a time budget and adaptive spacing.
- Warn about weak checkpoint questions before showing them.
- Keep concise Markdown learning notes between sessions.
- Resume from a compact summary without loading the entire evidence ledger.
- Save partial evidence safely and get compact assessment results by default.
- Use the same workflow in Codex, Claude Code, OpenCode, and DeepSeek Harness.
- Show compact text or Mermaid diagrams directly in the conversation.

## Documentation

| Guide | Use it when… |
|---|---|
| [How Concept Loom works](docs/en/how-it-works.md) | You want to understand the method and architecture. |
| [Learning from scratch](docs/en/learning-from-scratch.md) | You are starting without a book or course. |
| [Learning with source materials](docs/en/learning-with-source-materials.md) | You have PDFs, EPUBs, notes, videos, code, or course files. |

Russian documentation starts at [docs/ru/README.md](docs/ru/README.md).

## Quick start with Codex

Requirements: Node.js 20+ and Codex CLI.

```bash
# Install the adapter and register its MCP server automatically
node scripts/setup.mjs codex --target /path/to/learning-workspace

# Start learning
cd /path/to/learning-workspace
codex
```

Use `--skip-mcp` only if you want to install the workspace files without changing the global Codex MCP configuration.

After updating Concept Loom, refresh an already installed skill with `node scripts/setup.mjs codex --target /path/to/learning-workspace --refresh`.

Then ask:

```text
Use $concept-coach. I want to understand database transactions well enough
to choose the right isolation level for a small web application.
```

## Other clients

```bash
node scripts/setup.mjs claude-code --target /path/to/learning-workspace
node scripts/setup.mjs opencode --target /path/to/learning-workspace
```

## DeepSeek Harness

Install the `dsh-workspace-mcp` plugin once in the DSH Plugin Manager. Then run one command inside the learning folder:

```powershell
cd /path/to/learning-workspace
node /path/to/concept-loom/scripts/setup.mjs dsh
```

After `npm link` in the Concept Loom checkout, the same setup is shorter:

```powershell
cd /path/to/learning-workspace
concept-loom-setup dsh
```

The installer creates `.dsh/skills/concept-coach`, `AGENTS.md`, and `.dsh/mcp.json` with a workspace-scoped `concept-loom` server. The server entry uses `cwd: ".."` because `dsh-workspace-mcp` resolves `cwd` relative to `.dsh/mcp.json`; this keeps notebooks and session state in the learning folder. Open a **new** DSH session in that folder; existing sessions do not reload project MCP configuration. Then ask for `/concept-coach`.

Use `--skip-mcp` for only the skill. Use `--patch` instead of `.dsh/mcp.json` when you launch Harness from the CLI without the plugin:

```bash
npx @deepseek-ai/dsh --profile web --patch .dsh/concept-loom.patch.yml
```

Do not combine `--patch` with the plugin in one session: both would register the same `concept-loom` server name. Rerun setup with `--refresh` after updating Concept Loom.

DeepSeek Harness is currently a developer preview and may introduce breaking configuration changes.

The installer refuses to overwrite an existing skill or guidance file. It merges `.dsh/mcp.json` without dropping unrelated servers and refuses to replace a conflicting `concept-loom` entry.

Concept Loom has no runtime npm dependencies. Small structures are displayed as monospace text diagrams; larger relationship maps are returned as Mermaid blocks that remain readable in the terminal and render in compatible Markdown viewers.

## Verify the project

```bash
npm test
npm run check
```

## License

MIT. Security reports: [SECURITY.md](SECURITY.md). Release history: [CHANGELOG.md](CHANGELOG.md).
