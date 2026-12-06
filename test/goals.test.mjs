import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listGoals, linkSessionToGoal, nextMilestone, saveGoal } from "../src/goals.mjs";
import { saveLearningState } from "../src/progress.mjs";

async function workspace() {
  return mkdtemp(join(tmpdir(), "loom-goals-"));
}

test("saves a goal, links a session, and picks the next milestone", async () => {
  const root = await workspace();
  await saveLearningState(root, {
    sessionId: "go-one",
    topic: "Go one",
    goal: "Learn the first milestone",
    phase: "build",
    nextStep: "Start",
    evidence: {
      basics: { attempts: 2, successes: 1, lastOutcome: "accurate" },
    },
  });

  const goal = await saveGoal(root, {
    goalId: "go-backend",
    title: "Write a Go backend",
    milestones: [
      { name: "basics", status: "in-progress", sessionId: "go-one" },
      { name: "http", status: "todo" },
    ],
  });
  assert.equal(goal.milestones.length, 2);

  const linked = await linkSessionToGoal(root, {
    goalId: "go-backend",
    milestone: "basics",
    sessionId: "go-one",
  });
  assert.equal(linked.milestones[0].status, "in-progress");

  const next = await nextMilestone(root, { goalId: "go-backend" });
  assert.equal(next.action, "continue");
  assert.equal(next.milestone, "basics");

  await saveGoal(root, {
    goalId: "go-backend",
    title: "Write a Go backend",
    milestones: [
      { name: "basics", status: "secured", sessionId: "go-one" },
      { name: "http", status: "todo" },
    ],
  });
  const after = await nextMilestone(root, { goalId: "go-backend" });
  assert.equal(after.action, "start");
  assert.equal(after.milestone, "http");
});

test("refuses to secure a milestone without a successful session", async () => {
  const root = await workspace();
  await saveLearningState(root, {
    sessionId: "empty",
    topic: "Empty",
    goal: "No evidence",
    phase: "build",
    nextStep: "Start",
  });
  await assert.rejects(
    saveGoal(root, {
      goalId: "bad-goal",
      title: "Bad",
      milestones: [{ name: "first", status: "secured", sessionId: "empty" }],
    }),
    /cannot be secured/,
  );
});

test("lists goals and asks for a choice when there are several", async () => {
  const root = await workspace();
  await saveGoal(root, { goalId: "one", title: "One", milestones: [{ name: "a" }] });
  await saveGoal(root, { goalId: "two", title: "Two", milestones: [{ name: "b" }] });
  assert.equal((await listGoals(root)).length, 2);
  const next = await nextMilestone(root);
  assert.equal(next.action, "choose-goal");
  assert.equal(next.goals.length, 2);
});
