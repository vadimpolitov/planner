/* Calendar dialogs: review changes before committing the schedule. */
const RitmCalendar = (() => {
  const impl = RitmSchedule;
  const labels = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
  const statusLabels = {
    planned: "Запланирована", overdue: "Пропущена · можно перенести",
    started: "В процессе", completed: "Выполнена", skipped: "Пропущена", cancelled: "Отменена",
  };
  const get = (id) => document.getElementById(id);
  const title = (workout) => "Тренировка " + (workout === "B" ? "Б" : "А");
  const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  let options;
  let upcomingId;
  let moveId;
  let generationZone;
  const previews = new WeakMap();

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function button(text, className, action) {
    const node = element("button", text, className);
    node.type = "button";
    node.addEventListener("click", action);
    return node;
  }

  function state(item) {
    const base = impl.state(item, options.context());
    return base === "planned" && item.date < impl.today(item.timeZone || zone()) ? "overdue" : base;
  }

  function isUpcoming(item) {
    return state(item) === "planned";
  }

  function statusLabel(item) {
    return statusLabels[state(item)];
  }

  function showError(form, error) {
    const node = form.querySelector(".dialog-error");
    node.textContent = error?.message || String(error);
    node.hidden = false;
  }

  function resetPreview(form) {
    previews.delete(form);
    form.querySelector(".schedule-preview").hidden = true;
    form.querySelector(".dialog-error").hidden = true;
    form.querySelector("[data-schedule-apply]").hidden = true;
    form.querySelector("[data-schedule-review]").hidden = false;
  }

  function present(form, preview, kind) {
    previews.set(form, preview);
    const section = form.querySelector(".schedule-preview");
    const rows = kind === "program" ? preview.jobs : preview.changes;
    const heading = element("h3", kind === "program" ? "Занятий в расписании: " + rows.length : "Занятий изменится: " + rows.length);
    const list = element("ol");
    for (const row of rows) {
      const day = kind === "program" ? options.format(row.date)
        : options.format(row.from) + " → " + options.format(row.to);
      list.append(element("li", title(row.workout) + " · " + day));
    }
    section.replaceChildren(heading, list);
    if (preview.collisions?.length) {
      section.append(element("p", "Занятые даты пропущены: " + preview.collisions.map(options.format).join(", ") + ".", "catalog-hint"));
    }
    if (!rows.length) section.append(element("p", "Дата и порядок занятий уже совпадают с календарём.", "catalog-hint"));
    section.hidden = false;
    form.querySelector("[data-schedule-review]").hidden = Boolean(rows.length);
    const apply = form.querySelector("[data-schedule-apply]");
    apply.hidden = !rows.length;
    heading.tabIndex = -1;
    heading.focus();
  }

  function currentProgram(form) {
    return impl.generate(options.context(), {
      runId: upcomingId, start: form.elements.start.value,
      weekdays: new FormData(form).getAll("weekday").map(Number), timeZone: generationZone,
      first: options.progress(),
    });
  }

  function currentMove(form, suggest = false) {
    return impl.reschedule(options.context(), { id: moveId, target: suggest ? "" : form.elements.date.value,
      timeZone: zone() });
  }

  function openProgram() {
    generationZone = zone();
    upcomingId = "run-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
    const form = get("schedule-program-form");
    resetPreview(form);
    const today = impl.today(generationZone);
    form.elements.start.min = today;
    form.elements.start.value = options.selected() >= today ? options.selected() : today;
    get("schedule-program-zone").textContent = "Порядок А/Б берётся из текущего цикла. Часовой пояс: " + generationZone + ".";
    options.open("schedule-program-dialog");
  }

  function openMove(id) {
    moveId = id;
    const item = options.context().items.find((job) => job.id === id);
    if (!item) return;
    const form = get("schedule-move-form");
    resetPreview(form);
    const today = impl.today(item.timeZone || zone());
    form.elements.date.min = today;
    form.elements.date.value = item.date >= today ? item.date : today;
    options.open("schedule-move-dialog");
  }

  function saveStatus(id, nextState) {
    const question = nextState === "skipped"
      ? "Отметить занятие как пропущенное? Даты следующих занятий сохранятся."
      : "Отменить это занятие в календаре?";
    if (!window.confirm(question)) return;
    try {
      const next = impl.changeStatus(options.context(), id, nextState);
      if (options.commit(next, options.selected())) options.toast(nextState === "skipped" ? "Занятие пропущено" : "Занятие отменено");
    } catch (error) { options.toast(error.message); }
  }

  function card(item) {
    const status = state(item);
    const node = element("article", "", "scheduled-card");
    node.append(element("span", item.workout === "B" ? "Б" : "А", "workout-badge"),
      element("strong", title(item.workout) + " · " + statusLabels[status]));
    const actions = element("div");
    if (status === "started") {
      actions.append(button("Продолжить", "primary-button", () => options.start(item.id)));
    } else if (status === "planned" || status === "overdue") {
      if (status === "planned") actions.append(button("Начать", "primary-button", () => options.start(item.id)));
      actions.append(button("Перенести", "secondary-button", () => openMove(item.id)));
      if (item.source !== "program" && status === "planned") {
        actions.append(button("Изменить", "secondary-button", () => options.manual(item.date, item.id)));
      }
      if (status === "overdue") actions.append(button("Пропустить занятие", "secondary-button", () => saveStatus(item.id, "skipped")));
      actions.append(button("Отменить", "danger-button", () => saveStatus(item.id, "cancelled")));
    }
    if (actions.childElementCount) node.append(actions);
    return node;
  }

  function renderOverdue() {
    const panel = get("schedule-overdue");
    const item = options.context().items.filter((job) => state(job) === "overdue")
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    panel.hidden = !item;
    if (!item) { panel.replaceChildren(); return; }
    panel.replaceChildren(element("div", title(item.workout) + " пропущена · " + options.format(item.date)),
      button("Перенести", "secondary-button", () => openMove(item.id)),
      button("Пропустить занятие", "text-button", () => saveStatus(item.id, "skipped")));
  }

  function bind(config) {
    options = config;
    get("schedule-weekdays").replaceChildren(...labels.map((text, index) => {
      const label = element("label", "", "catalog-option");
      const input = element("input");
      input.type = "checkbox";
      input.name = "weekday";
      input.value = String(index + 1);
      input.checked = [0, 2, 4].includes(index);
      label.append(input, element("span", text));
      return label;
    }));
    get("generate-schedule").addEventListener("click", openProgram);
    const program = get("schedule-program-form"), move = get("schedule-move-form");
    for (const [form, kind, compute, dialog] of [
      [program, "program", currentProgram, "schedule-program-dialog"],
      [move, "move", currentMove, "schedule-move-dialog"],
    ]) {
      form.addEventListener("input", () => resetPreview(form));
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        resetPreview(form);
        try { present(form, compute(form), kind); }
        catch (error) { showError(form, error); }
      });
      form.querySelector("[data-schedule-apply]").addEventListener("click", () => {
        const preview = previews.get(form);
        if (!preview) return;
        try {
          const current = compute(form);
          const next = impl.apply(options.context(), preview, current);
          const destination = current.jobs ? current.jobs[0].date : current.target;
          if (!options.commit(next, destination)) return;
          resetPreview(form);
          options.close(dialog);
          options.toast(current.jobs ? "Расписание программы сохранено" : "Тренировки перенесены");
          get("calendar-grid").querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
        } catch (error) { resetPreview(form); showError(form, error); }
      });
    }
    get("schedule-find-slot").addEventListener("click", () => {
      resetPreview(move);
      try {
        const preview = currentMove(move, true);
        move.elements.date.value = preview.target;
        present(move, preview, "move");
      } catch (error) { showError(move, error); }
    });
  }

  return { bind, card, renderOverdue, isUpcoming, statusLabel };
})();
