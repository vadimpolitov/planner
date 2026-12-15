/* Catalog screen and enhancements for the shared exercise dialog. */
const RitmExerciseLibrary = (() => {
  const reference = RitmExerciseReference;
  const get = (id) => document.getElementById(id);
  const fields = [
    { name: "muscles", title: "Мышцы", labels: reference.muscles, values: (info) => [...info.primary, ...info.secondary] },
    { name: "equipment", title: "Инвентарь", labels: reference.equipment, values: (info) => info.equipment },
    { name: "difficulties", title: "Сложность", labels: reference.difficulties, values: (info) => [info.difficulty].filter(Boolean) },
  ];
  let settings;
  let filterSignature = "";
  let currentCard;
  let illustration;
  let alternateTrail = [];
  let availableEquipment = [];

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function fieldset(title, name, values, labels, selected = []) {
    const group = element("fieldset", "", "catalog-fieldset");
    group.append(element("legend", title));
    const filters = element("div", "", "catalog-options");
    for (const value of values) {
      const label = element("label", "", "catalog-option");
      const input = element("input");
      input.type = "checkbox";
      input.name = name;
      input.value = value;
      input.checked = selected.includes(value);
      label.append(input, element("span", labels[value]));
      filters.append(label);
    }
    group.append(filters);
    return group;
  }

  function choices(cards, field) {
    const values = new Set(cards.flatMap((card) => field.values(reference.describe(card))));
    return Object.keys(field.labels).filter((value) => values.has(value));
  }

  function readChecked(root, name) {
    return [...root.querySelectorAll('input[name="' + name + '"]:checked')].map((input) => input.value);
  }

  function openButton(card, mode) {
    const button = element("button", card.name, "catalog-card-link");
    button.type = "button";
    button.addEventListener("click", () => {
      if (mode === "alternative" && currentCard) {
        alternateTrail.push(currentCard);
        settings.openHelp(card, true);
      } else {
        settings.openHelp(card);
      }
    });
    return button;
  }

  function renderCatalog() {
    const cards = settings.cards();
    const root = get("catalog-filter-fields");
    const groups = fields.map((field) => choices(cards, field));
    const signature = JSON.stringify(groups);
    if (signature !== filterSignature) {
      const selected = fields.map((field) => readChecked(root, field.name));
      root.replaceChildren(...fields.map((field, index) =>
        fieldset(field.title, field.name, groups[index], field.labels, selected[index])));
      filterSignature = signature;
    }
    const filters = Object.fromEntries(fields.map((field) => [field.name, readChecked(root, field.name)]));
    const filterCount = Object.values(filters).reduce((sum, group) => sum + group.length, 0);
    const countBadge = get("catalog-filter-count");
    countBadge.hidden = !filterCount;
    countBadge.textContent = String(filterCount);
    const query = get("catalog-query").value;
    const matches = reference.search(cards, { ...filters, query });
    get("catalog-count").textContent = "Найдено упражнений: " + matches.length;
    const list = get("catalog-grid");
    if (!matches.length) {
      const empty = element("div", "", "empty-state");
      empty.append(element("h2", "Упражнения не найдены"),
        element("p", "Измени запрос или сбрось выбранные фильтры."));
      const clear = element("button", "Очистить поиск и фильтры", "secondary-button");
      clear.type = "button";
      clear.addEventListener("click", () => {
        get("catalog-query").value = "";
        clearFilters();
        get("catalog-query").focus();
      });
      empty.append(clear);
      list.replaceChildren(empty);
      return;
    }
    list.replaceChildren(...matches.map((card) => {
      const info = reference.describe(card);
      const article = element("article", "", "panel catalog-card");
      const heading = element("h2");
      heading.append(openButton(card, "catalog"));
      article.append(heading);
      const details = [info.primary.slice(0, 2).map((id) => reference.muscles[id]).join(", "),
        info.equipment.map((id) => reference.equipment[id]).join(", ")].filter(Boolean);
      if (details.length) article.append(element("p", details.join(" · "), "catalog-hint"));
      else if (card.custom) article.append(element("p", "Своя карточка", "catalog-hint"));
      return article;
    }));
  }

  function clearFilters() {
    get("catalog-filter-fields").querySelectorAll("input:checked").forEach((input) => { input.checked = false; });
    renderCatalog();
  }

  function renderAlternatives() {
    const results = reference.alternatives(settings.cards(), currentCard, availableEquipment);
    const section = get("exercise-alternative-list");
    if (!results.length) {
      section.replaceChildren(element("p", availableEquipment.length
        ? "Для выбранного инвентаря аналогов пока нет." : "Для этого движения аналогов пока нет.", "catalog-hint"));
      return;
    }
    const list = element("ul", "", "catalog-alternative-results");
    for (const result of results) {
      const li = element("li");
      li.append(openButton(result.card, "alternative"), element("p",
        result.matching.map((id) => reference.muscles[id]).join(", ") + " · "
          + reference.describe(result.card).equipment.map((id) => reference.equipment[id]).join(", "),
        "catalog-hint"));
      list.append(li);
    }
    section.replaceChildren(list);
  }

  function renderDialog(card, navigating = false) {
    if (!navigating) { alternateTrail = []; availableEquipment = []; }
    currentCard = card;
    const info = card && reference.describe(card);
    const metadata = get("exercise-reference-meta");
    const rows = info ? [
      ["Основные мышцы", info.primary.map((id) => reference.muscles[id])],
      ["Вспомогательные мышцы", info.secondary.map((id) => reference.muscles[id])],
      ["Инвентарь", info.equipment.map((id) => reference.equipment[id])],
      ["Сложность", info.difficulty ? [reference.difficulties[info.difficulty]] : []],
    ].filter(([, values]) => values.length) : [];
    metadata.hidden = !rows.length;
    metadata.replaceChildren(...rows.flatMap(([label, values]) => [element("dt", label), element("dd", values.join(", "))]));

    illustration = info?.illustration;
    get("exercise-illustration").hidden = !illustration;
    get("exercise-illustration-frame").replaceChildren();
    get("exercise-illustration-status").textContent = "";
    get("exercise-illustration-load").hidden = false;

    const alternatives = get("exercise-alternatives");
    alternatives.hidden = !info?.movement || !info.primary.length;
    if (!alternatives.hidden) {
      const root = get("exercise-alternative-equipment");
      const field = fields[1];
      root.replaceChildren(fieldset(field.title, "available", choices(settings.cards(), field).filter((key) => key !== "bodyweight"),
        field.labels, availableEquipment));
      renderAlternatives();
    } else {
      get("exercise-alternative-equipment").replaceChildren();
      get("exercise-alternative-list").replaceChildren();
    }
    get("exercise-alternative-back").hidden = !alternateTrail.length;
  }

  function loadIllustration() {
    if (!illustration) return;
    const { src, alt } = illustration;
    const frame = get("exercise-illustration-frame");
    const status = get("exercise-illustration-status");
    const button = get("exercise-illustration-load");
    const img = element("img");
    img.alt = alt;
    img.width = 640;
    img.height = 260;
    img.loading = "lazy";
    img.decoding = "async";
    status.textContent = "Схема загружается…";
    button.hidden = true;
    img.addEventListener("load", () => { if (img.isConnected) status.textContent = ""; }, { once: true });
    img.addEventListener("error", () => {
      if (!img.isConnected) return;
      frame.replaceChildren();
      status.textContent = "Схема пока недоступна на этом устройстве.";
      button.hidden = false;
    }, { once: true });
    img.src = src;
    frame.replaceChildren(img);
  }

  function bind(options) {
    settings = options;
    const query = get("catalog-query");
    query.addEventListener("input", renderCatalog);
    if (window.RitmKeyboard) {
      query.addEventListener("click", (event) => {
        if (event.isTrusted && document.activeElement === query) window.RitmKeyboard.show();
      });
    }
    get("catalog-filter-fields").addEventListener("change", renderCatalog);
    get("catalog-reset").addEventListener("click", clearFilters);
    get("exercise-illustration-load").addEventListener("click", loadIllustration);
    get("exercise-alternative-equipment").addEventListener("change", (event) => {
      availableEquipment = readChecked(event.currentTarget, "available");
      renderAlternatives();
    });
    get("exercise-alternative-back").addEventListener("click", () => {
      const previous = alternateTrail.pop();
      if (previous) settings.openHelp(previous, true);
    });
  }

  return { bind, renderCatalog, renderDialog };
})();
