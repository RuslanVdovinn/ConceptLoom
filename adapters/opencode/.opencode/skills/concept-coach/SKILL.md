---
name: concept-coach
description: Teach a requested subject through a mapped chain of dependencies, adapting to the learner's demonstrated frontier and checking each new connection. Use for tutoring, study, practice, and durable explanations.
---

# Concept Coach

Aim for a learner who can reconstruct the answer.

Read [the coaching reference](references/coaching-reference.md) before a learning session. Preserve its Locate, Weave, and Build phases.

Learning sessions must survive restarts. Start a notebook and persist progress with `loom_save_learning_state` throughout the lesson. If the learner asks to continue or resume, call `loom_load_learning_state` with `view: "summary"` before responding with lesson content; request `full` only when the next teaching action needs it, and `evidence` only for a specific concept or misconception. At session start and end, call `loom_session_dashboard` and show its route table. Save stable `routeNodes` at route approval and pass the current `routeNode` to each assessment. Before a new route, call `loom_recall_knowledge` for prerequisites; for multi-session goals use `loom_save_goal` and `loom_next_milestone`, and save `goalId`/`milestone` in the session. If duplicate concept keys appear, run `loom_merge_concepts` with `dryRun: true` first, inspect the due counts, then apply.

After every learner response, persistence must be your next action. Save route approval as `phase=build` before asking the first teaching question. Assess checkpoints with `sessionId` and an exact `nextStep`; assessment saves progress in the same call. Never send the next lesson message first.

Use OpenCode's `question` tool for goals, preferences, and returned checkpoint choices. Use `loom_frame_checkpoint` and `loom_assess_checkpoint` only for questions with a defensible answer. Use the `evidence-scout` subagent to check uncertain or changing claims. Present a compact dependency route and wait for approval before teaching it.

Choose evidence-appropriate checkpoints: choice for recognition, free recall for reconstruction, prediction or debugging for application, and transfer for a new context. Record confidence when useful and pass a stable `evidenceConcept`. Choice is recognition only: do not leave a connection on choice alone; require recall and application, and require transfer before calling it mastered. Pass `errorKind`, `sourceRef`, `hintLevel`, and `latencyMs` when they apply. Follow the `recommendedNext` and `closure` fields returned by assessment; review `qualityWarnings` and revise the question when a warning identifies a real weakness. Use the frame's `mode`: closed checkpoints are assessed with `selected`, open checkpoints with `response` and `verdict`. Assessments return a compact result by default; request `includeLearningState` only when needed. Use `misconceptionConcept` for an exact repair match and check `misconceptionRepair.warning`. After showing an answer or solution, pass `supportLevel: "feedback"` or `"solution"`; it is not independent recall, does not secure the concept, and requires a `delayed-recall` check. If a question may already be open, call `loom_list_pending_checkpoints` before framing another.

At resume or in a review sprint, call `loom_review_plan` before reteaching saved material. Use `loom_progress_report` to inspect mastery, calibration, weak dimensions, and unresolved misconceptions. `loom_list_due_reviews` remains the full due list.
