import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  buildNextRecommendation,
  buildProgressReport,
  buildReviewPlan,
  buildSessionDashboard,
  listDueReviews,
  mergeConcepts,
  loadLearningState,
  recordCheckpointAssessment,
  saveLearningState,
} from "../src/progress.mjs";
import { assessCheckpoint, composeCheckpoint } from "../src/checkpoints.mjs";

test("persists and restores a learning session", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  await saveLearningState(root, {
    sessionId: "ja4-basics",
    topic: "JA4",
    goal: "Understand JA4 fingerprints",
    phase: "build",
    route: ["TLS ClientHello", "JA4 components"],
    secured: ["TLS ClientHello"],
    gaps: [],
    currentStep: "TLS ClientHello",
    nextStep: "Explain JA4 components",
  });

  const restored = await loadLearningState(root, { sessionId: "ja4-basics" });
  assert.equal(restored.state.nextStep, "Explain JA4 components");
  assert.deepEqual(restored.state.secured, ["TLS ClientHello"]);
  const diskState = JSON.parse(await readFile(join(root, ".concept-loom/sessions/ja4-basics.json"), "utf8"));
  assert.equal(diskState.revision, 1);
});

test("returns the latest state and session summaries", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  await saveLearningState(root, {
    sessionId: "first",
    topic: "First",
    goal: "Learn first",
    phase: "locate",
    nextStep: "Probe",
  });
  await new Promise((resolveDelay) => setTimeout(resolveDelay, 2));
  await saveLearningState(root, {
    sessionId: "second",
    topic: "Second",
    goal: "Learn second",
    phase: "weave",
    nextStep: "Approve route",
  });

  const restored = await loadLearningState(root);
  assert.equal(restored.state.sessionId, "second");
  assert.equal(restored.sessions.length, 2);
});

test("updates a session atomically and increments its revision", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  const base = {
    sessionId: "topic",
    topic: "Topic",
    goal: "Learn topic",
    phase: "build",
    nextStep: "Step one",
  };
  await saveLearningState(root, base);
  const updated = await saveLearningState(root, { ...base, secured: ["Step one"], nextStep: "Step two" });
  assert.equal(updated.revision, 2);
  assert.deepEqual(updated.secured, ["Step one"]);
});

test("records checkpoint outcome before the lesson continues", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  await saveLearningState(root, {
    sessionId: "ja4",
    topic: "JA4",
    goal: "Understand JA4",
    phase: "build",
    route: ["TLS", "JA4"],
    nextStep: "Check TLS understanding",
  });

  const updated = await recordCheckpointAssessment(root, {
    sessionId: "ja4",
    currentStep: "TLS",
    nextStep: "Explain JA4 fields",
    securedConnection: "TLS ClientHello structure",
  }, {
    outcome: "accurate",
    selected: ["client-hello"],
  });

  assert.equal(updated.nextStep, "Explain JA4 fields");
  assert.deepEqual(updated.secured, ["TLS ClientHello structure"]);
  assert.equal(updated.lastCheckpoint.outcome, "accurate");
  assert.equal(updated.evidence["TLS ClientHello structure"].dimensions.recognition, "demonstrated");
  assert.equal(updated.evidence["TLS ClientHello structure"].attempts, 1);
  assert.equal(updated.revision, 2);
});

test("tracks transfer evidence, confidence, hints, and delayed review", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  await saveLearningState(root, {
    sessionId: "transactions",
    topic: "Transactions",
    goal: "Choose isolation levels",
    phase: "build",
    mode: "practice",
    route: ["Atomicity", "Isolation"],
    routeExtensions: [{ concept: "Write skew", dependsOn: ["Isolation"], reason: "Found during practice" }],
    nextStep: "Try a transfer problem",
  });

  const updated = await recordCheckpointAssessment(root, {
    sessionId: "transactions",
    currentStep: "Isolation",
    nextStep: "Review tomorrow",
    evidenceConcept: "Isolation trade-offs",
    hintUsed: false,
  }, {
    format: "transfer",
    outcome: "accurate",
    response: "Use serializable because the invariant spans rows.",
    confidence: 85,
    calibration: "well-calibrated",
  });

  const evidence = updated.evidence["Isolation trade-offs"];
  assert.equal(updated.mode, "practice");
  assert.equal(updated.routeExtensions[0].concept, "Write skew");
  assert.equal(evidence.dimensions.transfer, "demonstrated");
  assert.equal(evidence.transferPassed, true);
  assert.equal(evidence.lastConfidence, 85);
  assert.match(evidence.reviewAfter, /^\d{4}-\d{2}-\d{2}T/);

  const reviews = await listDueReviews(root, { now: "2100-01-01T00:00:00.000Z" });
  assert.equal(reviews.due.length, 1);
  assert.equal(reviews.due[0].concept, "Isolation trade-offs");
});

test("infers due reviews for legacy evidence without reviewAfter", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  await saveLearningState(root, {
    sessionId: "legacy",
    topic: "Legacy",
    goal: "Review old evidence",
    phase: "review",
    nextStep: "Review legacy concepts",
  });

  const path = join(root, ".concept-loom/sessions/legacy.json");
  const state = JSON.parse(await readFile(path, "utf8"));
  state.updatedAt = "2026-01-01T00:00:00.000Z";
  state.evidence = {
    "old-concept": { attempts: 1, consecutiveSuccesses: 1, lastOutcome: "accurate" },
  };
  await writeFile(path, `${JSON.stringify(state, null, 2)}\n`, "utf8");

  const reviews = await listDueReviews(root, { now: "2026-01-03T00:00:00.000Z" });
  assert.equal(reviews.due.length, 1);
  assert.equal(reviews.due[0].concept, "old-concept");
  assert.equal(reviews.due[0].inferred, true);
});

test("raises mastery from recognition to transfer", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  await saveLearningState(root, {
    sessionId: "mastery",
    topic: "Mastery",
    goal: "Climb the mastery ladder",
    phase: "build",
    nextStep: "Start",
  });

  const choice = composeCheckpoint({
    prompt: "Pick one",
    choices: [{ key: "a", label: "A" }, { key: "b", label: "B" }],
    expected: "a",
    rationale: "A is expected.",
  });
  let state = await recordCheckpointAssessment(root, {
    sessionId: "mastery",
    currentStep: "concept",
    nextStep: "Recall it",
    securedConnection: "concept",
    evidenceConcept: "concept",
  }, assessCheckpoint({ token: choice.token, selected: "a" }));
  assert.equal(state.evidence.concept.masteryLevel, "recognized");

  const recall = composeCheckpoint({
    format: "free-recall",
    prompt: "Explain it",
    criteria: ["Names the mechanism"],
    rationale: "The mechanism is the answer.",
  });
  state = await recordCheckpointAssessment(root, {
    sessionId: "mastery",
    currentStep: "concept",
    nextStep: "Apply it",
    securedConnection: "concept",
    evidenceConcept: "concept",
  }, assessCheckpoint({ token: recall.token, response: "The mechanism follows.", verdict: "accurate" }));
  assert.equal(state.evidence.concept.masteryLevel, "recalled");

  const application = composeCheckpoint({
    format: "prediction",
    prompt: "Predict the outcome",
    criteria: ["States the consequence"],
    rationale: "The consequence follows from the mechanism.",
  });
  state = await recordCheckpointAssessment(root, {
    sessionId: "mastery",
    currentStep: "concept",
    nextStep: "Transfer it",
    securedConnection: "concept",
    evidenceConcept: "concept",
  }, assessCheckpoint({ token: application.token, response: "It will fail.", verdict: "accurate" }));
  assert.equal(state.evidence.concept.masteryLevel, "applied");

  const transfer = composeCheckpoint({
    format: "transfer",
    prompt: "Use it in a new case",
    criteria: ["Keeps the underlying dependency"],
    rationale: "The same dependency governs the new case.",
  });
  state = await recordCheckpointAssessment(root, {
    sessionId: "mastery",
    currentStep: "concept",
    nextStep: "Next",
    securedConnection: "concept",
    evidenceConcept: "concept",
  }, assessCheckpoint({ token: transfer.token, response: "The same dependency applies.", verdict: "accurate" }));
  assert.equal(state.evidence.concept.masteryLevel, "transferred");
});

test("records error taxonomy, misconceptions, hints, latency, and source references", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  await saveLearningState(root, {
    sessionId: "errors",
    topic: "Errors",
    goal: "Repair a misconception",
    phase: "build",
    nextStep: "Start",
  });

  const first = composeCheckpoint({
    format: "free-recall",
    prompt: "Explain it",
    criteria: ["Names the mechanism"],
    rationale: "The mechanism is the answer.",
    sourceRef: "book p. 42",
  });
  let state = await recordCheckpointAssessment(root, {
    sessionId: "errors",
    currentStep: "concept",
    nextStep: "Repair it",
    securedConnection: "concept",
    evidenceConcept: "concept",
    errorKind: "misconception",
    misconception: "Confuses the mechanism with its side effect.",
    misconceptionCorrection: "The mechanism is independent of the side effect.",
    hintLevel: 2,
    latencyMs: 5000,
  }, assessCheckpoint({ token: first.token, response: "The side effect is the mechanism.", verdict: "needs-repair", confidence: 90 }));

  assert.equal(state.evidence.concept.lastErrorKind, "misconception");
  assert.equal(state.evidence.concept.errorCounts.misconception, 1);
  assert.equal(state.evidence.concept.lastHintLevel, 2);
  assert.equal(state.evidence.concept.hintUsed, true);
  assert.equal(state.evidence.concept.lastLatencyMs, 5000);
  assert.equal(state.evidence.concept.lastSourceRef, "book p. 42");
  assert.equal(state.misconceptions.length, 1);
  assert.equal(state.misconceptions[0].repaired, false);

  const repair = composeCheckpoint({
    format: "free-recall",
    prompt: "Explain it again",
    criteria: ["Names the mechanism"],
    rationale: "The mechanism is the answer.",
  });
  state = await recordCheckpointAssessment(root, {
    sessionId: "errors",
    currentStep: "concept",
    nextStep: "Next",
    securedConnection: "concept",
    evidenceConcept: "concept",
    misconceptionRepaired: true,
  }, assessCheckpoint({ token: repair.token, response: "The mechanism is independent.", verdict: "accurate" }));
  assert.equal(state.misconceptions[0].repaired, true);
});

test("recommends the next evidence step from mastery", () => {
  const choice = buildNextRecommendation(
    { masteryLevel: "recognized", dimensions: { recognition: "demonstrated" } },
    { outcome: "accurate" },
  );
  assert.equal(choice.closure, "provisional");
  assert.equal(choice.recommendedNext, "free-recall");

  const applied = buildNextRecommendation(
    { masteryLevel: "applied", dimensions: { recall: "demonstrated", application: "demonstrated" } },
    { outcome: "accurate" },
  );
  assert.equal(applied.recommendedNext, "transfer");

  const transferred = buildNextRecommendation(
    { masteryLevel: "transferred", transferPassed: true },
    { outcome: "accurate" },
  );
  assert.equal(transferred.closure, "mastered");
  assert.equal(transferred.recommendedNext, "review-later");

  const misconception = buildNextRecommendation(
    { masteryLevel: "recognized", lastErrorKind: "misconception" },
    { outcome: "needs-repair" },
  );
  assert.equal(misconception.closure, "open");
  assert.equal(misconception.recommendedNext, "contrast-and-retest");
});

test("builds an interleaved review plan and a progress report", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  await saveLearningState(root, {
    sessionId: "alpha",
    topic: "Alpha",
    goal: "Learn alpha",
    phase: "review",
    nextStep: "Review alpha",
  });
  const alpha = composeCheckpoint({
    prompt: "Pick one",
    choices: [{ key: "a", label: "A" }, { key: "b", label: "B" }],
    expected: "a",
    rationale: "A is expected.",
  });
  await recordCheckpointAssessment(root, {
    sessionId: "alpha",
    currentStep: "alpha-concept",
    nextStep: "Review alpha",
    securedConnection: "alpha-concept",
    evidenceConcept: "alpha-concept",
  }, assessCheckpoint({ token: alpha.token, selected: "a" }));

  await saveLearningState(root, {
    sessionId: "beta",
    topic: "Beta",
    goal: "Learn beta",
    phase: "review",
    nextStep: "Review beta",
  });
  const beta = composeCheckpoint({
    format: "free-recall",
    prompt: "Explain beta",
    criteria: ["Names the mechanism"],
    rationale: "The mechanism is the answer.",
  });
  await recordCheckpointAssessment(root, {
    sessionId: "beta",
    currentStep: "beta-concept",
    nextStep: "Review beta",
    securedConnection: "beta-concept",
    evidenceConcept: "beta-concept",
  }, assessCheckpoint({ token: beta.token, response: "The mechanism follows.", verdict: "accurate" }));

  const plan = await buildReviewPlan(root, { limit: 2, now: "2100-01-01T00:00:00.000Z" });
  assert.equal(plan.plan.length, 2);
  assert.deepEqual(new Set(plan.plan.map((item) => item.topic)), new Set(["Alpha", "Beta"]));
  assert.equal(plan.plan.find((item) => item.topic === "Alpha").suggestedFormat, "free-recall");
  assert.equal(plan.plan.find((item) => item.topic === "Beta").suggestedFormat, "prediction");

  const alphaPlan = await buildReviewPlan(root, {
    sessionId: "alpha",
    minutes: 10,
    now: "2100-01-01T00:00:00.000Z",
  });
  assert.equal(alphaPlan.sessionId, "alpha");
  assert.equal(alphaPlan.plan.length, 1);
  assert.ok(alphaPlan.estimatedMinutes > 0);

  const budgetPlan = await buildReviewPlan(root, { minutes: 5, now: "2100-01-01T00:00:00.000Z" });
  assert.ok(budgetPlan.estimatedMinutes <= 5);

  const report = await buildProgressReport(root, { sessionId: "alpha", now: "2100-01-01T00:00:00.000Z" });
  assert.equal(report.sessionId, "alpha");
  assert.equal(report.mastery.recognized, 1);
  assert.equal(report.dueCount, 1);
  assert.match(report.markdown, /Progress: Alpha/);
});

test("loads summary and evidence views without the full snapshot", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  await saveLearningState(root, {
    sessionId: "views",
    topic: "Views",
    goal: "Load only what is needed",
    phase: "build",
    route: ["first", "second"],
    secured: ["first"],
    nextStep: "Explain second",
    evidence: {
      first: {
        masteryLevel: "recognized",
        dimensions: { recognition: "demonstrated" },
        reviewAfter: "2026-01-01T00:00:00.000Z",
      },
    },
  });

  const summary = await loadLearningState(root, {
    sessionId: "views",
    view: "summary",
    now: "2026-01-03T00:00:00.000Z",
  });
  assert.equal(summary.state.sessionId, "views");
  assert.equal(summary.state.nextStep, "Explain second");
  assert.equal(summary.state.route.length, 2);
  assert.equal(summary.state.counts.evidence, 1);
  assert.equal(summary.state.mastery.recognized, 1);
  assert.equal(summary.state.dueCount, 1);
  assert.equal("evidence" in summary.state, false);

  const evidence = await loadLearningState(root, { sessionId: "views", view: "evidence" });
  assert.ok(evidence.state.evidence.first);
  assert.equal("route" in evidence.state, false);

  const full = await loadLearningState(root, { sessionId: "views" });
  assert.ok(full.state.evidence.first);
  assert.equal(full.state.route.length, 2);

  const latest = await loadLearningState(root, { view: "summary", now: "2026-01-03T00:00:00.000Z" });
  assert.equal(latest.state.sessionId, "views");
  assert.equal(latest.sessions.length, 1);

  await assert.rejects(
    loadLearningState(root, { sessionId: "views", view: "unknown" }),
    /view must be one of/,
  );
});

test("merges partial evidence and says when a failed validation left state unchanged", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  const base = {
    sessionId: "merge",
    topic: "Merge",
    goal: "Keep evidence",
    phase: "build",
    nextStep: "Next",
    route: ["first", "second"],
    secured: ["first"],
    notebookPath: "notes.md",
    currentStep: "first",
    evidence: {
      alpha: { attempts: 1 },
      beta: { attempts: 1 },
    },
  };
  await saveLearningState(root, base);
  const updated = await saveLearningState(root, {
    sessionId: "merge",
    topic: "Merge",
    goal: "Keep evidence",
    phase: "build",
    nextStep: "Next",
    evidence: { beta: { attempts: 2 } },
  });
  assert.deepEqual(updated.evidence.alpha, { attempts: 1 });
  assert.deepEqual(updated.evidence.beta, { attempts: 2 });
  assert.deepEqual(updated.route, ["first", "second"]);
  assert.deepEqual(updated.secured, ["first"]);
  assert.equal(updated.notebookPath, "notes.md");
  assert.equal(updated.currentStep, "first");

  await assert.rejects(
    saveLearningState(root, { ...base, goal: "" }),
    /learning state was not changed/,
  );
  const restored = await loadLearningState(root, { sessionId: "merge" });
  assert.equal(restored.state.revision, 2);
  assert.deepEqual(restored.state.evidence.alpha, { attempts: 1 });
});

test("applies misconception repair by explicit concept and warns on a mismatch", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  await saveLearningState(root, {
    sessionId: "repair",
    topic: "Repair",
    goal: "Fix the model",
    phase: "build",
    nextStep: "Start",
  });

  const first = composeCheckpoint({
    format: "free-recall",
    prompt: "Explain bias.",
    criteria: ["Names the role of bias"],
    rationale: "Bias is an anchor.",
  });
  let state = await recordCheckpointAssessment(root, {
    sessionId: "repair",
    currentStep: "bias as an anchor",
    nextStep: "Repair bias",
    securedConnection: "bias as an anchor",
    evidenceConcept: "bias as an anchor",
    misconceptionConcept: "bias",
    misconception: "Treats bias as a separate layer.",
    errorKind: "misconception",
  }, assessCheckpoint({ token: first.token, response: "It is a separate layer.", verdict: "needs-repair" }));
  assert.equal(state.misconceptions[0].concept, "bias");

  const repair = composeCheckpoint({
    format: "free-recall",
    prompt: "Explain bias again.",
    criteria: ["Names the role of bias"],
    rationale: "Bias is an anchor.",
  });
  state = await recordCheckpointAssessment(root, {
    sessionId: "repair",
    currentStep: "bias as an anchor",
    nextStep: "Next",
    securedConnection: "bias as an anchor",
    evidenceConcept: "bias as an anchor",
    misconceptionConcept: "bias",
    misconceptionRepaired: true,
  }, assessCheckpoint({ token: repair.token, response: "Bias is the anchor.", verdict: "accurate" }));
  assert.equal(state.misconceptions[0].repaired, true);
  assert.equal(state.lastCheckpoint.misconceptionRepair.applied, 1);

  const mismatch = composeCheckpoint({
    format: "free-recall",
    prompt: "Explain the other idea.",
    criteria: ["Names the idea"],
    rationale: "The idea matters.",
  });
  state = await recordCheckpointAssessment(root, {
    sessionId: "repair",
    currentStep: "other",
    nextStep: "Next",
    securedConnection: "other",
    evidenceConcept: "other",
    misconceptionConcept: "missing",
    misconceptionRepaired: true,
  }, assessCheckpoint({ token: mismatch.token, response: "The idea.", verdict: "accurate" }));
  assert.equal(state.lastCheckpoint.misconceptionRepair.applied, 0);
  assert.match(state.lastCheckpoint.misconceptionRepair.warning, /no unresolved misconception/);
});

test("adds a repair allowance to review estimates for error-prone concepts", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  await saveLearningState(root, {
    sessionId: "risk",
    topic: "Risk",
    goal: "Repair risk",
    phase: "review",
    nextStep: "Review",
  });
  const card = composeCheckpoint({
    format: "free-recall",
    prompt: "Explain the mechanism.",
    criteria: ["Names the mechanism"],
    rationale: "The mechanism matters.",
  });
  await recordCheckpointAssessment(root, {
    sessionId: "risk",
    currentStep: "mechanism",
    nextStep: "Repair",
    securedConnection: "mechanism",
    evidenceConcept: "mechanism",
    errorKind: "misconception",
    misconception: "Separates the mechanism from its effect.",
  }, assessCheckpoint({ token: card.token, response: "They are separate.", verdict: "needs-repair" }));

  const plan = await buildReviewPlan(root, { now: "2100-01-01T00:00:00.000Z" });
  assert.equal(plan.plan.length, 1);
  assert.ok(plan.plan[0].repairAllowance >= 5);
  assert.ok(plan.plan[0].estimatedMinutes > plan.plan[0].baseMinutes);
});

test("resolves an alias to one canonical concept and binds its route node", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  await saveLearningState(root, {
    sessionId: "alias",
    topic: "Alias",
    goal: "One concept, many names",
    phase: "build",
    nextStep: "Start",
    concepts: {
      "pearson-r": {
        label: "r = 0 does not imply independence",
        aliases: ["old pearson name"],
        routeNode: "r7",
      },
    },
  });
  const card = composeCheckpoint({
    prompt: "Pick one",
    choices: [{ key: "a", label: "A" }, { key: "b", label: "B" }],
    expected: "a",
    rationale: "A is expected.",
  });
  const assessment = assessCheckpoint({ token: card.token, selected: "a" });
  await recordCheckpointAssessment(root, {
    sessionId: "alias",
    evidenceConcept: "old pearson name",
    routeNode: "r7",
    nextStep: "Continue",
  }, assessment);

  const { state } = await loadLearningState(root, { sessionId: "alias" });
  assert.ok(state.evidence["pearson-r"]);
  assert.equal(state.evidence["old pearson name"], undefined);
  assert.equal(state.evidence["pearson-r"].routeNode, "r7");
  assert.equal(state.concepts["pearson-r"].routeNode, "r7");
  assert.ok(state.concepts["pearson-r"].aliases.includes("old pearson name"));
  assert.equal(state.lastCheckpoint.canonicalConcept, "pearson-r");
  assert.equal(state.lastCheckpoint.needsRouteBinding, false);
});

test("merges duplicate concepts, recomputes due, and keeps a backup", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  await saveLearningState(root, {
    sessionId: "merge",
    topic: "Merge",
    goal: "One canonical concept",
    phase: "build",
    nextStep: "Start",
    concepts: {
      "old pearson name": { label: "Old name", aliases: [] },
    },
    secured: ["old pearson name", "other"],
    misconceptions: [{
      concept: "old pearson name",
      wrongModel: "r = 0 means independence",
      repaired: false,
    }],
    evidence: {
      "old pearson name": {
        attempts: 3,
        successes: 0,
        masteryLevel: "unseen",
        lastOutcome: "needs-repair",
        reviewAfter: "2025-12-01T00:00:00.000Z",
      },
      "pearson-r": {
        attempts: 2,
        successes: 2,
        consecutiveSuccesses: 2,
        masteryLevel: "applied",
        lastOutcome: "accurate",
        lastAttemptAt: "2026-01-01T00:00:00.000Z",
        lastSuccessfulRetrieval: "2026-01-01T00:00:00.000Z",
      },
    },
  });

  const dry = await mergeConcepts(root, {
    sessionId: "merge",
    target: "pearson-r",
    aliases: ["old pearson name"],
    routeNode: "r7",
    now: "2026-01-01T00:00:00.000Z",
  });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.dueBefore, 1);
  assert.equal(dry.dueAfter, 0);
  const unchanged = await loadLearningState(root, { sessionId: "merge" });
  assert.ok(unchanged.state.evidence["old pearson name"]);

  const merged = await mergeConcepts(root, {
    sessionId: "merge",
    target: "pearson-r",
    aliases: ["old pearson name"],
    routeNode: "r7",
    now: "2026-01-01T00:00:00.000Z",
    dryRun: false,
  });
  assert.ok(merged.backupPath);
  const { state } = await loadLearningState(root, { sessionId: "merge" });
  assert.equal(state.evidence["old pearson name"], undefined);
  assert.equal(state.evidence["pearson-r"].attempts, 5);
  assert.equal(state.evidence["pearson-r"].successes, 2);
  assert.equal(state.evidence["pearson-r"].routeNode, "r7");
  assert.equal(state.evidence["pearson-r"].needsRouteBinding, false);
  assert.deepEqual(state.secured, ["pearson-r", "other"]);
  assert.equal(state.misconceptions[0].concept, "pearson-r");
  assert.ok(state.concepts["pearson-r"].aliases.includes("old pearson name"));
  assert.ok(state.evidence["pearson-r"].reviewAfter > "2026-01-01T00:00:00.000Z");
  assert.equal(await readFile(merged.backupPath, "utf8").then((text) => JSON.parse(text).sessionId), "merge");
});

test("aggregates several concepts on one route node", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  await saveLearningState(root, {
    sessionId: "aggregate",
    topic: "Aggregate",
    goal: "One node, two concepts",
    phase: "build",
    nextStep: "Start",
    routeNodes: [{ id: "r1", label: "First node" }],
    evidence: {
      "concept-a": { routeNode: "r1", masteryLevel: "transferred", transferPassed: true },
      "concept-b": { routeNode: "r1", masteryLevel: "recognized", needsConfirmation: true },
    },
  });
  const dashboard = await buildSessionDashboard(root, { sessionId: "aggregate" });
  assert.equal(dashboard.route[0].status, "needs-confirmation");
  assert.equal(dashboard.route[0].masteryLevel, "mixed");
  assert.deepEqual(dashboard.route[0].concepts, ["concept-a", "concept-b"]);
});

test("does not draw a fake route table when routeNodes are not configured", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  await saveLearningState(root, {
    sessionId: "no-route-nodes",
    topic: "No route nodes",
    goal: "Avoid unknown rows",
    phase: "build",
    route: ["first topic", "second topic"],
    currentStep: "first topic",
    nextStep: "Next",
  });
  const dashboard = await buildSessionDashboard(root, { sessionId: "no-route-nodes" });
  assert.equal(dashboard.routeConfigured, false);
  assert.match(dashboard.markdown, /Route status is not configured/);
  assert.doesNotMatch(dashboard.markdown, /\| 1 \| first topic \|/);
});

test("builds a route dashboard with statuses and next actions", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  await saveLearningState(root, {
    sessionId: "dashboard",
    topic: "Dashboard",
    goal: "Know where I am",
    phase: "build",
    route: ["inode", "descriptors", "virtual memory", "systemd"],
    routeNodes: [
      { id: "inode", label: "inode and links" },
      { id: "fds", label: "descriptors" },
      { id: "vm", label: "virtual memory" },
      { id: "systemd", label: "systemd" },
    ],
    currentStep: "virtual memory",
    nextStep: "Review descriptors tomorrow",
    evidence: {
      inode: {
        masteryLevel: "transferred",
        dimensions: { transfer: "demonstrated" },
        transferPassed: true,
        lastOutcome: "accurate",
      },
      fds: {
        routeNode: "fds",
        lastSupported: true,
        lastSupportLevel: "feedback",
        needsConfirmation: true,
        reviewAfter: "2026-01-01T00:00:00.000Z",
      },
    },
  });

  const dashboard = await buildSessionDashboard(root, {
    sessionId: "dashboard",
    now: "2026-01-03T00:00:00.000Z",
  });
  const statuses = Object.fromEntries(dashboard.route.map((entry) => [entry.id, entry.status]));
  assert.equal(statuses.inode, "mastered");
  assert.equal(statuses.fds, "needs-confirmation");
  assert.equal(statuses.vm, "current");
  assert.equal(statuses.systemd, "not-started");
  assert.equal(dashboard.needsConfirmation, 1);
  assert.ok(dashboard.nextActions.some((action) => /Independent recall: descriptors/.test(action)));
  assert.match(dashboard.markdown, /Session dashboard: Dashboard/);
  assert.match(dashboard.markdown, /\| 2 \| descriptors \| needs-confirmation/);
});

test("leaves a checkpoint token usable when persistence validation fails", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  await saveLearningState(root, {
    sessionId: "retry",
    topic: "Retry",
    goal: "Keep the token",
    phase: "build",
    nextStep: "Start",
  });
  const card = composeCheckpoint({
    prompt: "Pick one",
    choices: [{ key: "a", label: "A" }, { key: "b", label: "B" }],
    expected: "a",
    rationale: "A is expected.",
  });
  const assessment = assessCheckpoint({ token: card.token, selected: "a" }, { consume: false });
  await assert.rejects(
    recordCheckpointAssessment(root, { sessionId: "retry", nextStep: "" }, assessment),
    /nextStep/,
  );
  const retry = assessCheckpoint({ token: card.token, selected: "a" });
  assert.equal(retry.outcome, "accurate");
});

test("does not credit a supported answer as independent retrieval", async () => {
  const root = await mkdtemp(join(tmpdir(), "loom-progress-"));
  await saveLearningState(root, {
    sessionId: "supported",
    topic: "Supported",
    goal: "Do not over-credit",
    phase: "review",
    nextStep: "Review",
  });

  const supportedCard = composeCheckpoint({
    prompt: "Pick one",
    choices: [{ key: "a", label: "A" }, { key: "b", label: "B" }],
    expected: "a",
    rationale: "A is expected.",
  });
  let state = await recordCheckpointAssessment(root, {
    sessionId: "supported",
    currentStep: "concept",
    nextStep: "Confirm tomorrow",
    securedConnection: "concept",
    evidenceConcept: "concept",
    supportLevel: "feedback",
  }, assessCheckpoint({ token: supportedCard.token, selected: "a", confidence: 90 }));

  assert.equal(state.evidence.concept.lastSupported, true);
  assert.equal(state.evidence.concept.needsConfirmation, true);
  assert.equal(state.evidence.concept.dimensions.recognition, "supported");
  assert.equal(state.evidence.concept.masteryLevel, "unseen");
  assert.equal(state.evidence.concept.consecutiveSuccesses, 0);
  assert.equal(state.secured.includes("concept"), false);
  assert.equal(state.evidence.concept.lastSuccessfulRetrieval, undefined);
  const reviewGap = new Date(state.evidence.concept.reviewAfter).getTime() - Date.now();
  assert.ok(reviewGap > 0 && reviewGap < 2 * 86_400_000);

  const plan = await buildReviewPlan(root, { now: "2100-01-01T00:00:00.000Z" });
  assert.equal(plan.plan[0].suggestedFormat, "free-recall");
  assert.match(plan.plan[0].reason, /needs independent recall/);
  assert.ok(plan.plan[0].repairAllowance >= 2);

  const report = await buildProgressReport(root, { sessionId: "supported", now: "2100-01-01T00:00:00.000Z" });
  assert.equal(report.needsConfirmation, 1);

  const independentCard = composeCheckpoint({
    prompt: "Pick one again",
    choices: [{ key: "a", label: "A" }, { key: "b", label: "B" }],
    expected: "a",
    rationale: "A is expected.",
  });
  state = await recordCheckpointAssessment(root, {
    sessionId: "supported",
    currentStep: "concept",
    nextStep: "Next",
    securedConnection: "concept",
    evidenceConcept: "concept",
  }, assessCheckpoint({ token: independentCard.token, selected: "a" }));

  assert.equal(state.evidence.concept.lastSupported, false);
  assert.equal(state.evidence.concept.needsConfirmation, false);
  assert.equal(state.evidence.concept.dimensions.recognition, "demonstrated");
  assert.equal(state.evidence.concept.consecutiveSuccesses, 1);
  assert.equal(state.secured.includes("concept"), true);

  const supportedRecommendation = buildNextRecommendation(
    { masteryLevel: "recognized", lastSupported: true },
    { outcome: "accurate" },
  );
  assert.equal(supportedRecommendation.recommendedNext, "delayed-recall");
  assert.equal(supportedRecommendation.closure, "provisional");
});
