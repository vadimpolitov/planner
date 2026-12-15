/* Local schema and migration from the original profile snapshots. */
const RitmData = (() => {
  const name = "ritm-local";
  const version = 1;
  const backupVersion = 2;
  const partitions = {
    workoutTemplates: ["code", { byProfile: ["profileId"], byTemplate: ["profileId", "code", "revision"] }],
    programRuns: ["id", { byProfile: ["profileId"], byState: ["profileId", "status"] }],
    exercises: ["id", { byProfile: ["profileId"], byName: ["profileId", "normalizedName"], byGroup: ["profileId", "group"] }],
    scheduledWorkouts: ["id", { byProfile: ["profileId"], byDate: ["profileId", "date"], bySequence: ["runId", "sequence"] }],
    workoutLogs: ["key", { byProfile: ["profileId"], byDate: ["profileId", "date"], bySchedule: ["profileId", "scheduleId"] }],
    exerciseResults: ["key", { byProfile: ["profileId"], byExercise: ["profileId", "exerciseId", "finishedAt"] }],
    dailyEntries: ["date", { byProfile: ["profileId"] }],
  };
  const stores = ["profiles", "programs", "metadata", ...Object.keys(partitions)];
  const pendingKey = (profile) => profile.dataKey + "::ritm-commit";
  const legacyKeys = ["plans", "programCycle", "exerciseLibrary", "scheduled", "sessions", "currentSession", "daily"];
  const work = new Map();
  let db;

  function normalizeName(value) {
    return String(value || "").trim().replace(/\s+/g, " ").toLocaleLowerCase("ru-RU");
  }

  function quarterKg(value) {
    if (value === null || value === undefined || String(value).trim() === "") return null;
    const units = Number(value) * 4;
    return Number.isSafeInteger(units) && units >= 0 ? units : null;
  }

  function validWorkoutWeight(value, previous) {
    return value === "" || String(value) === String(previous ?? "") || quarterKg(value) !== null;
  }

  function packSet(set) {
    const { weight, ...other } = set;
    const units = quarterKg(weight);
    if (units !== null && other.weightBasis === "total") {
      return String(units / 4) === weight
        ? { ...other, weightQuarterKg: units }
        : { ...other, weightQuarterKg: units, legacyWeight: weight };
    }
    return { ...other, weightQuarterKg: null, legacyWeight: weight ?? "" };
  }

  function unpackSet(set) {
    const { weightQuarterKg, legacyWeight, ...other } = set;
    const weight = legacyWeight ?? (weightQuarterKg === null ? "" : String(weightQuarterKg / 4));
    return { ...other, weight };
  }

  function mapSets(log, convert) {
    return {
      ...log,
      entries: log.entries.map((entry) => ({ ...entry, sets: entry.sets.map(convert) })),
    };
  }

  function partition(profileId, snapshot) {
    const extras = Object.fromEntries(Object.entries(snapshot).filter(([key]) => !legacyKeys.includes(key)));
    const scoped = (fields) => ({ profileId, ...fields });
    const exercises = (snapshot.exerciseLibrary || []).map((card) =>
      scoped({ id: card.id, normalizedName: normalizeName(card.name), group: card.group, value: card }));
    const byName = new Map(exercises.map((row) => [row.normalizedName, row.value.seedId || row.id]));
    const seenLogIds = new Set();
    const logs = (snapshot.sessions || []).map((log, order) => {
      const key = log.id && !seenLogIds.has(log.id) ? "history:" + log.id : "legacy:" + order;
      seenLogIds.add(log.id);
      return scoped({ key, order, date: log.date, scheduleId: log.scheduleId, value: mapSets(log, packSet) });
    });
    const exerciseResults = logs.flatMap((log) => log.value.entries.flatMap((entry, order) => {
      const exerciseId = entry.exerciseId || byName.get(normalizeName(entry.name));
      return exerciseId && log.value.finishedAt
        ? [scoped({ key: log.key + ":" + order, logKey: log.key, exerciseId, finishedAt: log.value.finishedAt })]
        : [];
    }));
    if (snapshot.currentSession) {
      logs.push(scoped({ key: "draft", order: -1, date: snapshot.currentSession.date,
        scheduleId: snapshot.currentSession.scheduleId, value: mapSets(snapshot.currentSession, packSet) }));
    }
    return {
      extras,
      workoutTemplates: Object.entries(snapshot.plans || {}).map(([code, value]) => scoped({ code, revision: 1, value })),
      programRuns: snapshot.programCycle ? [scoped({ id: "current", status: "active", programId: "classic-ab",
        value: snapshot.programCycle })] : [],
      exercises,
      scheduledWorkouts: (snapshot.scheduled || []).map((item, order) =>
        scoped({ id: item.id, date: item.date, runId: item.runId, sequence: item.sequence, order, value: item })),
      workoutLogs: logs,
      exerciseResults,
      dailyEntries: Object.entries(snapshot.daily || {}).map(([date, value]) => scoped({ date, value })),
    };
  }

  function assemble(extras, rows) {
    const logs = [...rows.workoutLogs].sort((a, b) => a.order - b.order);
    const session = logs.find((row) => row.key === "draft");
    return { ...extras,
      plans: rows.workoutTemplates.length ? Object.fromEntries(rows.workoutTemplates.map((row) => [row.code, row.value])) : null,
      programCycle: rows.programRuns[0]?.value || null,
      exerciseLibrary: rows.exercises.map((row) => row.value),
      scheduled: [...rows.scheduledWorkouts].sort((a, b) => a.order - b.order).map((row) => row.value),
      daily: Object.fromEntries(rows.dailyEntries.map((row) => [row.date, row.value])),
      sessions: logs.filter((row) => row.key !== "draft").map((row) => mapSets(row.value, unpackSet)),
      currentSession: session ? mapSets(session.value, unpackSet) : null,
    };
  }

  function upgrade(database, oldVersion) {
    if (oldVersion < 1) {
      database.createObjectStore("profiles", { keyPath: "id" });
      database.createObjectStore("programs", { keyPath: "id" });
      database.createObjectStore("metadata", { keyPath: "profileId" });
      for (const [store, [key, indexes]] of Object.entries(partitions)) {
        const table = database.createObjectStore(store, { keyPath: ["profileId", key] });
        for (const [index, path] of Object.entries(indexes)) table.createIndex(index, path.length === 1 ? path[0] : path);
      }
    }
  }

  function open(factory) {
    return new Promise((resolve, reject) => {
      const request = factory.open(name, version);
      request.onupgradeneeded = (event) => upgrade(request.result, event.oldVersion);
      request.onerror = () => reject(request.error);
      let blocked = false;
      request.onsuccess = () => {
        if (blocked) request.result.close();
        else resolve(request.result);
      };
      request.onblocked = () => {
        blocked = true;
        reject(new Error("Закрой другие вкладки «Ритма» и обнови страницу."));
      };
    });
  }

  function transaction(mode, run) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      let result;
      let error;
      const abort = (problem) => { error = problem; tx.abort(); };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(error || tx.error || new Error("Запись в базу прервана."));
      try { run(tx, (value) => { result = value; }, abort); }
      catch (problem) { abort(problem); }
    });
  }

  function readRows(tx, profileId, callback) {
    const rows = {};
    let outstanding = Object.keys(partitions).length;
    for (const store of Object.keys(partitions)) {
      const request = tx.objectStore(store).index("byProfile").getAll(profileId);
      request.onsuccess = () => {
        rows[store] = request.result;
        if (--outstanding === 0) callback(rows);
      };
    }
  }

  function writeRows(tx, profileId, next, previous) {
    for (const [store, [key]] of Object.entries(partitions)) {
      const table = tx.objectStore(store);
      const old = new Map(previous[store]?.map((row) => [row[key], JSON.stringify(row)]) || []);
      for (const row of next[store]) {
        if (old.get(row[key]) !== JSON.stringify(row)) table.put(row);
        old.delete(row[key]);
      }
      for (const id of old.keys()) table.delete([profileId, id]);
    }
  }

  function readJournal(profile) {
    const raw = localStorage.getItem(pendingKey(profile));
    return raw === null ? null : JSON.parse(raw);
  }

  function readLegacy(profile, defaults, validate) {
    const raw = localStorage.getItem(profile.dataKey);
    if (raw === null) return { snapshot: defaults(), warning: false };
    try {
      const snapshot = JSON.parse(raw);
      validate(snapshot, profile);
      return { snapshot, warning: false };
    } catch (error) {
      console.warn("Ritm: legacy data could not be migrated", error);
      return { snapshot: defaults(), warning: true };
    }
  }

  async function createProfile(profile, snapshot) {
    const token = "initial:" + profile.id;
    const rows = partition(profile.id, snapshot);
    await transaction("readwrite", (tx) => {
      tx.objectStore("profiles").add({ id: profile.id, name: profile.name, presetId: profile.presetId, avatar: profile.avatar });
      writeRows(tx, profile.id, rows, {});
      tx.objectStore("metadata").add({ profileId: profile.id, token, extras: rows.extras,
        warning: false, schemaVersion: version, legacyImported: false });
    });
    work.set(profile.id, { snapshot: structuredClone(snapshot), token, head: token,
      pending: null, flushing: false, warning: false, profile });
  }

  async function initialize(profiles, defaults, validate, restoreProfile) {
    db = await open(indexedDB);
    db.onversionchange = () => db.close();
    const savedProfiles = await transaction("readonly", (tx, done) => {
      const request = tx.objectStore("profiles").getAll();
      request.onsuccess = () => done(request.result);
    });
    for (const row of savedProfiles) {
      if (!profiles.some((profile) => profile.id === row.id)) {
        const restored = restoreProfile?.(row);
        if (restored) profiles.push(restored);
      }
    }
    const records = await transaction("readwrite", (tx, done, abort) => {
      const records = new Map();
      tx.objectStore("programs").put({ id: "classic-ab", revision: 1,
        weeks: Array.from({ length: 6 }, (_, week) => week % 2 ? ["B", "A", "B"] : ["A", "B", "A"]) });
      for (const profile of profiles) {
        const metadata = tx.objectStore("metadata");
        const request = metadata.get(profile.id);
        request.onsuccess = () => {
          try {
            tx.objectStore("profiles").put({ id: profile.id, name: profile.name, presetId: profile.presetId, avatar: profile.avatar });
            if (request.result) {
              readRows(tx, profile.id, (rows) => {
                const state = request.result;
                try {
                  records.set(profile.id, { snapshot: assemble(state.extras, rows),
                    token: state.token, warning: state.warning, profile });
                } catch (error) { abort(error); }
              });
              return;
            }
            const { snapshot, warning } = readLegacy(profile, defaults, validate);
            const next = partition(profile.id, snapshot);
            const token = "initial:" + profile.id;
            writeRows(tx, profile.id, next, {});
            metadata.put({ profileId: profile.id, token, extras: next.extras, warning,
              schemaVersion: version, legacyImported: !warning });
            records.set(profile.id, { snapshot, token, warning, profile });
          } catch (error) { abort(error); }
        };
      }
      done(records);
    });
    for (const state of records.values()) {
      state.head = state.token;
      state.pending = null;
      state.flushing = false;
      const journal = readJournal(state.profile);
      if (journal && journal.token !== state.token) {
        if (!journal.snapshot) {
          // A different tab committed after this tab read IndexedDB.
          throw new Error("Профиль обновлён в другой вкладке. Обнови страницу.");
        }
        if (!journal.parents.includes(state.token)) throw new Error("Обнови страницу, чтобы восстановить последнюю запись профиля.");
        state.snapshot = journal.snapshot;
        if (journal.repaired) state.warning = false;
        state.head = journal.token;
        state.pending = journal;
      }
      work.set(state.profile.id, state);
    }
    for (const state of work.values()) flush(state);
  }

  function flush(state) {
    if (state.flushing || !state.pending) return;
    const entry = state.pending;
    state.flushing = true;
    state.inFlight = entry.token;
    transaction("readwrite", (tx, done, abort) => {
      const table = tx.objectStore("metadata");
      const checked = table.get(state.profile.id);
      checked.onsuccess = () => {
        if (checked.result?.token === entry.token) return;
        if (!entry.parents.includes(checked.result?.token)) {
          abort(new Error("Профиль изменён в другой вкладке. Обнови страницу перед сохранением."));
          return;
        }
        readRows(tx, state.profile.id, (rows) => {
          try {
            const next = partition(state.profile.id, entry.snapshot);
            writeRows(tx, state.profile.id, next, rows);
            table.put({ ...checked.result, token: entry.token, extras: next.extras,
              warning: entry.repaired ? false : checked.result.warning });
          } catch (error) { abort(error); }
        });
      };
    }).then(() => {
      state.token = entry.token;
      if (state.pending === entry) state.pending = null;
      try {
        if (readJournal(state.profile)?.token === entry.token) {
          localStorage.setItem(pendingKey(state.profile), JSON.stringify({ token: entry.token }));
        }
      } catch (error) { console.warn("Ritm: journal cleanup deferred", error); }
      state.flushing = false;
      state.inFlight = null;
      flush(state);
    }).catch((error) => {
      state.flushing = false;
      state.inFlight = null;
      console.warn("Ritm: the durable journal will be retried", error);
    });
  }

  function load(profile) {
    const state = work.get(profile.id);
    return { snapshot: structuredClone(state.snapshot), warning: state.warning };
  }

  function save(profile, snapshot, repaired = false) {
    const state = work.get(profile.id);
    if (!state) throw new Error("Хранилище профиля недоступно.");
    const serialized = JSON.stringify(snapshot);
    if (JSON.stringify(state.snapshot) === serialized && !repaired) {
      flush(state);
      return;
    }
    const stored = readJournal(profile);
    if ((stored?.token ?? state.token) !== state.head) {
      throw new Error("Профиль изменён в другой вкладке. Обнови страницу перед сохранением.");
    }
    const token = crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
    const parents = state.inFlight ? [state.token, state.inFlight] : [state.token];
    const payload = JSON.parse(serialized);
    const entry = { token, parents, snapshot: payload, repaired: repaired || Boolean(state.pending?.repaired) };
    localStorage.setItem(pendingKey(profile), JSON.stringify(entry));
    state.head = token;
    state.snapshot = payload;
    if (entry.repaired) state.warning = false;
    state.pending = entry;
    flush(state);
  }

  return { initialize, createProfile, load, save, backupVersion, validWorkoutWeight, quarterKg };
})();
