/* Calendar rules are shared by the browser and the unit tests. */
const RitmSchedule = (() => {
  const dayMs = 86400000;
  const sequence = Array.from({ length: 18 }, (_, index) => index % 2 ? "B" : "A");
  const statuses = ["planned", "skipped", "cancelled"];
  const idPattern = /^[A-Za-z0-9_-]{1,80}$/;

  function fail(code, message) {
    throw Object.assign(new Error(message), { code });
  }

  function dayNumber(date) {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
    const time = Date.parse(date + "T00:00:00Z");
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date ? time / dayMs : NaN;
  }

  function validZone(timeZone) {
    if (typeof timeZone !== "string" || !timeZone) return false;
    try { new Intl.DateTimeFormat("en", { timeZone }); return true; }
    catch { return false; }
  }

  function today(timeZone, time = new Date()) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(time).map(({ type, value }) => [type, value]));
    return [parts.year.padStart(4, "0"), parts.month, parts.day].join("-");
  }

  function onTrainingDay(day, weekdays) {
    // ISO weekdays: Monday = 1, Sunday = 7; Unix epoch was Thursday.
    return weekdays.includes(((day + 3) % 7 + 7) % 7 + 1);
  }

  function dateKey(day) {
    const date = new Date(day * dayMs).toISOString();
    if (date.length !== 24) fail("date-range", "Для оставшихся тренировок не нашлось допустимых дат.");
    return date.slice(0, 10);
  }

  function validDays(days) {
    return Array.isArray(days) && days.length > 0 && days.length <= 7
      && days.every((day) => Number.isInteger(day) && day >= 1 && day <= 7)
      && new Set(days).size === days.length;
  }

  function validItem(item) {
    if (item.source === undefined && item.status === undefined) return true;
    if (!statuses.includes(item.status)) return false;
    if (item.source === "manual") return true;
    return item.source === "program" && typeof item.runId === "string" && idPattern.test(item.runId)
      && Number.isInteger(item.sequence) && item.sequence >= 0 && item.sequence < sequence.length
      && validDays(item.weekdays) && validZone(item.timeZone) && Number.isFinite(dayNumber(item.runStart))
      && item.workout === sequence[item.sequence] && onTrainingDay(dayNumber(item.date), item.weekdays);
  }

  function state(item, context) {
    if (context.draft?.scheduleId === item.id) return "started";
    if (context.logs.some((log) => log.scheduleId === item.id && log.status !== "partial")) return "completed";
    return item.status || "planned";
  }

  function occupiedDates(context, ignoreIds = new Set()) {
    const dates = new Set(context.logs.map((log) => log.date));
    if (context.draft?.date) dates.add(context.draft.date);
    for (const job of context.items) {
      if (!ignoreIds.has(job.id) && ["planned", "started", "completed"].includes(state(job, context))) dates.add(job.date);
    }
    return dates;
  }

  function nextSlot(from, weekdays, occupied, skipped) {
    for (let day = from; day <= from + (occupied.size + 1) * 7; day++) {
      if (!onTrainingDay(day, weekdays)) continue;
      const date = dateKey(day);
      if (!occupied.has(date)) return date;
      if (skipped) skipped.add(date);
    }
    fail("no-slot", "Не удалось найти свободный тренировочный день.");
  }

  function revision(context) {
    return JSON.stringify([
      context.items.map((item) => [item.id, item.date, item.workout, item.source, item.runId,
        item.sequence, item.status, item.weekdays, item.timeZone, item.runStart]),
      context.logs.map((log) => [log.id, log.scheduleId, log.date, log.status]),
      context.draft ? [context.draft.id, context.draft.scheduleId, context.draft.date] : null,
    ]);
  }

  function generate(context, { runId, start, weekdays, timeZone, first = 0, now = new Date() }) {
    if (typeof runId !== "string" || runId.length > 77 || !idPattern.test(runId) || !validDays(weekdays) || !validZone(timeZone)) {
      fail("settings", "Выбери дни недели и проверь параметры расписания.");
    }
    if (!Number.isInteger(first) || first < 0 || first >= sequence.length) {
      fail("cycle-complete", "В текущей программе больше нет тренировок. Начни новый цикл на обзоре.");
    }
    if (!Number.isFinite(dayNumber(start)) || start < today(timeZone, now)) {
      fail("past", "Выбери дату начала не раньше сегодняшнего дня.");
    }
    if (context.items.some((job) => job.source === "program" && ["planned", "started"].includes(state(job, context)))) {
      fail("already-planned", "В календаре уже есть программа с незавершёнными занятиями.");
    }
    const occupied = occupiedDates(context);
    const skipped = new Set();
    let next = dayNumber(start);
    const jobs = sequence.slice(first).map((workout, index) => {
      const date = nextSlot(next, weekdays, occupied, skipped);
      next = dayNumber(date) + 1;
      return { id: runId + "-" + (index + first + 1), source: "program", status: "planned",
        runId, sequence: index + first, workout, date, runStart: start, weekdays: [...weekdays].sort(), timeZone };
    });
    return { jobs, collisions: [...skipped], revision: revision(context) };
  }

  function reschedule(context, { id, target = "", timeZone, now = new Date() }) {
    const source = context.items.find((item) => item.id === id);
    if (!source || state(source, context) !== "planned") fail("locked", "Это занятие уже начато, завершено или снято с плана.");
    const program = source.source === "program";
    const weekdays = program ? source.weekdays : [1, 2, 3, 4, 5, 6, 7];
    const currentDay = dayNumber(today(source.timeZone || timeZone || "UTC", now));
    const sameRun = (item) => program && item.source === "program" && item.runId === source.runId;
    const later = context.items.filter((item) => sameRun(item) && item.sequence > source.sequence)
      .sort((a, b) => a.sequence - b.sequence);
    const earlier = context.items.filter((item) => sameRun(item) && item.sequence < source.sequence
      && ["planned", "started", "completed"].includes(state(item, context)));
    const from = earlier.reduce((day, item) => Math.max(day, dayNumber(item.date) + 1), currentDay);
    const moving = new Set([source.id, ...later.filter((item) => state(item, context) === "planned").map((item) => item.id)]);
    const occupied = occupiedDates(context, moving);
    const nextFree = nextSlot(from, weekdays, occupied);
    const result = target || nextFree;
    const day = dayNumber(result);
    if (!Number.isFinite(day) || day < from) fail("out-of-order", "Выбери дату не раньше " + dateKey(from) + ", чтобы сохранить порядок программы.");
    if (!onTrainingDay(day, weekdays)) fail("weekday", "Дата должна приходиться на один из дней этой программы.");
    if (occupied.has(result)) fail("occupied", "На эту дату уже назначена другая тренировка или есть запись о занятии.");
    if (source.date === result) return { changes: [], target: result, suggested: nextFree, revision: revision(context) };

    let cursor = day;
    const changes = [{ id, workout: source.workout, from: source.date, to: result }];
    for (const item of later) {
      const status = state(item, context);
      if (status === "skipped" || status === "cancelled") continue;
      const old = dayNumber(item.date);
      if (status !== "planned") {
        if (old <= cursor) fail("locked-order", "Перенос нарушит порядок уже начатой или завершённой тренировки.");
        cursor = old;
        continue;
      }
      if (old > cursor && old >= currentDay && !occupied.has(item.date)) {
        cursor = old;
        continue;
      }
      const date = nextSlot(Math.max(cursor + 1, currentDay), weekdays, occupied);
      if (date !== item.date) changes.push({ id: item.id, workout: item.workout, from: item.date, to: date });
      cursor = dayNumber(date);
    }
    return { changes, target: result, suggested: nextFree, revision: revision(context) };
  }

  function changeStatus(context, id, status) {
    const item = context.items.find((job) => job.id === id);
    if (!item || state(item, context) !== "planned" || !["skipped", "cancelled"].includes(status)) {
      fail("locked", "Статус этого занятия уже изменился.");
    }
    return context.items.map((job) => job.id === id ? { ...job, source: job.source || "manual", status } : job);
  }

  function applyPreview(context, preview, current) {
    const key = preview.jobs ? "jobs" : "changes";
    if (preview.revision !== current.revision || JSON.stringify(preview[key]) !== JSON.stringify(current[key])
      || current.revision !== revision(context)) {
      fail("stale", "Расписание изменилось. Проверь даты и повтори просмотр.");
    }
    if (current.jobs) return [...context.items, ...current.jobs];
    const byId = new Map(current.changes.map((change) => [change.id, change.to]));
    return context.items.map((job) => byId.has(job.id) ? { ...job, date: byId.get(job.id) } : job);
  }

  return { generate, reschedule, apply: applyPreview, state, changeStatus, occupiedDates, validItem, today };
})();

if (typeof module !== "undefined" && module.exports) module.exports = RitmSchedule;
