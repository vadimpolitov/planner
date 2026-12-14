/* Shared exercise seed validation and local loading. */
const RitmCatalog = (() => {
  const groups = ["chest", "back", "legs", "shoulders", "arms", "core"];
  const difficulties = ["beginner", "intermediate", "advanced"];
  const idPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  const isList = (value, min, max, check) => Array.isArray(value)
    && value.length >= min && value.length <= max && value.every(check)
    && new Set(value).size === value.length;
  const isText = (value) => typeof value === "string" && value.trim() === value && value.length > 0;
  const isId = (value) => typeof value === "string" && idPattern.test(value);
  let rows = [];

  function validate(seed) {
    if (seed?.version !== 1 || !Array.isArray(seed.exercises) || seed.exercises.length !== 30
      || groups.some((group) => !isText(seed.groups?.[group]))) {
      throw new Error("Справочник упражнений имеет неизвестный формат.");
    }
    const ids = new Set();
    const names = new Set();
    for (const card of seed.exercises) {
      const normalizedName = isText(card?.name) ? card.name.toLocaleLowerCase("ru-RU") : "";
      if (!isId(card?.id) || ids.has(card.id) || !normalizedName || names.has(normalizedName)
        || card.name.length > 80 || !groups.includes(card.group) || !difficulties.includes(card.difficulty)
        || !isList(card.equipment, 1, 6, isId) || !isList(card.primaryMuscles, 1, 6, isId)
        || !isList(card.secondaryMuscles, 0, 6, isId)
        || card.secondaryMuscles.some((muscle) => card.primaryMuscles.includes(muscle))
        || !isList(card.technique, 3, 4, isText) || !isList(card.commonMistakes, 2, 2, isText)
        || (card.legacyHelpId !== undefined && !isId(card.legacyHelpId))) {
        throw new Error("Повреждена базовая карточка упражнения: " + (card?.name || "без названия"));
      }
      ids.add(card.id);
      names.add(normalizedName);
    }
    if (groups.some((group) => seed.exercises.filter((card) => card.group === group).length !== 5)) {
      throw new Error("В каждой группе должно быть пять упражнений.");
    }
    return seed.exercises;
  }

  function loadLocal(url) {
    if (location.protocol !== "file:") {
      return fetch(url).then((response) => {
        if (!response.ok) throw new Error("Справочник упражнений недоступен.");
        return response.json();
      });
    }
    // Classic scripts can read packaged assets without enabling file-to-file fetch.
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "./seeds/exercises.local.js?v=1";
      script.onload = () => {
        const seed = globalThis.ritmLocalExerciseSeed;
        delete globalThis.ritmLocalExerciseSeed;
        script.remove();
        resolve(seed);
      };
      script.onerror = () => {
        script.remove();
        reject(new Error("Не удалось прочитать локальный справочник."));
      };
      document.head.append(script);
    });
  }

  async function load(url) {
    rows = validate(await loadLocal(url));
  }

  const exercises = () => rows;
  return { load, validate, exercises };
})();
