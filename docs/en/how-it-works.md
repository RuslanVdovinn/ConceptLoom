# How Concept Loom works

[Documentation home](../../README.md) · [Русская версия](../ru/how-it-works.md)

Concept Loom is not another AI model or a standalone teaching application. It is a learning workflow plus a small local MCP server connected to Codex, Claude Code, OpenCode, or DeepSeek Harness.

## The simple model

```text
You                 choose the goal, attempt answers, and practise
AI client           conducts the lesson and reads your materials
concept-coach skill tells the AI how to teach
MCP server          handles checks, notes, and terminal diagrams
workspace files     preserve useful progress between sessions
```

The AI remains the teacher. The MCP server only performs operations that should be consistent and predictable.

## The learning cycle

### 1. Locate

The coach turns a broad subject into an observable outcome and finds the edge of your understanding. “Deploy a small application in a container and diagnose common failures” is more useful than “learn Docker.” Short checks establish what is secure, where uncertainty begins, and whether a mistake is a slip or a misconception.

### 2. Weave

The coach proposes the smallest dependency path from what you know to the outcome:

```text
known idea → necessary connection → new idea → practical outcome
```

You approve this map before teaching begins. Irrelevant branches are deliberately left out.

### 3. Build

Each connection follows one loop:

1. Explain why it is needed now.
2. Establish it from something already understood.
3. Make the dependency explicit.
4. Let the learner attempt an answer or task.
5. Check the connection.
6. Repair it before moving forward if needed.

Important ideas should also be explained freely or applied in a new situation. Selecting the right option once is not proof of mastery.

Build can continue into an optional transfer check that changes the situation while preserving the underlying connection. A later review session retrieves due concepts before showing notes. These additions measure whether understanding remains usable without changing the Locate → Weave → Build core shown above.

## Architecture

```text
┌──────────────────────────────────────┐
│ Codex / Claude / OpenCode / DeepSeek │
│ conversation, files, research, UI    │
└──────────────────┬───────────────────┘
                   │ MCP calls
┌──────────────────▼───────────────────┐
│ Concept Loom                         │
│ checkpoints · notebook · diagrams    │
└──────────────────┬───────────────────┘
                   │ files
┌──────────────────▼───────────────────┐
│ Learning workspace                   │
│ Markdown notes · state · materials   │
└──────────────────────────────────────┘
```

### Skills and adapters

The shared method lives in `shared/coaching-reference.md`. Directories under `adapters/` translate it into each client's conventions. `scripts/setup.mjs` installs the right adapter without overwriting existing configuration. The DeepSeek Harness adapter uses its native `.dsh/skills` discovery and a workspace `.dsh/mcp.json` read by the `dsh-workspace-mcp` plugin, so each learning folder gets its own bridge process and local state. A `--patch` mode remains for CLI launches without the plugin.

### MCP bridge

`src/bridge.mjs` is a local Node.js MCP process. It communicates over standard input/output, opens no network listener, and exposes nineteen tools:

| Tool | Purpose |
|---|---|
| `loom_frame_checkpoint` | Validate and shuffle a question without returning its answer. |
| `loom_assess_checkpoint` | Grade a response, persist evidence, and return a compact recommendation. |
| `loom_merge_concepts` | Merge duplicate concept keys, add aliases, bind a route node, and recompute due dates. |
| `loom_list_pending_checkpoints` | List unanswered checkpoint tokens. |
| `loom_start_notebook` | Create or open a Markdown notebook. |
| `loom_add_note` | Append a useful learning event. |
| `loom_save_learning_state` | Persist the route and exact resume point; evidence merges by concept key. |
| `loom_load_learning_state` | Restore a session as `summary`, `full`, or `evidence`. |
| `loom_list_due_reviews` | Find every concept due for delayed retrieval. |
| `loom_recall_knowledge` | Look up known concepts in the shared knowledge map. |
| `loom_forget_knowledge` | Remove a concept or mark it forgotten. |
| `loom_import_knowledge` | Import old sessions into the shared map. |
| `loom_save_goal` | Save a long-term goal with milestones. |
| `loom_next_milestone` | Choose the next milestone. |
| `loom_review_plan` | Build a review plan with a time and repair buffer. |
| `loom_progress_report` | Summarize mastery, calibration, weak dimensions, and errors. |
| `loom_session_dashboard` | Show topic, phase, route-node table, due reviews, and next actions. |
| `loom_show_relation_map` | Return a Mermaid block for the conversation. |
| `loom_show_text_diagram` | Return a monospace diagram for the terminal. |

`loom_load_learning_state` returns the full state by default. `view: "summary"` returns the route, current step, `nextStep`, counts, mastery, and `dueCount` without the evidence ledger—enough to resume. `view: "evidence"` returns only the evidence and misconception ledger for targeted diagnosis.

`loom_assess_checkpoint` returns a compact result by default: outcome, `masteryLevel`, `closure`, `recommendedNext`, `nextStep`, and the revision, without the full state. Request the full state with `includeLearningState: true`. `loom_save_learning_state` merges `evidence` by concept name, so a caller may send only changed concepts; omitted lists, `notebookPath`, `currentStep`, and `learnerContext` are preserved. A validation error writes no file and says the state was not changed.

If the learner saw the answer or a solution first, report the next answer with `supportLevel: "feedback"` or `"solution"` (or `supported: true`). It is practice with support: it is not added to `secured`, does not raise mastery or the success streak, and schedules a next-day `delayed-recall`. Only an independent answer after a delay counts.

`loom_session_dashboard` builds the start and end screen: topic, goal, phase, current node, days since the last session, a `routeNodes` status table (`mastered`, `secured`, `needs-review`, `needs-confirmation`, `weak`, `current`, `not-started`), mastery, due reviews, and three next actions. Save stable `routeNodes` IDs and pass `routeNode` on assessment for accurate per-node status.

`loom_recall_knowledge` looks up prerequisites in the shared `~/.concept-loom/knowledge.json`; knowledge not verified for 90 days becomes `needs-verification`. `CONCEPT_LOOM_HOME` relocates or disables the map. `loom_save_goal` and `loom_next_milestone` track a long-term goal by milestones; a milestone cannot be secured without a successful linked session.

`loom_merge_concepts` consolidates duplicate keys: target, aliases, merged evidence, recomputed `reviewAfter`, transferred misconceptions and `routeNode`. It is a dry run by default; pass `dryRun: false` to save, and a backup is written first.

### Checkpoints

`src/checkpoints.mjs` supports choice, free-recall, prediction, debugging, and transfer checks. Any format can be closed (`choices` + `expected`) or open (`criteria`); `loom_frame_checkpoint` returns a `mode` that selects the grading path—`selected` for closed or `response` + `verdict` for open. It stores expected keys or private grading criteria behind a random token. The learner receives only the public prompt, response instructions, token, and an “I do not know yet” option—not the answer, criteria, or rationale.

Results are `accurate`, `needs-repair`, or `knowledge-gap`. An optional confidence score records whether the learner was well calibrated, overconfident, or underconfident. Tokens live in memory for up to six hours, work once, and disappear when the MCP process restarts.

A token is consumed only after the state is persisted. A validation error (`nextStep`, `sessionId`, and so on) leaves it active, so the call can be corrected and retried. Reusing a consumed token reports `already assessed` with its outcome; an expired token reports `expired`. Use `loom_list_pending_checkpoints` to find unanswered tokens.

Evidence records a `masteryLevel` (`unseen`, `recognized`, `recalled`, `applied`, `transferred`), `errorKind`, `misconceptions`, `sourceRef`, `hintLevel`, and `latencyMs`. Choice is recognition only: secure a connection with recall and application, and call it mastered only after transfer. Review intervals shorten after a hint or low confidence and lengthen after a confident accurate answer.

`loom_frame_checkpoint` returns `qualityWarnings` for two-choice questions, meta-options, negative wording, and a conspicuously long correct option. `loom_assess_checkpoint` returns `masteryLevel`, `closure`, `recommendedNext`, and `reason`: an accurate choice recommends `free-recall`, recall recommends `prediction`, and application recommends `transfer`. `loom_review_plan` accepts `minutes` and `sessionId` and selects formats from mastery, not only from the previous format.

### Notebook and diagrams

`src/notebook.mjs` writes selected learning events to Markdown and restricts paths to the active workspace. It does not record the whole conversation automatically.

`src/diagrams.mjs` prepares fenced Mermaid and text blocks. They are shown directly in the conversation and can also be appended to the notebook. No renderer or separate image file is required.

## What persists

Saved between sessions: skills, host instructions, notebooks, your materials, client MCP configuration, and learning state in `.concept-loom/sessions/`.

The saved learning state includes the goal, approved route, later route extensions, secured connections, known gaps, session mode, exact next step, and an evidence ledger. Evidence distinguishes recognition, recall, application, and transfer, records hint use and confidence, and schedules the next retrieval review. Unfinished checkpoint cards and the whole conversation are not persisted.

## Current limitations

- There is no separate UI; the host client supplies it.
- Free-form explanations are judged by the model, not deterministic code.
- Research depends on the host's web tools and permissions.
- Due reviews appear when a client asks for them; Concept Loom does not send background notifications.
- A skill guides a model but cannot guarantee perfect compliance.

## Repository map

```text
src/          MCP implementation
shared/       host-neutral learning method
adapters/     client integrations
scripts/      safe installer
test/         Node test suite
docs/en/      English documentation
docs/ru/      Russian documentation
```

Next: [learn from scratch](learning-from-scratch.md) or [use books and courses](learning-with-source-materials.md).
