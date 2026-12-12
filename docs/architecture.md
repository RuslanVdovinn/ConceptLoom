# Architecture notes

## Boundary

Concept Loom standardizes deterministic learning artifacts, not the surrounding chat UI.

The MCP process owns answer concealment, choice mixing, grading, notebook path enforcement, persistence, and diagram formatting. Codex, Claude Code, OpenCode, or DeepSeek Harness owns model interaction, native questions, web access, permissions, and subagent orchestration.

## Checkpoint lifecycle

```text
coach supplies claims + expected keys
                |
                v
loom_frame_checkpoint
  validates -> mixes -> stores private card -> returns public card + token
                |
                v
host presents public card and gathers learner keys
                |
                v
loom_assess_checkpoint
  consumes token -> exact-set comparison -> returns outcome + rationale
```

The answer and rationale never appear in the first result. A token is removed as soon as it is assessed, preventing accidental regrading with a different response.

## Persistence

Checkpoint cards deliberately remain ephemeral. Notebooks and learning-state files are persistent workspace artifacts. This avoids storing hidden answer material on disk while keeping the learner's useful record portable.

Learning state schema version 3 keeps the version 2 evidence ledger and adds optional route nodes plus long-term goal fields. Each stable concept accumulates attempts, successful retrievals, demonstrated dimensions, a derived mastery level, confidence calibration, hint dependence, support level, transfer evidence, error kinds, source references, and a due date. A separate misconception ledger records wrong models and their repair. `secured` remains a compact compatibility summary rather than the sole mastery signal; coaching uses `masteryLevel` and the dimensions. Route extensions preserve prerequisites discovered during Build without rewriting the route the learner approved.

The cross-project knowledge map is stored separately at `~/.concept-loom/knowledge.json` (or `CONCEPT_LOOM_HOME`) and is a best-effort projection of session evidence, not the source of truth. Long-term goals and milestones live under `.concept-loom/goals/`.

Each session also keeps a `concepts` registry mapping canonical concept keys to labels, aliases, and an optional `routeNode`. Assessments resolve aliases before writing evidence. `loom_merge_concepts` consolidates duplicates, merges dimensions and error counts, recomputes the review date, transfers misconceptions and route bindings, and writes a backup under `.concept-loom/backups/`.

## Portability

The server implements the small JSON-RPC surface required for MCP initialization, tool discovery, and tool invocation directly on Node's standard library. There is no build step and no SDK version coupling. Each host adapter contains only the conventions that genuinely differ between hosts. DeepSeek Harness discovers the project skill under `.dsh/skills`; the `dsh-workspace-mcp` plugin reads `.dsh/mcp.json` and starts a per-session stdio connection. Because the plugin resolves `cwd` relative to the config file, the generated entry uses `".."` so the bridge's working directory is the learning folder rather than the hidden `.dsh` directory. The installer can instead emit `.dsh/concept-loom.patch.yml` for CLI launches without the plugin.
