import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

const PHASES = new Set(["locate", "weave", "build", "transfer", "review", "complete"]);
const MODES = new Set(["guided", "practice", "review", "challenge"]);
const VIEWS = new Set(["full", "summary", "evidence"]);
const SUPPORT_LEVELS = new Set(["none", "hint", "feedback", "solution"]);
const CHECKPOINT_DIMENSIONS = {
  choice: "recognition",
  "free-recall": "recall",
  prediction: "application",
  debugging: "application",
  transfer: "transfer",
};
const ERROR_KINDS = new Set(["slip", "gap", "misconception", "retrieval-failure"]);
const MASTERY_LEVELS = ["unseen", "recognized", "recalled", "applied", "transferred"];

function requiredText(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} must be a non-empty string`);
  return value.trim();
}

function optionalText(value, label) {
  if (value === undefined || value === null || value === "") return undefined;
  return requiredText(value, label);
}

function textList(value, label) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
  return value.map((entry, index) => requiredText(entry, `${label}[${index}]`));
}

function objectValue(value, label) {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object`);
  return value;
}

function routeExtensionList(value) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new Error("routeExtensions must be an array");
  return value.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`routeExtensions[${index}] must be an object`);
    }
    return {
      concept: requiredText(entry.concept, `routeExtensions[${index}].concept`),
      dependsOn: textList(entry.dependsOn, `routeExtensions[${index}].dependsOn`) ?? [],
      reason: optionalText(entry.reason, `routeExtensions[${index}].reason`),
      addedAt: optionalText(entry.addedAt, `routeExtensions[${index}].addedAt`) ?? new Date().toISOString(),
    };
  });
}

function optionalInteger(value, label, minimum, maximum) {
  if (value === undefined || value === null) return undefined;
  const number = Number(value);
  if (!Number.isInteger(number) || number < minimum || number > maximum) {
    throw new Error(`${label} must be an integer from ${minimum} to ${maximum}`);
  }
  return number;
}

function supportLevelFor(input, hintLevel, hintUsed) {
  const requested = optionalText(input.supportLevel, "supportLevel")?.toLowerCase();
  if (requested) {
    if (!SUPPORT_LEVELS.has(requested)) {
      throw new Error(`supportLevel must be one of: ${[...SUPPORT_LEVELS].join(", ")}`);
    }
    return requested;
  }
  if (input.supported === true) return "feedback";
  if ((hintLevel ?? 0) > 0 || hintUsed) return "hint";
  return "none";
}

function misconceptionList(value) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new Error("misconceptions must be an array");
  return value.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`misconceptions[${index}] must be an object`);
    }
    return {
      concept: requiredText(entry.concept, `misconceptions[${index}].concept`),
      wrongModel: requiredText(entry.wrongModel, `misconceptions[${index}].wrongModel`),
      correction: optionalText(entry.correction, `misconceptions[${index}].correction`),
      sourceRef: optionalText(entry.sourceRef, `misconceptions[${index}].sourceRef`),
      repaired: entry.repaired === true,
      createdAt: optionalText(entry.createdAt, `misconceptions[${index}].createdAt`) ?? new Date().toISOString(),
      repairedAt: optionalText(entry.repairedAt, `misconceptions[${index}].repairedAt`),
    };
  });
}

function routeNodeList(value) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new Error("routeNodes must be an array");
  const seen = new Set();
  return value.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`routeNodes[${index}] must be an object`);
    }
    const id = requiredText(entry.id, `routeNodes[${index}].id`);
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id)) {
      throw new Error(`routeNodes[${index}].id may contain only letters, numbers, underscores, and hyphens`);
    }
    if (seen.has(id)) throw new Error(`routeNodes id '${id}' is duplicated`);
    seen.add(id);
    return {
      id,
      label: requiredText(entry.label, `routeNodes[${index}].label`),
      dependsOn: textList(entry.dependsOn, `routeNodes[${index}].dependsOn`) ?? [],
      note: optionalText(entry.note, `routeNodes[${index}].note`),
    };
  });
}

function conceptRegistry(value, previous = {}) {
  if (value === undefined) return previous;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("concepts must be an object keyed by canonical concept id");
  }
  const result = {};
  for (const [key, entry] of Object.entries(value)) {
    const canonical = requiredText(key, "concepts key");
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`concepts['${canonical}'] must be an object`);
    }
    const aliases = textList(entry.aliases, `concepts['${canonical}'].aliases`) ?? [];
    result[canonical] = {
      label: optionalText(entry.label, `concepts['${canonical}'].label`) ?? canonical,
      aliases,
      routeNode: optionalText(entry.routeNode, `concepts['${canonical}'].routeNode`),
      createdAt: optionalText(entry.createdAt, `concepts['${canonical}'].createdAt`) ?? new Date().toISOString(),
      updatedAt: optionalText(entry.updatedAt, `concepts['${canonical}'].updatedAt`) ?? new Date().toISOString(),
    };
  }
  return result;
}

function normalizeConceptName(value) {
  return String(value ?? "").normalize("NFKC").trim().toLowerCase();
}

function findConceptKey(state, name) {
  if (typeof name !== "string" || !name.trim()) return name;
  const registry = state?.concepts ?? {};
  if (Object.prototype.hasOwnProperty.call(registry, name)) return name;
  const wanted = normalizeConceptName(name);
  for (const [key, entry] of Object.entries(registry)) {
    if (normalizeConceptName(key) === wanted) return key;
    if ((entry.aliases ?? []).some((alias) => normalizeConceptName(alias) === wanted)) return key;
  }
  return name;
}

function demonstrated(dimensions, name) {
  if (Array.isArray(dimensions)) return dimensions.includes(name);
  return dimensions?.[name] === "demonstrated";
}

export function deriveMastery(dimensions, transferPassed = false) {
  if (transferPassed || demonstrated(dimensions, "transfer")) return "transferred";
  if (demonstrated(dimensions, "application")) return "applied";
  if (demonstrated(dimensions, "recall")) return "recalled";
  if (demonstrated(dimensions, "recognition")) return "recognized";
  return "unseen";
}

export function buildNextRecommendation(evidence, assessment = {}) {
  const masteryLevel = evidence?.masteryLevel ?? deriveMastery(evidence?.dimensions, evidence?.transferPassed === true);
  if (assessment.outcome === "accurate" && evidence?.lastSupported === true) {
    return {
      masteryLevel,
      closure: "provisional",
      recommendedNext: "delayed-recall",
      reason: "Correct after support; confirm independently after a delay.",
    };
  }
  if (assessment.outcome !== "accurate") {
    const errorKind = evidence?.lastErrorKind;
    if (errorKind === "misconception") {
      return {
        masteryLevel,
        closure: "open",
        recommendedNext: "contrast-and-retest",
        reason: "A wrong model is active; use a counterexample, then retest.",
      };
    }
    if (errorKind === "gap") {
      return {
        masteryLevel,
        closure: "open",
        recommendedNext: "prerequisite",
        reason: "A prerequisite is missing; repair it before retrying this connection.",
      };
    }
    if (errorKind === "retrieval-failure") {
      return {
        masteryLevel,
        closure: "open",
        recommendedNext: "spaced-recall",
        reason: "The knowledge exists but did not retrieve; use a shorter spaced retry.",
      };
    }
    return {
      masteryLevel,
      closure: "open",
      recommendedNext: "retest",
      reason: "The connection needs repair before moving on.",
    };
  }

  if (masteryLevel === "transferred") {
    return {
      masteryLevel,
      closure: "mastered",
      recommendedNext: "review-later",
      reason: "Transfer passed; schedule maintenance review.",
    };
  }
  if (masteryLevel === "applied") {
    return {
      masteryLevel,
      closure: "provisional",
      recommendedNext: "transfer",
      reason: "Application is demonstrated; test it in a new context.",
    };
  }
  if (masteryLevel === "recalled") {
    return {
      masteryLevel,
      closure: "provisional",
      recommendedNext: "prediction",
      reason: "Recall is demonstrated; add an application check.",
    };
  }
  return {
    masteryLevel,
    closure: "provisional",
    recommendedNext: "free-recall",
    reason: "Recognition is not enough; reconstruct the idea without cues.",
  };
}

function parseNow(value) {
  if (value === undefined) return new Date();
  const now = new Date(requiredText(value, "now"));
  if (Number.isNaN(now.getTime())) throw new Error("now must be an ISO date");
  return now;
}

function reviewDateForEvidence(evidence, stateUpdatedAt) {
  if (evidence.reviewAfter) {
    const stored = new Date(evidence.reviewAfter);
    if (!Number.isNaN(stored.getTime())) return { reviewAt: stored, inferred: false };
  }
  const base = new Date(evidence.lastSuccessfulRetrieval ?? evidence.lastAttemptAt ?? stateUpdatedAt);
  if (Number.isNaN(base.getTime())) return null;
  return {
    reviewAt: addDays(base, reviewIntervalDays(evidence.consecutiveSuccesses)),
    inferred: true,
  };
}

function dueCountForState(state, now) {
  let count = 0;
  for (const evidence of Object.values(state.evidence ?? {})) {
    if (!evidence) continue;
    const review = reviewDateForEvidence(evidence, state.updatedAt);
    if (review && review.reviewAt <= now) count += 1;
  }
  return count;
}

function projectState(state, view, now) {
  if (view === "full") return state;
  if (view === "evidence") {
    return {
      schemaVersion: state.schemaVersion,
      sessionId: state.sessionId,
      topic: state.topic,
      goal: state.goal,
      goalId: state.goalId,
      milestone: state.milestone,
      revision: state.revision,
      updatedAt: state.updatedAt,
      evidence: state.evidence ?? {},
      concepts: state.concepts ?? {},
      misconceptions: state.misconceptions ?? [],
      lastCheckpoint: state.lastCheckpoint,
    };
  }

  const evidenceEntries = Object.values(state.evidence ?? {});
  const mastery = Object.fromEntries(MASTERY_LEVELS.map((level) => [level, 0]));
  for (const evidence of evidenceEntries) {
    if (!evidence) continue;
    const level = evidence.masteryLevel ?? deriveMastery(evidence.dimensions, evidence.transferPassed === true);
    mastery[level] = (mastery[level] ?? 0) + 1;
  }
  return {
    schemaVersion: state.schemaVersion,
    sessionId: state.sessionId,
    topic: state.topic,
    goal: state.goal,
    phase: state.phase,
    mode: state.mode,
    goalId: state.goalId,
    milestone: state.milestone,
    route: state.route ?? [],
    currentStep: state.currentStep,
    nextStep: state.nextStep,
    notebookPath: state.notebookPath,
    learnerContext: state.learnerContext,
    revision: state.revision,
    createdAt: state.createdAt,
    updatedAt: state.updatedAt,
    counts: {
      route: (state.route ?? []).length,
      secured: (state.secured ?? []).length,
      gaps: (state.gaps ?? []).length,
      evidence: evidenceEntries.length,
      concepts: Object.keys(state.concepts ?? {}).length,
      routeExtensions: (state.routeExtensions ?? []).length,
      unresolvedMisconceptions: (state.misconceptions ?? []).filter((entry) => entry.repaired !== true).length,
    },
    mastery,
    dueCount: dueCountForState(state, now),
  };
}

function safeSessionId(value) {
  const id = requiredText(value, "sessionId");
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id)) {
    throw new Error("sessionId may contain only letters, numbers, underscores, and hyphens");
  }
  return id;
}

function storageDirectory(baseDirectory) {
  return resolve(baseDirectory, ".concept-loom", "sessions");
}

function statePath(baseDirectory, sessionId) {
  return join(storageDirectory(baseDirectory), `${safeSessionId(sessionId)}.json`);
}

async function backupState(baseDirectory, sessionId, state) {
  const directory = resolve(baseDirectory, ".concept-loom", "backups");
  await mkdir(directory, { recursive: true });
  const path = join(directory, `${safeSessionId(sessionId)}-${Date.now()}-merge.json`);
  await writeFile(path, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  return path;
}

async function readState(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

export async function saveLearningState(baseDirectory, input) {
  let sessionId;
  let destination;
  let state;
  try {
    sessionId = safeSessionId(input.sessionId);
    destination = statePath(baseDirectory, sessionId);
    const previous = await readState(destination);
    const phase = requiredText(input.phase, "phase").toLowerCase();
    if (!PHASES.has(phase)) throw new Error(`phase must be one of: ${[...PHASES].join(", ")}`);
    const mode = optionalText(input.mode, "mode")?.toLowerCase() ?? previous?.mode ?? "guided";
    if (!MODES.has(mode)) throw new Error(`mode must be one of: ${[...MODES].join(", ")}`);
    const incomingEvidence = objectValue(input.evidence, "evidence");

    const now = new Date().toISOString();
    state = {
      schemaVersion: 3,
      sessionId,
      topic: requiredText(input.topic, "topic"),
      goal: requiredText(input.goal, "goal"),
      phase,
      mode,
      goalId: optionalText(input.goalId, "goalId") ?? previous?.goalId,
      milestone: optionalText(input.milestone, "milestone") ?? previous?.milestone,
      notebookPath: optionalText(input.notebookPath, "notebookPath") ?? previous?.notebookPath,
      route: textList(input.route, "route") ?? previous?.route ?? [],
      secured: textList(input.secured, "secured") ?? previous?.secured ?? [],
      gaps: textList(input.gaps, "gaps") ?? previous?.gaps ?? [],
      misconceptions: misconceptionList(input.misconceptions) ?? previous?.misconceptions ?? [],
      evidence: input.replaceEvidence === true
        ? (incomingEvidence ?? {})
        : incomingEvidence
          ? { ...(previous?.evidence ?? {}), ...incomingEvidence }
          : (previous?.evidence ?? {}),
      concepts: input.replaceConcepts === true
        ? conceptRegistry(input.concepts ?? {}, {})
        : conceptRegistry(input.concepts, previous?.concepts ?? {}),
      routeNodes: routeNodeList(input.routeNodes) ?? previous?.routeNodes ?? [],
      routeExtensions: routeExtensionList(input.routeExtensions) ?? previous?.routeExtensions ?? [],
      currentStep: optionalText(input.currentStep, "currentStep") ?? previous?.currentStep,
      nextStep: requiredText(input.nextStep, "nextStep"),
      learnerContext: optionalText(input.learnerContext, "learnerContext") ?? previous?.learnerContext,
      lastCheckpoint: input.lastCheckpoint ?? previous?.lastCheckpoint,
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
      revision: (previous?.revision ?? 0) + 1,
    };
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : String(error)}; learning state was not changed`);
  }

  await mkdir(dirname(destination), { recursive: true });
  const temporary = `${destination}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  await rename(temporary, destination);
  return state;
}

export async function loadLearningState(baseDirectory, input = {}) {
  const view = input.view === undefined ? "full" : requiredText(input.view, "view").toLowerCase();
  if (!VIEWS.has(view)) throw new Error(`view must be one of: ${[...VIEWS].join(", ")}`);
  const now = view === "summary" ? parseNow(input.now) : undefined;

  if (input.sessionId) {
    const sessionId = safeSessionId(input.sessionId);
    const state = await readState(statePath(baseDirectory, sessionId));
    if (!state) throw new Error(`learning session '${sessionId}' was not found`);
    return { state: projectState(state, view, now) };
  }

  const directory = storageDirectory(baseDirectory);
  let names;
  try {
    names = (await readdir(directory)).filter((name) => name.endsWith(".json"));
  } catch (error) {
    if (error?.code === "ENOENT") return { state: null, sessions: [] };
    throw error;
  }

  const states = (await Promise.all(names.map((name) => readState(join(directory, name)))))
    .filter(Boolean)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  return {
    state: states[0] ? projectState(states[0], view, now) : null,
    sessions: states.map(({ sessionId, topic, goal, phase, nextStep, updatedAt }) => ({
      sessionId,
      topic,
      goal,
      phase,
      nextStep,
      updatedAt,
    })),
  };
}

export async function listLearningStates(baseDirectory) {
  const { sessions } = await loadLearningState(baseDirectory);
  const states = [];
  for (const summary of sessions) {
    const { state } = await loadLearningState(baseDirectory, { sessionId: summary.sessionId });
    states.push(state);
  }
  return states;
}

export async function listDueReviews(baseDirectory, input = {}) {
  const now = input.now ? new Date(requiredText(input.now, "now")) : new Date();
  if (Number.isNaN(now.getTime())) throw new Error("now must be an ISO date");
  const { sessions } = await loadLearningState(baseDirectory);
  const due = [];
  for (const summary of sessions) {
    const { state } = await loadLearningState(baseDirectory, { sessionId: summary.sessionId });
    for (const [concept, evidence] of Object.entries(state.evidence ?? {})) {
      if (!evidence) continue;
      const review = reviewDateForEvidence(evidence, state.updatedAt);
      if (!review) continue;
      if (review.reviewAt <= now) {
        due.push({
          sessionId: state.sessionId,
          topic: state.topic,
          concept,
          reviewAfter: review.reviewAt.toISOString(),
          inferred: review.inferred,
          masteryLevel: evidence.masteryLevel ?? deriveMastery(evidence.dimensions, evidence.transferPassed === true),
          lastFormat: evidence.lastFormat,
          lastOutcome: evidence.lastOutcome,
          lastConfidence: evidence.lastConfidence,
          lastCalibration: evidence.lastCalibration,
          lastErrorKind: evidence.lastErrorKind,
          lastSupportLevel: evidence.lastSupportLevel,
          needsConfirmation: evidence.needsConfirmation === true,
          transferPassed: evidence.transferPassed === true,
        });
      }
    }
  }
  due.sort((left, right) => left.reviewAfter.localeCompare(right.reviewAfter));
  return { asOf: now.toISOString(), due };
}

const REVIEW_MINUTES = { choice: 1, "free-recall": 3, prediction: 3, debugging: 3, transfer: 5 };

function estimateReviewMinutes(format) {
  return REVIEW_MINUTES[format] ?? 3;
}

function repairAllowance(item) {
  let minutes = 0;
  if (item.lastErrorKind === "misconception") minutes += 5;
  else if (item.lastErrorKind) minutes += 3;
  if (item.lastOutcome === "needs-repair" || item.lastOutcome === "knowledge-gap") minutes += 2;
  if (item.masteryLevel === "recognized") minutes += 2;
  if (item.needsConfirmation) minutes += 2;
  return minutes;
}

function suggestedReviewFormat(item) {
  if (item.needsConfirmation) return "free-recall";
  if (item.masteryLevel === "transferred") return "free-recall";
  if (item.masteryLevel === "applied") return "transfer";
  if (item.masteryLevel === "recalled") return "prediction";
  if (item.masteryLevel === "recognized") return "free-recall";
  const next = {
    choice: "free-recall",
    "free-recall": "prediction",
    prediction: "transfer",
    debugging: "transfer",
    transfer: "free-recall",
  };
  return next[item.lastFormat] ?? "free-recall";
}

function reviewPriority(item, asOf) {
  const overdueDays = Math.max(0, Math.floor((asOf.getTime() - new Date(item.reviewAfter).getTime()) / 86_400_000));
  let score = overdueDays;
  if (item.lastErrorKind === "misconception") score += 12;
  if (item.needsConfirmation) score += 8;
  if (item.lastCalibration === "overconfident") score += 10;
  if (item.transferPassed !== true) score += 3;
  if (item.masteryLevel === "recognized") score += 2;
  return score;
}

function reviewReason(item, asOf) {
  const overdueDays = Math.max(0, Math.floor((asOf.getTime() - new Date(item.reviewAfter).getTime()) / 86_400_000));
  const reasons = [`overdue ${overdueDays}d`];
  if (item.inferred) reasons.push("date inferred");
  if (item.lastErrorKind) reasons.push(`last error: ${item.lastErrorKind}`);
  if (item.needsConfirmation) reasons.push("needs independent recall");
  if (item.masteryLevel) reasons.push(`mastery ${item.masteryLevel}`);
  if (item.transferPassed !== true) reasons.push("transfer not passed");
  return reasons.join("; ");
}

export async function buildReviewPlan(baseDirectory, input = {}) {
  const limit = optionalInteger(input.limit ?? 5, "limit", 1, 10);
  const minutes = optionalInteger(input.minutes, "minutes", 5, 120);
  const sessionId = input.sessionId ? safeSessionId(input.sessionId) : undefined;
  const { asOf, due } = await listDueReviews(baseDirectory, { now: input.now });
  const asOfDate = new Date(asOf);
  const filtered = sessionId ? due.filter((item) => item.sessionId === sessionId) : due;
  const sorted = [...filtered].sort((left, right) => reviewPriority(right, asOfDate) - reviewPriority(left, asOfDate));
  const groups = new Map();
  for (const item of sorted) {
    const key = `${item.sessionId}\u0000${item.topic}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  const queues = [...groups.values()].sort((left, right) => reviewPriority(right[0], asOfDate) - reviewPriority(left[0], asOfDate));

  const candidate = [];
  while (queues.some((queue) => queue.length > 0)) {
    for (const queue of queues) {
      const item = queue.shift();
      if (item) candidate.push(item);
    }
  }

  const plan = [];
  let estimatedMinutes = 0;
  for (const item of candidate) {
    const suggestedFormat = suggestedReviewFormat(item);
    const baseMinutes = estimateReviewMinutes(suggestedFormat);
    const allowance = repairAllowance(item);
    const itemMinutes = baseMinutes + allowance;
    if (minutes !== undefined && plan.length > 0 && estimatedMinutes + itemMinutes > minutes) continue;
    plan.push({
      ...item,
      suggestedFormat,
      baseMinutes,
      repairAllowance: allowance,
      estimatedMinutes: itemMinutes,
      reason: reviewReason(item, asOfDate),
    });
    estimatedMinutes += itemMinutes;
    if (plan.length >= limit) break;
  }

  return {
    asOf,
    sessionId: sessionId ?? null,
    requestedMinutes: minutes ?? null,
    estimatedMinutes,
    plan,
  };
}

export async function buildProgressReport(baseDirectory, input = {}) {
  const loaded = input.sessionId
    ? (await loadLearningState(baseDirectory, { sessionId: input.sessionId })).state
    : (await loadLearningState(baseDirectory)).state;
  if (!loaded) {
    return {
      sessionId: null,
      mastery: Object.fromEntries(MASTERY_LEVELS.map((level) => [level, 0])),
      calibration: { "well-calibrated": 0, overconfident: 0, underconfident: 0, unknown: 0 },
      dueCount: 0,
      evidenceCount: 0,
      securedCount: 0,
      unresolvedMisconceptions: 0,
      needsConfirmation: 0,
      markdown: "No learning state found yet.",
    };
  }

  const state = loaded;
  const mastery = Object.fromEntries(MASTERY_LEVELS.map((level) => [level, 0]));
  const calibration = { "well-calibrated": 0, overconfident: 0, underconfident: 0, unknown: 0 };
  const weakDimensions = {};
  let needsConfirmation = 0;
  for (const evidence of Object.values(state.evidence ?? {})) {
    if (!evidence) continue;
    if (evidence.needsConfirmation === true) needsConfirmation += 1;
    const level = evidence.masteryLevel ?? deriveMastery(evidence.dimensions, evidence.transferPassed === true);
    mastery[level] = (mastery[level] ?? 0) + 1;
    if (evidence.lastCalibration && calibration[evidence.lastCalibration] !== undefined) {
      calibration[evidence.lastCalibration] += 1;
    } else {
      calibration.unknown += 1;
    }
    const dimensions = Array.isArray(evidence.dimensions) ? {} : (evidence.dimensions ?? {});
    for (const [dimension, result] of Object.entries(dimensions)) {
      if (result === "needs-work") weakDimensions[dimension] = (weakDimensions[dimension] ?? 0) + 1;
    }
  }

  const { due } = await listDueReviews(baseDirectory, { now: input.now });
  const dueCount = input.sessionId
    ? due.filter((item) => item.sessionId === input.sessionId).length
    : due.length;
  const unresolvedMisconceptions = (state.misconceptions ?? []).filter((entry) => entry.repaired !== true).length;
  const evidenceCount = Object.keys(state.evidence ?? {}).length;
  const securedCount = (state.secured ?? []).length;
  const markdown = [
    `# Progress: ${state.topic}`,
    "",
    `- Evidence: ${evidenceCount}`,
    `- Secured: ${securedCount}`,
    `- Due: ${dueCount}`,
    `- Mastery: ${MASTERY_LEVELS.map((level) => `${level} ${mastery[level]}`).join(", ")}`,
    `- Calibration: well ${calibration["well-calibrated"]}, over ${calibration.overconfident}, under ${calibration.underconfident}, unknown ${calibration.unknown}`,
    `- Weak dimensions: ${Object.keys(weakDimensions).length ? Object.entries(weakDimensions).map(([name, count]) => `${name} ${count}`).join(", ") : "none"}`,
    `- Unresolved misconceptions: ${unresolvedMisconceptions}`,
    `- Needs independent confirmation: ${needsConfirmation}`,
  ].join("\n");

  return {
    sessionId: state.sessionId,
    topic: state.topic,
    goal: state.goal,
    mastery,
    calibration,
    weakDimensions,
    dueCount,
    evidenceCount,
    securedCount,
    unresolvedMisconceptions,
    needsConfirmation,
    markdown,
  };
}

function normalizeText(value) {
  return String(value ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function routeEntry(node, state, byRoute, now) {
  const current = normalizeText(state.currentStep).includes(normalizeText(node.label))
    || normalizeText(state.currentStep).includes(normalizeText(node.id));
  const matches = byRoute.get(node.id) ?? [];
  if (matches.length === 0) {
    return {
      id: node.id,
      label: node.label,
      dependsOn: node.dependsOn ?? [],
      status: current ? "current" : "not-started",
      current,
      concept: null,
      concepts: [],
      masteryLevel: "unseen",
      needsConfirmation: false,
      due: false,
    };
  }
  const entries = matches.map(({ concept, evidence }) => {
    const masteryLevel = evidence.masteryLevel ?? deriveMastery(evidence.dimensions, evidence.transferPassed === true);
    const review = reviewDateForEvidence(evidence, state.updatedAt);
    const due = review ? review.reviewAt <= now : false;
    let status;
    if (evidence.needsConfirmation === true) status = "needs-confirmation";
    else if (due) status = "needs-review";
    else if (evidence.lastOutcome === "needs-repair" || evidence.lastOutcome === "knowledge-gap") status = "weak";
    else if (masteryLevel === "transferred") status = "mastered";
    else if (masteryLevel === "applied" || masteryLevel === "recalled") status = "secured";
    else status = "learning";
    return { concept, evidence, masteryLevel, status, due };
  });
  const statuses = new Set(entries.map((entry) => entry.status));
  let status;
  if (statuses.has("needs-confirmation")) status = "needs-confirmation";
  else if (statuses.has("weak")) status = "weak";
  else if (statuses.has("needs-review")) status = "needs-review";
  else if (statuses.has("learning")) status = "learning";
  else if (entries.every((entry) => entry.status === "mastered")) status = "mastered";
  else status = "secured";
  const masteryLevels = new Set(entries.map((entry) => entry.masteryLevel));
  return {
    id: node.id,
    label: node.label,
    dependsOn: node.dependsOn ?? [],
    status,
    current,
    concept: entries.length === 1 ? entries[0].concept : null,
    concepts: entries.map((entry) => entry.concept),
    masteryLevel: masteryLevels.size === 1 ? entries[0].masteryLevel : "mixed",
    needsConfirmation: entries.some((entry) => entry.evidence.needsConfirmation === true),
    due: entries.some((entry) => entry.due),
  };
}

export async function buildSessionDashboard(baseDirectory, input = {}) {
  const report = await buildProgressReport(baseDirectory, { sessionId: input.sessionId, now: input.now });
  if (!report.sessionId) {
    return { sessionId: null, markdown: "No learning state found yet." };
  }
  const { state } = await loadLearningState(baseDirectory, { sessionId: report.sessionId });
  const now = parseNow(input.now);
  const byRoute = new Map();
  const addRouteEvidence = (routeNode, concept, evidence) => {
    if (!routeNode || !evidence) return;
    const entries = byRoute.get(routeNode) ?? [];
    entries.push({ concept, evidence });
    byRoute.set(routeNode, entries);
  };
  for (const [concept, evidence] of Object.entries(state.evidence ?? {})) {
    addRouteEvidence(evidence?.routeNode, concept, evidence);
  }
  for (const node of state.routeNodes ?? []) {
    if (!byRoute.has(node.id) && state.evidence?.[node.id]) {
      addRouteEvidence(node.id, node.id, state.evidence[node.id]);
    }
  }

  const routeConfigured = Array.isArray(state.routeNodes) && state.routeNodes.length > 0;
  const route = routeConfigured
    ? state.routeNodes.map((node) => routeEntry(node, state, byRoute, now))
    : (state.route ?? []).map((label, index) => ({
      id: `route-${index + 1}`,
      label,
      dependsOn: [],
      status: "unknown",
      current: normalizeText(state.currentStep).includes(normalizeText(label)),
      concept: null,
      masteryLevel: undefined,
      needsConfirmation: false,
      due: false,
    }));

  const daysSinceUpdate = Math.max(0, Math.floor((now.getTime() - new Date(state.updatedAt).getTime()) / 86_400_000));
  const nextActions = [];
  const addAction = (action) => {
    if (action && !nextActions.includes(action) && nextActions.length < 3) nextActions.push(action);
  };
  for (const entry of route) {
    if (entry.needsConfirmation) addAction(`Independent recall: ${entry.label}`);
  }
  for (const entry of route) {
    if (entry.status === "needs-review") addAction(`Review due: ${entry.label}`);
  }
  for (const entry of route) {
    if (entry.status === "weak") addAction(`Repair: ${entry.label}`);
  }
  addAction(state.nextStep);

  const masteryText = Object.entries(report.mastery).map(([level, count]) => `${level} ${count}`).join(", ");
  const weakText = Object.entries(report.weakDimensions).length
    ? Object.entries(report.weakDimensions).map(([name, count]) => `${name} ${count}`).join(", ")
    : "none";
  const routeLines = route.map((entry, index) => (
    `| ${index + 1} | ${entry.label} | ${entry.status}${entry.current ? " (current)" : ""} | ${entry.masteryLevel ?? "—"} |`
  ));
  const actionLines = nextActions.length
    ? nextActions.map((action, index) => `${index + 1}. ${action}`)
    : ["No scheduled actions."];

  const markdown = [
    `# Session dashboard: ${state.topic}`,
    "",
    `- Goal: ${state.goal}`,
    ...(state.goalId ? [`- Long-term goal: ${state.goalId}${state.milestone ? ` / ${state.milestone}` : ""}`] : []),
    `- Phase: ${state.phase}${state.mode ? ` (${state.mode})` : ""}`,
    `- Current: ${state.currentStep ?? "not set"}`,
    `- Next: ${state.nextStep}`,
    `- Last updated: ${state.updatedAt} (${daysSinceUpdate} day(s) ago)`,
    `- Mastery: ${masteryText}`,
    `- Due: ${report.dueCount}; needs confirmation: ${report.needsConfirmation}; unresolved misconceptions: ${report.unresolvedMisconceptions}`,
    `- Weak dimensions: ${weakText}`,
    "",
    "## Route",
    ...(routeConfigured
      ? [
        "| # | Node | Status | Mastery |",
        "|---|---|---|---|",
        ...routeLines,
      ]
      : [
        "Route status is not configured. Save `routeNodes` with stable ids to enable per-node status.",
      ]),
    "",
    "## Next actions",
    ...actionLines,
  ].join("\n");

  return {
    sessionId: state.sessionId,
    topic: state.topic,
    goal: state.goal,
    phase: state.phase,
    mode: state.mode,
    currentStep: state.currentStep,
    nextStep: state.nextStep,
    revision: state.revision,
    updatedAt: state.updatedAt,
    daysSinceUpdate,
    routeConfigured,
    route,
    counts: {
      route: route.length,
      evidence: report.evidenceCount,
      secured: report.securedCount,
      due: report.dueCount,
      needsConfirmation: report.needsConfirmation,
      unresolvedMisconceptions: report.unresolvedMisconceptions,
    },
    mastery: report.mastery,
    weakDimensions: report.weakDimensions,
    dueCount: report.dueCount,
    needsConfirmation: report.needsConfirmation,
    unresolvedMisconceptions: report.unresolvedMisconceptions,
    nextActions,
    markdown,
  };
}

function addUnique(items, value) {
  return value && !items.includes(value) ? [...items, value] : items;
}

export async function recordCheckpointAssessment(baseDirectory, input, assessment) {
  const sessionId = safeSessionId(input.sessionId);
  const { state: previous } = await loadLearningState(baseDirectory, { sessionId });
  const securedConnection = optionalText(input.securedConnection, "securedConnection");
  const gap = optionalText(input.gap, "gap");
  const errorKind = optionalText(input.errorKind, "errorKind");
  if (errorKind && !ERROR_KINDS.has(errorKind)) {
    throw new Error(`errorKind must be one of: ${[...ERROR_KINDS].join(", ")}`);
  }
  const hintLevel = optionalInteger(input.hintLevel, "hintLevel", 0, 3);
  const latencyMs = optionalInteger(input.latencyMs, "latencyMs", 0, 86_400_000);
  const sourceRef = optionalText(input.sourceRef, "sourceRef") ?? assessment.sourceRef;
  const requestedRouteNode = optionalText(input.routeNode, "routeNode");
  const hintUsed = input.hintUsed === true || (hintLevel ?? 0) > 0;
  const supportLevel = supportLevelFor(input, hintLevel, hintUsed);
  const supported = supportLevel !== "none";
  const secured = assessment.outcome === "accurate" && !supported
    ? addUnique(previous.secured ?? [], securedConnection)
    : previous.secured ?? [];
  const gaps = assessment.outcome === "knowledge-gap"
    ? addUnique(previous.gaps ?? [], gap ?? input.currentStep ?? previous.currentStep)
    : previous.gaps ?? [];
  const rawEvidenceConcept = optionalText(input.evidenceConcept, "evidenceConcept")
    ?? securedConnection
    ?? input.currentStep
    ?? previous.currentStep;
  const evidenceConcept = rawEvidenceConcept ? findConceptKey(previous, rawEvidenceConcept) : undefined;
  const conceptEntry = evidenceConcept ? previous.concepts?.[evidenceConcept] : undefined;
  const routeNode = requestedRouteNode ?? conceptEntry?.routeNode;
  const rawMisconceptionConcept = optionalText(input.misconceptionConcept, "misconceptionConcept");
  const misconceptionConcept = rawMisconceptionConcept ? findConceptKey(previous, rawMisconceptionConcept) : undefined;
  const repairConcept = misconceptionConcept ?? evidenceConcept;
  const concepts = { ...(previous.concepts ?? {}) };
  const evidence = { ...(previous.evidence ?? {}) };
  const now = new Date().toISOString();
  if (evidenceConcept) {
    const earlierConcept = concepts[evidenceConcept] ?? {};
    const aliases = new Set(earlierConcept.aliases ?? []);
    if (rawEvidenceConcept && rawEvidenceConcept !== evidenceConcept) aliases.add(rawEvidenceConcept);
    concepts[evidenceConcept] = {
      label: earlierConcept.label ?? rawEvidenceConcept ?? evidenceConcept,
      aliases: [...aliases],
      routeNode: routeNode ?? earlierConcept.routeNode,
      createdAt: earlierConcept.createdAt ?? now,
      updatedAt: now,
    };
    const earlier = evidence[evidenceConcept] ?? {};
    const format = assessment.format ?? "choice";
    const dimension = CHECKPOINT_DIMENSIONS[format] ?? "recognition";
    const dimensionResult = assessment.outcome !== "accurate"
      ? "needs-work"
      : supported ? "supported" : "demonstrated";
    const consecutiveSuccesses = assessment.outcome !== "accurate"
      ? 0
      : supported ? (earlier.consecutiveSuccesses ?? 0) : (earlier.consecutiveSuccesses ?? 0) + 1;
    const earlierDimensions = Array.isArray(earlier.dimensions)
      ? Object.fromEntries(earlier.dimensions.map((name) => [name, "demonstrated"]))
      : (earlier.dimensions ?? {});
    const dimensions = { ...earlierDimensions, [dimension]: dimensionResult };
    const transferPassed = earlier.transferPassed === true
      || (!supported && format === "transfer" && assessment.outcome === "accurate");
    const errorCounts = { ...(earlier.errorCounts ?? {}) };
    if (errorKind) errorCounts[errorKind] = (errorCounts[errorKind] ?? 0) + 1;
    evidence[evidenceConcept] = {
      ...earlier,
      attempts: (earlier.attempts ?? 0) + 1,
      successes: (earlier.successes ?? 0) + (assessment.outcome === "accurate" && !supported ? 1 : 0),
      supportedSuccesses: (earlier.supportedSuccesses ?? 0) + (assessment.outcome === "accurate" && supported ? 1 : 0),
      consecutiveSuccesses,
      dimensions,
      masteryLevel: deriveMastery(dimensions, transferPassed),
      routeNode: routeNode ?? earlier.routeNode,
      needsRouteBinding: (previous.routeNodes ?? []).length > 0 && !(routeNode ?? earlier.routeNode),
      lastFormat: format,
      lastOutcome: assessment.outcome,
      lastConfidence: assessment.confidence,
      lastCalibration: assessment.calibration,
      lastErrorKind: errorKind,
      lastSupported: supported,
      lastSupportLevel: supportLevel,
      needsConfirmation: supported || assessment.outcome !== "accurate",
      lastHintLevel: hintLevel,
      lastLatencyMs: latencyMs,
      lastSourceRef: sourceRef,
      errorCounts,
      hintUsed,
      transferPassed,
      lastAttemptAt: now,
      lastSuccessfulRetrieval: assessment.outcome === "accurate" && !supported
        ? now
        : earlier.lastSuccessfulRetrieval,
      reviewAfter: supported
        ? addDays(now, 1).toISOString()
        : nextReviewDate(consecutiveSuccesses, assessment.outcome, {
          hintLevel,
          hintUsed,
          confidence: assessment.confidence,
        }),
    };
  }

  let misconceptions = [...(previous.misconceptions ?? [])];
  if (input.misconception) {
    misconceptions.push({
      concept: misconceptionConcept ?? evidenceConcept ?? input.currentStep ?? "unassigned",
      wrongModel: requiredText(input.misconception, "misconception"),
      correction: optionalText(input.misconceptionCorrection, "misconceptionCorrection"),
      sourceRef,
      repaired: false,
      createdAt: now,
    });
  }
  let misconceptionRepair;
  if (input.misconceptionRepaired === true) {
    let applied = 0;
    misconceptions = misconceptions.map((entry) => {
      if (entry.concept !== repairConcept || entry.repaired === true) return entry;
      applied += 1;
      return { ...entry, repaired: true, repairedAt: now };
    });
    misconceptionRepair = {
      requested: true,
      concept: repairConcept ?? null,
      applied,
      warning: applied === 0
        ? `no unresolved misconception matched '${repairConcept ?? "undefined"}'`
        : undefined,
    };
  }

  return saveLearningState(baseDirectory, {
    ...previous,
    currentStep: input.currentStep ?? previous.currentStep,
    nextStep: requiredText(input.nextStep, "nextStep"),
    secured,
    gaps,
    misconceptions,
    evidence,
    concepts,
    lastCheckpoint: {
      outcome: assessment.outcome,
      selected: assessment.selected,
      response: assessment.response,
      format: assessment.format ?? "choice",
      confidence: assessment.confidence,
      calibration: assessment.calibration,
      errorKind,
      sourceRef,
      routeNode,
      canonicalConcept: evidenceConcept,
      needsRouteBinding: (previous.routeNodes ?? []).length > 0 && !(routeNode ?? evidence[evidenceConcept]?.routeNode),
      hintLevel,
      supportLevel,
      supported,
      latencyMs,
      note: assessment.note,
      misconceptionRepair,
      assessedAt: now,
    },
  });
}

function dimensionMap(value) {
  if (Array.isArray(value)) return Object.fromEntries(value.map((name) => [name, "demonstrated"]));
  return value && typeof value === "object" ? value : {};
}

const DIMENSION_RANK = { "needs-work": 1, supported: 2, demonstrated: 3 };

function latestText(left, right) {
  if (!left) return right;
  if (!right) return left;
  return String(left) > String(right) ? left : right;
}

function mergeEvidenceEntries(left, right) {
  const entries = [left, right].filter(Boolean);
  const latest = [...entries]
    .sort((a, b) => String(b.lastAttemptAt ?? "").localeCompare(String(a.lastAttemptAt ?? "")))[0] ?? {};
  const dimensions = {};
  for (const entry of entries) {
    for (const [name, value] of Object.entries(dimensionMap(entry.dimensions))) {
      if ((DIMENSION_RANK[value] ?? 0) > (DIMENSION_RANK[dimensions[name]] ?? 0)) dimensions[name] = value;
    }
  }
  const transferPassed = entries.some((entry) => entry.transferPassed === true);
  const lastSuccessfulRetrieval = entries.reduce((acc, entry) => latestText(acc, entry.lastSuccessfulRetrieval), undefined);
  const lastAttemptAt = entries.reduce((acc, entry) => latestText(acc, entry.lastAttemptAt), undefined);
  const errorCounts = {};
  for (const entry of entries) {
    for (const [kind, count] of Object.entries(entry.errorCounts ?? {})) {
      errorCounts[kind] = (errorCounts[kind] ?? 0) + (Number(count) || 0);
    }
  }
  const lastOutcome = latest.lastOutcome;
  const lastSupported = latest.lastSupported === true;
  const consecutiveSuccesses = latest.consecutiveSuccesses ?? 0;
  const base = lastSuccessfulRetrieval ?? lastAttemptAt ?? new Date().toISOString();
  const days = lastOutcome === "accurate" && !lastSupported ? reviewIntervalDays(consecutiveSuccesses) : 1;
  return {
    ...latest,
    attempts: entries.reduce((sum, entry) => sum + (entry.attempts ?? 0), 0),
    successes: entries.reduce((sum, entry) => sum + (entry.successes ?? 0), 0),
    supportedSuccesses: entries.reduce((sum, entry) => sum + (entry.supportedSuccesses ?? 0), 0),
    consecutiveSuccesses,
    dimensions,
    masteryLevel: deriveMastery(dimensions, transferPassed),
    transferPassed,
    errorCounts,
    lastSuccessfulRetrieval,
    lastAttemptAt,
    lastOutcome,
    lastSupported,
    needsConfirmation: latest.needsConfirmation === true,
    hintUsed: entries.some((entry) => entry.hintUsed === true),
    routeNode: left?.routeNode ?? right?.routeNode ?? latest.routeNode,
    needsRouteBinding: false,
    reviewAfter: addDays(new Date(base), days).toISOString(),
  };
}

function replaceConceptValue(value, sources, target) {
  return sources.includes(value) ? target : value;
}

export async function mergeConcepts(baseDirectory, input = {}) {
  const sessionId = safeSessionId(input.sessionId);
  const { state } = await loadLearningState(baseDirectory, { sessionId });
  const targetName = requiredText(input.target, "target");
  const target = findConceptKey(state, targetName);
  const now = parseNow(input.now).toISOString();
  const aliases = textList(input.aliases, "aliases") ?? [];
  const sources = [];
  const addSource = (name) => {
    if (typeof name !== "string" || !name.trim()) return;
    const key = findConceptKey(state, name);
    if (key && !sources.includes(key)) sources.push(key);
  };
  addSource(targetName);
  for (const alias of aliases) addSource(alias);
  if (!sources.includes(target)) sources.unshift(target);

  let merged = state.evidence?.[target] ?? {};
  const mergedFrom = [];
  for (const source of sources) {
    if (source === target) continue;
    const sourceEvidence = state.evidence?.[source];
    if (!sourceEvidence) continue;
    merged = mergeEvidenceEntries(merged, sourceEvidence);
    mergedFrom.push(source);
  }

  const nextEvidence = { ...(state.evidence ?? {}) };
  if (Object.keys(merged).length > 0) nextEvidence[target] = merged;
  for (const source of sources) {
    if (source !== target) delete nextEvidence[source];
  }

  const nextConcepts = { ...(state.concepts ?? {}) };
  const targetEntry = nextConcepts[target] ?? {};
  const mergedAliases = new Set([...(targetEntry.aliases ?? []), ...aliases, targetName]);
  for (const source of sources) {
    if (source === target) continue;
    mergedAliases.add(source);
    const sourceEntry = nextConcepts[source];
    if (!sourceEntry) continue;
    for (const alias of sourceEntry.aliases ?? []) mergedAliases.add(alias);
    delete nextConcepts[source];
  }
  mergedAliases.delete(target);
  const routeNode = optionalText(input.routeNode, "routeNode")
    ?? targetEntry.routeNode
    ?? sources.map((source) => nextConcepts[source]?.routeNode ?? state.concepts?.[source]?.routeNode).find(Boolean);
  nextConcepts[target] = {
    label: optionalText(input.label, "label") ?? targetEntry.label ?? targetName,
    aliases: [...mergedAliases],
    routeNode,
    createdAt: targetEntry.createdAt ?? now,
    updatedAt: now,
  };
  if (nextEvidence[target]) {
    nextEvidence[target] = {
      ...nextEvidence[target],
      ...(routeNode ? { routeNode } : {}),
      needsRouteBinding: false,
    };
  }

  const sourceNames = new Set([...sources, ...aliases]);
  for (const source of sources) {
    for (const alias of state.concepts?.[source]?.aliases ?? []) sourceNames.add(alias);
  }
  const replaceStrings = (values) => [...new Set((values ?? []).map((value) => replaceConceptValue(value, [...sourceNames], target)))];
  const misconceptions = (state.misconceptions ?? []).map((entry) => (
    sourceNames.has(entry.concept) ? { ...entry, concept: target } : entry
  ));
  const routeExtensions = (state.routeExtensions ?? []).map((entry) => (
    sourceNames.has(entry.concept) ? { ...entry, concept: target } : entry
  ));
  const lastCheckpoint = state.lastCheckpoint
    ? {
      ...state.lastCheckpoint,
      canonicalConcept: replaceConceptValue(state.lastCheckpoint.canonicalConcept, [...sourceNames], target),
      routeNode: routeNode ?? state.lastCheckpoint.routeNode,
      needsRouteBinding: false,
    }
    : state.lastCheckpoint;

  const dueBefore = Object.values(state.evidence ?? {}).filter((entry) => {
    const review = reviewDateForEvidence(entry, state.updatedAt);
    return review && review.reviewAt <= new Date(now);
  }).length;
  const dueAfter = Object.values(nextEvidence).filter((entry) => {
    const review = reviewDateForEvidence(entry, now);
    return review && review.reviewAt <= new Date(now);
  }).length;

  const summary = {
    sessionId,
    target,
    mergedFrom,
    aliases: [...mergedAliases],
    routeNode: routeNode ?? null,
    evidenceBefore: Object.keys(state.evidence ?? {}).length,
    evidenceAfter: Object.keys(nextEvidence).length,
    dueBefore,
    dueAfter,
    dryRun: input.dryRun !== false,
  };
  if (summary.dryRun) return summary;

  const backupPath = await backupState(baseDirectory, sessionId, state);
  const saved = await saveLearningState(baseDirectory, {
    ...state,
    evidence: nextEvidence,
    concepts: nextConcepts,
    secured: replaceStrings(state.secured),
    gaps: replaceStrings(state.gaps),
    misconceptions,
    routeExtensions,
    lastCheckpoint,
    replaceEvidence: true,
    replaceConcepts: true,
  });
  return { ...summary, backupPath, revision: saved.revision };
}

const REVIEW_INTERVALS = [1, 3, 7, 14, 30];

function reviewIntervalDays(consecutiveSuccesses) {
  const index = Math.min(Math.max((consecutiveSuccesses ?? 1) - 1, 0), REVIEW_INTERVALS.length - 1);
  return REVIEW_INTERVALS[index];
}

function addDays(date, days) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function nextReviewDate(consecutiveSuccesses, outcome, options = {}) {
  let days = outcome === "accurate" ? reviewIntervalDays(consecutiveSuccesses) : 1;
  if (outcome === "accurate") {
    const hintLevel = options.hintLevel ?? (options.hintUsed ? 1 : 0);
    const confidence = options.confidence;
    if (hintLevel > 0 || (typeof confidence === "number" && confidence < 50)) {
      days = Math.max(1, Math.round(days / 2));
    } else if (typeof confidence === "number" && confidence >= 80) {
      days = Math.round(days * 1.5);
    }
  }
  return addDays(new Date(), Math.min(days, 60)).toISOString();
}
