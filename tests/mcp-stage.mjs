// Staged calls (apply_changes, plan_day, import_plan) write the trip only if it is as it was when they read it. No emulator needed.
// Run: node tests/mcp-stage.mjs
import { stageFor, again } from "../mcp/src/stage.js";

let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + m); };

function fake(currentTime, readAt = () => "t1") {
  const trip = { id: "T1", name: "Test", days: [], members: ["a@x.com"] };
  Object.defineProperty(trip, "updateTime", { value: "t1", enumerable: false });
  const commits = [];
  const c = {
    email: "a@x.com",
    fs: {
      tripsFor: async () => [structuredClone(trip)].map((t) => Object.defineProperty(t, "updateTime", { value: readAt(), enumerable: false })),
      items: async () => [],
      get: async () => null,
      batch() {
        const w = [];
        return {
          create: (p, d) => w.push({ k: "create", p }), patch: (p, d, t) => w.push({ k: "patch", p, t }), patchIf: (p, d, t) => w.push({ k: "patchIf", p, t }),
          remove: (p) => w.push({ k: "remove", p }), touches: () => false,
          async commit() {
            const guard = w.find((x) => x.k === "patchIf");
            if (guard && guard.t !== currentTime()) { const e = new Error("precondition"); e.status = 409; throw e; }
            commits.push(w);
          },
        };
      },
    },
  };
  return { c, commits };
}

console.log("unchanged trip: one commit, the trip written with the update time it was read at");
let now = "t1";
let f = fake(() => now);
let st = await stageFor(f.c, "Test");
st.fs.batch().patch("trips/T1", { name: "New" });
await st.flush(async (b) => b.create("trips/T1/activity/e1", { text: "x" }));
ok(f.commits.length === 1 && f.commits[0].some((x) => x.k === "patchIf" && x.t === "t1"), "committed once, with the precondition");

console.log("trip changed between stageFor and flush: nothing written, clear error");
now = "t1";
f = fake(() => now);
st = await stageFor(f.c, "Test");
st.fs.batch().patch("trips/T1", { name: "New" });
now = "t2"; // someone saved meanwhile
let err = null;
try { await st.flush(async (b) => b.create("trips/T1/activity/e1", { text: "x" })); } catch (e) { err = e; }
ok(err && /changed while I was saving, so nothing was applied/.test(err.message) && f.commits.length === 0, "error says nothing was applied: " + err?.message);

console.log("a conflict that clears on the second try: the tool runs again and saves once");
now = "t1";
f = fake(() => now, () => now); // a fresh read sees the time the trip has now
let runs = 0;
const tool = again({ name: "t", async run(a, c) {
  runs++;
  const s2 = await stageFor(c, "Test");
  s2.fs.batch().patch("trips/T1", { name: "New" });
  if (runs === 1) now = "t2"; // someone saves during the first try
  await s2.flush();
  return { ok: true };
} });
const res = await tool.run({}, f.c);
ok(res.ok && runs === 2 && f.commits.length === 1, `ran ${runs} times, one commit`);
let calls = 0;
const stuck = again({ name: "s", async run() { calls++; throw Object.assign(new Error("changed"), { again: true }); } });
const err2 = await stuck.run({}, {}).catch((e) => e);
ok(/changed/.test(err2.message) && calls === 5, `gives up after 5 tries (${calls}) with the clear error`);
const boom = again({ name: "b", async run() { calls++; throw new Error("timeout"); } });
calls = 0; await boom.run({}, {}).catch(() => {});
ok(calls === 1, "other errors are not retried");

console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
