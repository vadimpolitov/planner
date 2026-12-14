const test = require("node:test");
const assert = require("node:assert/strict");
const schedule = require("../data/schedule.js");

const clock = new Date("2023-01-01T10:00:00Z");
const world = (items = [], logs = [], draft = null) => ({ items, logs, draft });
const input = (start, weekdays, extra = {}) => ({ runId: "test-run", start, weekdays, timeZone: "UTC", now: clock, ...extra });
const manual = (id, date) => ({ id, date, workout: "B", source: "manual", status: "planned" });
const move = (ctx, id, target, now = clock) => schedule.reschedule(ctx, { id, target, now, timeZone: "UTC" });
const firstDates = (result, length) => result.jobs.slice(0, length).map(({ date }) => date);

test("generates A/B in order across the end of a month", () => {
  const gen = schedule.generate(world(), input("2023-01-30", [1, 3, 5]));
  assert.deepEqual(firstDates(gen, 4), ["2023-01-30", "2023-02-01", "2023-02-03", "2023-02-06"]);
  assert.deepEqual(gen.jobs.slice(0, 6).map(({ workout }) => workout), ["A", "B", "A", "B", "A", "B"]);
  assert.equal(gen.jobs.length, 18);
  assert.ok(gen.jobs.every(schedule.validItem));
});

test("rolls into the next year without restarting the current sequence", () => {
  const gen = schedule.generate(world(), input("2023-12-29", [1, 5], { first: 3 }));
  assert.deepEqual(firstDates(gen, 3), ["2023-12-29", "2024-01-01", "2024-01-05"]);
  assert.deepEqual(gen.jobs.slice(0, 3).map((job) => [job.sequence, job.workout]), [[3, "B"], [4, "A"], [5, "B"]]);
  assert.equal(gen.jobs.length, 15);
});

test("accepts February 29 on leap years and rejects a rolled date", () => {
  const gen = schedule.generate(world(), input("2024-02-28", [3, 4, 5]));
  assert.deepEqual(firstDates(gen, 3), ["2024-02-28", "2024-02-29", "2024-03-01"]);
  assert.throws(() => schedule.generate(world(), input("2023-02-29", [3])), { code: "past" });
});

test("uses the chosen zone near midnight and rejects starts in the past", () => {
  const now = new Date("2024-10-26T22:30:00Z");
  assert.equal(schedule.today("Europe/Moscow", now), "2024-10-27");
  const ctx = world();
  assert.throws(() => schedule.generate(ctx, input("2024-10-26", [6], {timeZone:"Europe/Moscow", now})), { code: "past" });
  assert.equal(schedule.generate(ctx, input("2024-10-26", [6], {timeZone:"America/Los_Angeles", now})).jobs[0].date, "2024-10-26");
});

test("generation skips manual bookings, a completed workout, and the draft", () => {
  const context = world([manual("manual", "2024-01-01")], [{ date: "2024-01-03" }], { date: "2024-01-05" });
  const result = schedule.generate(context, input("2024-01-01", [1,3,5]));
  assert.deepEqual(firstDates(result, 2), ["2024-01-08", "2024-01-10"]);
  assert.deepEqual(result.collisions, ["2024-01-01", "2024-01-03", "2024-01-05"]);
  assert.equal(context.items.length, 1);
  assert.equal(schedule.apply(context, result, result).length, 19);
});

test("moving Monday to Wednesday shifts the next conflicting sessions and keeps their IDs", () => {
  const {jobs} = schedule.generate(world(), input("2024-01-01", [1,3,5], {first:15}));
  const context = world(jobs);
  const review = move(context, jobs[0].id, "2024-01-03");
  assert.deepEqual(review.changes.map(({to})=>to), ["2024-01-03", "2024-01-05", "2024-01-08"]);
  const updated = schedule.apply(context, review, review);
  assert.deepEqual(updated.map(({id})=>id), jobs.map(({id})=>id));
  assert.equal(jobs[0].date, "2024-01-01");
});

test("moving changes only the conflicting part of the queue and skips a manual booking", () => {
  const {jobs} = schedule.generate(world(), input("2024-01-01", [1,3,5]));
  jobs[3].date = "2024-01-12";
  jobs[4].date = "2024-01-15";
  for (let i=5;i<jobs.length;i++) jobs[i].date = schedule.generate(world(), input("2024-01-17", [1,3,5])).jobs[i-5].date;
  const context = world([...jobs, manual("manual", "2024-01-05")]);
  assert.throws(() => move(context, jobs[0].id, "2024-01-05"), {code:"occupied"});
  const review = move(context, jobs[0].id, "2024-01-03");
  assert.deepEqual(review.changes.map(({to})=>to), ["2024-01-03", "2024-01-08", "2024-01-10"]);
  assert.equal(schedule.apply(context, review, review).find(({id}) => id === "manual").date, "2024-01-05");
});

test("starting or finishing a later workout blocks a conflicting move", () => {
  const { jobs } = schedule.generate(world(), input("2024-01-01", [1,3,5], {first:15}));
  assert.throws(() => move(world(jobs, [], { scheduleId:jobs[1].id,date:"2024-01-03" }), jobs[0].id, "2024-01-08"), {code:"locked-order"});
  assert.throws(() => move(world(jobs, [{ scheduleId:jobs[1].id,date:"2024-01-03",status:"completed" }]), jobs[1].id, "2024-01-08"), {code:"locked"});
});

test("skip and cancel keep their IDs and do not move future dates", () => {
  const { jobs } = schedule.generate(world(), input("2024-01-01", [1,3,5], {first:15}));
  const skipped = schedule.changeStatus(world(jobs), jobs[0].id, "skipped");
  const cancelled = schedule.changeStatus(world(skipped), jobs[1].id, "cancelled");
  assert.deepEqual(cancelled.map(({date})=>date), jobs.map(({date})=>date));
  assert.deepEqual(cancelled.map((item)=>schedule.state(item, world(cancelled))), ["skipped","cancelled","planned"]);
  assert.throws(() => move(world(cancelled), jobs[0].id, "2024-01-03"), {code:"locked"});
});

test("rechecks a changed preview and refuses duplicate generation", () => {
  const context = world();
  const review = schedule.generate(context, input("2024-01-01", [1,3,5]));
  const changed = world([manual("different", "2024-01-01")]);
  assert.throws(() => schedule.apply(changed, review, schedule.generate(changed, input("2024-01-01", [1,3,5]))), {code:"stale"});
  assert.throws(() => schedule.generate(world(review.jobs), input("2024-01-08", [1,3,5])), {code:"already-planned"});
});

test("reviewing the current date leaves the schedule untouched", () => {
  const { jobs } = schedule.generate(world(), input("2024-01-01", [1,3,5], {first:15}));
  const context = world(jobs);
  const review = move(context, jobs[0].id, jobs[0].date);
  assert.deepEqual(review.changes, []);
  assert.deepEqual(schedule.apply(context, review, review), jobs);
});
