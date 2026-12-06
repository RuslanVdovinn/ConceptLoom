import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  conceptSlug,
  forgetKnowledge,
  importKnowledge,
  recallKnowledge,
  syncKnowledge,
} from "../src/knowledge.mjs";

function environment() {
  return mkdtemp(join(tmpdir(), "loom-knowledge-")).then((home) => ({ home, env: { CONCEPT_LOOM_HOME: home } }));
}

function state(sessionId, topic, evidence) {
  return { sessionId, topic, evidence };
}

const fresh = () => new Date().toISOString();

test("slugifies concept names and syncs a cross-project knowledge map", async () => {
  const { env } = await environment();
  const root = await mkdtemp(join(tmpdir(), "loom-workspace-"));
  assert.equal(conceptSlug("Docker Volumes"), "docker-volumes");

  await syncKnowledge(root, state("docker", "Docker", {
    "docker-volumes": {
      attempts: 3,
      successes: 3,
      consecutiveSuccesses: 2,
      masteryLevel: "applied",
      lastOutcome: "accurate",
      lastSuccessfulRetrieval: fresh(),
      lastAttemptAt: fresh(),
    },
  }), { env });

  const recalled = await recallKnowledge({ concepts: ["docker volumes"], env });
  const found = recalled.matches[0].found[0];
  assert.equal(found.status, "secured");
  assert.equal(found.level, "secured");
  assert.deepEqual(found.learnedIn, ["Docker"]);
});

test("marks stale or forgotten knowledge as needing verification", async () => {
  const { env } = await environment();
  const root = await mkdtemp(join(tmpdir(), "loom-workspace-"));
  const old = new Date(Date.now() - 100 * 24 * 60 * 60 * 1000).toISOString();
  await syncKnowledge(root, state("old", "Old topic", {
    "old-concept": {
      attempts: 4,
      successes: 4,
      consecutiveSuccesses: 3,
      masteryLevel: "transferred",
      transferPassed: true,
      lastOutcome: "accurate",
      lastSuccessfulRetrieval: old,
      lastAttemptAt: old,
    },
  }), { env });

  const stale = await recallKnowledge({ concepts: ["old concept"], env });
  assert.equal(stale.matches[0].found[0].status, "needs-verification");

  const forgotten = await forgetKnowledge({ concept: "old concept", action: "mark-forgotten", env });
  assert.equal(forgotten.changed, true);
  const afterForget = await recallKnowledge({ concepts: ["old concept"], env });
  assert.equal(afterForget.matches[0].found[0].status, "needs-verification");
  assert.equal(afterForget.matches[0].found[0].reportedForgotten, true);
});

test("imports existing sessions and can be disabled with CONCEPT_LOOM_HOME=off", async () => {
  const { env } = await environment();
  const root = await mkdtemp(join(tmpdir(), "loom-workspace-"));
  const states = [
    state("one", "One", { alpha: { attempts: 1, successes: 1, lastSuccessfulRetrieval: fresh() } }),
    state("two", "Two", { beta: { attempts: 1, successes: 0, lastOutcome: "needs-repair" } }),
  ];
  const imported = await importKnowledge(root, states, { env });
  assert.equal(imported.sessions, 2);
  assert.equal(imported.concepts, 2);
  const known = await recallKnowledge({ env });
  assert.equal(known.known.length, 2);

  const disabled = await recallKnowledge({ env: { CONCEPT_LOOM_HOME: "off" } });
  assert.equal(disabled.enabled, false);
  assert.deepEqual(disabled.known, []);
});
