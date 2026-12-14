/* Search and conservative matching for the exercise reference. */
const RitmExerciseReference = (() => {
  const muscles = {
    pectorals: "Грудные", lats: "Широчайшие", "upper-back": "Верх спины",
    biceps: "Бицепс", triceps: "Трицепс", brachialis: "Плечевая мышца", forearms: "Предплечья",
    "front-delts": "Передние дельты", "side-delts": "Средние дельты", "rear-delts": "Задние дельты",
    "rotator-cuff": "Вращательная манжета", quadriceps: "Квадрицепсы", hamstrings: "Задняя поверхность бедра",
    glutes: "Ягодичные", "glute-med": "Средняя ягодичная", adductors: "Внутренняя поверхность бедра",
    abdominals: "Прямая мышца живота", obliques: "Косые мышцы живота",
    "hip-flexors": "Сгибатели бедра", "spinal-erectors": "Разгибатели спины",
  };
  const equipment = {
    bodyweight: "Без инвентаря", barbell: "Штанга", dumbbells: "Гантели", cable: "Блок или кроссовер",
    "flat-bench": "Горизонтальная скамья", "incline-bench": "Регулируемая скамья", rack: "Стойки",
    "pull-up-bar": "Перекладина", mat: "Коврик", "leg-press-machine": "Тренажёр для жима ногами",
    "leg-curl-machine": "Тренажёр для сгибания ног",
  };
  const difficulties = { beginner: "Начальный", intermediate: "Средний", advanced: "Продвинутый" };
  const patterns = {
    bench: "horizontal-press", "dumbbell-bench": "horizontal-press", "incline-press": "horizontal-press",
    "dumbbell-incline-press": "horizontal-press", "push-up": "horizontal-press",
    row: "horizontal-pull", "one-arm-row": "horizontal-pull", "supported-row": "horizontal-pull",
    pullup: "vertical-pull", "lat-pulldown": "vertical-pull", squat: "squat", "goblet-squat": "squat",
    "leg-press": "squat", "split-squat": "single-leg-squat",
    "romanian-deadlift": "hip-hinge", "dumbbell-romanian-deadlift": "hip-hinge",
    deadlift: "hip-hinge", "barbell-hip-thrust": "hip-extension",
    "leg-curl": "knee-flexion", "cable-leg-curl": "knee-flexion",
    "overhead-press": "vertical-press", "lateral-raise": "shoulder-abduction", "cable-lateral-raise": "shoulder-abduction",
    "rear-delt-fly": "rear-delt", "face-pull": "rear-delt",
    "barbell-curl": "elbow-flexion", "dumbbell-curl": "elbow-flexion", "hammer-curl": "elbow-flexion",
    "triceps-pushdown": "elbow-extension", "overhead-triceps-extension": "elbow-extension",
    "dead-bug": "anti-extension", "side-plank": "anti-lateral-flexion", "cable-crunch": "trunk-flexion",
    pallof: "anti-rotation", "diagonal-crunch": "trunk-rotation",
  };
  const aliases = {
    "dumbbell-romanian-deadlift": { difficulty: "intermediate", equipment: ["dumbbells"], primaryMuscles: ["hamstrings", "glutes"] },
    deadlift: { difficulty: "advanced", equipment: ["barbell"], primaryMuscles: ["glutes", "hamstrings", "quadriceps"] },
    "cable-leg-curl": { difficulty: "intermediate", equipment: ["cable"], primaryMuscles: ["hamstrings"] },
    "leg-curl": { difficulty: "beginner", equipment: ["leg-curl-machine"], primaryMuscles: ["hamstrings"] },
    "leg-press": { difficulty: "beginner", equipment: ["leg-press-machine"], primaryMuscles: ["quadriceps", "glutes"] },
  };
  // Original static diagrams that the app can package and serve offline.
  const demos = {
    "push-up": "Отжимания. Упор на ладони, затем опускание груди с прямым корпусом.",
    squat: "Приседания со штангой. Стойка и нижняя точка с опорой на всю стопу.",
    "goblet-squat": "Присед с гантелью у груди. Гантель остаётся у корпуса в обеих фазах.",
    "lateral-raise": "Махи в стороны. Гантели у бёдер и на уровне плеч.",
    "hammer-curl": "Молотковые сгибания. Локти остаются у корпуса в обеих фазах.",
    "dumbbell-curl": "Подъём гантелей. Руки опущены, затем локти согнуты.",
    "side-plank": "Боковая планка. Исходная опора на локоть и подъём таза.",
    "dead-bug": "Мёртвый жук. Руки и ноги подняты, затем противоположные рука и нога опущены.",
  };

  function knownLabels(ids, labels) {
    return Array.isArray(ids) ? [...new Set(ids.filter((id) => Object.hasOwn(labels, id)))] : [];
  }

  function describe(card) {
    const known = (key) => Object.hasOwn(aliases, key) ? aliases[key] : {};
    const extra = card.custom ? {} : known(card.helpId);
    const id = card.custom ? "" : card.seedId || card.helpId || "";
    const illustration = Object.hasOwn(demos, id) ? { src: "./media/exercises/" + id + ".png", alt: demos[id] } : null;
    return {
      equipment: knownLabels(card.equipment ?? extra.equipment, equipment),
      primary: knownLabels(card.primaryMuscles ?? extra.primaryMuscles, muscles),
      secondary: knownLabels(card.secondaryMuscles, muscles),
      difficulty: Object.hasOwn(difficulties, card.difficulty ?? extra.difficulty) ? (card.difficulty ?? extra.difficulty) : "",
      movement: Object.hasOwn(patterns, id) ? patterns[id] : "",
      illustration,
    };
  }

  function normalize(value) {
    return String(value || "").trim().toLocaleLowerCase("ru-RU").replaceAll("ё", "е").replace(/[\s-]+/g, " ");
  }

  function search(cards, { query = "", muscles: selectedMuscles = [], equipment: selectedEquipment = [], difficulties: levels = [] } = {}) {
    const words = normalize(query).split(" ").filter(Boolean);
    return cards.filter((card) => {
      const info = describe(card);
      const allMuscles = [...info.primary, ...info.secondary];
      const text = normalize([card.name, card.summary, ...allMuscles.map((key) => muscles[key]),
        ...info.equipment.map((key) => equipment[key])].filter(Boolean).join(" "));
      return words.every((word) => text.includes(word))
        && (!selectedMuscles.length || selectedMuscles.some((key) => allMuscles.includes(key)))
        && (!selectedEquipment.length || selectedEquipment.some((key) => info.equipment.includes(key)))
        && (!levels.length || levels.includes(info.difficulty));
    }).sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }

  function alternatives(cards, source, availableEquipment = []) {
    const original = describe(source);
    if (!original.movement || !original.primary.length) return [];
    const choices = new Set(availableEquipment);
    const equipmentMatches = (list) => !choices.size || list.every((key) => key === "bodyweight" || choices.has(key));
    const seen = new Set([source.seedId || source.helpId || source.id]);
    return cards.flatMap((card) => {
      const id = card.seedId || card.helpId || card.id;
      if (card.custom || seen.has(id) || card.id === source.id || normalize(card.name) === normalize(source.name)) return [];
      const info = describe(card);
      const matching = info.primary.filter((key) => original.primary.includes(key));
      if (info.movement !== original.movement || !matching.length || !info.equipment.length || !equipmentMatches(info.equipment)) return [];
      seen.add(id);
      return [{ card, matching, sharedEquipment: info.equipment.filter((key) => original.equipment.includes(key)).length }];
    }).sort((a, b) => b.matching.length - a.matching.length || b.sharedEquipment - a.sharedEquipment
      || a.card.name.localeCompare(b.card.name, "ru"));
  }

  return { describe, search, alternatives, muscles, equipment, difficulties };
})();
