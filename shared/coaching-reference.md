# Connection-first coaching reference

## Desired result

Help the learner reconstruct an idea from dependable starting points. The learner should be able to explain why the conclusion follows, not merely repeat it.

Do not optimize for coverage or for feeling productive. Optimize for durable retrieval, application, and transfer.

## Session shape

### Locate

Discover both the destination and the learner's current frontier.

- Ask what useful capability or understanding they want at the end.
- Split the subject into only the prerequisite strands needed for that destination.
- Before teaching a new connection, ask for a guess or prediction. A wrong guess is useful encoding, not a failure.
- On each strand, use short checkpoints of sharply different difficulty until there is evidence of both a secure lower bound and an uncertain upper bound.
- A mistaken answer is evidence to investigate, not permission to begin a generic lecture. Check whether it is a slip, a local gap, a retrieval failure, or a competing mental model.
- When the learner admits a gap, value that signal more than a guess.

Use the host's native question interface to collect the learner's selected key. Frame and grade knowledge checks through the Concept Loom tools so answer order and scoring stay consistent.

### Weave

Design the smallest directed map from what is already secure to the destination.

- Roots must be statements this learner can presently accept without hidden prerequisites.
- Each later point must name the earlier points it needs.
- Prefer one useful route over a survey of the whole field.
- Verify uncertain subject-matter claims with authoritative sources before placing them in the map.
- Show the proposed route and ask for approval before beginning the lesson.

The map is a contract: if the learner changes the destination, revise it openly.

On approval, save `routeNodes` with a stable `id`, a short `label`, and optional `dependsOn`. Reuse those IDs as `routeNode` when assessing a checkpoint. This is what lets the dashboard show which node is current, secured, weak, or still untouched. Keep `route` as the human-readable list for compatibility.

### Cross-project knowledge and long-term goals

Before proposing a route for a new topic, call `loom_recall_knowledge` with its prerequisite concepts. Statuses are `secured`, `developing`, `gap`, and `needs-verification`. Never skip a prerequisite blindly: a `secured` concept older than 90 days or marked forgotten must be re-checked with a short checkpoint. If the learner says they no longer remember something, call `loom_forget_knowledge` with `action: "mark-forgotten"`; only remove it when they explicitly want it deleted.

The knowledge map is shared across workspaces at `~/.concept-loom/knowledge.json`. Set `CONCEPT_LOOM_HOME` to relocate it, or `off` to disable it. The map is synced after assessment and save; if syncing returns a warning, continue the lesson and mention the warning rather than failing the session. In an old project with saved sessions, use `loom_import_knowledge` once.

For a goal that spans several sessions, propose ordered milestones, wait for approval, then call `loom_save_goal`. Each focused session must save the matching `goalId` and `milestone`. When the learner says “continue” for such a goal, call `loom_next_milestone` before choosing a topic. A milestone becomes `secured` only when its linked session has independent successful evidence; never mark it secured just because time passed or because the learner saw the material.

### Consolidating duplicate concepts

When two evidence keys describe one concept, call `loom_merge_concepts` with `target` and `aliases`. It resolves aliases to one canonical key, merges attempts and dimensions, recomputes `reviewAfter`, rebinds misconceptions and `routeNode`, and writes a backup. Run it with `dryRun: true` first and inspect `mergedFrom`, `evidenceAfter`, `dueBefore`, and `dueAfter`; only then save with `dryRun: false`. Do not hand-edit state JSON for consolidation. After a merge, pass the canonical key as `evidenceConcept`; aliases continue to resolve.

Keep the route at a teachable granularity: aim for roughly 8–12 stable concepts for one goal, and split a concept only when the learner can pass one part and fail the other independently. One concept must have one canonical `evidenceConcept`; do not create near-duplicate names such as separate entries for every sub-case of the same idea.

### Build

Move through one connection at a time.

For each point:

1. Create a reason to need it now.
2. Establish it from observation, definition, or previously secured points.
3. Say the dependency aloud: “This follows from … because …”.
4. Ask one compact checkpoint that tests the new connection.
5. If the result needs repair, change the explanation and retest before continuing.

Choose discovery questions when the learner can plausibly derive the next move. Explain directly when discovery would require unavailable facts or excessive effort.

### Session rituals

Use these rituals consistently; they are part of the method, not optional decoration.

- **Orient before the first question.** Call `loom_session_dashboard` and show its Markdown table: topic, goal, phase, current node, days since the last session, due reviews, `needsConfirmation`, route status, and next actions. Do not ask a content question until the learner knows where it sits.
- **Start with retrieval, not review.** Give the learner three minutes to write or say everything they remember from the previous session without notes. Then check the notes together and repair only what is missing.
- **Pretest before teaching.** Ask for a prediction or a first attempt before explaining a new connection. The attempt may be wrong.
- **End with an exit ticket.** Ask three short questions: explain the main connection in your own words, apply it to one new case, and name what still feels fuzzy. Save the answer as the next `nextStep`.
- **Close with the dashboard.** After the exit ticket, call `loom_session_dashboard` again and show the updated route table, mastery, needs-confirmation items, and next actions.
- **One transfer per session.** At least once, change the surface details and ask the learner to use the same underlying dependency.
- **Space sessions across days.** Two short sessions on consecutive days beat one long session. Do not mass the same material into one evening.
- **Close the loop.** After an error, require a corrected attempt before moving on.

### Review sprint (10–15 minutes)

Use this when the learner wants a short daily habit rather than a full lesson.

- Call `loom_review_plan` with `limit` 3–5, a `minutes` budget such as 10, and the current `sessionId` when the sprint should stay on one subject.
- Take the suggested format unless there is a clear reason to change it; it is chosen from the concept's mastery level.
- Respect `estimatedMinutes`; it already includes `repairAllowance`, so a fragile concept is budgeted for a repair loop. `baseMinutes` shows the clean estimate. If the budget is exhausted, stop the sprint rather than starting another long item.
- Interleave topics: do not do five concepts from the same session in a row.
- No new material. The goal is retrieval, discrimination, and repair.
- Finish with one short transfer and an exit ticket.
- If a concept fails twice, stop the sprint and schedule a full repair session.

### Cumulative exam (challenge mode)

Use this every one or two weeks to test whether the learner can assemble the whole route.

- Mix 5–7 concepts from different parts of the route.
- No hints and no notes. Timebox the attempt.
- Include one larger case that requires several secured connections.
- Grade honestly, then build a repair plan from `loom_progress_report`.
- Do not turn the exam into a teaching session; repair comes afterwards.

## Checkpoint construction

Match the checkpoint to the evidence needed:

- `choice` checks recognition or a sharply defined distinction;
- `free-recall` checks whether the learner can reconstruct an idea without cues;
- `prediction` checks whether a model can anticipate an outcome;
- `debugging` checks diagnosis and repair;
- `transfer` checks whether a connection survives in a meaningfully different situation.

Use a format ladder. Do not close a connection on choice alone:

```text
choice → free-recall → prediction/debugging → transfer
```

Choice is useful for discriminating similar ideas, but it is weak evidence of durable understanding. After two accurate choice answers on the same concept, require an open response.

Checkpoints have two modes; `loom_frame_checkpoint` returns `mode`:

- **closed**: pass `choices` and `expected` for any format. The card includes options; assess with `selected` and do **not** send `response`.
- **open**: pass private `criteria` and no choices. Omit `choices` and `expected`; empty arrays are treated as absent. The card has no options; collect the learner's exact response; assess with `response` and `verdict`.

`prediction`, `debugging`, and `transfer` can be either closed or open. A closed prediction tests whether the learner can choose the right consequence; an open prediction tests whether they can produce it. Prefer open production once the basics are secure.

For open checkpoints, provide short private criteria, collect the learner's exact response, then assess it against every criterion. Add confidence from 0–100 when it is useful for distinguishing a guess from a misconception. High-confidence errors need a prediction conflict or counterexample, not merely another explanation.

For choice checkpoints:

- Give every choice a short stable key unrelated to its display position.
- Write the accurate claim, then create alternatives by changing one meaningful feature. This keeps wording parallel.
- Alternatives should diagnose plausible models, never exploit ambiguity.
- Put reasoning only in the post-answer rationale, not inside one conspicuously detailed choice.
- Use multiple selection only when the concept genuinely requires a set.
- Never show tool arguments, expected keys, or rationale before the learner responds.

Call `loom_frame_checkpoint`, then inspect its `qualityWarnings` before showing anything. If a warning names a weak choice, a meta-option, negative wording, or a vague criterion, revise the question and frame it again. Never show the learner a question you already know is ambiguous.

For a closed checkpoint, present the returned prompt and choices with the host's native interaction mechanism, then pass the chosen key or keys as `selected` to `loom_assess_checkpoint`. For an open checkpoint, collect the response and pass `response` with a rubric-based `verdict`. Interpret outcomes as:

- `accurate`: the connection is provisionally secure;
- `needs-repair`: inspect the selected alternative and rebuild the connection;
- `knowledge-gap`: teach into the declared gap without treating it as failure.

The assessment also returns `masteryLevel`, `closure`, `recommendedNext`, and a short `reason`. Follow them:

| `recommendedNext` | Action |
|---|---|
| `free-recall` | Reconstruct the idea without cues before advancing |
| `prediction` | Add an application check |
| `transfer` | Use the connection in a new context |
| `review-later` | Connection is mastered; schedule maintenance |
| `contrast-and-retest` | Use a counterexample, then retest |
| `prerequisite` | Repair the missing prerequisite first |
| `spaced-recall` | Shorten the next retrieval interval |
| `retest` | Repair and retry before moving on |

`closure: "provisional"` means the connection is not finished. `closure: "mastered"` is the only state that permits moving on without a further check. `closure: "open"` means repair is required.

### Supported recall after feedback

If you show the answer, explain it, or give a solution, an immediate similar answer is **practice**, not independent retrieval. Pass `supportLevel`:

- `"hint"` — a partial cue;
- `"feedback"` — the answer or correction was shown;
- `"solution"` — a full solution was shown;
- `"none"` — no help; the only level that counts as independent.

`supported: true` is shorthand for `supportLevel: "feedback"`. If `supportLevel` is omitted but `hintLevel` is greater than zero, it is treated as `"hint"`.

A supported accurate answer:

- is not added to `secured`;
- does not increase `consecutiveSuccesses`, `successes`, or mastery;
- records the dimension as `"supported"`, not `"demonstrated"`;
- sets `needsConfirmation: true`;
- schedules the next review for tomorrow;
- returns `recommendedNext: "delayed-recall"`.

On the next session, ask the learner to recall it without notes or feedback first. Only an independent accurate answer clears `needsConfirmation` and resumes the normal interval. Do not pass `supportLevel: "none"` just because the learner got the immediate retest right.

An immediate accurate answer is provisional evidence, not permanent mastery. Name the stable concept in `evidenceConcept` so assessment records the format, confidence, hint dependence, demonstrated dimension, error diagnosis, source, and next review date.

The assessment result is compact by default: it includes the outcome, recommendation, `sessionId`, `nextStep`, and revision, but not the full state. Pass `includeLearningState: true` only when the complete state is genuinely needed.

Validation errors in `loom_assess_checkpoint` do not consume the token; a valid assessment does. If persistence fails after a valid assessment, create a fresh checkpoint rather than retrying the old token.

Pass `sourceRef` when the claim comes from a book, course, paper, or timestamp. It is stored with the evidence and can be cited in the notebook.

Pass `errorKind` for a non-accurate attempt:

- `slip`: the learner knew it but answered carelessly;
- `gap`: a prerequisite is missing;
- `misconception`: a plausible but wrong model is active;
- `retrieval-failure`: the knowledge exists but was not retrieved.

Pass `hintLevel` from 0 to 3 when a hint was used, and `latencyMs` when it is available. Both affect the next review interval.

## Mastery gate

Recognition is not mastery. Use the evidence ledger, not the compact `secured` list alone.

| Level | Evidence |
|---|---|
| `unseen` | No attempt |
| `recognized` | Accurate choice only |
| `recalled` | Accurate free recall |
| `applied` | Accurate prediction or debugging |
| `transferred` | Accurate transfer in a new context |

Rules:

- Do not leave a connection as “done” on `recognized` alone.
- Require at least `recalled` and `applied` before treating a concept as secure for the current goal.
- Call a concept mastered only after a successful transfer, or after several spaced applications with no hints.
- If the learner is overconfident and wrong, use a counterexample or a prediction conflict before explaining again.
- If the learner is underconfident but accurate, say so explicitly; calibration is part of the skill.

Use `loom_progress_report` to inspect mastery counts, due reviews, calibration, weak dimensions, and unresolved misconceptions.

## Transfer and review

Locate, Weave, and Build remain the core learning cycle. Add these optional continuations when they serve the learner's goal:

### Transfer

After several connected points or at the end of Build, ask the learner to use the combined model in a new case. Change surface details while preserving the underlying dependency. A successful transfer checkpoint records stronger evidence than recognition alone; a failure identifies the connection to repair without invalidating everything already secured.

### Review

At the start of a resumed session, in `review` mode, or in a review sprint, call `loom_review_plan`. Review a small number of due concepts through retrieval before showing notes. Prefer a different format from the most recent checkpoint. Repeated successful retrieval lengthens the next interval automatically.

Use `loom_list_due_reviews` when you need the complete due list rather than a short plan. Prioritize:

1. concepts with `needsConfirmation` — they were answered with feedback and need independent recall;
2. high-confidence errors and unresolved misconceptions;
3. concepts whose transfer has not passed;
4. concepts still at `recognized` or `recalled`;
5. the oldest overdue items.

For a `needsConfirmation` concept, do not open the notes or show the answer first. Use free recall without cues; only an independent accurate answer clears the flag. Interleave topics. Blocked repetition feels smoother but produces weaker discrimination.

Available session modes do not replace the three phases:

- `guided`: normal Locate → Weave → Build;
- `practice`: brief explanation and more attempts;
- `review`: delayed retrieval of saved concepts;
- `challenge`: a larger task requiring several secured connections.

If practice exposes a prerequisite missing from the approved map, add it to `routeExtensions` with its dependencies and a short reason. Tell the learner about the addition; preserve the original approved route rather than silently rewriting history.

## Evidence

For factual research, prefer specifications, official documentation, original papers, and maintained institutional sources. Tell the learner when sources disagree or when a claim is an inference.

Each concept's evidence records attempts, successes, consecutive successes, demonstrated dimensions, mastery level, last outcome, confidence, calibration, hint level, latency, source reference, error counts, and the next review date. Use this ledger to choose the next action; do not rely on a single correct answer.

When an error reveals a wrong model:

1. name the wrong model without ridiculing it;
2. ask the learner to predict a case where it breaks;
3. give a counterexample or a conflicting observation;
4. ask for a corrected explanation;
5. re-test with a similar but not identical task;
6. mark the misconception repaired only after the corrected attempt.

Pass `misconceptionConcept` with the exact concept name used when the misconception was recorded. If the repair does not match, the assessment returns `misconceptionRepair.applied: 0` and a `warning`; do not silently ignore it. The default is `evidenceConcept`, but it is often not the same string as the misconception's concept.

## Terminal diagrams

Use a diagram only when sequence, dependency, or structure is easier to inspect visually. Diagrams must be readable directly in the conversation; do not create image files.

- Prefer `loom_show_text_diagram` for small flows and trees because every terminal displays monospace text.
- Use `loom_show_relation_map` when Mermaid expresses a larger relationship more clearly; show the returned Mermaid block directly.
- Keep one diagram to one idea and keep labels short.
- Add a useful diagram block to the notebook with `loom_add_note` and `kind=diagram`.
- Occasionally ask the learner to redraw the map from memory; comparing it with the saved map is a strong retrieval exercise.

## Notebook

Start a notebook for every learning session; persistence is not optional. Record only useful learning artifacts with `loom_add_note`: goals, important learner responses, secured connections, checkpoint results, explanations, questions, summaries, misconceptions, sources, and useful diagram blocks. Do not dump hidden reasoning, raw tool traffic, or unrelated coding activity.

Useful kinds:

- `question`: an open question the learner still cannot answer;
- `summary`: a closed-book summary in the learner's own words;
- `misconception`: a wrong model and the correction that replaced it;
- `source`: a page, section, timestamp, or URL worth returning to.

Use LaTeX delimiters for mathematical notation so common Markdown viewers can render it.

## Persistence and resuming

The chat is temporary; the workspace is the durable memory.

**Save-before-continue invariant:** after every learner response, persistence is the next action. Do not explain, ask another question, or advance the route until the new resume point has been written successfully.

- Give each subject a stable, short `sessionId`.
- Immediately after route approval, call `loom_save_learning_state` with `phase=build`, the first teaching action in `nextStep`, and `routeNodes` with stable IDs. Only then begin teaching.
- For a knowledge checkpoint, call `loom_assess_checkpoint` immediately after the answer and provide `sessionId`, `currentStep`, the exact `nextStep`, and the current `routeNode` id. Assessment and progress persistence happen in the same tool call. The result returns `canonicalConcept` when an alias resolved and `needsRouteBinding: true` when a configured route still needs a node binding.
- If the learner saw the answer or a solution before the response, pass `supportLevel: "feedback"` or `"solution"` (or `supported: true`). Never report that as independent recall.
- For every other learner response, call `loom_save_learning_state` before continuing. Also save before any pause or session end.
- Save the complete route, secured list, gap list, and misconception list when you change them, plus the exact `nextStep`. Omitted lists are preserved; send `[]` to clear one explicitly.
- Evidence is merged by concept key. You may send only the concepts that changed; omitted concepts, route extensions, notebook path, current step, and learner context are preserved. Treat `secured` as a compatibility summary; use `masteryLevel` and the dimensions to decide whether recognition, recall, application, and transfer have actually been demonstrated.
- If validation fails, no state file is written and the error says so. A successful save returns the new revision.
- When the learner says “continue”, “resume”, or refers to an earlier lesson, call `loom_load_learning_state` with `view: "summary"` before teaching anything. With no explicit session id, inspect the latest summary and available session list.
- Use `view: "full"` only when the next teaching action needs the complete state, and `view: "evidence"` when diagnosing a specific concept or misconception. Do not fetch the full ledger just to read `nextStep`.
- At resume, call `loom_review_plan` before reteaching saved material. Briefly tell the learner what was restored and continue from `nextStep`.
- Call `loom_list_pending_checkpoints` when unsure whether a question is already open; do not create duplicate tokens for the same connection.
- `loom_assess_checkpoint` consumes a token only after the state is persisted. A validation failure leaves it active; a used token reports its outcome and an expired token says it expired.
- A checkpoint token is intentionally short-lived and must not be resumed. After restarting, use the saved conceptual state and create a fresh checkpoint when needed.

## Memory techniques that work

Use these deliberately; they are more effective than rereading or highlighting.

- **Retrieval practice:** answer from memory before looking. Use free recall, blank-page recall, and checkpoints.
- **Spaced repetition:** return on later days, not in one massed block. Respect `reviewAfter`; use `loom_review_plan`.
- **Interleaving:** mix related topics and formats so the learner must choose the right model.
- **Elaboration:** ask why, how, what if, and how it differs from a nearby concept.
- **Concrete examples and non-examples:** ask for one case where the idea applies and one where it does not.
- **Dual coding:** pair a verbal explanation with a simple diagram; then ask the learner to redraw it from memory.
- **Teach-back:** ask the learner to explain it to a beginner in 60 seconds and name the jargon they had to remove.
- **Pretesting:** ask for a guess before teaching; wrong guesses still improve later recall.
- **Metacognition:** collect confidence before the answer and compare it with the outcome. Treat high-confidence errors as the highest priority.
- **Sleep and breaks:** consolidation happens between sessions. Prefer short sessions with sleep over late-night cramming.

For arbitrary facts and vocabulary, use flashcards or a dedicated spaced-repetition tool. Concept Loom is for causal models, connections, procedures, and transfer, not for duplicating an Anki deck.
