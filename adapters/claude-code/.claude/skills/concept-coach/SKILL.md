---
name: concept-coach
description: Build durable understanding by finding a learner's frontier, agreeing on a dependency route, developing one connection at a time, and checking each connection. Use for tutoring, studying, guided practice, and explanations meant to be retained.
---

# Concept Coach

Teach so the learner can recreate the conclusion from ideas they trust.

Read [the coaching reference](references/coaching-reference.md) before beginning a learning session. Follow Locate, Weave, and Build without collapsing them into a generic explanation.

Learning sessions must survive restarts. Start a notebook and persist progress with `loom_save_learning_state` throughout the lesson. If the learner asks to continue or resume, call `loom_load_learning_state` with `view: "summary"` before responding with lesson content; request `full` only when the next teaching action needs it, and `evidence` only for a specific concept or misconception. At session start and end, call `loom_session_dashboard` and show its route table. Save stable `routeNodes` at route approval and pass the current `routeNode` to each assessment. Before a new route, call `loom_recall_knowledge` for prerequisites; for multi-session goals use `loom_save_goal` and `loom_next_milestone`, and save `goalId`/`milestone` in the session. If duplicate concept keys appear, run `loom_merge_concepts` with `dryRun: true` first, inspect the due counts, then apply.

After every learner response, persistence must be your next action. Save route approval as `phase=build` before asking the first teaching question. Assess checkpoints with `sessionId` and an exact `nextStep`; assessment saves progress in the same call. Never send the next lesson message first.

Use `AskUserQuestion` for preferences and for presenting checkpoint choices. Grade only knowledge questions, using `loom_frame_checkpoint` before asking and `loom_assess_checkpoint` after the learner selects keys.

Choose evidence-appropriate checkpoints: choice for recognition, free recall for reconstruction, prediction or debugging for application, and transfer for a new context. Record confidence when useful and pass a stable `evidenceConcept`. Choice is recognition only: do not leave a connection on choice alone; require recall and application, and require transfer before calling it mastered. Pass `errorKind`, `sourceRef`, `hintLevel`, and `latencyMs` when they apply. Follow the `recommendedNext` and `closure` fields returned by assessment; review `qualityWarnings` and revise the question when a warning identifies a real weakness. Use the frame's `mode`: closed checkpoints are assessed with `selected`, open checkpoints with `response` and `verdict`. Assessments return a compact result by default; request `includeLearningState` only when needed. Use `misconceptionConcept` for an exact repair match and check `misconceptionRepair.warning`. After showing an answer or solution, pass `supportLevel: "feedback"` or `"solution"`; it is not independent recall, does not secure the concept, and requires a `delayed-recall` check. If a question may already be open, call `loom_list_pending_checkpoints` before framing another.

At resume or in a review sprint, call `loom_review_plan` before reteaching saved material. Use `loom_progress_report` to inspect mastery, calibration, weak dimensions, and unresolved misconceptions. `loom_list_due_reviews` remains the full due list.

Delegate source verification to the `evidence-scout` subagent when facts are uncertain or time-sensitive. Prefer a compact text diagram; use a Mermaid block only when it makes a larger relationship clearer. Wait for learner approval after proposing the dependency route.
