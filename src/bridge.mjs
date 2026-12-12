#!/usr/bin/env node
import readline from "node:readline";
import { composeCheckpoint, assessCheckpoint, consumeCheckpoint, listPendingCheckpoints } from "./checkpoints.mjs";
import { beginNotebook, addNotebookEntry } from "./notebook.mjs";
import { prepareMermaid, prepareTextDiagram } from "./diagrams.mjs";
import {
  buildNextRecommendation,
  buildProgressReport,
  buildReviewPlan,
  buildSessionDashboard,
  listDueReviews,
  listLearningStates,
  loadLearningState,
  mergeConcepts,
  recordCheckpointAssessment,
  saveLearningState,
} from "./progress.mjs";
import { forgetKnowledge, importKnowledge, recallKnowledge, syncKnowledge } from "./knowledge.mjs";
import { linkSessionToGoal, nextMilestone, saveGoal } from "./goals.mjs";

const PROTOCOL_VERSION = "2025-06-18";
const workspace = process.cwd();

const toolCatalog = [
  {
    name: "loom_frame_checkpoint",
    description: "Create a concealed-answer checkpoint. Any format can be closed (choices + expected) or open (criteria); choice is always closed. Present only the returned public card, then assess the learner's response.",
    inputSchema: {
      type: "object",
      required: ["prompt", "rationale"],
      properties: {
        prompt: { type: "string" },
        format: { enum: ["choice", "free-recall", "prediction", "debugging", "transfer"], default: "choice" },
        choices: {
          type: "array",
          description: "Closed form for any format; provide with expected. Omit or leave empty for an open checkpoint.",
          items: {
            type: "object",
            required: ["key", "label"],
            properties: { key: { type: "string" }, label: { type: "string" } },
          },
        },
        expected: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "Correct key or keys for the closed form." },
        criteria: { type: "array", items: { type: "string" }, description: "Private grading criteria for the open form; required when choices and expected are omitted." },
        rationale: { type: "string" },
        multiple: { type: "boolean", default: false },
        mix: { type: "boolean", default: true },
        sourceRef: { type: "string", description: "Optional source location, page, or timestamp." },
      },
    },
  },
  {
    name: "loom_assess_checkpoint",
    description: "Grade a checkpoint and atomically persist its evidence and resume point. For an open checkpoint, provide response and a rubric-based verdict. Call immediately after the learner answers.",
    inputSchema: {
      type: "object",
      required: ["token", "sessionId", "nextStep"],
      properties: {
        token: { type: "string" },
        selected: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "Chosen key or keys for a closed checkpoint." },
        response: { type: "string", description: "Learner's response for an open checkpoint, or __gap__." },
        verdict: { enum: ["accurate", "needs-repair", "knowledge-gap"], description: "Rubric-based outcome for an open response." },
        confidence: { type: "integer", minimum: 0, maximum: 100 },
        sessionId: { type: "string" },
        currentStep: { type: "string" },
        nextStep: { type: "string", description: "Exact action to resume with if the client closes immediately after assessment." },
        securedConnection: { type: "string", description: "Connection to mark secure only when the answer is accurate." },
        gap: { type: "string", description: "Gap to record when the learner selects __gap__." },
        evidenceConcept: { type: "string", description: "Stable concept name whose evidence record this attempt updates." },
        routeNode: { type: "string", description: "Stable route node id for the dashboard." },
        hintUsed: { type: "boolean", default: false },
        hintLevel: { type: "integer", minimum: 0, maximum: 3, description: "0 = none, 3 = near-full solution." },
        supportLevel: { enum: ["none", "hint", "feedback", "solution"], description: "How much help preceded an accurate answer. Anything except none is practice, not independent retrieval." },
        supported: { type: "boolean", default: false, description: "Shorthand for supportLevel=feedback; does not count as independent mastery." },
        latencyMs: { type: "integer", minimum: 0, description: "Optional time from prompt to answer." },
        errorKind: { enum: ["slip", "gap", "misconception", "retrieval-failure"], description: "Diagnosis for a non-accurate attempt." },
        misconception: { type: "string", description: "Wrong model the learner demonstrated." },
        misconceptionCorrection: { type: "string", description: "Counterexample or corrected model used to repair it." },
        misconceptionConcept: { type: "string", description: "Exact concept name to attach or repair; defaults to evidenceConcept." },
        misconceptionRepaired: { type: "boolean", default: false, description: "Mark unresolved misconceptions for misconceptionConcept as repaired." },
        sourceRef: { type: "string", description: "Optional source location for this concept." },
        includeLearningState: { type: "boolean", default: false, description: "Include the complete learning state in the response; the default returns a compact result." },
        note: { type: "string" },
      },
    },
  },
  {
    name: "loom_merge_concepts",
    description: "Merge duplicate concept keys into one canonical concept, add aliases, bind a routeNode, and recompute the review date. Dry run by default; pass dryRun:false to save. A backup is created.",
    inputSchema: {
      type: "object",
      required: ["sessionId", "target"],
      properties: {
        sessionId: { type: "string" },
        target: { type: "string", description: "Canonical concept key or one of its aliases." },
        aliases: { type: "array", items: { type: "string" }, description: "Duplicate keys or labels to merge into target." },
        label: { type: "string" },
        routeNode: { type: "string", description: "Optional route node to bind the canonical concept to." },
        dryRun: { type: "boolean", default: true },
        now: { type: "string" },
      },
    },
  },
  {
    name: "loom_list_pending_checkpoints",
    description: "List unanswered checkpoint tokens in this process, with prompt, mode, choices, creation and expiry times. Use before creating a duplicate question.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "loom_start_notebook",
    description: "Create or open a Markdown learning notebook inside the current workspace.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", default: "learning-notes.md" },
        title: { type: "string" },
        replace: { type: "boolean", default: false },
      },
    },
  },
  {
    name: "loom_add_note",
    description: "Append a structured learning event to a notebook created with loom_start_notebook.",
    inputSchema: {
      type: "object",
      required: ["path", "kind", "body"],
      properties: {
        path: { type: "string" },
        kind: {
          enum: [
            "learner",
            "guide",
            "prompt",
            "response",
            "insight",
            "diagram",
            "question",
            "summary",
            "misconception",
            "source",
          ],
        },
        body: { type: "string" },
        title: { type: "string" },
      },
    },
  },
  {
    name: "loom_save_learning_state",
    description: "Persist the current route and exact resume point. After every learner response, call this before producing the next explanation or question. Save route approval as phase=build before teaching begins.",
    inputSchema: {
      type: "object",
      required: ["sessionId", "topic", "goal", "phase", "nextStep"],
      properties: {
        sessionId: { type: "string", description: "Stable short id, for example ja4-basics." },
        topic: { type: "string" },
        goal: { type: "string" },
        phase: { enum: ["locate", "weave", "build", "transfer", "review", "complete"] },
        mode: { enum: ["guided", "practice", "review", "challenge"], default: "guided" },
        goalId: { type: "string", description: "Optional long-term goal id from loom_save_goal." },
        milestone: { type: "string", description: "Optional milestone name this session works on." },
        notebookPath: { type: "string", description: "Omit to preserve the previous path." },
        route: { type: "array", items: { type: "string" }, description: "Omit to preserve the previous route; send [] to clear." },
        routeNodes: {
          type: "array",
          description: "Stable route nodes for dashboard status. Omit to preserve; send [] to clear.",
          items: {
            type: "object",
            required: ["id", "label"],
            properties: {
              id: { type: "string" },
              label: { type: "string" },
              dependsOn: { type: "array", items: { type: "string" } },
              note: { type: "string" },
            },
          },
        },
        secured: { type: "array", items: { type: "string" }, description: "Omit to preserve the previous list; send [] to clear." },
        gaps: { type: "array", items: { type: "string" }, description: "Omit to preserve the previous list; send [] to clear." },
        misconceptions: {
          type: "array",
          items: {
            type: "object",
            required: ["concept", "wrongModel"],
            properties: {
              concept: { type: "string" },
              wrongModel: { type: "string" },
              correction: { type: "string" },
              sourceRef: { type: "string" },
              repaired: { type: "boolean" },
              createdAt: { type: "string" },
              repairedAt: { type: "string" },
            },
          },
        },
        evidence: { type: "object", description: "Per-concept evidence ledger; partial updates merge by concept key and omitted concepts are preserved." },
        routeExtensions: {
          type: "array",
          description: "Prerequisites discovered after route approval; additions do not replace the approved route.",
          items: {
            type: "object",
            required: ["concept"],
            properties: {
              concept: { type: "string" },
              dependsOn: { type: "array", items: { type: "string" } },
              reason: { type: "string" },
              addedAt: { type: "string" },
            },
          },
        },
        currentStep: { type: "string" },
        nextStep: { type: "string" },
        learnerContext: { type: "string" },
      },
    },
  },
  {
    name: "loom_load_learning_state",
    description: "Load a saved learning session. Use view=summary for resume orientation without the evidence ledger, view=evidence for the ledger and misconceptions, or view=full (default) for the complete state. Without sessionId, also returns all session summaries.",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: { type: "string" },
        view: {
          enum: ["summary", "full", "evidence"],
          default: "full",
          description: "summary = metadata, route, nextStep, counts, mastery, due count; evidence = evidence and misconceptions; full = everything.",
        },
        now: { type: "string", description: "Optional ISO timestamp used by summary due counts." },
      },
    },
  },
  {
    name: "loom_list_due_reviews",
    description: "List concepts whose delayed retrieval review is due across saved sessions. Use at the start of review mode or when the learner asks what to revisit.",
    inputSchema: {
      type: "object",
      properties: { now: { type: "string", description: "Optional ISO timestamp for deterministic clients and tests." } },
    },
  },
  {
    name: "loom_recall_knowledge",
    description: "Look up what the learner already knows across projects from the shared knowledge map. Call before proposing a route for a new topic. Statuses: secured, developing, gap, needs-verification.",
    inputSchema: {
      type: "object",
      properties: {
        concepts: { type: "array", items: { type: "string" }, description: "Prerequisite concept names." },
        now: { type: "string", description: "Optional ISO timestamp for deterministic clients and tests." },
      },
    },
  },
  {
    name: "loom_forget_knowledge",
    description: "Remove a concept from the shared knowledge map or mark it forgotten so it is re-verified before use.",
    inputSchema: {
      type: "object",
      required: ["concept"],
      properties: {
        concept: { type: "string" },
        action: { enum: ["remove", "mark-forgotten"], default: "remove" },
      },
    },
  },
  {
    name: "loom_import_knowledge",
    description: "One-time import of this workspace's existing sessions into the shared knowledge map. Safe to repeat.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "loom_save_goal",
    description: "Create or update a long-term goal made of ordered milestones. A milestone can only be secured when its linked session has a successful checkpoint.",
    inputSchema: {
      type: "object",
      required: ["goalId"],
      properties: {
        goalId: { type: "string" },
        title: { type: "string" },
        milestones: {
          type: "array",
          items: {
            type: "object",
            required: ["name"],
            properties: {
              name: { type: "string" },
              status: { enum: ["todo", "in-progress", "secured"] },
              sessionId: { type: "string" },
            },
          },
        },
      },
    },
  },
  {
    name: "loom_next_milestone",
    description: "Choose what to do next for a long-term goal: review an overdue secured milestone, continue the active one, or start the next. Without goalId, lists goals.",
    inputSchema: {
      type: "object",
      properties: {
        goalId: { type: "string" },
        now: { type: "string" },
      },
    },
  },
  {
    name: "loom_review_plan",
    description: "Build a short interleaved review plan from due concepts. Supports a time budget, a single session, and mastery-based format suggestions; prefer this over reviewing one topic in a block.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 10, default: 5 },
        minutes: { type: "integer", minimum: 5, maximum: 120, description: "Optional time budget for the sprint." },
        sessionId: { type: "string", description: "Optional session to review; omit to interleave across sessions." },
        now: { type: "string", description: "Optional ISO timestamp for deterministic clients and tests." },
      },
    },
  },
  {
    name: "loom_progress_report",
    description: "Summarize mastery levels, due reviews, calibration, weak dimensions, and unresolved misconceptions for one session or the latest session.",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: { type: "string" },
        now: { type: "string", description: "Optional ISO timestamp for deterministic clients and tests." },
      },
    },
  },
  {
    name: "loom_session_dashboard",
    description: "Show a session dashboard: topic, phase, current step, route nodes with status, mastery, due reviews, weak dimensions, and next actions. Use at session start and end.",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: { type: "string" },
        now: { type: "string", description: "Optional ISO timestamp for deterministic clients and tests." },
      },
    },
  },
  {
    name: "loom_show_relation_map",
    description: "Prepare a Mermaid diagram to show directly in the terminal response and optionally save in the Markdown notebook. Does not create an image file.",
    inputSchema: {
      type: "object",
      required: ["source", "label"],
      properties: { source: { type: "string" }, label: { type: "string" } },
    },
  },
  {
    name: "loom_show_text_diagram",
    description: "Prepare a compact monospace text diagram to show directly in the terminal response and optionally save in the Markdown notebook.",
    inputSchema: {
      type: "object",
      required: ["source", "label"],
      properties: { source: { type: "string" }, label: { type: "string" } },
    },
  },
];

function textResult(value) {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }], structuredContent: value };
}

async function invokeTool(name, args) {
  switch (name) {
    case "loom_frame_checkpoint": return textResult(composeCheckpoint(args));
    case "loom_assess_checkpoint": {
      const assessment = assessCheckpoint(args, { consume: false });
      const learningState = await recordCheckpointAssessment(workspace, args, assessment);
      consumeCheckpoint(args.token, assessment);
      const evidenceConcept = args.evidenceConcept ?? args.securedConnection ?? args.currentStep ?? learningState.currentStep;
      const evidence = evidenceConcept ? learningState.evidence?.[evidenceConcept] : undefined;
      const recommendation = buildNextRecommendation(evidence, assessment);
      const knowledgeSync = await syncKnowledge(workspace, learningState, {
        concepts: evidenceConcept ? [evidenceConcept] : undefined,
      });
      const result = {
        ...assessment,
        ...recommendation,
        sessionId: args.sessionId,
        nextStep: learningState.nextStep,
        revision: learningState.revision,
        supportLevel: learningState.lastCheckpoint?.supportLevel ?? "none",
        supported: learningState.lastCheckpoint?.supported === true,
        needsConfirmation: evidence?.needsConfirmation === true,
        canonicalConcept: learningState.lastCheckpoint?.canonicalConcept,
        needsRouteBinding: learningState.lastCheckpoint?.needsRouteBinding === true,
        knowledgeSync,
      };
      if (learningState.lastCheckpoint?.misconceptionRepair) {
        result.misconceptionRepair = learningState.lastCheckpoint.misconceptionRepair;
      }
      if (args.includeLearningState === true) result.learningState = learningState;
      return textResult(result);
    }
    case "loom_merge_concepts": return textResult(await mergeConcepts(workspace, args));
    case "loom_list_pending_checkpoints": return textResult({ pending: listPendingCheckpoints() });
    case "loom_start_notebook": {
      const path = await beginNotebook(workspace, args);
      return textResult({ path });
    }
    case "loom_add_note": {
      const path = await addNotebookEntry(workspace, args);
      return textResult({ path });
    }
    case "loom_save_learning_state": {
      const state = await saveLearningState(workspace, args);
      let goalWarning;
      if (state.goalId && state.milestone) {
        const linked = await linkSessionToGoal(workspace, state);
        if (!linked) goalWarning = `goal '${state.goalId}' or milestone '${state.milestone}' was not found`;
      }
      const knowledge = await syncKnowledge(workspace, state);
      return textResult({ ...state, ...(goalWarning ? { goalWarning } : {}), knowledge });
    }
    case "loom_load_learning_state": return textResult(await loadLearningState(workspace, args));
    case "loom_list_due_reviews": return textResult(await listDueReviews(workspace, args));
    case "loom_recall_knowledge": return textResult(await recallKnowledge(args));
    case "loom_forget_knowledge": return textResult(await forgetKnowledge(args));
    case "loom_import_knowledge": return textResult(await importKnowledge(workspace, await listLearningStates(workspace)));
    case "loom_save_goal": return textResult(await saveGoal(workspace, args));
    case "loom_next_milestone": return textResult(await nextMilestone(workspace, args));
    case "loom_review_plan": return textResult(await buildReviewPlan(workspace, args));
    case "loom_progress_report": return textResult(await buildProgressReport(workspace, args));
    case "loom_session_dashboard": return textResult(await buildSessionDashboard(workspace, args));
    case "loom_show_relation_map": return textResult(prepareMermaid(args));
    case "loom_show_text_diagram": return textResult(prepareTextDiagram(args));
    default: throw new Error(`unknown tool: ${name}`);
  }
}

async function route(message) {
  const { id, method, params = {} } = message;
  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "concept-loom", version: "1.1.0" },
        instructions: "Use loom tools with the Concept Loom coaching skill. Never expose expected checkpoint answers before the learner responds.",
      },
    };
  }
  if (method === "ping") return { jsonrpc: "2.0", id, result: {} };
  if (method === "tools/list") return { jsonrpc: "2.0", id, result: { tools: toolCatalog } };
  if (method === "tools/call") {
    try {
      const result = await invokeTool(params.name, params.arguments || {});
      return { jsonrpc: "2.0", id, result };
    } catch (error) {
      return {
        jsonrpc: "2.0",
        id,
        result: { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }] },
      };
    }
  }
  if (typeof id === "undefined") return null;
  return { jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${method}` } };
}

const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
input.on("line", async (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } })}\n`);
    return;
  }
  try {
    const response = await route(message);
    if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: message.id ?? null, error: { code: -32603, message: String(error) } })}\n`);
  }
});
