(function () {
  "use strict";

  const globalReferences = window.G25_REFERENCES || [];
  const turkishReferences = window.G25_TURKISH_REFERENCES || [];
  const illustrativeReferences = window.G25_ILLUSTRATIVE_REFERENCES || [];
  const illustrativeNativeReferences = window.G25_ILLUSTRATIVE_NATIVE_REFERENCES || [];
  const modernPcas = window.G25_TURKISH_MODERN_PCAS || [];
  const globalModernPcas = window.G25_MODERN_PCAS || [];
  const turkishMixedPca = window.G25_TURKISH_MODERN_MIXED_PCA || null;
  const globalMixedPca = window.G25_MODERN_MIXED_PCA || null;
  const medievalReferences = window.G25_TURKISH_MEDIEVAL_REFERENCES || { early: [], late: [] };
  let references = globalReferences;
  const core = window.G25Core;
  function toneG25Distance(element, value) {
    const label = element.textContent || "";
    const color = core.g25DistanceColor(value);
    const number = Number.isFinite(value) ? value.toFixed(3) : "";
    const position = number ? label.lastIndexOf(number) : -1;
    element.style.color = "";
    if (!color || position < 0) {
      element.replaceChildren(document.createTextNode(label));
      return;
    }
    const highlighted = document.createElement("span");
    highlighted.className = "g25-distance-number";
    highlighted.textContent = number;
    highlighted.style.color = color;
    element.replaceChildren(document.createTextNode(label.slice(0, position)), highlighted,
      document.createTextNode(label.slice(position + number.length)));
  }
  const names = {
    2: ["Mother", "Father"],
    4: ["Maternal grandparent 1", "Maternal grandparent 2", "Paternal grandparent 1", "Paternal grandparent 2"],
    8: [
      "Maternal grandparent 1 · parent 1", "Maternal grandparent 1 · parent 2",
      "Maternal grandparent 2 · parent 1", "Maternal grandparent 2 · parent 2",
      "Paternal grandparent 1 · parent 1", "Paternal grandparent 1 · parent 2",
      "Paternal grandparent 2 · parent 1", "Paternal grandparent 2 · parent 2",
    ],
  };
  const generation = { 2: "PARENTS", 4: "GRANDPARENTS", 8: "GREAT-GRANDPARENTS" };
  const singular = { 2: "parent", 4: "grandparent", 8: "great_grandparent" };
  const state = {
    mode: 11,
    familyMode: 2,
    turkish: false,
    illustrative: false,
    illustrativeSpace: "g25",
    minimumFitWeight: 0,
    analysisView: "modern",
    medievalGroupLimit: 5,
    modernGroupLimit: "auto",
    modernPcaId: "auto",
    deepAnalysis: false,
    deepPcaId: "auto",
    visualiseCategory: "modern",
    visualiseLimit: null,
    visualiseNeighborCount: 10,
    visualiseNeighborScope: "hide",
    visualiseNearestCount: 1,
    visualiseNeighborRankCount: 10,
    visualiseClustersEnabled: true,
    visualiseClusterK: null,
    visualisePcView: false,
    visualisePcX: 1,
    visualisePcY: 2,
    visualisePcCount: 5,
    single: null,
    compare: [null, null],
    offspring: null,
    slots: { 2: Array(2).fill(null), 4: Array(4).fill(null), 8: Array(8).fill(null) },
    selectedIndexByMode: { 2: null, 4: null, 8: null },
    pickerTarget: null,
    output: "",
    metricLimit: 10,
    closestCount: 10,
    relaxedCount: 10,
    strictParentCount: 10,
    strictGrandparentCount: 10,
    male: false,
  };

  const $ = (selector) => document.querySelector(selector);
  const picker = $("#picker");
  let preparedMatches = null;
  let preparedContext = null;
  let mixtureWorker = null;
  let mixtureWorkerUrl = null;
  let mixtureRequest = 0;
  let medievalWorker = null;
  let medievalWorkerUrl = null;
  let medievalRequest = 0;
  let pcaTooltip = null;
  const pcaInputLabelOffsets = new Map();
  let modernMixedPca = null;
  let modernMixedDirty = true;
  const modernPcaFitDistances = new Map();
  let modernMainFit = null;
  const visualiseLocks = new Set();
  let visualisePcaContext = null;
  let visualiseOnlyUseContext = null;
  let visualiseClusterContext = null;
  let visualiseNeighborRankContext = null;
  let clusterWorker = null;
  let clusterWorkerUrl = null;
  let clusterRequest = 0;
  let admixedOutput = "";
  let relaxedFits = { modern: [], ancient: [] };
  let relaxedReady = { modern: false, ancient: false };
  let strictFits = { parents: [], grandparents: [] };
  let strictReady = { parents: false, grandparents: false };
  let suggestionTarget = null;

  const blacklistStorageKey = "g25-temporary-blacklist";
  const blacklist = new Map();
  let excludedGroupKeys = new Set();
  let excludedGroupCoordinates = new Set();
  const whitelist = new Map();
  const whitelistStorageKey = "g25-temporary-whitelist";
  const customStorageKey = "g25-temporary-custom-references";
  const customNativeStorageKey = "g25-temporary-custom-illustrative-values";
  const customToggleStorageKey = "g25-custom-references-enabled";
  const customReferences = new Map();
  const customNativeValues = new Map();
  const illustrativeReferenceKeys = new Set(illustrativeReferences.map(populationKey));
  let customEnabled = true;
  let populationListMode = "exclude";
  try {
    const saved = JSON.parse(sessionStorage.getItem(blacklistStorageKey) || "[]");
    if (Array.isArray(saved)) saved.forEach((item) => {
      if (item && typeof item.category === "string" && typeof item.label === "string") {
        blacklist.set(populationKey(item), item);
      }
    });
  } catch (_) { /* Session storage may be unavailable for local files. */ }

  try {
    const saved = JSON.parse(sessionStorage.getItem(whitelistStorageKey) || "[]");
    if (Array.isArray(saved)) saved.forEach((item) => {
      if (item && typeof item.category === "string" && typeof item.label === "string") {
        whitelist.set(populationKey(item), item);
      }
    });
  } catch (_) {}

  try {
    customEnabled = sessionStorage.getItem(customToggleStorageKey) !== "false";
    const saved = JSON.parse(sessionStorage.getItem(customStorageKey) || "[]");
    if (Array.isArray(saved)) for (const row of saved) {
      if (Array.isArray(row) && ["modern", "ancient"].includes(row[0]) &&
          typeof row[1] === "string" && row[1].trim() && row.length === 27 &&
          row.slice(2).every((value) => Number.isFinite(value))) {
        customReferences.set(populationKey(row), row);
      }
    }
    const nativeSaved = JSON.parse(sessionStorage.getItem(customNativeStorageKey) || "[]");
    if (Array.isArray(nativeSaved)) for (const entry of nativeSaved) {
      if (Array.isArray(entry) && entry.length === 2 && customReferences.has(entry[0]) &&
          Array.isArray(entry[1]) && entry[1].length === 25 &&
          entry[1].every(Number.isFinite)) customNativeValues.set(entry[0], entry[1]);
    }
  } catch (_) {}

  function usesIllustrativeReferences() {
    return state.illustrative && state.mode !== 10;
  }

  function usesIllustrativeSpace() {
    return state.illustrativeSpace === "illustrative";
  }

  function coordinatePrecision() {
    return usesIllustrativeSpace() ? 8 : 6;
  }

  const convertedRowCache = new WeakMap();
  const convertedPcaCache = new WeakMap();

  function convertedG25Row(row) {
    if (!usesIllustrativeSpace()) return row;
    if (!convertedRowCache.has(row)) convertedRowCache.set(row,
      [row[0], row[1], ...window.G25Illustrative.toIllustrative(row.slice(2))]);
    return convertedRowCache.get(row);
  }

  function convertedG25Rows(rows) {
    return usesIllustrativeSpace() ? rows.map(convertedG25Row) : rows;
  }

  function convertedG25Pca(pca) {
    if (!pca || !usesIllustrativeSpace()) return pca;
    if (!convertedPcaCache.has(pca)) convertedPcaCache.set(pca, { ...pca,
      references: convertedG25Rows(pca.references || []),
      deepReferences: convertedG25Rows(pca.deepReferences || []),
      deepMixedReferences: convertedG25Rows(pca.deepMixedReferences || []),
    });
    return convertedPcaCache.get(pca);
  }

  function activeMedievalReferences(period) {
    return convertedG25Rows(medievalReferences[period] || []);
  }

  let currentCoordinateSpace = "g25";
  let conversionCheckpoint = null;

  function syncCoordinateSpace(forceCurrentValues = false) {
    const nextSpace = usesIllustrativeSpace() ? "illustrative" : "g25";
    if (nextSpace === currentCoordinateSpace) return;
    if (!forceCurrentValues) conversionCheckpoint = null;
    const convert = nextSpace === "illustrative"
      ? window.G25Illustrative.toIllustrative : window.G25Illustrative.convert;
    const nextReferences = forceCurrentValues ? null : new Map(activeReferenceRows().map((row) =>
      [populationKey(row), row]));
    const change = (item) => {
      if (!item) return item;
      if (forceCurrentValues) {
        const values = convert(item.values);
        return { ...item, values, spaces: { [nextSpace]: values },
          source: item.source === "reference" ? "converted" : item.source };
      }
      if (item.source === "reference") {
        const row = nextReferences.get(populationKey(item));
        if (row) return { ...item, values: row.slice(2) };
      }
      const spaces = item.spaces || { [currentCoordinateSpace]: item.values };
      if (!spaces[nextSpace]) spaces[nextSpace] = convert(spaces[currentCoordinateSpace]);
      return { ...item, values: spaces[nextSpace], spaces,
        source: item.source === "reference" ? "converted" : item.source };
    };
    state.single = change(state.single);
    state.compare = state.compare.map(change);
    state.offspring = change(state.offspring);
    for (const mode of [2, 4, 8]) state.slots[mode] = state.slots[mode].map(change);
    currentCoordinateSpace = nextSpace;
  }

  function cloneConversionItem(item) {
    if (!item) return item;
    const spaces = item.spaces && Object.fromEntries(Object.entries(item.spaces)
      .map(([space, values]) => [space, values.slice()]));
    return { ...item, values: item.values.slice(), ...(spaces ? { spaces } : {}) };
  }

  function conversionInputs() {
    return { single: cloneConversionItem(state.single),
      compare: state.compare.map(cloneConversionItem),
      offspring: cloneConversionItem(state.offspring),
      slots: Object.fromEntries([2, 4, 8].map((mode) =>
        [mode, state.slots[mode].map(cloneConversionItem)])) };
  }

  function restoreConversionInputs(snapshot) {
    state.single = snapshot.single;
    state.compare = snapshot.compare;
    state.offspring = snapshot.offspring;
    for (const mode of [2, 4, 8]) state.slots[mode] = snapshot.slots[mode];
  }

  function conversionItem(snapshot, target) {
    if (target.type === "single") return snapshot.single;
    if (target.type === "compare") return snapshot.compare[target.index];
    if (target.type === "offspring") return snapshot.offspring;
    return snapshot.slots[state.mode][target.index];
  }

  function conversionFingerprint() {
    const identity = (item) => item && [item.label, item.category, item.source, item.values];
    return JSON.stringify([identity(state.single), state.compare.map(identity),
      identity(state.offspring), ...[2, 4, 8].map((mode) => state.slots[mode].map(identity))]);
  }

  function nearestConversionDistance(item, rows) {
    return rows.length ? core.nearestMatches(item, rows, 1)[0].distance : Infinity;
  }

  function convertInput(target, item) {
    const destination = usesIllustrativeSpace() ? "g25" : "illustrative";
    const targetKey = `${state.mode}:${target.type}:${target.index ?? ""}`;
    const pending = conversionCheckpoint?.targetKey === targetKey &&
      conversionCheckpoint.fingerprint === conversionFingerprint() &&
      destination === conversionCheckpoint.space;
    if (pending) {
      const previousSpace = state.illustrativeSpace;
      state.illustrativeSpace = destination;
      const rows = allowedReferences(activeReferenceRows());
      state.illustrativeSpace = previousSpace;
      const original = conversionItem(conversionCheckpoint.inputs, target);
      const convert = destination === "g25"
        ? window.G25Illustrative.convert : window.G25Illustrative.toIllustrative;
      const candidate = { ...item, values: convert(item.values) };
      const candidates = core.excludeTargetReferences(rows, [original, candidate]);
      const originalDistance = nearestConversionDistance(original, candidates);
      const candidateDistance = nearestConversionDistance(candidate, candidates);
      if (candidateDistance > originalDistance + 1e-9) {
        restoreConversionInputs(conversionCheckpoint.inputs);
        state.illustrativeSpace = destination;
        currentCoordinateSpace = destination;
        conversionCheckpoint = null;
        render();
        return;
      }
      conversionCheckpoint = null;
    } else {
      conversionCheckpoint = { targetKey, space: currentCoordinateSpace,
        inputs: conversionInputs(), fingerprint: null };
    }
    state.illustrativeSpace = destination;
    syncCoordinateSpace(true);
    if (conversionCheckpoint) conversionCheckpoint.fingerprint = conversionFingerprint();
    render();
  }

  function convergeInput(target, item) {
    if (usesIllustrativeSpace() || item.convergenceApplied) return;
    const maxCycles = 4096;
    const candidates = core.excludeTargetReferences(allowedReferences(activeReferenceRows()), [item]);
    if (!candidates.length) return;
    const vectors = candidates.map((row) => row.slice(2));
    const nearestDistance = (values) => {
      let best = Infinity;
      for (const reference of vectors) {
        let squared = 0;
        for (let index = 0; index < 25; index += 1) {
          const difference = values[index] - reference[index];
          squared += difference * difference;
          if (squared >= best) break;
        }
        if (squared < best) best = squared;
      }
      return Math.sqrt(best) * 100;
    };
    const roundTrip = (values) => window.G25Illustrative.convert(
      window.G25Illustrative.toIllustrative(values));
    let values = item.values;
    let distance = nearestDistance(values);
    let bestValues = values;
    let bestChange = Infinity;
    let bestRound = 0;
    for (let cycle = 0; cycle <= maxCycles; cycle += 1) {
      const candidate = roundTrip(values);
      const change = Math.max(...candidate.map((value, index) => Math.abs(value - values[index])));
      if (change >= bestChange - 1e-12) break;
      bestValues = values;
      bestChange = change;
      bestRound = cycle;
      if (change <= 1e-8 || cycle === maxCycles) break;
      const nextDistance = nearestDistance(candidate);
      if (nextDistance > distance + 1e-9) break;
      values = candidate;
      distance = nextDistance;
    }
    const converged = { ...item, values: bestValues, spaces: { [currentCoordinateSpace]: bestValues },
      source: item.source === "reference" && bestRound ? "converted" : item.source,
      convergenceApplied: true };
    if (target.type === "single") state.single = converged;
    else if (target.type === "compare") state.compare[target.index] = converged;
    else if (target.type === "offspring") state.offspring = converged;
    else state.slots[state.mode][target.index] = converged;
    conversionCheckpoint = null;
    render();
  }

  function baseReferenceRows() {
    return usesIllustrativeReferences() && usesIllustrativeSpace() ? illustrativeNativeReferences
      : usesIllustrativeReferences() ? illustrativeReferences
      : convertedG25Rows(state.turkish ? turkishReferences : globalReferences);
  }

  function breakdownReferenceRows() {
    return convertedG25Rows(state.turkish ? turkishReferences : globalReferences);
  }

  function activeReferenceLabel() {
    const name = usesIllustrativeReferences() ? "Illustrative references"
      : state.turkish ? "Turkish references" : "Global references";
    return usesIllustrativeSpace() ? `${name} · Illustrative space` : name;
  }

  function activeReferenceRows() {
    const base = baseReferenceRows();
    if (!customEnabled) return base;
    const custom = [...customReferences.values()].map((row) => {
        if (!usesIllustrativeSpace()) return row;
        const key = populationKey(row);
        return [row[0], row[1], ...(customNativeValues.get(key) ||
          window.G25Illustrative.toIllustrative(row.slice(2)))];
      });
    const customKeys = new Set(custom.map(populationKey));
    return [...base.filter((row) => !customKeys.has(populationKey(row))), ...custom];
  }

  function activeModernPcas() {
    const pcas = state.turkish ? modernPcas : globalModernPcas;
    return usesIllustrativeSpace() ? pcas.map(convertedG25Pca) : pcas;
  }

  function activeMixedPca() {
    return convertedG25Pca(state.turkish ? turkishMixedPca : globalMixedPca);
  }

  function onlyUseReferenceRows() {
    if (!whitelist.size) return [];
    const pool = [...activeReferenceRows(),
      ...(!usesIllustrativeReferences() ? activeModernPcas().flatMap((pca) => pca.references) : []),
      ...(!usesIllustrativeReferences() ? activeMixedPca()?.references || [] : []),
      ...(!usesIllustrativeReferences() ? [...activeMedievalReferences("early"),
        ...activeMedievalReferences("late")] : [])];
    const seenLabels = new Set();
    const seenCoordinates = new Set();
    return allowedReferences(pool).filter((row) => {
      const key = populationKey(row);
      const coordinates = JSON.stringify(row.slice(2));
      if (seenLabels.has(key) || seenCoordinates.has(coordinates)) return false;
      seenLabels.add(key);
      seenCoordinates.add(coordinates);
      return true;
    });
  }

  function persistCustomReferences() {
    try {
      sessionStorage.setItem(customStorageKey, JSON.stringify([...customReferences.values()]));
      sessionStorage.setItem(customNativeStorageKey, JSON.stringify([...customNativeValues]));
      sessionStorage.setItem(customToggleStorageKey, String(customEnabled));
    } catch (_) { /* The current page can still use the references. */ }
  }

  function populationKey(row) {
    if (!Array.isArray(row) && row.group) return JSON.stringify([row.category, row.label, "group"]);
    return JSON.stringify(Array.isArray(row) ? [row[0], row[1]] : [row.category, row.label]);
  }

  function ancestryGroupKey(row) {
    const colon = row[1].indexOf(":");
    const label = colon >= 0 ? row[1].slice(0, colon)
      : row[0] === "modern" ? row[1].split("_", 1)[0] : row[1];
    return populationKey({ category: row[0], label, group: true });
  }

  function groupCoordinateKey(row) {
    return JSON.stringify([row[0], row.slice(2)]);
  }

  function rebuildGroupExclusions() {
    excludedGroupKeys = new Set([...blacklist.values()].filter((item) => item.group).map(populationKey));
    excludedGroupCoordinates = new Set();
    if (!excludedGroupKeys.size) return;
    const rows = [...globalReferences, ...turkishReferences, ...illustrativeReferences,
      ...illustrativeNativeReferences, ...customReferences.values(), ...activeReferenceRows(),
      ...modernPcas.flatMap((pca) => pca.references),
      ...globalModernPcas.flatMap((pca) => pca.references),
      ...activeModernPcas().flatMap((pca) => pca.references),
      ...(turkishMixedPca?.references || []),
      ...(globalMixedPca?.references || []),
      ...(activeMixedPca()?.references || []),
      ...(medievalReferences.early || []), ...(medievalReferences.late || []),
      ...activeMedievalReferences("early"), ...activeMedievalReferences("late")];
    for (const row of rows) {
      if (excludedGroupKeys.has(ancestryGroupKey(row))) excludedGroupCoordinates.add(groupCoordinateKey(row));
    }
  }

  function isGroupExcluded(row) {
    return excludedGroupKeys.size > 0 && (excludedGroupKeys.has(ancestryGroupKey(row)) ||
      excludedGroupCoordinates.has(groupCoordinateKey(row)));
  }

  function allowedReferences(rows) {
    const useWhitelist = whitelist.size > 0 && (!usesIllustrativeReferences() ||
      [...whitelist.keys()].some(isIllustrativeScopeKey));
    return rows.filter((row) => !blacklist.has(populationKey(row)) && !isGroupExcluded(row) &&
      (!useWhitelist || whitelist.has(populationKey(row))));
  }

  function isIllustrativeScopeKey(key) {
    return illustrativeReferenceKeys.has(key) || (customEnabled && customReferences.has(key));
  }

  function allowedPcaReferences(pca) {
    return pca.references.filter((row, index) => {
      if (pca.id === "mixed" && excludedGroupKeys.has(populationKey({
        category: row[0], label: row[1].slice(row[1].indexOf(":") + 1).trim(), group: true,
      }))) return false;
      const keys = [populationKey(row)];
      if (pca.referenceAnchors?.[index]) {
        keys.push(populationKey({ category: "modern", label: pca.referenceAnchors[index] }));
      }
      return !isGroupExcluded(row) && !keys.some((key) => blacklist.has(key)) &&
        (!whitelist.size || keys.some((key) => whitelist.has(key)));
    });
  }

  function allowedDeepPcaReferences(pca) {
    return allowedPcaReferences({ references: pca.deepReferences || [],
      referenceAnchors: pca.deepReferenceAnchors || [] });
  }

  function allowedDeepMixedPcaReferences(pca) {
    return allowedPcaReferences({ references: pca.deepMixedReferences || [],
      referenceAnchors: pca.deepMixedReferenceAnchors || [] });
  }

  function regularPcaReferences(pca) {
    return allowedPcaReferences(pca).filter((row) =>
      !window.G25ModernPca.isIstanbulReference(row));
  }

  function pcaFitReferences(pca) {
    const rows = pca.id === "mixed" ? pca.references : regularPcaReferences(pca);
    return state.turkish ? rows
      : window.G25ModernPca.selectFitReferences(state.single, rows, core.nearestMatches);
  }

  function changeBlacklist(item, excluded) {
    if (excluded) {
      whitelist.delete(populationKey(item));
      blacklist.set(populationKey(item), { category: item.category, label: item.label,
        ...(item.group ? { group: true } : {}) });
    }
    else blacklist.delete(populationKey(item));
    refreshBlacklist();
  }

  function changeWhitelist(item, included) {
    if (included) {
      blacklist.delete(populationKey(item));
      whitelist.set(populationKey(item), { category: item.category, label: item.label });
    } else whitelist.delete(populationKey(item));
    refreshBlacklist();
  }

  function refreshBlacklist() {
    rebuildGroupExclusions();
    const keepDeepFit = state.mode === 10 && state.analysisView === "modern" &&
      state.deepAnalysis && modernMainFit?.ready;
    modernMixedPca = null;
    modernMixedDirty = true;
    if (!keepDeepFit) {
      modernPcaFitDistances.clear();
      modernMainFit = null;
      state.deepAnalysis = false;
    }
    try { sessionStorage.setItem(blacklistStorageKey, JSON.stringify([...blacklist.values()])); } catch (_) {}
    try { sessionStorage.setItem(whitelistStorageKey, JSON.stringify([...whitelist.values()])); } catch (_) {}
    familyMessage = "";
    render();
  }

  function excludeButton(item) {
    const excluded = blacklist.has(populationKey(item));
    const button = makeButton("−", () => changeBlacklist(item, !excluded));
    button.className = "exclude-population";
    button.setAttribute("aria-label", `${excluded ? "Restore" : "Blacklist"} ${item.label}`);
    return button;
  }

  function excludeGroupButton(label, category) {
    const button = makeButton("−", (event) => {
      event.preventDefault();
      event.stopPropagation();
      changeBlacklist({ label, category, group: true }, true);
    });
    button.className = "exclude-population exclude-group";
    button.setAttribute("aria-label", `Blacklist entire ${label.replaceAll("_", " ")} group`);
    button.title = "Blacklist every sample in this group";
    return button;
  }

  function renderBlacklist() {
    $("#blacklist-count").textContent = String(blacklist.size);
    $("#whitelist-count").textContent = String(whitelist.size);
    $("#custom-count").textContent = String(customReferences.size);
    $("#custom-toggle").checked = customEnabled;
    $("#custom-toggle").disabled = false;
    const total = blacklist.size + whitelist.size;
    $("#blacklist-clear").disabled = !blacklist.size;
    $("#whitelist-clear").disabled = !whitelist.size;
    $("#custom-clear").disabled = !customReferences.size;
    $("#custom-blacklist-all").disabled = !customReferences.size ||
      [...customReferences.keys()].every((key) => blacklist.has(key));
    $("#custom-only-all").disabled = !customReferences.size ||
      [...customReferences.keys()].every((key) => whitelist.has(key));
    $("#population-rule-count").textContent = String(total + customReferences.size);
    $("#population-rule-count").hidden = !total && !customReferences.size;
    $("#population-mode-exclude").setAttribute("aria-pressed", String(populationListMode === "exclude"));
    $("#population-mode-only").setAttribute("aria-pressed", String(populationListMode === "only"));
    $("#population-mode-custom").setAttribute("aria-pressed", String(populationListMode === "custom"));
    $("#population-rules-panel").hidden = populationListMode === "custom";
    $("#population-custom-panel").hidden = populationListMode !== "custom";
    $("#blacklist-search").placeholder = populationListMode === "only"
      ? "Search populations to use exclusively…" : "Search populations to exclude…";
    const activeWhitelistCount = usesIllustrativeReferences()
      ? [...whitelist.keys()].filter(isIllustrativeScopeKey).length
      : whitelist.size;
    $("#population-filter-status").textContent = activeWhitelistCount
      ? `Only use active · ${activeWhitelistCount} selected · ${blacklist.size} excluded`
      : blacklist.size ? `All populations except ${blacklist.size} excluded` : "All populations available";
    const list = $("#blacklist-list");
    list.replaceChildren();
    const entries = [...blacklist.values(), ...whitelist.values()].sort((a, b) =>
      Number(b.category === "modern") - Number(a.category === "modern") ||
      a.category.localeCompare(b.category) ||
      a.label.localeCompare(b.label, undefined, { sensitivity: "base", numeric: true }));
    for (const item of entries) {
      const only = whitelist.has(populationKey(item)) && !blacklist.has(populationKey(item));
      const entry = document.createElement("li");
      const name = document.createElement("span");
      name.className = "population-entry-name";
      const label = document.createElement("span");
      label.textContent = item.label;
      const category = document.createElement("small");
      category.textContent = `${item.category}${item.group ? " · entire group" : ""}`;
      name.append(label, category);
      const badge = document.createElement("span");
      badge.className = `population-rule-badge ${only ? "only" : "excluded"}`;
      badge.textContent = only ? "Only use" : "Excluded";
      const restore = makeButton("−", () => only ? changeWhitelist(item, false) : changeBlacklist(item, false));
      restore.className = "exclude-population restore-population";
      restore.setAttribute("aria-label", `Remove ${item.label} from ${only ? "only-use list" : "blacklist"}`);
      entry.append(name, badge, restore);
      list.append(entry);
    }
    $("#blacklist-empty").hidden = total > 0;
    renderBlacklistSearch();
    renderCustomReferences();
  }

  function renderCustomReferences() {
    const list = $("#custom-list");
    list.replaceChildren();
    for (const row of customReferences.values()) {
      const item = document.createElement("li");
      const name = document.createElement("span");
      name.className = "population-entry-name";
      const label = document.createElement("span");
      label.textContent = row[1];
      const category = document.createElement("small");
      category.textContent = row[0];
      name.append(label, category);
      const remove = makeButton("−", () => {
        const key = populationKey(row);
        customReferences.delete(key);
        customNativeValues.delete(key);
        blacklist.delete(key);
        whitelist.delete(key);
        persistCustomReferences();
        updateSelectedReferences(activeReferenceRows());
        refreshBlacklist();
      });
      remove.className = "exclude-population restore-population";
      remove.setAttribute("aria-label", `Remove custom reference ${row[1]}`);
      item.append(name, remove);
      list.append(item);
    }
  }

  function addCustomReferences() {
    const category = $("#custom-category").value;
    const lines = $("#custom-paste").value.split(/\r?\n/).filter((line) => line.trim());
    const status = $("#custom-status");
    if (!lines.length) {
      status.textContent = `Paste at least one named ${usesIllustrativeSpace() ? "Illustrative" : "G25"} row.`;
      return;
    }
    const existing = new Set([...globalReferences, ...turkishReferences, ...illustrativeReferences,
      ...customReferences.values()].map(populationKey));
    const added = [];
    const nativeValues = [];
    try {
      for (const line of lines) {
        const parsed = core.parseLine(line);
        if (parsed.label === "Pasted_sample") throw new Error("Give every custom reference a name.");
        const native = usesIllustrativeSpace();
        const row = [category, parsed.label, ...(native
          ? window.G25Illustrative.convert(parsed.values) : parsed.values)];
        const key = populationKey(row);
        if (existing.has(key)) throw new Error(`${parsed.label} already exists in ${category}.`);
        existing.add(key);
        added.push(row);
        if (native) nativeValues.push([key, parsed.values]);
      }
    } catch (error) {
      status.textContent = `No references added: ${error.message}`;
      return;
    }
    for (const [key, values] of nativeValues) customNativeValues.set(key, values);
    for (const row of added) customReferences.set(populationKey(row), row);
    persistCustomReferences();
    $("#custom-paste").value = "";
    $("#custom-convert").disabled = false;
    status.textContent = `Added ${added.length} custom ${added.length === 1 ? "reference" : "references"}.`;
    refreshBlacklist();
  }

  function inputCustomCategory(item) {
    return item.category === "ancient" || item.category === "medieval" ? "ancient" : "modern";
  }

  function saveInputToCustom(item) {
    const category = inputCustomCategory(item);
    const name = item.label.trim().toLowerCase();
    const matches = (row) => row[0] === category && row[1].trim().toLowerCase() === name;
    const existingG25 = [...customReferences.values(), ...globalReferences,
      ...turkishReferences].find(matches);
    const nativeRow = illustrativeNativeReferences.find(matches);
    const existingNative = existingG25 && customNativeValues.get(populationKey(existingG25)) || nativeRow?.slice(2);
    if (existingG25 && existingNative) {
      $("#custom-status").textContent = `${item.label} already exists in both coordinate spaces.`;
      return;
    }
    const illustrative = usesIllustrativeSpace();
    const g25Values = existingG25?.slice(2) || (illustrative
      ? window.G25Illustrative.convert(item.values) : item.values.slice());
    const nativeValues = existingNative || (illustrative
      ? item.values.slice() : window.G25Illustrative.toIllustrative(item.values));
    const row = [category, existingG25?.[1] || nativeRow?.[1] || item.label, ...g25Values];
    const key = populationKey(row);
    customReferences.set(key, row);
    customNativeValues.set(key, nativeValues);
    customEnabled = true;
    persistCustomReferences();
    const addedSpaces = !existingG25 && !existingNative ? "G25 and Illustrative space"
      : !existingG25 ? "G25 space" : "Illustrative space";
    $("#custom-status").textContent = `${row[1]} added to ${addedSpaces}.`;
    render();
  }

  function convertCustomReferences() {
    const field = $("#custom-paste");
    const status = $("#custom-status");
    try {
      const native = usesIllustrativeSpace();
      const converted = native
        ? window.G25Illustrative.convertRowsToIllustrative(field.value)
        : window.G25Illustrative.convertRows(field.value);
      field.value = converted;
      $("#custom-convert").disabled = true;
      const count = converted.split("\n").length;
      status.textContent = `Converted ${count} ${count === 1 ? "row" : "rows"} to ${native ? "Illustrative" : "G25"}. Review, then add references.`;
    } catch (error) {
      status.textContent = `No rows converted: ${error.message}`;
    }
  }

  function setAllCustomReferences(only) {
    if (!customReferences.size) return;
    for (const row of customReferences.values()) {
      const item = { category: row[0], label: row[1] };
      const key = populationKey(item);
      if (only) {
        blacklist.delete(key);
        whitelist.set(key, item);
      } else {
        whitelist.delete(key);
        blacklist.set(key, item);
      }
    }
    $("#custom-status").textContent = `${customReferences.size} custom ${customReferences.size === 1 ? "reference" : "references"} ${only ? "added to Only use" : "blacklisted"}.`;
    refreshBlacklist();
  }

  function matchingPopulationRows() {
    const query = normalizeSearch($("#blacklist-search").value, true);
    if (!query) return [];
    const words = query.split(/\s+/);
    const pool = [...activeReferenceRows(),
      ...(!usesIllustrativeReferences() ? activeModernPcas().flatMap((pca) => pca.references) : []),
      ...(!usesIllustrativeReferences() ? activeMixedPca()?.references || [] : []),
      ...(!usesIllustrativeReferences() ? [...activeMedievalReferences("early"),
        ...activeMedievalReferences("late")] : [])];
    const seen = new Set();
    const matches = [];
    for (const row of pool) {
      const key = populationKey(row);
      if (seen.has(key) || isGroupExcluded(row) || (populationListMode === "only" ? whitelist : blacklist).has(key) ||
          !words.every((word) => normalizeSearch(row[1], /[_-]/.test(word)).includes(word))) continue;
      seen.add(key);
      matches.push(row);
    }
    return matches;
  }

  function addMatchingPopulations(category = null) {
    const matches = matchingPopulationRows().filter((row) => !category || row[0] === category);
    if (!matches.length) return;
    for (const row of matches) {
      const item = { category: row[0], label: row[1] };
      const key = populationKey(item);
      if (populationListMode === "only") {
        blacklist.delete(key);
        whitelist.set(key, item);
      } else {
        whitelist.delete(key);
        blacklist.set(key, item);
      }
    }
    refreshBlacklist();
  }

  function renderBlacklistSearch() {
    const results = $("#blacklist-search-results");
    results.replaceChildren();
    const matches = matchingPopulationRows();
    const verb = populationListMode === "only" ? "Only use" : "Blacklist";
    for (const [selector, category] of [["#population-add-matches", null],
      ["#population-add-modern-matches", "modern"], ["#population-add-ancient-matches", "ancient"]]) {
      const action = $(selector);
      const count = category ? matches.filter((row) => row[0] === category).length : matches.length;
      action.hidden = !count;
      action.textContent = `${verb} all ${count} ${category ? `${category} ` : ""}${count === 1 ? "match" : "matches"}`;
    }
    if (!normalizeSearch($("#blacklist-search").value, true)) return;
    for (const row of matches.slice(0, 20)) {
      const entry = document.createElement("li");
      const name = makeButton(`${row[1]} · ${row[0]}`, () => {
        const item = { category: row[0], label: row[1] };
        if (populationListMode === "only") changeWhitelist(item, true);
        else changeBlacklist(item, true);
      });
      name.className = "blacklist-search-population";
      entry.append(name);
      results.append(entry);
    }
    if (!matches.length) {
      const empty = document.createElement("li");
      empty.textContent = "No available populations match this search.";
      results.append(empty);
    }
  }

  const familyLocks = { 2: Array(2).fill(false), 4: Array(4).fill(false), 8: Array(8).fill(false) };
  const familyReverts = { 2: null, 4: null, 8: null };
  let familyJob = null;
  let familyMessage = "";

  const comparisonAccordionOpen = { suggestions: true, closest: true, remaining: true, metrics: true };

  function renderComparisonAccordions() {
    const family = [2, 4, 8].includes(state.mode);
    const comparing = family || state.mode === 0;
    for (const [key, panel] of [["suggestions", "suggestions-panel"], ["closest", "matches-panel"],
      ["remaining", "remaining-admixture-panel"], ["metrics", "metrics-group"]]) {
      const enabled = key === "suggestions" ? family : comparing;
      const expanded = !enabled || comparisonAccordionOpen[key];
      $("#" + panel).classList.toggle("comparison-accordion", enabled);
      const button = $("#" + key + "-accordion-toggle");
      button.hidden = !enabled;
      button.setAttribute("aria-expanded", String(expanded));
      $("#" + key + "-accordion-body").hidden = !expanded;
    }
    $("#metrics-group").classList.toggle("panel", comparing);
    $("#metrics-group").classList.toggle("matches-panel", comparing);
  }

  function familyFingerprint(mode) {
    return JSON.stringify([state.offspring, state.slots[mode], familyLocks[mode],
      mode !== 8 && state.male, state.turkish, state.illustrative,
      customEnabled, [...customReferences.values()],
      [...blacklist.keys()].sort(), [...whitelist.keys()].sort()]);
  }

  function renderFamilyOptimise() {
    const mode = state.mode;
    if (familyJob && (mode !== familyJob.mode || familyFingerprint(mode) !== familyJob.fingerprint)) {
      familyJob.worker.terminate();
      URL.revokeObjectURL(familyJob.url);
      familyJob = null;
      familyMessage = "";
    }
    if (![2, 4, 8].includes(mode)) return;
    const snapshot = familyReverts[mode];
    if (snapshot && snapshot.fingerprint !== familyFingerprint(mode)) {
      familyReverts[mode] = null;
      familyMessage = "";
    }
    const ancestors = state.slots[mode];
    const hasChild = Boolean(state.offspring);
    const lockedCount = ancestors.filter((item, index) => item &&
      (item.source !== "reference" || familyLocks[mode][index])).length;
    const button = $("#family-optimise");
    button.textContent = familyJob ? "Optimising…" : familyReverts[mode] ? "Revert" : "Optimise";
    button.disabled = Boolean(familyJob) || !hasChild || lockedCount < ({ 2: 0, 4: 1, 8: 4 }[mode]);
    const status = $("#family-optimise-status");
    status.textContent = familyMessage || (!hasChild ? ""
      : lockedCount < ({ 2: 0, 4: 1, 8: 4 }[mode]) ? `Lock at least ${{ 2: 0, 4: 1, 8: 4 }[mode]} of ${mode} contributors to optimise.` : "");
    status.hidden = !status.textContent;
  }

  function optimiseFamily() {
    const mode = state.mode;
    if (familyReverts[mode]) {
      state.slots[mode] = familyReverts[mode].ancestors;
      familyReverts[mode] = null;
      familyMessage = "";
      render();
      return;
    }
    const ancestors = [...state.slots[mode]];
    const fingerprint = familyFingerprint(mode);
    let worker;
    let url;
    try {
      const source = `(${window.G25CoreModule.toString()})(self);\nself.onmessage = (event) => {
        const { offspring, ancestors, locks, references, male } = event.data;
        try {
          self.postMessage({ result: self.G25Core.optimiseFamily(offspring, ancestors, locks, references, male) });
        } catch (error) {
          self.postMessage({ error: error.message });
        }
      };`;
      url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
      worker = new Worker(url);
      familyJob = { worker, url, mode, fingerprint };
      familyMessage = "Searching modern populations…";
      renderFamilyOptimise();
      worker.onmessage = (event) => {
        if (!familyJob || familyJob.worker !== worker) return;
        worker.terminate();
        URL.revokeObjectURL(url);
        familyJob = null;
        if (state.mode !== mode || familyFingerprint(mode) !== fingerprint) return;
        if (event.data.error) familyMessage = event.data.error;
        else {
          state.slots[mode] = event.data.result.ancestors;
          familyReverts[mode] = { ancestors, fingerprint: familyFingerprint(mode) };
          familyMessage = "";
        }
        render();
      };
      worker.onerror = () => {
        if (!familyJob || familyJob.worker !== worker) return;
        worker.terminate();
        URL.revokeObjectURL(url);
        familyJob = null;
        familyMessage = "Optimisation failed. Please try again.";
        render();
      };
      worker.postMessage({ offspring: state.offspring, ancestors, locks: familyLocks[mode],
        references: references.filter((row) => row[0] === "modern"), male: mode !== 8 && state.male });
    } catch (error) {
      if (worker) worker.terminate();
      if (url) URL.revokeObjectURL(url);
      familyJob = null;
      familyMessage = `Optimisation could not start: ${error.message}`;
      render();
    }
  }

  function cancelMixtures() {
    mixtureRequest += 1;
    if (mixtureWorker) mixtureWorker.terminate();
    if (mixtureWorkerUrl) URL.revokeObjectURL(mixtureWorkerUrl);
    mixtureWorker = null;
    mixtureWorkerUrl = null;
  }

  function cancelMedieval() {
    admixedOutput = "";
    $("#copy-admixed").disabled = true;
    $("#copy-admixed").textContent = "Copy admixed coordinates";
    medievalRequest += 1;
    if (medievalWorker) medievalWorker.terminate();
    if (medievalWorkerUrl) URL.revokeObjectURL(medievalWorkerUrl);
    if (pcaTooltip) pcaTooltip.remove();
    medievalWorker = null;
    medievalWorkerUrl = null;
    pcaTooltip = null;
  }

  function medievalWorkerMain() {
    self.onmessage = ({ data }) => {
      const send = (kind, extras = {}) => self.postMessage({ requestId: data.requestId, kind, ...extras });
      try {
        const eligible = (fit) => !(data.minimumFitWeight > 0) || fit.components.every(
          (part) => part.weight + 1e-10 >= data.minimumFitWeight);
        const fitSeries = (references, style, onStart = () => {}, knownLimit = null,
          knownFit = null, target = data.target) => {
          const fits = [];
          for (let groupLimit = 1; groupLimit <= 5; groupLimit += 1) {
            if (groupLimit !== knownLimit) onStart(groupLimit);
            const fit = groupLimit === knownLimit ? knownFit
              : self.G25Medieval.fitAdmixture(target, references, groupLimit, style);
            if (!eligible(fit)) continue;
            fits.push({ groupLimit, fit });
            if (fit.distance < 1 ||
                self.G25ModernPca.defaultGroupFit(fits).groupLimit !== groupLimit) break;
          }
          return fits;
        };
        const sendSelection = (fit, pca) => {
          if (!eligible(fit)) throw new Error("No fit meets the selected minimum component percentage.");
          send("selected", { fit, pca });
          if (!data.deepAnalysis) return;
          try {
            const mixed = (pca?.id || data.displayedPcaId) === "mixed";
            const deep = mixed ? null : data.deepPcas?.find((entry) =>
              entry.id === (pca?.id || data.displayedPcaId));
            if (!mixed && !deep) return;
            const references = mixed
              ? self.G25ModernPca.selectMixedDeepReferences(fit, data.deepPcas || [])
              : self.G25ModernPca.selectDeepReferences(fit, deep.references);
            if (!references.length) throw new Error("No included deep references match the main PCA fit.");
            const deepFit = self.G25Medieval.fitDeepAdmixture(data.target, references);
            if (!eligible(deepFit)) throw new Error("No deep fit meets the selected minimum component percentage.");
            send("deep", { fit: deepFit, pcaId: mixed ? "mixed" : deep.id,
              referenceCount: references.length,
              groups: deepFit.groups.map((group) => group.ethnicity),
              mainFit: fit });
          } catch (error) {
            send("deep", { error: error.message });
          }
        };
        if (data.deepOnly) {
          if (!data.mainFit || !data.mainPcaId) throw new Error("Complete the main PCA fit before deep analysis.");
          sendSelection(data.mainFit, { id: data.mainPcaId, references: data.mainReferences });
          send("done");
          return;
        }
        if (data.modernPcas) {
          const selectedId = data.selectedPcaId === "auto"
            ? data.closestPcaId : data.selectedPcaId;
          const closestIds = data.selectedPcaId === "auto"
            ? (data.closestPcaIds?.length ? data.closestPcaIds : [data.closestPcaId])
            : [];
          const maps = data.modernPcas.filter((pca) => pca.references.length >= 3);
          const tiedIds = closestIds.filter((id) => maps.some((pca) => pca.id === id));
          maps.sort((first, second) => {
            const priority = (pca) => {
              if (data.selectedPcaId !== "auto") return pca.id === selectedId ? 0 : 1;
              const tiedIndex = tiedIds.indexOf(pca.id);
              return tiedIndex >= 0 ? tiedIndex : pca.id === "mixed" ? tiedIds.length : tiedIds.length + 1;
            };
            return priority(first) - priority(second);
          });
          let selectedSent = false;
          let best = null;
          const closestProfiles = [];
          let mixedProfile = null;
          const hasMixed = maps.some((pca) => pca.id === "mixed");
          const fitDrivenAuto = Number.isFinite(data.closestPopulationDistance) &&
            data.closestPopulationDistance > 2;
          const regularCount = maps.filter((pca) => pca.id !== "mixed").length;
          let regularScanned = 0;
          const sendAutoSelection = () => {
            if (selectedSent || !best || regularScanned < regularCount ||
                (!fitDrivenAuto && (!tiedIds.length || closestProfiles.length < tiedIds.length)) ||
                (hasMixed && !mixedProfile)) return;
            const closestProfile = fitDrivenAuto ? best : closestProfiles.reduce(
              (bestProfile, candidate) => candidate.chosen.fit.distance < bestProfile.chosen.fit.distance
                ? candidate : bestProfile);
            const regularProfile = fitDrivenAuto || self.G25ModernPca.shouldAutoSelectBestRegular(
              closestProfile.chosen.fit.distance, best.distance) ? best : closestProfile;
            const chosen = self.G25ModernPca.shouldAutoSelectMixed(
              data.closestPopulationDistance, best.distance, mixedProfile?.chosen.fit.distance)
              ? mixedProfile : regularProfile;
            const fit = data.groupLimit === "auto" ? chosen.chosen.fit
              : chosen.fits.find((entry) => entry.groupLimit === data.groupLimit)?.fit ||
                self.G25Medieval.fitAdmixture(data.target, chosen.pca.references,
                  data.groupLimit, chosen.pca.id === "mixed" ? "mixed" : "modern");
            sendSelection(fit, chosen.pca);
            selectedSent = true;
          };
          for (const pca of maps) {
            const style = pca.id === "mixed" ? "mixed" : "modern";
            const onStart = pca.id === selectedId ||
              (data.selectedPcaId === "auto" && tiedIds.includes(pca.id)) ||
              (data.selectedPcaId === "auto" && pca.id === "mixed")
              ? (groupLimit) => { if (!selectedSent) send("progress", { groupLimit }); }
              : () => {};
            let manualFit = null;
            if (data.selectedPcaId !== "auto" && pca.id === selectedId &&
                data.groupLimit !== "auto") {
              onStart(data.groupLimit);
              manualFit = self.G25Medieval.fitAdmixture(
                data.target, pca.references, data.groupLimit, style);
              sendSelection(manualFit, pca);
              selectedSent = true;
            }
            const fits = fitSeries(pca.references, style, onStart,
              manualFit ? data.groupLimit : null, manualFit);
            const chosen = self.G25ModernPca.defaultGroupFit(fits);
            if (!chosen) {
              if (pca.id !== "mixed") regularScanned += 1;
              continue;
            }
            send("profile", { id: pca.id, distance: chosen.fit.distance,
              groupLimit: chosen.groupLimit });
            if (pca.id !== "mixed") {
              regularScanned += 1;
              if (!best || chosen.fit.distance < best.distance) {
                best = { pca, chosen, distance: chosen.fit.distance, fits };
              }
            }
            if (data.selectedPcaId === "auto") {
              if (tiedIds.includes(pca.id)) closestProfiles.push({ pca, chosen, fits });
              if (pca.id === "mixed") mixedProfile = { pca, chosen, fits };
              sendAutoSelection();
            } else if (pca.id === selectedId && !selectedSent) {
              sendSelection(chosen.fit, pca);
              selectedSent = true;
            }
          }
          if (!selectedSent && best) {
            const fit = data.groupLimit === "auto"
              ? self.G25ModernPca.defaultGroupFit(best.fits).fit
              : best.fits.find((entry) => entry.groupLimit === data.groupLimit)?.fit ||
                self.G25Medieval.fitAdmixture(data.target, best.pca.references,
                  data.groupLimit, "modern");
            sendSelection(fit, best.pca);
          }
          if (!selectedSent && !best) throw new Error("No fit meets the selected minimum component percentage.");
          send("done");
          return;
        }
        let groupLimit = data.groupLimit;
        if (groupLimit === "auto") {
          if (Number.isInteger(data.defaultGroupLimit)) groupLimit = data.defaultGroupLimit;
          else {
            const selected = self.G25ModernPca.defaultGroupFit(
              fitSeries(data.references, data.groupStyle,
                (limit) => send("progress", { groupLimit: limit })));
            if (!selected) throw new Error("No fit meets the selected minimum component percentage.");
            send("profile", { id: data.selectedPcaId, distance: selected.fit.distance,
              groupLimit: selected.groupLimit });
            sendSelection(selected.fit, null);
            send("done");
            return;
          }
        }
        send("progress", { groupLimit });
        sendSelection(self.G25Medieval.fitAdmixture(
          data.target, data.references, groupLimit, data.groupStyle), null);
        send("done");
      } catch (error) {
        send("error", { error: error.message });
      }
    };
  }

  function mixtureWorkerMain() {
    self.onmessage = ({ data }) => {
      const { requestId, target, modernReferences, references: allReferences } = data;
      const send = (kind, extras = {}) => self.postMessage({ requestId, kind, ...extras });
      try {
        send("relaxedModern", { fits: self.G25Mixtures.estimateRelaxed(target, modernReferences, 100, data.minimumFitWeight) });
        const ancientReferences = allReferences.filter((row) => row[0] === "ancient");
        send("relaxedAncient", { fits: self.G25Mixtures.estimateRelaxed(target, ancientReferences, 100, data.minimumFitWeight) });
        let lastProgress = -1;
        const strict = self.G25Mixtures.estimateStrict(target, modernReferences,
          (fits) => send("strictParents", { fits }),
          (value) => {
            if (value !== lastProgress) {
              send("strictProgress", { value });
              lastProgress = value;
            }
          }, 100, (fits) => send("strictGrandparentsUpdate", { fits }));
        send("strictGrandparents", { fits: strict.grandparents });
      } catch (error) {
        send("error", { message: error.message });
      }
    };
  }

  function normalizeSearch(value, preserveSeparators = false) {
    const normalized = String(value).normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase();
    return (preserveSeparators ? normalized : normalized.replace(/[_-]+/g, " ")).trim();
  }

  function makeButton(label, handler) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", handler);
    return button;
  }

  function setTarget(item) {
    if (item && item.source !== "reference") {
      item = { ...item, spaces: { [currentCoordinateSpace]: item.values } };
    }
    if (state.pickerTarget.type === "single") {
      state.single = item;
      visualiseLocks.clear();
      state.modernPcaId = "auto";
      state.deepAnalysis = false;
      modernMainFit = null;
      modernMixedPca = null;
      modernMixedDirty = true;
      modernPcaFitDistances.clear();
    }
    else if (state.pickerTarget.type === "compare") state.compare[state.pickerTarget.index] = item;
    else if (state.pickerTarget.type === "offspring") state.offspring = item;
    else state.slots[state.mode][state.pickerTarget.index] = item;
    if (state.pickerTarget.type === "slot") familyReverts[state.mode] = null;
    familyMessage = "";
    picker.close();
    render();
  }

  function updateSelectedReferences(nextReferences, preserveMissing = false) {
    const byName = new Map(nextReferences.map((row) => [`${row[0]}\u0000${row[1]}`, row]));
    const update = (item) => {
      if (!item || item.source !== "reference") return item;
      const row = byName.get(`${item.category}\u0000${item.label}`);
      return row ? { category: row[0], label: row[1], values: row.slice(2), source: "reference" }
        : preserveMissing ? { ...item, source: "converted" } : null;
    };
    state.single = update(state.single);
    state.compare = state.compare.map(update);
    state.offspring = update(state.offspring);
    for (const mode of [2, 4, 8]) state.slots[mode] = state.slots[mode].map(update);
  }

  function openPicker(target, pasteFirst) {
    state.pickerTarget = target;
    $("#picker-title").textContent = target.type === "single" ? "Add sample coordinates"
      : target.type === "compare" ? `Add ${target.index === 0 ? "A" : "B"} coordinates`
      : target.type === "offspring" ? "Add child coordinates"
        : `Add ${names[state.mode][target.index].toLowerCase()}`;
    $("#reference-search").value = "";
    $("#reference-category").value = "all";
    $("#pasted-line").value = "";
    $("#paste-error").textContent = "";
    renderReferences();
    picker.showModal();
    (pasteFirst ? $("#pasted-line") : $("#reference-search")).focus();
  }

  function createRow(title, target, item, derived, { onCompare = null, selected = false } = {}) {
    const row = document.createElement("div");
    row.className = `person-row${derived && !item ? " derived" : ""}${onCompare ? " selectable" : ""}${selected ? " selected" : ""}`;
    if (onCompare) {
      row.addEventListener("click", (event) => {
        if (!event.target.closest("button")) onCompare();
      });
    }

    const name = document.createElement("div");
    name.className = "person-name";
    name.textContent = title;
    row.append(name);

    const value = document.createElement("div");
    value.className = `person-value${item || derived ? " filled" : ""}`;
    if (derived && !item) {
      const badge = document.createElement("span");
      badge.className = "badge derived-badge";
      badge.textContent = "Calculated";
      value.append(badge, document.createTextNode("G25 coordinates ready"));
    } else if (item) {
      if (item.category) {
        const badge = document.createElement("span");
        badge.className = "badge";
        badge.textContent = item.category;
        value.append(badge);
      }
      value.append(document.createTextNode(item.label));
      value.title = item.label;
    } else {
      value.textContent = "No coordinates selected";
    }
    row.append(value);

    const actions = document.createElement("div");
    actions.className = "row-actions";
    if (target.type === "slot" && item) {
      const pasted = item.source !== "reference";
      const locked = pasted || familyLocks[state.mode][target.index];
      const lockButton = makeButton(locked ? "Locked" : "Lock", () => {
        familyLocks[state.mode][target.index] = !familyLocks[state.mode][target.index];
        render();
      });
      lockButton.className = "contributor-lock";
      lockButton.setAttribute("aria-pressed", String(locked));
      lockButton.setAttribute("aria-label", `${locked ? "Unlock" : "Lock"} ${title}`);
      lockButton.disabled = pasted;
      lockButton.title = pasted ? "Pasted contributors are always locked" : "Keep this contributor during optimisation";
      actions.append(lockButton);
      if (item.source === "reference") actions.append(excludeButton(item));
    }
    if (onCompare) {
      const compareButton = makeButton("Compare", onCompare);
      compareButton.setAttribute("aria-pressed", String(selected));
      actions.append(compareButton);
    }
    actions.append(
      makeButton("Choose", () => openPicker(target, false)),
      makeButton("Paste", () => openPicker(target, true)),
    );
    if (item || derived) {
      actions.append(makeButton("Copy", (event) => {
        const record = item || derived;
        copyText(core.formatLine(record.label, record.values, coordinatePrecision()), event.currentTarget);
      }));
    }
    if (item) {
      actions.append(makeButton("Clear", () => {
        if (target.type === "single") {
          state.single = null;
          visualiseLocks.clear();
          state.modernPcaId = "auto";
          state.deepAnalysis = false;
          modernMainFit = null;
          modernMixedPca = null;
          modernMixedDirty = true;
          modernPcaFitDistances.clear();
        }
        else if (target.type === "compare") state.compare[target.index] = null;
        else if (target.type === "offspring") state.offspring = null;
        else state.slots[state.mode][target.index] = null;
        render();
      }));
    }
    row.append(actions);
    const entry = document.createElement("div");
    entry.className = "person-entry";
    entry.append(row);
    if (item) {
      const controls = document.createElement("div");
      controls.className = "row-conversion-actions";
      const destination = usesIllustrativeSpace() ? "g25" : "illustrative";
      const convert = makeButton("Convert", () => convertInput(target, item));
      convert.title = destination === "g25" ? "Illustrative → G25" : "G25 → Illustrative";
      convert.setAttribute("aria-label", `Convert ${title} to ${destination === "g25" ? "G25" : "Illustrative"}`);
      const converge = makeButton("Converge", () => convergeInput(target, item));
      converge.disabled = Boolean(usesIllustrativeSpace() || item.convergenceApplied || !references.length);
      converge.title = usesIllustrativeSpace() ? "Converge is available only in G25 space"
        : item.convergenceApplied ? "Convergence already applied"
        : !references.length ? "No reference populations available"
          : "Keep the best round-trip convergence while the closest fit does not worsen";
      const save = makeButton("Save", () => saveInputToCustom(item));
      save.disabled = false;
      save.title = "Save missing entries in G25 and Illustrative space; preserve existing entries";
      controls.append(convert, converge, save);
      entry.append(controls);
    }
    return entry;
  }

  function render() {
    const mode = state.mode;
    syncCoordinateSpace();
    const familyMode = [2, 4, 8].includes(mode);
    if (familyMode) state.familyMode = mode;
    if (mode !== 9) {
      cancelVisualiseClusters();
      visualiseOnlyUseContext = null;
      visualiseClusterContext = null;
    }
    renderFamilyOptimise();
    renderComparisonAccordions();
    if (mode !== 10) cancelMedieval();
    references = allowedReferences(activeReferenceRows());
    analysePdfUI?.update(mode === 1);
    renderBlacklist();
    $("#turkish-toggle").checked = state.turkish;
    $("#illustrative-toggle").checked = usesIllustrativeReferences();
    $("#illustrative-toggle").disabled = mode === 10;
    $("#illustrative-space").value = state.illustrativeSpace;
    $("#restrict-fitting").value = String(state.minimumFitWeight);
    $("#custom-convert").textContent = usesIllustrativeSpace()
      ? "Convert from G25" : "Convert from IllustrativeDNA";
    const hasCustomAncient = customEnabled && [...customReferences.values()]
      .some((row) => row[0] === "ancient");
    if (usesIllustrativeReferences() && !hasCustomAncient && state.visualiseCategory === "ancient") {
      state.visualiseCategory = "modern";
    }
    for (const selector of ["#visualise-category", "#reference-category", "#suggestion-category"]) {
      $(`${selector} option[value="ancient"]`).disabled = usesIllustrativeReferences() && !hasCustomAncient;
    }
    $("#period-tabs").hidden = mode !== 10;
    $("#early-medieval-tab").hidden = !state.turkish;
    $("#late-medieval-tab").hidden = !state.turkish;
    $("#medieval-breakdown-panel").hidden = true;
    $("#neolithic-panel").hidden = true;
    $("#visualise-neighbor-control").hidden = true;
    $("#visualise-neighbor-scope-control").hidden = true;
    $("#visualise-nearest-control").hidden = true;
    $("#visualise-neighbor-ranks").hidden = true;
    $("#visualise-cluster-toggle-control").hidden = true;
    $("#visualise-cluster-control").hidden = true;
    $("#visualise-pc-toggle-control").hidden = true;
    $("#visualise-pc-controls").hidden = true;
    $("#visualise-pc-extremes").hidden = true;
    $("#closest-count").value = String(state.closestCount);
    $("#closest-count-value").textContent = String(state.closestCount);
    $("#suggestion-count").value = String(state.closestCount);
    $("#suggestion-count-value").textContent = String(state.closestCount);
    document.querySelectorAll(".mode-button").forEach((button) => {
      const active = button.dataset.mode === "family"
        ? familyMode : Number(button.dataset.mode) === mode;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    $("#family-tabs").hidden = !familyMode;
    document.querySelectorAll(".family-tab").forEach((button) => {
      const active = Number(button.dataset.familyMode) === mode;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
      button.tabIndex = active ? 0 : -1;
      if (active) $("#family-inputs").setAttribute("aria-labelledby", button.id);
    });
    for (const [selector, view] of [["#neolithic-tab", "neolithic"],
      ["#early-medieval-tab", "early"], ["#late-medieval-tab", "late"],
      ["#modern-analysis-tab", "modern"]]) {
      const button = $(selector);
      const active = mode === 10 && state.analysisView === view;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
      button.tabIndex = active ? 0 : -1;
    }
    const singleMode = mode === 1 || mode === 9 || mode === 10;
    $("#single-input").hidden = !singleMode;
    const compareInputs = $("#compare-inputs");
    if (compareInputs) compareInputs.hidden = mode !== 0;
    $("#family-inputs").hidden = mode === 0 || singleMode;
    $("#result-panel").hidden = mode === 0 || singleMode;
    $("#raw-workspace").hidden = mode !== 11;
    $("#single-ancient-matches-group").hidden = true;
    $("#calculated-matches-group").hidden = mode === 1 || mode === 10;
    $("#match-filter").hidden = mode === 1 || mode === 10;
    $("#analyse-match-filter").hidden = mode !== 1;
    $("#inputs-title").textContent = mode === 9 ? "Visualise" : mode === 10 ? "Breakdown"
      : mode === 1 ? "Analyse" : mode === 0 ? "Compare" : "Family";
    for (const selector of ["#visualise-category-filter", "#visualise-limit-filter", "#visualise-lock-controls"]) {
      $(selector).hidden = mode !== 9;
    }
    $("#copy-admixed").hidden = mode !== 9 && !(isPeriodView() &&
      (state.turkish || state.analysisView === "modern"));
    $("#medieval-breakdown-list").classList.toggle("visualise-breakdown", mode === 9);
    if (mode === 11) {
      cancelMixtures();
      suggestionTarget = null;
      $("#inputs-title").textContent = "Raw Data";
      for (const selector of ["#family-inputs", "#result-panel", "#matches-panel", "#suggestions-panel",
        "#relaxed-estimates-panel", "#parent-estimates-panel", "#grandparent-estimates-panel", "#metrics-group", "#remaining-admixture-panel"]) {
        $(selector).hidden = true;
      }
      return;
    }
    if (mode === 9) {
      renderVisualise();
      return;
    }
    if (mode === 1 || mode === 10) {
      $("#suggestions-panel").hidden = true;
      suggestionTarget = null;
      renderSingle();
      return;
    }
    if (mode === 0) {
      renderCompare();
      return;
    }
    cancelMixtures();
    $("#relaxed-estimates-panel").hidden = true;
    $("#parent-estimates-panel").hidden = true;
    $("#grandparent-estimates-panel").hidden = true;
    const ancestors = state.slots[mode];
    const male = (mode === 2 || mode === 4) && state.male;
    const weights = core.ancestorWeights(mode, male);
    const result = core.calculate(state.offspring, ancestors, male);
    const complete = Boolean(state.offspring) && ancestors.every(Boolean);
    $("#family-child-distance").hidden = !complete;
    $("#family-child-distance").textContent = complete ? `Genetic distance: ${result.distance.toFixed(3)}` : "";
    toneG25Distance($("#family-child-distance"), complete ? result.distance : NaN);
    const selectedIndex = state.selectedIndexByMode[mode];
    const selectedName = selectedIndex === null ? "child" : names[mode][selectedIndex].toLowerCase();
    const targetComparison = complete
      ? core.calculateComparison(state.offspring, ancestors, selectedIndex, male) : null;
    const select = (index) => {
      state.selectedIndexByMode[mode] = index;
      render();
    };
    const offspringDerived = result.kind === "offspring"
      ? { label: core.resultLabel(state.offspring, ancestors, male), values: result.values } : null;

    $("#offspring-row").replaceChildren(
      createRow("Child", { type: "offspring" }, state.offspring, offspringDerived,
        { onCompare: complete ? () => select(null) : null, selected: complete && selectedIndex === null }),
    );
    $("#generation-label").textContent = generation[mode];
    $("#ancestor-rows").replaceChildren(...ancestors.map((item, index) => {
      const derived = result.kind === "residual" && result.missing.length === 1 && result.missing[0] === index
        ? { label: mode === 2 ? `Estimated_${names[mode][index]}` : `Estimated_${singular[mode]}_${index + 1}`, values: result.inferred } : null;
      return createRow(names[mode][index], { type: "slot", index }, item, derived,
        { onCompare: complete ? () => select(index) : null, selected: complete && selectedIndex === index });
    }));

    $("#male-option").hidden = mode !== 2 && mode !== 4;
    $("#male-toggle").checked = state.male;
    const maternalShare = Number((weights[0] * 100).toFixed(2));
    const paternalShare = Number((weights[mode / 2] * 100).toFixed(2));
    $("#male-weight-note").textContent = mode === 4
      ? `Maternal ${maternalShare}% · Paternal ${paternalShare}%`
      : `Mother ${maternalShare}% · Father ${paternalShare}%`;

    let message;
    let output = "";
    if (targetComparison) {
      message = `Comparing entered and calculated ${selectedName}.`;
      output = core.formatLine(targetComparison.calculated.label, targetComparison.calculated.values, coordinatePrecision());
    } else if (result.kind === "offspring") {
      message = "Child calculated.";
      output = core.formatLine(core.resultLabel(state.offspring, ancestors, male), result.values, coordinatePrecision());
    } else if (result.kind === "residual") {
      const count = result.missing.length;
      if (count === 1) {
        const missingIndex = result.missing[0];
        message = `Missing ${names[mode][missingIndex].toLowerCase()} calculated.`;
      } else {
        message = `Combined average of ${count} missing ancestors.`;
      }
      const label = count === 1 ? core.missingAncestorLabel(state.offspring, ancestors, male)
        : core.resultLabel(state.offspring, ancestors, male);
      output = core.formatLine(label, result.combined, coordinatePrecision());
    } else if (state.offspring) {
      message = "Add an ancestor.";
    } else {
      message = "Add the child or ancestors.";
    }
    if (!references.length) message = blacklist.size || whitelist.size ? "No reference populations match your lists. Update them in Populations." : "Reference data is unavailable. Reload the page.";
    $("#result-title").textContent = result.kind === "residual" && result.missing.length === 1
      ? `Calculated missing ${singular[mode].replaceAll("_", " ")}`
      : result.kind === "residual" ? "Combined missing ancestors" : "Calculated G25 row";
    $("#result-status").textContent = message;
    $("#result-line").value = output;
    $("#copy-result").disabled = !output;
    state.output = output;

    const comparisonText = $("#comparison");
    comparisonText.hidden = !targetComparison;
    if (targetComparison) {
      comparisonText.textContent = `Entered vs calculated ${selectedName}: ${targetComparison.distance.toFixed(3)}.`;
    }
    toneG25Distance(comparisonText, targetComparison?.distance);

    let methodNote;
    if (male && targetComparison && selectedIndex !== null) {
      const otherContributions = names[mode]
        .map((name, index) => index === selectedIndex ? null : `${weights[index]} × ${name.toLowerCase()}`)
        .filter(Boolean).join(" − ");
      methodNote = `Calculated ${selectedName} = (child − ${otherContributions}) / ${weights[selectedIndex]}.`;
    } else if (result.kind === "residual") {
      const missingWeight = result.missing.reduce((sum, index) => sum + weights[index], 0);
      methodNote = `Combined missing coordinates = (child − each known ancestor's weighted contribution) / ${missingWeight}.`;
    } else if (male) {
      methodNote = mode === 2
        ? `The calculated child is ${maternalShare}% mother + ${paternalShare}% father.`
        : `The calculated child is ${maternalShare}% from each maternal grandparent + ${paternalShare}% from each paternal grandparent.`;
    } else if (targetComparison && selectedIndex !== null) {
      methodNote = `Calculated ${selectedName} = ${mode} × child − the other ${mode - 1} ancestors.`;
    } else {
      methodNote = "The calculated child is the arithmetic average of all entered G25 ancestor rows.";
    }
    $("#method-note").textContent = methodNote;
    renderSuggestions(result, ancestors, male);
    renderMatches(targetComparison, selectedName);
  }

  function renderCompare() {
    cancelMixtures();
    $("#suggestions-panel").hidden = true;
    suggestionTarget = null;
    for (const selector of ["#relaxed-estimates-panel", "#parent-estimates-panel", "#grandparent-estimates-panel"]) {
      $(selector).hidden = true;
    }
    $("#compare-rows").replaceChildren(...state.compare.map((item, index) =>
      createRow(index === 0 ? "A" : "B", { type: "compare", index }, item, null)));
    const ready = state.compare.every(Boolean);
    $("#compare-export").disabled = !ready;
    $("#compare-status").hidden = ready;
    $("#compare-distance").hidden = !ready;
    if (ready) {
      const between = core.distance(state.compare[0].values, state.compare[1].values);
      $("#compare-distance").textContent = `A–B distance: ${between.toFixed(3)}.`;
      toneG25Distance($("#compare-distance"), between);
    } else {
      toneG25Distance($("#compare-distance"), NaN);
    }
    renderMatches(ready ? { actual: state.compare[0], calculated: state.compare[1] } : null, "", true);
  }

  function renderSuggestions(result, ancestors, male) {
    suggestionTarget = null;
    let description = "";
    if (state.offspring && result.kind === "residual") {
      const missing = result.missing;
      const person = missing.length === 1 ? names[state.mode][missing[0]].toLowerCase() : `${missing.length} missing ancestors`;
      suggestionTarget = {
        label: missing.length === 1 ? `missing ${person}` : `combined average of ${person}`,
        values: missing.length === 1 ? result.inferred : result.combined,
      };
      description = missing.length === 1 ? ""
        : "Combined average; individual missing ancestors cannot be inferred.";
    } else if (!state.offspring) {
      const estimate = core.estimateChildFromKnown(ancestors, male);
      if (estimate) {
        suggestionTarget = { label: "child", values: estimate.values };
        description = estimate.knownCount === ancestors.length ? ""
          : `Provisional child estimate from ${estimate.knownCount} of ${ancestors.length} ancestors.`;
      }
    }
    $("#suggestions-panel").hidden = !suggestionTarget || !references.length;
    if (!suggestionTarget || !references.length) return;
    $("#suggestions-intro").textContent = description;
    $("#suggestions-intro").hidden = !description;
    renderSuggestionTable();
  }

  function renderSuggestionTable() {
    if (!suggestionTarget) return;
    const category = $("#suggestion-category").value;
    const candidates = category === "all" ? references : references.filter((row) => row[0] === category);
    $("#suggestion-count-value").textContent = String(state.closestCount);
    $("#suggestions-list-title").textContent = `Up to ${state.closestCount} closest ${category === "all" ? "" : `${category} `}populations to ${suggestionTarget.label}`;
    renderMatchTable($("#suggestions-list"), core.nearestMatches(suggestionTarget, candidates, state.closestCount),
      { distanceKey: "distance", omitCategory: category !== "all" });
  }

  function renderSingle() {
    cancelMixtures();
    cancelMedieval();
    relaxedFits = { modern: [], ancient: [] };
    relaxedReady = { modern: false, ancient: false };
    strictFits = { parents: [], grandparents: [] };
    strictReady = { parents: false, grandparents: false };
    $("#relaxed-count").value = String(state.relaxedCount);
    $("#relaxed-count-value").textContent = String(state.relaxedCount);
    $("#strict-parent-count").value = String(state.strictParentCount);
    $("#strict-parent-count-value").textContent = String(state.strictParentCount);
    $("#strict-grandparent-count").value = String(state.strictGrandparentCount);
    $("#strict-grandparent-count-value").textContent = String(state.strictGrandparentCount);
    preparedMatches = null;
    preparedContext = null;
    $("#single-row").replaceChildren(createRow("Sample", { type: "single" }, state.single, null));
    for (const selector of ["#metrics-group", "#remaining-admixture-panel", "#metric-controls", "#difference-panel", "#ratio-panel", "#d3-panel"]) {
      $(selector).hidden = true;
    }
    updateAnalysisView();
    if (!state.single) return;
    if (state.mode === 10 && state.analysisView === "neolithic") {
      renderNeolithic();
      return;
    }
    if (isPeriodView() && (state.turkish || state.analysisView === "modern")) {
      renderMedievalBreakdown();
      return;
    }
    if (!references.length) return;
    const modernReferences = references.filter((row) => row[0] === "modern");
    const ancientReferences = references.filter((row) => row[0] === "ancient");
    renderSingleClosestTables();
    renderMixtureStatus("#relaxed-modern", "Calculating unsupervised modern fits…");
    renderMixtureStatus("#relaxed-ancient", "Waiting for modern fits…");
    renderMixtureStatus("#parent-estimates", "Waiting for unsupervised fits…");
    renderMixtureStatus("#grandparent-estimates", "Waiting for earlier analyses…");
    updateStrictProgress(0, "Waiting for earlier analyses…");
    startMixtures(state.single, modernReferences, references, mixtureRequest);
  }

  function isPeriodView() {
    return state.mode === 10 && (state.analysisView === "early" ||
      state.analysisView === "late" || state.analysisView === "modern");
  }

  function visualiseWorkerMain() {
    self.onmessage = ({ data }) => {
      try {
        const fit = self.G25Visualise.fitAncestry(
          data.target, data.references, data.limit, data.lockedIndices);
        self.postMessage({ requestId: data.requestId, fit });
      } catch (error) {
        self.postMessage({ requestId: data.requestId, error: error.message });
      }
    };
  }

  function toggleVisualiseLock(row) {
    const key = populationKey(row);
    if (visualiseLocks.has(key)) visualiseLocks.delete(key);
    else {
      visualiseLocks.add(key);
      if (state.visualiseLimit !== null && visualiseLocks.size > state.visualiseLimit) {
        state.visualiseLimit = Math.max(2, visualiseLocks.size);
      }
    }
    renderVisualise();
  }

  function renderVisualiseLockSearch(candidates) {
    const results = $("#visualise-lock-results");
    const lockedList = $("#visualise-locked-list");
    lockedList.replaceChildren();
    for (const row of candidates) {
      if (!visualiseLocks.has(populationKey(row))) continue;
      const name = row[1].replaceAll("_", " ");
      const button = makeButton(`${name} ×`, () => toggleVisualiseLock(row));
      button.setAttribute("aria-label", `Unlock ${name}`);
      lockedList.append(button);
    }
    lockedList.hidden = !lockedList.children.length;
    results.replaceChildren();
    const query = normalizeSearch($("#visualise-lock-search").value);
    results.hidden = !query;
    if (!query) return;
    const words = query.split(/\s+/);
    let shown = 0;
    for (const row of candidates) {
      if (!words.every((word) => normalizeSearch(row[1]).includes(word))) continue;
      const name = row[1].replaceAll("_", " ");
      const locked = visualiseLocks.has(populationKey(row));
      const button = makeButton("", () => {
        toggleVisualiseLock(row);
        $("#visualise-lock-search").focus();
      });
      button.className = "visualise-lock-result";
      button.setAttribute("aria-pressed", String(locked));
      button.setAttribute("aria-label", `${locked ? "Unlock" : "Lock"} ${name}`);
      const label = document.createElement("span");
      label.textContent = name;
      const action = document.createElement("span");
      action.textContent = locked ? "Locked" : "Lock";
      button.append(label, action);
      results.append(button);
      shown += 1;
      if (shown === 20) break;
    }
    if (!shown) {
      const empty = document.createElement("div");
      empty.className = "reference-empty";
      empty.textContent = "No matching populations in this reference set.";
      results.append(empty);
    }
  }

  function renderVisualisePca() {
    if (!visualisePcaContext || state.mode !== 9) return;
    const { fit, candidates, closest } = visualisePcaContext;
    const fittedRows = fit.components.map((part) => candidates[part.referenceIndex]);
    const neighbors = window.G25Visualise.closestContributorReferences(
      fit, candidates, core.nearestMatches, state.visualiseNeighborCount);
    renderMedievalPca(fittedRows, "Visualise", true, closest, true,
      { references: candidates, groupStyle: "population", neighbors });
  }

  const clusterColor = (index) => `hsl(${Math.round(index * 137.5) % 360} 52% 42%)`;

  function cancelVisualiseClusters() {
    clusterRequest += 1;
    if (clusterWorker) clusterWorker.terminate();
    if (clusterWorkerUrl) URL.revokeObjectURL(clusterWorkerUrl);
    clusterWorker = null;
    clusterWorkerUrl = null;
  }

  function renderVisualiseClusters() {
    if (!visualiseClusterContext || state.mode !== 9 || state.single ||
        !state.visualiseClustersEnabled) return;
    const { rows, fits, defaultK } = visualiseClusterContext;
    const k = Math.min(rows.length, state.visualiseClusterK || defaultK);
    const fit = fits[k - 1];
    const slider = $("#visualise-cluster-count");
    slider.max = String(Math.min(10, rows.length));
    slider.value = String(k);
    $("#visualise-cluster-value").textContent = String(k);
    $("#visualise-cluster-auto").textContent = state.visualiseClusterK === null ? "Elbow default" :
      `Elbow suggests ${defaultK}`;
    $("#visualise-cluster-control").hidden = false;
    $("#medieval-breakdown-status").textContent = `${rows.length} populations · ${k} ${k === 1 ? "cluster" : "clusters"}`;
    const list = $("#medieval-breakdown-list");
    list.replaceChildren();
    fit.clusters.forEach((cluster, index) => {
      const item = document.createElement("div");
      item.className = "breakdown-group cluster-summary";
      item.style.borderLeftColor = clusterColor(index);
      const name = document.createElement("strong");
      name.textContent = `Cluster ${index + 1} · ${cluster.size} ${cluster.size === 1 ? "population" : "populations"}`;
      const representative = document.createElement("span");
      representative.textContent = `Closest to centroid: ${rows[cluster.representativeIndex][1].replaceAll("_", " ")} · Distance ${cluster.representativeDistance.toFixed(3)}`;
      item.append(name, representative);
      list.append(item);
    });
    $("#pca-section").hidden = false;
    $("#visualise-neighbor-scope-control").hidden = state.visualisePcView;
    $("#visualise-neighbor-scope").value = state.visualiseNeighborScope;
    $("#visualise-nearest-control").hidden = state.visualisePcView ||
      !state.visualiseNeighborScope.startsWith("nearest-");
    $("#visualise-nearest-count").value = String(state.visualiseNearestCount);
    $("#visualise-nearest-value").textContent = String(state.visualiseNearestCount);
    $("#visualise-pc-controls").hidden = !state.visualisePcView;
    $("#visualise-pc-x").value = String(state.visualisePcX);
    $("#visualise-pc-y").value = String(state.visualisePcY);
    $("#pca-heading-title").textContent = state.visualisePcView ? "Only use PC view" : "Only use PCA";
    const neighborMode = state.visualiseNeighborScope;
    const globalMode = neighborMode === "child-global" || neighborMode === "nearest-global";
    const neighborCategories = new Set(rows.map((row) => row[0] === "modern" ? "modern" : "ancient"));
    const neighborPairs = renderMedievalPca(rows, "Only use", false, null, true, { clusterFit: fit,
      pcAxes: state.visualisePcView ? [state.visualisePcX, state.visualisePcY] : null,
      neighborMode: state.visualisePcView ? "hide" : neighborMode,
      nearestCount: state.visualiseNearestCount,
      neighborGlobalRows: !state.visualisePcView && globalMode
        ? (state.illustrative ? baseReferenceRows() : convertedG25Rows(globalReferences))
          .filter((row) => neighborCategories.has(row[0])) : [] });
    visualiseNeighborRankContext = !state.visualisePcView && neighborMode !== "hide" &&
      Array.isArray(neighborPairs) ? { rows, pairs: neighborPairs } : null;
    renderVisualiseNeighborRanks();
    renderVisualisePcExtremes();
  }

  function redrawVisualiseOnlyUsePca() {
    if (state.visualiseClustersEnabled) renderVisualiseClusters();
    else renderVisualiseOnlyUsePca();
  }

  function renderVisualiseOnlyUsePca() {
    if (!visualiseOnlyUseContext || state.mode !== 9 || state.single) return;
    const { rows } = visualiseOnlyUseContext;
    $("#medieval-breakdown-status").textContent = `${rows.length} selected ${rows.length === 1 ? "population" : "populations"}`;
    $("#visualise-cluster-control").hidden = true;
    const list = $("#medieval-breakdown-list");
    list.replaceChildren();
    $("#pca-section").hidden = false;
    $("#visualise-neighbor-scope-control").hidden = state.visualisePcView;
    $("#visualise-neighbor-scope").value = state.visualiseNeighborScope;
    $("#visualise-nearest-control").hidden = state.visualisePcView ||
      !state.visualiseNeighborScope.startsWith("nearest-");
    $("#visualise-nearest-count").value = String(state.visualiseNearestCount);
    $("#visualise-nearest-value").textContent = String(state.visualiseNearestCount);
    $("#visualise-pc-controls").hidden = !state.visualisePcView;
    $("#visualise-pc-x").value = String(state.visualisePcX);
    $("#visualise-pc-y").value = String(state.visualisePcY);
    $("#pca-heading-title").textContent = state.visualisePcView ? "Only use PC view" : "Only use PCA";
    const neighborMode = state.visualiseNeighborScope;
    const globalMode = neighborMode === "child-global" || neighborMode === "nearest-global";
    const neighborCategories = new Set(rows.map((row) => row[0] === "modern" ? "modern" : "ancient"));
    const neighborPairs = renderMedievalPca(rows, "Only use", false, null, true, { ungrouped: true,
      pcAxes: state.visualisePcView ? [state.visualisePcX, state.visualisePcY] : null,
      neighborMode: state.visualisePcView ? "hide" : neighborMode,
      nearestCount: state.visualiseNearestCount,
      neighborGlobalRows: !state.visualisePcView && globalMode
        ? (state.illustrative ? baseReferenceRows() : convertedG25Rows(globalReferences))
          .filter((row) => neighborCategories.has(row[0])) : [] });
    visualiseNeighborRankContext = !state.visualisePcView && neighborMode !== "hide" &&
      Array.isArray(neighborPairs) ? { rows, pairs: neighborPairs } : null;
    renderVisualiseNeighborRanks();
    renderVisualisePcExtremes();
  }

  function renderVisualiseNeighborRanks() {
    const visible = state.mode === 9 && !state.single && !state.visualisePcView &&
      visualiseNeighborRankContext;
    $("#visualise-neighbor-ranks").hidden = !visible;
    if (!visible) return;
    $("#visualise-neighbor-rank-count").value = String(state.visualiseNeighborRankCount);
    $("#visualise-neighbor-rank-value").textContent = String(state.visualiseNeighborRankCount);
    const { rows, pairs } = visualiseNeighborRankContext;
    const ranks = window.G25PcaLayout.rankNeighborDegrees(rows, pairs, state.visualiseNeighborRankCount);
    for (const direction of ["most", "least"]) {
      const fragment = document.createDocumentFragment();
      for (const { index, degree } of ranks[direction]) {
        const item = document.createElement("li");
        const name = document.createElement("span");
        name.textContent = rows[index][1].replaceAll("_", " ");
        const value = document.createElement("strong");
        value.textContent = `${degree} ${degree === 1 ? "link" : "links"}`;
        item.append(name, value);
        fragment.append(item);
      }
      $("#visualise-neighbor-" + direction).replaceChildren(fragment);
    }
  }

  function renderVisualisePcExtremes() {
    const rows = state.visualiseClustersEnabled
      ? visualiseClusterContext?.rows : visualiseOnlyUseContext?.rows;
    const visible = state.mode === 9 && !state.single && state.visualisePcView && rows;
    $("#visualise-pc-extremes").hidden = !visible;
    if (!visible) return;
    const { points } = window.G25Pca.projectCoordinates(rows,
      state.visualisePcX, state.visualisePcY);
    const extremes = window.G25Pca.coordinateExtremes(points, state.visualisePcCount);
    $("#visualise-pc-count").value = String(state.visualisePcCount);
    $("#visualise-pc-count-value").textContent = String(state.visualisePcCount);
    for (const axis of ["x", "y"]) for (const direction of ["min", "max"]) {
      const prefix = `#visualise-pc-${axis}-${direction}`;
      const coordinate = axis === "x" ? state.visualisePcX : state.visualisePcY;
      $(prefix + "-title").textContent = `${direction === "min" ? "Minimum" : "Maximum"} ${axis.toUpperCase()} · PC${coordinate}`;
      const fragment = document.createDocumentFragment();
      for (const point of extremes[axis + (direction === "min" ? "Min" : "Max")]) {
        const item = document.createElement("li");
        const name = document.createElement("span");
        name.textContent = point.label.replaceAll("_", " ");
        const value = document.createElement("strong");
        value.textContent = point[axis].toFixed(6);
        item.append(name, value);
        fragment.append(item);
      }
      $(prefix).replaceChildren(fragment);
    }
  }

  function startVisualiseClusters(rows) {
    cancelVisualiseClusters();
    visualiseClusterContext = null;
    const requestId = clusterRequest;
    const status = $("#medieval-breakdown-status");
    status.textContent = `Clustering ${rows.length} selected populations…`;
    try {
      const source = `(${window.G25ClustersModule.toString()})(self);\nself.onmessage = ({ data }) => {
        try { self.postMessage({ requestId: data.requestId,
          result: self.G25Clusters.clusterSeries(data.rows) }); }
        catch (error) { self.postMessage({ requestId: data.requestId, error: error.message }); }
      };`;
      const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
      clusterWorkerUrl = url;
      const worker = new Worker(url);
      clusterWorker = worker;
      const finish = () => {
        worker.terminate();
        URL.revokeObjectURL(url);
        if (clusterWorker === worker) {
          clusterWorker = null;
          clusterWorkerUrl = null;
        }
      };
      worker.onmessage = ({ data }) => {
        if (data.requestId !== clusterRequest || state.mode !== 9 || state.single ||
            !state.visualiseClustersEnabled) return;
        finish();
        if (data.error) {
          status.textContent = data.error;
          return;
        }
        visualiseClusterContext = { rows, ...data.result };
        renderVisualiseClusters();
      };
      worker.onerror = () => {
        if (requestId !== clusterRequest) return;
        finish();
        status.textContent = "Clustering could not start in this browser.";
      };
      worker.postMessage({ requestId, rows });
    } catch (error) {
      cancelVisualiseClusters();
      status.textContent = `Clustering could not start: ${error.message}`;
    }
  }

  function renderVisualise() {
    cancelMixtures();
    cancelMedieval();
    cancelVisualiseClusters();
    visualisePcaContext = null;
    visualiseOnlyUseContext = null;
    visualiseClusterContext = null;
    visualiseNeighborRankContext = null;
    suggestionTarget = null;
    preparedMatches = null;
    preparedContext = null;
    updateAnalysisView();
    for (const selector of ["#suggestions-panel", "#metrics-group", "#remaining-admixture-panel",
      "#metric-controls", "#difference-panel", "#ratio-panel", "#d3-panel"]) $(selector).hidden = true;
    $("#single-row").replaceChildren(createRow("Sample", { type: "single" }, state.single, null));
    $("#medieval-breakdown-panel").hidden = false;
    $("#medieval-breakdown-title").textContent = "Ancestry analysis";
    $("#ancestry-composition-title").hidden = true;
    $("#pca-heading-title").textContent = "PCA";
    $("#visualise-cluster-toggle-control").hidden = true;
    $("#visualise-cluster-control").hidden = true;
    $("#visualise-neighbor-scope-control").hidden = true;
    $("#visualise-nearest-control").hidden = true;
    $("#visualise-neighbor-ranks").hidden = true;
    $("#copy-admixed").hidden = !state.single;
    for (const selector of ["#medieval-group-filter", "#modern-group-filter", "#modern-pca-filter",
      "#modern-deep-filter"]) $(selector).hidden = true;
    const candidates = references.filter((row) => row[0] === state.visualiseCategory);
    const activeKeys = new Set(candidates.map(populationKey));
    for (const key of visualiseLocks) if (!activeKeys.has(key)) visualiseLocks.delete(key);
    if (visualiseLocks.size > 5) state.visualiseLimit = visualiseLocks.size;
    else if (state.visualiseLimit > 5) state.visualiseLimit = Math.max(2, visualiseLocks.size);
    renderVisualiseLockSearch(candidates);
    const fixedLimit = $("#visualise-locked-limit");
    fixedLimit.hidden = visualiseLocks.size <= 5;
    fixedLimit.value = String(visualiseLocks.size);
    fixedLimit.textContent = String(visualiseLocks.size);
    $("#visualise-limit").disabled = visualiseLocks.size > 5;
    for (const option of $("#visualise-limit").options) {
      option.disabled = option.value !== "unlimited" && Number(option.value) < visualiseLocks.size;
    }
    $("#visualise-category").value = state.visualiseCategory;
    $("#visualise-limit").value = state.visualiseLimit === null ? "unlimited" : String(state.visualiseLimit);
    $("#visualise-neighbor-count").value = String(state.visualiseNeighborCount);
    $("#visualise-neighbor-value").textContent = String(state.visualiseNeighborCount);
    $("#visualise-neighbor-control").hidden = true;
    const list = $("#medieval-breakdown-list");
    const status = $("#medieval-breakdown-status");
    list.replaceChildren();
    $("#medieval-breakdown-distance").hidden = true;
    $("#pca-section").hidden = true;
    $("#medieval-pca-plot").replaceChildren();
    $("#medieval-pca-legend").replaceChildren();
    $("#modern-closest-population").hidden = true;
    if (!state.single) {
      for (const selector of ["#visualise-category-filter", "#visualise-limit-filter",
        "#visualise-lock-controls"]) $(selector).hidden = true;
      $("#medieval-breakdown-title").textContent = "Only use populations";
      $("#pca-heading-title").textContent = "Only use PCA";
      const selected = onlyUseReferenceRows();
      $("#visualise-pc-toggle-control").hidden = !selected.length;
      $("#visualise-pc-toggle").checked = state.visualisePcView;
      $("#visualise-cluster-toggle-control").hidden = !selected.length;
      $("#visualise-cluster-toggle").checked = state.visualiseClustersEnabled;
      if (selected.length) {
        if (state.visualiseClustersEnabled) startVisualiseClusters(selected);
        else {
          visualiseOnlyUseContext = { rows: selected };
          renderVisualiseOnlyUsePca();
        }
      }
      else status.textContent = whitelist.size
        ? "No Only use populations are available with the current reference switches."
        : "Add populations to Only use to explore their PCA.";
      return;
    }
    if (!candidates.length) {
      status.textContent = "No references match this dataset and your population lists.";
      return;
    }
    const closest = core.nearestMatches(state.single, candidates, 1)[0];
    const note = $("#modern-closest-population");
    note.textContent = `Closest population: ${closest.label.replaceAll("_", " ")} · Distance ${closest.distance.toFixed(3)}`;
    toneG25Distance(note, closest.distance);
    note.hidden = false;
    status.textContent = "Calculating ancestry composition…";
    const requestId = medievalRequest;
    try {
      const source = `(${window.G25VisualiseModule.toString()})(self);\n(${visualiseWorkerMain.toString()})();`;
      const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
      medievalWorkerUrl = url;
      const worker = new Worker(url);
      medievalWorker = worker;
      const finish = () => {
        worker.terminate();
        URL.revokeObjectURL(url);
        if (medievalWorker === worker) {
          medievalWorker = null;
          medievalWorkerUrl = null;
        }
      };
      worker.onmessage = ({ data }) => {
        if (data.requestId !== medievalRequest || state.mode !== 9) return;
        finish();
        if (data.error) {
          status.textContent = data.error;
          return;
        }
        const fit = data.fit;
        if (!core.fitMeetsMinimum(fit, state.minimumFitWeight)) {
          status.textContent = "No fit meets the selected minimum component percentage.";
          $("#copy-admixed").hidden = true;
          admixedOutput = "";
          return;
        }
        prepareAdmixedCopy(fit);
        const units = allocatePercentUnits(fit.components.map((part) => part.weight), 1000);
        status.textContent = `${fit.components.length} fitted populations · 100.0% total`;
        $("#medieval-breakdown-distance").textContent = `Fit distance ${fit.distance.toFixed(3)}`;
        toneG25Distance($("#medieval-breakdown-distance"), fit.distance);
        $("#medieval-breakdown-distance").hidden = false;
        fit.components.forEach((part, index) => {
          const row = document.createElement("div");
          row.className = "breakdown-group visualise-population";
          const name = document.createElement("span");
          name.className = "breakdown-name";
          name.textContent = part.label.replaceAll("_", " ");
          const weight = document.createElement("strong");
          weight.textContent = formatPercent(units[index]);
          const reference = candidates[part.referenceIndex];
          const key = populationKey(reference);
          const locked = visualiseLocks.has(key);
          const lock = makeButton(locked ? "Locked" : "Lock", () => toggleVisualiseLock(reference));
          lock.className = "visualise-lock";
          lock.setAttribute("aria-pressed", String(locked));
          lock.setAttribute("aria-label", `${locked ? "Unlock" : "Lock"} ${part.label.replaceAll("_", " ")}`);
          lock.title = locked ? "Allow this population to leave the next fit" :
            "Keep this population in the next fit";
          row.append(name, weight, lock, excludeButton({ label: part.label, category: state.visualiseCategory }));
          list.append(row);
        });
        visualisePcaContext = { fit, candidates, closest };
        $("#pca-section").hidden = false;
        $("#visualise-neighbor-control").hidden = fit.components.length > 5;
        renderVisualisePca();
      };
      worker.onerror = () => {
        if (requestId !== medievalRequest) return;
        finish();
        status.textContent = "Ancestry analysis could not start in this browser.";
      };
      const lockedIndices = candidates.flatMap((row, index) =>
        visualiseLocks.has(populationKey(row)) ? [index] : []);
      worker.postMessage({ requestId, target: state.single, references: candidates,
        limit: state.visualiseLimit, lockedIndices });
    } catch (error) {
      cancelMedieval();
      status.textContent = `Ancestry analysis could not start: ${error.message}`;
    }
  }

  function updateAnalysisView() {
    const neolithicView = state.mode === 10 && state.analysisView === "neolithic";
    const periodView = isPeriodView() &&
      (state.turkish || state.analysisView === "modern");
    $("#copy-admixed").hidden = state.mode !== 9 && !periodView;
    const available = (state.mode === 1 || state.mode === 10) && Boolean(state.single) &&
      (periodView || neolithicView || references.length > 0);
    for (const selector of ["#matches-panel", "#relaxed-estimates-panel", "#parent-estimates-panel", "#grandparent-estimates-panel"]) {
      $(selector).hidden = !available || periodView || neolithicView;
    }
    $("#medieval-breakdown-panel").hidden = !available || !periodView;
    $("#neolithic-panel").hidden = !available || !neolithicView;
  }

  function renderNeolithic() {
    const status = $("#neolithic-status");
    const distance = $("#neolithic-distance");
    const list = $("#neolithic-list");
    list.replaceChildren();
    distance.hidden = true;
    try {
      const scope = state.turkish ? "turkish" : "global";
      const fit = window.G25Neolithic.calculate(state.single, scope,
        usesIllustrativeSpace() ? window.G25Illustrative.toIllustrative : null);
      const parts = fit.components;
      if (!core.fitMeetsMinimum(fit, state.minimumFitWeight)) {
        status.textContent = "No fit meets the selected minimum component percentage.";
        return;
      }
      status.textContent = `${scope === "turkish" ? "Turkish" : "All"} references`;
      distance.textContent = `Fit distance ${fit.distance.toFixed(3)}`;
      toneG25Distance(distance, fit.distance);
      distance.hidden = false;
      parts.forEach((part) => {
        const roundedPercent = Math.round(part.weight * 1000) / 10;
        if (scope === "global" && roundedPercent === 0) return;
        const row = document.createElement("div");
        row.className = "neolithic-row";
        row.setAttribute("role", "listitem");
        const head = document.createElement("div");
        head.className = "neolithic-row-head";
        const name = document.createElement("span");
        name.textContent = part.name;
        const percentage = document.createElement("strong");
        percentage.textContent = `${roundedPercent.toFixed(2)}%`;
        head.append(name, percentage);
        const bar = document.createElement("div");
        bar.className = "breakdown-bar";
        const fill = document.createElement("span");
        fill.style.width = `${Math.min(100, part.weight * 100)}%`;
        bar.append(fill);
        row.append(head, bar);
        list.append(row);
      });
    } catch (error) {
      status.textContent = `Neolithic analysis failed: ${error.message}`;
    }
  }

  function bestRegularModernFitDistance(pcas = activeModernPcas()) {
    return Math.min(...pcas.filter((pca) => pca.id !== "mixed")
      .map((pca) => modernPcaFitDistances.get(pca.id)?.distance)
      .filter(Number.isFinite));
  }

  function closestModernPopulationDistance() {
    const references = allowedReferences(breakdownReferenceRows()
      .filter((row) => row[0] === "modern"))
      .filter((row) => !window.G25ModernPca.isIstanbulReference(row));
    return core.nearestMatches(state.single, references, 1)[0]?.distance ?? Infinity;
  }

  function canExpandMainFit(fit, pcaId) {
    if (!fit?.groups?.length) return false;
    const rows = pcaId === "mixed"
      ? window.G25ModernPca.selectMixedDeepReferences(fit, activeModernPcas().map((pca) => ({
        title: pca.title, references: allowedDeepPcaReferences(pca),
        deepMixedReferences: allowedDeepMixedPcaReferences(pca),
      })))
      : window.G25ModernPca.selectDeepReferences(fit,
        allowedDeepPcaReferences(activeModernPcas().find((pca) => pca.id === pcaId) || {}));
    const groups = new Set(rows.map((row) => row[1].slice(0, row[1].lastIndexOf(":"))));
    return fit.groups.every((group) => groups.has(group.ethnicity));
  }

  function populateModernPcaSelect() {
    const chooser = $("#modern-pca-chooser");
    const options = $("#modern-pca-options");
    const deep = state.deepAnalysis;
    const selectedId = deep ? state.deepPcaId : state.modernPcaId;
    $("#modern-pca-label").textContent = deep ? "Deep PCA" : "PCA";
    const mixedPca = activeMixedPca();
    if (!modernMixedPca && mixedPca) {
      const included = allowedPcaReferences(mixedPca);
      modernMixedPca = included.length >= 3 ? { ...mixedPca, references: included } : null;
    }
    if (state.modernPcaId === "mixed" && !modernMixedPca) state.modernPcaId = "auto";
    options.replaceChildren();
    const choices = deep ? [
      ...activeModernPcas().filter((pca) => pca.deepReferences?.length &&
        allowedPcaReferences(pca).length >= 3 && allowedDeepPcaReferences(pca).length),
      ...(modernMixedPca && activeModernPcas().some((pca) =>
        allowedDeepPcaReferences(pca).length || allowedDeepMixedPcaReferences(pca).length)
        ? [modernMixedPca] : []),
    ]
      : modernMixedPca ? [...activeModernPcas(), modernMixedPca] : activeModernPcas();
    if (deep && selectedId !== "auto" && !choices.some((pca) => pca.id === selectedId)) {
      state.deepPcaId = "auto";
    }
    const currentSelectedId = deep ? state.deepPcaId : state.modernPcaId;
    const closestPopulationDistance = closestModernPopulationDistance();
    const rankedPcas = window.G25ModernPca.rankModernPcas(
      state.single, choices, core.nearestMatches,
      (pca) => pca.id === "mixed" ? pca.references : allowedPcaReferences(pca),
      modernPcaFitDistances, closestPopulationDistance);
    const fitDriven = Number.isFinite(closestPopulationDistance) && closestPopulationDistance > 2;
    const automatic = rankedPcas.find(({ pca, distance }) =>
      pca.id !== "mixed" && Number.isFinite(distance));
    const closestFit = modernPcaFitDistances.get(automatic?.pca.id);
    const bestRegularFit = bestRegularModernFitDistance(choices);
    const bestRegular = rankedPcas.filter(({ pca }) => pca.id !== "mixed")
      .reduce((best, entry) => {
        const distance = modernPcaFitDistances.get(entry.pca.id)?.distance ?? Infinity;
        return distance < (modernPcaFitDistances.get(best?.pca.id)?.distance ?? Infinity)
          ? entry : best;
      }, null);
    const autoRegularFit = window.G25ModernPca.shouldAutoSelectBestRegular(
      closestFit?.distance, bestRegularFit)
      ? modernPcaFitDistances.get(bestRegular?.pca.id) : closestFit;
    const mixedFit = modernPcaFitDistances.get("mixed");
    const autoMixed = !modernMixedDirty && choices.some((pca) => pca.id === "mixed") &&
      window.G25ModernPca.shouldAutoSelectMixed(
        closestPopulationDistance,
        fitDriven ? bestRegularModernFitDistance(choices) : bestRegularModernFitDistance(),
        mixedFit?.distance);
    const autoFit = autoMixed ? mixedFit : autoRegularFit;
    const entries = new Map();
    const addOption = (id, title, closestDistance, fitDistance) => {
      const manualMain = deep && state.modernGroupLimit !== "auto" && id === currentSelectedId;
      const fitValue = manualMain ? NaN : fitDistance?.distance;
      const fitText = manualMain ? `Main fit · max ${state.modernGroupLimit} groups`
        : fitDistance && Number.isFinite(fitDistance.distance)
          ? `${deep ? "Main fit" : "Genetic fits"} ${fitDistance.distance.toFixed(3)} (${fitDistance.groupLimit})`
          : `${deep ? "Main fit" : "Genetic fits"} —`;
      const option = document.createElement("button");
      option.type = "button";
      option.className = "modern-pca-option";
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", String(currentSelectedId === id));
      const name = document.createElement("span");
      name.className = "modern-pca-option-name";
      name.textContent = title;
      const metrics = document.createElement("span");
      metrics.className = "modern-pca-metrics";
      const proximity = document.createElement("span");
      proximity.textContent = Number.isFinite(closestDistance)
        ? `Closest ${closestDistance.toFixed(3)}` : "Closest —";
      toneG25Distance(proximity, closestDistance);
      const fit = document.createElement("span");
      fit.className = "modern-pca-fit";
      fit.textContent = fitText;
      toneG25Distance(fit, fitValue);
      metrics.append(proximity, fit);
      option.append(name, metrics);
      option.addEventListener("click", () => {
        chooser.open = false;
        if (deep) {
          if (id !== state.deepPcaId) modernMainFit = null;
          state.deepPcaId = id;
          state.modernPcaId = id;
        } else {
          state.modernPcaId = id;
          state.deepPcaId = id;
          state.modernGroupLimit = "auto";
        }
        renderSingle();
        $("#modern-pca-current").focus();
      });
      options.append(option);
      entries.set(id, { title, fitText, fitValue });
    };
    addOption("auto", fitDriven ? "Auto · lowest fit" :
      deep ? "Auto · closest deep PCA" : "Closest population",
      automatic?.distance, autoFit);
    for (const { pca, distance: geneticDistance } of rankedPcas) {
      const fitDistance = modernPcaFitDistances.get(pca.id);
      addOption(pca.id, pca.id === "mixed" ? "Mixed" : pca.title,
        geneticDistance, fitDistance);
    }
    const selected = entries.get(currentSelectedId) || entries.get("auto");
    const currentName = $("#modern-pca-current-name");
    currentName.textContent = selected.title;
    $("#modern-pca-current-fit").textContent = selected.fitText;
    toneG25Distance($("#modern-pca-current-fit"), selected.fitValue);
    return rankedPcas;
  }

  function renderMedievalBreakdown() {
    const status = $("#medieval-breakdown-status");
    const distance = $("#medieval-breakdown-distance");
    const list = $("#medieval-breakdown-list");
    const deepFilter = $("#modern-deep-filter");
    const isModern = state.analysisView === "modern";
    if (isModern && !state.deepAnalysis) modernMainFit = null;
    list.replaceChildren();
    distance.hidden = true;
    deepFilter.hidden = true;
    const possibleDeep = activeModernPcas().some((pca) =>
      (state.modernPcaId === "auto" || state.modernPcaId === "mixed" ||
        pca.id === state.modernPcaId) &&
      allowedPcaReferences(pca).length >= 3 &&
      (allowedDeepPcaReferences(pca).length ||
        (state.modernPcaId === "mixed" && allowedDeepMixedPcaReferences(pca).length))) &&
      (state.modernPcaId !== "mixed" || Boolean(activeMixedPca()));
    const availableDeep = modernMainFit?.ready
      ? canExpandMainFit(modernMainFit.fit, modernMainFit.pcaId) : possibleDeep;
    if (isModern && state.deepAnalysis && !availableDeep && !modernMainFit?.ready) state.deepAnalysis = false;
    $("#modern-deep-toggle").checked = state.deepAnalysis;
    $("#modern-deep-toggle").disabled = !modernMainFit?.ready ||
      (!availableDeep && !state.deepAnalysis);
    deepFilter.hidden = !isModern || (!availableDeep && !state.deepAnalysis);
    $("#medieval-group-filter").hidden = isModern;
    $("#modern-group-filter").hidden = !isModern || state.deepAnalysis;
    $("#modern-pca-filter").hidden = !isModern;
    $("#pca-section").hidden = false;
    $("#ancestry-composition-title").hidden = !isModern;
    $("#modern-closest-population").hidden = !isModern;
    $("#pca-heading-title").textContent = isModern ? "Custom PCA" : "PCA plot";
    $("#medieval-group-limit").value = String(state.medievalGroupLimit);
    $("#modern-group-limit").value = String(state.modernGroupLimit);
    $("#modern-group-label").textContent = "Max groups";
    let period = state.analysisView === "early" ? "Early Medieval" : "Late Medieval";
    let periodReferences;
    let closestModern = null;
    let displayedPcaId = null;
    let closestPcaId = null;
    let closestPcaIds = [];
    let rankedPcas = [];
    if (isModern) {
      rankedPcas = populateModernPcaSelect().filter(({ pca }) => pca.id !== "mixed");
      const closestDistance = Math.min(...rankedPcas.map(({ distance }) => distance)
        .filter(Number.isFinite));
      closestPcaIds = Number.isFinite(closestDistance)
        ? rankedPcas.filter(({ distance }) => distance === closestDistance)
          .map(({ pca }) => pca.id) : [];
      closestPcaId = closestPcaIds[0] || null;
      const selectedPcaId = state.deepAnalysis ? state.deepPcaId : state.modernPcaId;
      const { closest, pca } = window.G25ModernPca.selectModernPca(state.single,
        allowedReferences(breakdownReferenceRows()
          .filter((row) => row[0] === "modern")),
        rankedPcas.map(({ pca }) => pca), core.nearestMatches, selectedPcaId,
        allowedPcaReferences, rankedPcas);
      closestModern = closest;
      const closestFit = modernPcaFitDistances.get(pca?.id);
      const bestRegular = rankedPcas.reduce((best, entry) => {
        const distance = modernPcaFitDistances.get(entry.pca.id)?.distance ?? Infinity;
        return distance < (modernPcaFitDistances.get(best?.pca.id)?.distance ?? Infinity)
          ? entry : best;
      }, null);
      const autoRegularPca = selectedPcaId === "auto" &&
        window.G25ModernPca.shouldAutoSelectBestRegular(
          closestFit?.distance, modernPcaFitDistances.get(bestRegular?.pca.id)?.distance)
        ? bestRegular.pca : pca;
      const mixedFit = modernPcaFitDistances.get("mixed");
      const selectedMixed = modernMixedPca && (selectedPcaId === "mixed" ||
        selectedPcaId === "auto" && !modernMixedDirty &&
          window.G25ModernPca.shouldAutoSelectMixed(
            closest?.distance,
            Number.isFinite(closest?.distance) && closest.distance > 2
              ? bestRegularModernFitDistance(rankedPcas.map(({ pca }) => pca))
              : bestRegularModernFitDistance(),
            mixedFit?.distance));
      displayedPcaId = state.deepAnalysis && modernMainFit?.ready ? modernMainFit.pcaId
        : selectedMixed ? "mixed" : autoRegularPca?.id || null;
      const displayedPca = activeModernPcas().find((entry) => entry.id === displayedPcaId);
      periodReferences = displayedPcaId === "mixed" ? modernMixedPca?.references || []
        : displayedPca ? regularPcaReferences(displayedPca) : [];
      const hasPlot = periodReferences.length >= 3;
      const canRunDeep = state.deepAnalysis && modernMainFit?.ready;
      period = displayedPcaId === "mixed" ? "Mixed" : displayedPca?.title || "Modern";
      $("#medieval-breakdown-title").textContent = displayedPcaId ? `Modern · ${period}` : "Modern";
      $("#pca-heading-title").textContent = displayedPcaId === "mixed" ? "Mixed"
        : displayedPca ? `${displayedPca.title} PCA` : "Custom PCA";
      const label = closest ? closest.label.replaceAll("_", " ") : null;
      const closestNote = $("#modern-closest-population");
      closestNote.textContent = closest ? `Closest population: ${label} · Distance ${closest.distance.toFixed(3)}` : "";
      toneG25Distance(closestNote, closest?.distance);
      if (displayedPcaId && !hasPlot && !canRunDeep) status.textContent = "At least three included references are needed for ancestry composition and PCA.";
      else if (displayedPcaId) status.textContent = state.deepAnalysis
        ? "Calculating deep analysis…" : "Calculating ancestry composition…";
      else if (label) status.textContent = "No custom analysis is available for this population yet.";
      else status.textContent = "No modern references are available.";
      $("#pca-section").hidden = !hasPlot && !canRunDeep;
      $("#ancestry-composition-title").hidden = !hasPlot && !canRunDeep;
      if (hasPlot && displayedPcaId === "mixed" && state.deepAnalysis) showPendingMixedPca();
      else if (hasPlot) renderMedievalPca(periodReferences, period, true, closest,
        false, { groupStyle: displayedPcaId === "mixed" ? "mixed" : "modern" });
      else {
        $("#medieval-pca-plot").replaceChildren();
        $("#medieval-pca-legend").replaceChildren();
        for (const selector of ["#pca-zoom-in", "#pca-zoom-out", "#pca-zoom-reset"]) $(selector).disabled = true;
        $("#pca-zoom-level").textContent = "100%";
        if (!canRunDeep) return;
      }
    } else {
      periodReferences = allowedReferences(activeMedievalReferences(state.analysisView));
      $("#medieval-breakdown-title").textContent = period;
      status.textContent = `Calculating ${period} fit…`;
      renderMedievalPca(periodReferences, period, false);
    }
    const requestId = medievalRequest;
    const deepOnly = isModern && state.deepAnalysis && modernMainFit?.ready;
    const scanModernPcas = isModern && !deepOnly && modernMixedDirty;
    try {
      const source = `(${window.G25MedievalModule.toString()})(self);\n(${window.G25ModernPcaModule.toString()})(self);\n(${medievalWorkerMain.toString()})();`;
      const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
      medievalWorkerUrl = url;
      const worker = new Worker(url);
      medievalWorker = worker;
      const finish = () => {
        worker.terminate();
        if (medievalWorker === worker) {
          URL.revokeObjectURL(medievalWorkerUrl);
          medievalWorker = null;
          medievalWorkerUrl = null;
        }
      };
      worker.onmessage = ({ data }) => {
        if (data.requestId !== medievalRequest || state.mode !== 10 ||
            !isPeriodView()) return;
        if (data.kind === "deep") {
          if (data.error) status.textContent = `Deep analysis: ${data.error}`;
          else renderDeepFit(data);
          return;
        }
        if (data.error) {
          finish();
          status.textContent = data.error;
          return;
        }
        if (data.kind === "profile") {
          modernPcaFitDistances.set(data.id,
            { distance: data.distance, groupLimit: data.groupLimit });
          populateModernPcaSelect();
          return;
        }
        if (data.kind === "progress") {
          status.textContent = `Calculating ancestry composition… ${data.groupLimit} ${data.groupLimit === 1 ? "group" : "groups"}`;
          return;
        }
        if (data.kind === "done") {
          if (scanModernPcas && !state.deepAnalysis) modernMixedDirty = false;
          if (isModern && !deepOnly && modernMainFit) {
            modernMainFit.ready = true;
            const canExpand = canExpandMainFit(modernMainFit.fit, modernMainFit.pcaId);
            $("#modern-deep-toggle").disabled = !canExpand;
            deepFilter.hidden = !canExpand;
          }
          if (isModern) populateModernPcaSelect();
          finish();
          return;
        }
        if (isModern && data.kind === "selected" && !deepOnly) {
          modernMainFit = { fit: data.fit, pcaId: data.pca?.id || displayedPcaId,
            references: data.pca?.references || periodReferences, ready: false };
        }
        if (data.pca && data.pca.id !== displayedPcaId) {
          $("#medieval-breakdown-title").textContent = `Modern · ${data.pca.id === "mixed" ? "Mixed" : data.pca.title}`;
          $("#pca-heading-title").textContent = data.pca.id === "mixed" ? "Mixed" : `${data.pca.title} PCA`;
          const fullPca = activeModernPcas().find((pca) => pca.id === data.pca.id);
          if (data.pca.id === "mixed" && state.deepAnalysis) showPendingMixedPca();
          else renderMedievalPca(fullPca ? regularPcaReferences(fullPca) : data.pca.references,
            data.pca.id === "mixed" ? "Mixed" : data.pca.title, true, closestModern,
            false, { groupStyle: data.pca.id === "mixed" ? "mixed" : "modern" });
        }
        renderMedievalFit(data.fit, isModern);
      };
      worker.onerror = () => {
        if (medievalWorker !== worker) return;
        finish();
        status.textContent = "Analysis could not start in this browser.";
      };
      worker.postMessage({ requestId, target: state.single,
        minimumFitWeight: state.minimumFitWeight,
        deepOnly,
        mainFit: deepOnly ? modernMainFit.fit : null,
        mainPcaId: deepOnly ? modernMainFit.pcaId : null,
        mainReferences: deepOnly ? modernMainFit.references : null,
        references: isModern && !state.turkish
          ? window.G25ModernPca.selectFitReferences(state.single, periodReferences, core.nearestMatches)
          : periodReferences,
        groupLimit: isModern ? state.modernGroupLimit : state.medievalGroupLimit,
        defaultGroupLimit: modernPcaFitDistances.get(displayedPcaId)?.groupLimit,
        groupStyle: isModern ? (displayedPcaId === "mixed" ? "mixed" : "modern") : "colon",
        selectedPcaId: isModern ? (state.deepAnalysis ? state.deepPcaId : state.modernPcaId) : null,
        displayedPcaId,
        deepAnalysis: isModern && state.deepAnalysis,
        deepPcas: isModern && state.deepAnalysis ? activeModernPcas()
          .filter((pca) => pca.deepReferences?.length ||
            (displayedPcaId === "mixed" && pca.deepMixedReferences?.length))
          .map((pca) => ({ id: pca.id, title: pca.title,
            references: allowedDeepPcaReferences(pca),
            deepMixedReferences: allowedDeepMixedPcaReferences(pca) })) : [],
        closestPcaId, closestPcaIds,
        closestPopulationDistance: closestModern?.distance,
        modernPcas: scanModernPcas ? [
          ...(state.deepAnalysis ? rankedPcas.map(({ pca }) => pca) : activeModernPcas()).map((pca) => ({
            id: pca.id, title: pca.title, references: pcaFitReferences(pca),
          })),
          ...(modernMixedPca ? [modernMixedPca] : []),
        ] : null });
    } catch (error) {
      cancelMedieval();
      status.textContent = `Analysis could not start: ${error.message}`;
    }
  }

  function showPendingMixedPca() {
    if (pcaTooltip) pcaTooltip.remove();
    pcaTooltip = null;
    $("#medieval-pca-plot").replaceChildren();
    $("#medieval-pca-plot").textContent = "Calculating fitted groups…";
    $("#medieval-pca-legend").replaceChildren();
    for (const suffix of ["in", "out", "reset"]) $("#pca-zoom-" + suffix).disabled = true;
    $("#pca-zoom-level").textContent = "100%";
  }

  function renderMedievalPca(periodReferences, period, isModern, closest = null, sparse = false, options = {}) {
    const container = $("#medieval-pca-plot");
    const legend = $("#medieval-pca-legend");
    if (pcaTooltip) pcaTooltip.remove();
    pcaTooltip = null;
    container.replaceChildren();
    legend.replaceChildren();
    const zoomPrefix = "#pca-zoom-";
    for (const suffix of ["in", "out", "reset"]) $(zoomPrefix + suffix).disabled = true;
    $(zoomPrefix + "level").textContent = "100%";
    let projection;
    const clusterFit = options.clusterFit || null;
    const modernReferences = options.references || (isModern
      ? allowedReferences(breakdownReferenceRows()
        .filter((row) => row[0] === "modern"))
      : references.filter((row) => row[0] === "modern"));
    const closestModern = clusterFit || options.ungrouped ? [] : isModern ? (closest ? [closest] : [])
      : core.nearestMatches(state.single, modernReferences, 3);
    const closestRows = closestModern.map((match) => modernReferences[match.id]);
    const highlightedIndex = isModern && closestRows.length
      ? periodReferences.findIndex((row) => row[1] === closestRows[0][1] &&
        row.slice(2).every((value, index) => value === closestRows[0][index + 2]))
      : -1;
    const neighborRows = options.neighbors || [];
    const visualise = options.groupStyle === "population";
    const distanceToInput = (row) => core.distance(state.single.values,
      Array.isArray(row) ? row.slice(2) : row.values);
    const populationTooltip = (label, row) => state.single
      ? `${label} · Distance to input ${distanceToInput(row).toFixed(3)}` : label;
    const closestOverlayRows = isModern && highlightedIndex >= 0 ? [] : closestRows;
    const customKeys = new Set(customReferences.keys());
    const alreadyPlotted = new Set([...periodReferences, ...closestOverlayRows,
      ...neighborRows.map(({ row }) => row)].map(populationKey));
    const customRows = clusterFit || options.ungrouped || options.groupStyle === "deep" || !customEnabled ? []
      : allowedReferences([...customReferences.values()]).filter((row) => !alreadyPlotted.has(populationKey(row)));
    let baseOverlayCount = 0;
    try {
      const overlays = clusterFit
        ? clusterFit.clusters.map((cluster, index) => ({ label: `Cluster ${index + 1} centroid`, values: cluster.centroid }))
        : [...closestOverlayRows, ...neighborRows.map(({ row }) => row)];
      baseOverlayCount = overlays.length;
      projection = options.pcAxes
        ? window.G25Pca.projectCoordinates(periodReferences, ...options.pcAxes, overlays)
        : window.G25Pca.projectPca(clusterFit || options.ungrouped ? null : state.single, periodReferences,
          overlays, options.groupStyle || (isModern ? "modern" : "colon"), sparse, customRows);
      if (clusterFit) projection.points.forEach((point, index) => {
        point.ethnicity = `Cluster ${clusterFit.assignments[index] + 1}`;
      });
    } catch (error) {
      container.textContent = error.message;
      return;
    }

    const width = 1000;
    const height = 600;
    const bounds = { left: 62, right: width - 34, top: 28, bottom: height - 60 };
    const all = [...projection.points, ...(projection.target ? [projection.target] : []), ...projection.overlays];
    const extent = (key) => {
      const values = all.map((point) => point[key]);
      const low = Math.min(...values);
      const high = Math.max(...values);
      const padding = Math.max((high - low) * 0.07, 0.002);
      return [low - padding, high + padding];
    };
    const [xMin, xMax] = extent("x");
    const [yMin, yMax] = extent("y");
    const plotX = (value) => bounds.left + (value - xMin) / (xMax - xMin) * (bounds.right - bounds.left);
    const plotY = (value) => bounds.bottom - (value - yMin) / (yMax - yMin) * (bounds.bottom - bounds.top);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.setAttribute("role", "group");
    svg.setAttribute("aria-label", options.ungrouped
      ? `${options.pcAxes ? `PC${options.pcAxes[0]} versus PC${options.pcAxes[1]}` : "PCA"} of ${projection.points.length} Only use references`
      : clusterFit
      ? `${options.pcAxes ? `PC${options.pcAxes[0]} versus PC${options.pcAxes[1]}` : "PCA"} of ${projection.points.length} Only use references in ${clusterFit.k} clusters`
      : `${period} PCA of ${projection.points.length} references and ${projection.target.label}`);
    const tooltip = document.createElement("div");
    tooltip.className = "pca-tooltip";
    tooltip.setAttribute("role", "tooltip");
    tooltip.hidden = true;
    document.body.append(tooltip);
    pcaTooltip = tooltip;
    const hideTooltip = () => { tooltip.hidden = true; };
    const showTooltip = (label, clientX, clientY) => {
      tooltip.textContent = label.replaceAll("_", " ");
      tooltip.hidden = false;
      tooltip.dataset.label = label;
      tooltip.style.left = `${Math.max(8, Math.min(clientX + 14, window.innerWidth - tooltip.offsetWidth - 8))}px`;
      tooltip.style.top = `${clientY + tooltip.offsetHeight + 18 > window.innerHeight
        ? Math.max(8, clientY - tooltip.offsetHeight - 12) : clientY + 14}px`;
    };
    const bindTooltip = (node, label) => {
      node.setAttribute("tabindex", "0");
      node.setAttribute("aria-label", label.replaceAll("_", " "));
      let touching = false;
      node.addEventListener("pointerdown", (event) => { touching = event.pointerType === "touch"; });
      node.addEventListener("pointerenter", (event) => {
        if (event.pointerType !== "touch") showTooltip(label, event.clientX, event.clientY);
      });
      node.addEventListener("pointermove", (event) => {
        if (event.pointerType !== "touch") showTooltip(label, event.clientX, event.clientY);
      });
      node.addEventListener("pointerleave", (event) => {
        if (event.pointerType !== "touch") hideTooltip();
      });
      node.addEventListener("pointerup", (event) => {
        if (event.pointerType === "touch") {
          if (!tooltip.hidden && tooltip.dataset.label === label) hideTooltip();
          else showTooltip(label, event.clientX, event.clientY);
        }
        touching = false;
      });
      node.addEventListener("pointercancel", () => { touching = false; });
      node.addEventListener("focus", () => {
        if (touching) return;
        const rect = node.getBoundingClientRect();
        showTooltip(label, rect.left + rect.width / 2, rect.top);
      });
      node.addEventListener("blur", hideTooltip);
    };
    const add = (parent, tag, attributes, content) => {
      const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
      for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
      if (content !== undefined) element.textContent = content;
      parent.append(element);
      return element;
    };
    const formatTick = (value, precision = 3) => value.toFixed(precision);
    const xTicks = [];
    const yTicks = [];
    for (let i = 0; i <= 4; i += 1) {
      const xValue = xMin + (xMax - xMin) * i / 4;
      const yValue = yMin + (yMax - yMin) * i / 4;
      const x = plotX(xValue);
      const y = plotY(yValue);
      add(svg, "line", { x1: x, y1: bounds.top, x2: x, y2: bounds.bottom, class: "pca-grid" });
      add(svg, "line", { x1: bounds.left, y1: y, x2: bounds.right, y2: y, class: "pca-grid" });
      xTicks.push(add(svg, "text", { x, y: bounds.bottom + 19, "text-anchor": "middle", class: "pca-tick" }, formatTick(xValue)));
      yTicks.push(add(svg, "text", { x: bounds.left - 9, y: y + 4, "text-anchor": "end", class: "pca-tick" }, formatTick(yValue)));
    }
    add(svg, "rect", { x: bounds.left, y: bounds.top, width: bounds.right - bounds.left,
      height: bounds.bottom - bounds.top, class: "pca-frame" });
    add(svg, "text", { x: (bounds.left + bounds.right) / 2, y: height - 12,
      "text-anchor": "middle", class: "pca-axis-label" }, options.pcAxes
        ? `PC${options.pcAxes[0]}` : `PC1 · ${(projection.explained[0] * 100).toFixed(1)}%`);
    add(svg, "text", { transform: `translate(17 ${(bounds.top + bounds.bottom) / 2}) rotate(-90)`,
      "text-anchor": "middle", class: "pca-axis-label" }, options.pcAxes
        ? `PC${options.pcAxes[1]}` : `PC2 · ${(projection.explained[1] * 100).toFixed(1)}%`);

    const defs = add(svg, "defs", {});
    const clipId = "pca-plot-clip";
    const clipPath = add(defs, "clipPath", { id: clipId });
    add(clipPath, "rect", { x: bounds.left, y: bounds.top,
      width: bounds.right - bounds.left, height: bounds.bottom - bounds.top });
    const viewport = add(svg, "g", { "clip-path": `url(#${clipId})` });
    const plotLayer = add(viewport, "g", { class: "pca-data-layer" });

    const colors = {
      "Türk": "#087c8c", "Türki": "#087c8c", "Türkî": "#087c8c", "Rum": "#c87525", "Slav": "#8256ad",
      "Ermeni": "#bd5063", "İran": "#587e36", "Levant": "#4f70bc",
      "Kartvel": "#956d3a", "Mezopotamya": "#737d88",
      "Osmanlı Türk": "#087c8c", "Kuzey Kafkasya": "#9c6caa",
      "Kafkas": "#956d3a", "Balkan": "#8256ad", "Levant ve Mezopotamya": "#4f70bc",
    };
    const groups = options.ungrouped ? [] :
      [...new Set(projection.points.map((point) => point.ethnicity))].sort((a, b) => a.localeCompare(b));
    const fallback = ["#228e71", "#a75d83", "#aa7731", "#657bc0"];
    const groupColor = (group) => options.ungrouped ? "#2b7a94"
      : clusterFit ? clusterColor(Number(group.slice(8)) - 1)
      : colors[group] || (isModern
      ? `hsl(${Math.round(groups.indexOf(group) * 137.5) % 360} 52% 42%)`
      : fallback[groups.indexOf(group) % fallback.length]);
    const groupPositions = new Map();
    const clusterPaths = [];
    for (const group of groups) {
      const positions = projection.points.filter((point) => point.ethnicity === group)
        .map((point) => ({ x: plotX(point.x), y: plotY(point.y) }));
      groupPositions.set(group, positions);
      if (positions.length < 2) {
        if (clusterFit && positions.length) {
          const node = add(plotLayer, "circle", { cx: positions[0].x, cy: positions[0].y,
            r: 20, fill: groupColor(group), stroke: groupColor(group), class: "pca-cluster" });
          clusterPaths.push({ node, positions, singleton: true });
        }
        continue;
      }
      const hull = window.G25PcaLayout.convexHull(positions);
      const path = hull.length === 2
        ? `M ${hull[0].x} ${hull[0].y} L ${hull[1].x} ${hull[1].y}`
        : `M ${hull.map((point) => `${point.x} ${point.y}`).join(" L ")} Z`;
      const node = add(plotLayer, "path", { d: path, fill: hull.length === 2 ? "none" : groupColor(group),
        stroke: groupColor(group), class: hull.length === 2 ? "pca-cluster-line" : "pca-cluster" });
      clusterPaths.push({ node, positions });
    }
    let neighborPairs = [];
    if (options.neighborMode === "child-local") {
      neighborPairs = window.G25PcaLayout.neighborEdges(periodReferences);
    } else if (options.neighborMode === "child-global") {
      neighborPairs = window.G25PcaLayout.neighborEdges(periodReferences,
        options.neighborGlobalRows || [], periodReferences.map((row) =>
          row[0] === "modern" ? "modern" : "ancient"));
    } else if (options.neighborMode === "pca") {
      neighborPairs = window.G25PcaLayout.neighborEdges(projection.points);
    } else if (options.neighborMode === "nearest-local" || options.neighborMode === "nearest-global") {
      const globalMode = options.neighborMode === "nearest-global";
      const candidates = globalMode ? [...periodReferences, ...(options.neighborGlobalRows || [])]
        : periodReferences;
      neighborPairs = window.G25PcaLayout.nearestConnections(periodReferences, candidates,
        options.nearestCount || 1, globalMode)
        .filter(({ to }) => to < periodReferences.length)
        .map(({ from, to }) => [from, to]);
    }
    const seenNeighborLinks = new Set();
    const uniqueNeighborPairs = neighborPairs.filter(([first, second]) => {
      const key = `${Math.min(first, second)}:${Math.max(first, second)}`;
      if (seenNeighborLinks.has(key)) return false;
      seenNeighborLinks.add(key);
      return true;
    });
    const neighborLinks = uniqueNeighborPairs.map(([first, second]) => {
      const from = projection.points[first], to = projection.points[second];
      const x1 = plotX(from.x), y1 = plotY(from.y);
      const x2 = plotX(to.x), y2 = plotY(to.y);
      const node = add(plotLayer, "line", { x1, y1, x2, y2,
        class: "pca-neighbor-link", "aria-hidden": "true" });
      return { node, x1, y1, x2, y2 };
    });
    const referenceMarkers = [];
    const customLabels = [];
    const addCustomLabel = (name, x, y) => {
      const title = name.replaceAll("_", " ");
      const displayed = title.length > 28 ? `${title.slice(0, 27)}…` : title;
      const label = add(plotLayer, "text", { x: x + 12, y: y - 10,
        class: "pca-custom-label", "aria-hidden": "true" }, displayed);
      customLabels.push({ node: label, x, y });
    };
    neighborRows.forEach((neighbor, index) => {
      const point = projection.overlays[closestOverlayRows.length + index];
      const x = plotX(point.x);
      const y = plotY(point.y);
      const custom = customEnabled && customKeys.has(populationKey(neighbor.row));
      const circle = add(plotLayer, "circle", { cx: x, cy: y, r: custom ? 7 : 4.5,
        fill: groupColor(neighbor.contributorLabel),
        class: custom ? "pca-neighbor pca-custom" : "pca-neighbor" });
      referenceMarkers.push({ node: circle, x, y });
      if (custom) addCustomLabel(point.label, x, y);
      bindTooltip(circle, `${custom ? "Custom: " : ""}${populationTooltip(point.label, neighbor.row)}`);
    });
    projection.points.forEach((point, index) => {
      if (isModern && index === highlightedIndex) return;
      const custom = customEnabled && customKeys.has(populationKey(periodReferences[index]));
      const x = plotX(point.x);
      const y = plotY(point.y);
      const circle = add(plotLayer, "circle", { cx: x, cy: y, r: custom ? 8 : 6,
        fill: groupColor(point.ethnicity), class: custom ? "pca-reference pca-custom" : "pca-reference" });
      referenceMarkers.push({ node: circle, x, y });
      if (custom) addCustomLabel(point.label, x, y);
      const cluster = clusterFit?.clusters[clusterFit.assignments[index]];
      const clusterDistance = cluster ? core.distance(periodReferences[index].slice(2), cluster.centroid) : null;
      bindTooltip(circle, `${custom ? "Custom: " : ""}${cluster
        ? `${point.label} · Cluster ${clusterFit.assignments[index] + 1} · Distance to centroid ${clusterDistance.toFixed(3)}`
        : custom || visualise ? populationTooltip(point.label, periodReferences[index]) : point.label}`);
    });
    customRows.forEach((row, index) => {
      const point = projection.overlays[baseOverlayCount + index];
      const x = plotX(point.x);
      const y = plotY(point.y);
      const circle = add(plotLayer, "circle", { cx: x, cy: y, r: 8, class: "pca-custom" });
      referenceMarkers.push({ node: circle, x, y });
      addCustomLabel(point.label, x, y);
      bindTooltip(circle, `Custom: ${populationTooltip(point.label, row)}`);
    });
    const modernMarkers = [];
    closestModern.forEach((match, index) => {
      const point = isModern && highlightedIndex >= 0
        ? projection.points[highlightedIndex] : projection.overlays[index];
      const x = plotX(point.x);
      const y = plotY(point.y);
      const custom = customEnabled && customKeys.has(populationKey(closestRows[index]));
      const triangle = add(plotLayer, "path", {
        d: `M ${x} ${y - 10} L ${x + 10} ${y + 8} L ${x - 10} ${y + 8} Z`,
        class: custom ? "pca-modern pca-custom-closest" : "pca-modern",
      });
      if (custom) addCustomLabel(point.label, x, y);
      if (options.groupStyle === "population" && highlightedIndex >= 0) {
        triangle.style.fill = groupColor(projection.points[highlightedIndex].ethnicity);
      }
      modernMarkers.push({ node: triangle, x, y });
      bindTooltip(triangle, `${custom ? "Custom · " : ""}${isModern
        ? `Closest population: ${point.label} · ${visualise ? "Distance to input" : "Distance"} ${match.distance.toFixed(3)}`
        : `#${index + 1} modern: ${point.label} · Distance ${match.distance.toFixed(3)}`}`);
    });
    const centroidMarkers = [];
    if (clusterFit) clusterFit.clusters.forEach((cluster, index) => {
      const center = projection.overlays[index];
      const x = plotX(center.x);
      const y = plotY(center.y);
      const color = clusterColor(index);
      const representative = projection.points[cluster.representativeIndex];
      const rx = plotX(representative.x);
      const ry = plotY(representative.y);
      const triangle = add(plotLayer, "path", {
        d: `M ${rx} ${ry - 12} L ${rx + 12} ${ry + 9} L ${rx - 12} ${ry + 9} Z`,
        fill: color, class: "pca-representative" });
      bindTooltip(triangle, `Closest to cluster ${index + 1} centroid: ${representative.label} · Distance ${cluster.representativeDistance.toFixed(3)}`);
      const marker = add(plotLayer, "path", {
        d: `M ${x} ${y - 6} L ${x + 6} ${y} L ${x} ${y + 6} L ${x - 6} ${y} Z`,
        stroke: color, class: "pca-centroid" });
      bindTooltip(marker, `Cluster ${index + 1} centroid · ${cluster.size} populations`);
      const label = add(plotLayer, "text", { x: x + 11, y: y - 10, fill: color,
        class: "pca-centroid-label", "aria-hidden": "true" }, `C${index + 1}`);
      centroidMarkers.push({ marker, label, triangle, x, y, rx, ry });
    });
    const targetX = projection.target ? plotX(projection.target.x) : null;
    const targetY = projection.target ? plotY(projection.target.y) : null;
    const inputLabelLine = projection.target ? add(plotLayer, "line", {
      class: "pca-input-label-line", "aria-hidden": "true" }) : null;
    const marker = projection.target ? add(plotLayer, "circle", {
      cx: targetX, cy: targetY, r: 11, class: "pca-target" }) : null;
    if (marker) bindTooltip(marker, `Input: ${projection.target.label}`);
    const groupLabels = new Map(groups.map((group) => [group,
      add(plotLayer, "text", { "text-anchor": "middle", fill: groupColor(group),
        class: "pca-group-label", "aria-hidden": "true" }, group.replaceAll("_", " "))]));
    const inputName = projection.target?.label || "Input";
    const inputLabelGroup = marker ? add(plotLayer, "g", { class: "pca-input-label", tabindex: "0",
      role: "group", "aria-roledescription": "draggable label",
      "aria-label": `${inputName}. Drag to move this label, or use arrow keys. Home resets its position.` }) : null;
    if (inputLabelGroup) add(inputLabelGroup, "title", {}, inputName);
    const inputLabelBackground = marker ? add(inputLabelGroup, "rect", { rx: 5, height: 24 }) : null;
    const inputLabel = marker ? add(inputLabelGroup, "text", { class: "pca-you-label",
      x: 8, y: 16, "aria-hidden": "true" }, inputName) : null;
    container.append(svg);
    const fitInputLabel = (maxWidth) => {
      inputLabel.textContent = inputName;
      if (inputLabel.getComputedTextLength() <= maxWidth) return inputLabel.getComputedTextLength();
      let low = 0;
      let high = inputName.length;
      while (low < high) {
        const length = Math.ceil((low + high) / 2);
        inputLabel.textContent = `${inputName.slice(0, length)}…`;
        if (inputLabel.getComputedTextLength() <= maxWidth) low = length;
        else high = length - 1;
      }
      inputLabel.textContent = `${inputName.slice(0, low)}…`;
      return inputLabel.getComputedTextLength();
    };
    const inputLabelWidth = marker ? fitInputLabel(204) + 16 : 0;
    if (inputLabelBackground) inputLabelBackground.setAttribute("width", inputLabelWidth);
    const inputLabelKey = marker ? core.formatLine(inputName, state.single.values, coordinatePrecision()) : null;
    const defaultInputLabelOffset = {
      x: bounds.right - targetX >= inputLabelWidth + 28 ? 24 : -inputLabelWidth - 24, y: -12,
    };
    let inputLabelOffset = pcaInputLabelOffsets.get(inputLabelKey) || defaultInputLabelOffset;
    let inputLabelBox = null, labelDrag = null;
    const zoomIn = $(zoomPrefix + "in");
    const zoomOut = $(zoomPrefix + "out");
    const zoomReset = $(zoomPrefix + "reset");
    const zoomLevel = $(zoomPrefix + "level");
    const center = { x: (bounds.left + bounds.right) / 2, y: (bounds.top + bounds.bottom) / 2 };
    let scale = 1;
    let panX = 0;
    let panY = 0;
    let drag = null;
    const updateZoom = () => {
      const minX = bounds.right * (1 - scale);
      const maxX = bounds.left * (1 - scale);
      const minY = bounds.bottom * (1 - scale);
      const maxY = bounds.top * (1 - scale);
      panX = Math.max(minX, Math.min(maxX, panX));
      panY = Math.max(minY, Math.min(maxY, panY));
      const screen = (point) => ({ x: point.x * scale + panX, y: point.y * scale + panY });
      const visible = (point) => point.x >= bounds.left && point.x <= bounds.right &&
        point.y >= bounds.top && point.y <= bounds.bottom;
      const tickPrecision = scale >= 8 ? 5 : scale >= 2 ? 4 : 3;
      for (let i = 0; i <= 4; i += 1) {
        const x = bounds.left + (bounds.right - bounds.left) * i / 4;
        const y = bounds.bottom - (bounds.bottom - bounds.top) * i / 4;
        const baseX = (x - panX) / scale;
        const baseY = (y - panY) / scale;
        xTicks[i].textContent = formatTick(xMin + (baseX - bounds.left) /
          (bounds.right - bounds.left) * (xMax - xMin), tickPrecision);
        yTicks[i].textContent = formatTick(yMax - (baseY - bounds.top) /
          (bounds.bottom - bounds.top) * (yMax - yMin), tickPrecision);
      }
      for (const { node, positions, singleton } of clusterPaths) {
        if (singleton) {
          const point = screen(positions[0]);
          node.setAttribute("cx", point.x);
          node.setAttribute("cy", point.y);
          continue;
        }
        const hull = window.G25PcaLayout.convexHull(positions.map(screen));
        node.setAttribute("d", hull.length === 2
          ? `M ${hull[0].x} ${hull[0].y} L ${hull[1].x} ${hull[1].y}`
          : `M ${hull.map((point) => `${point.x} ${point.y}`).join(" L ")} Z`);
      }
      for (const { node, x1, y1, x2, y2 } of neighborLinks) {
        const from = screen({ x: x1, y: y1 });
        const to = screen({ x: x2, y: y2 });
        node.setAttribute("x1", from.x);
        node.setAttribute("y1", from.y);
        node.setAttribute("x2", to.x);
        node.setAttribute("y2", to.y);
      }
      for (const { node, x, y } of referenceMarkers) {
        const point = screen({ x, y });
        node.setAttribute("cx", point.x);
        node.setAttribute("cy", point.y);
      }
      const customLabelBoxes = [];
      for (const { node, x, y } of customLabels) {
        const point = screen({ x, y });
        const labelWidth = Math.min(220, Math.max(40, node.textContent.length * 7));
        const right = point.x + labelWidth + 18 < bounds.right;
        const overlapsInput = marker && Math.hypot(point.x - (targetX * scale + panX),
          point.y - (targetY * scale + panY)) < 32;
        const below = point.y < bounds.top + 24 || overlapsInput;
        const labelX = point.x + (right ? 13 : -13);
        const labelY = point.y + (below ? 21 : -12);
        node.setAttribute("x", labelX);
        node.setAttribute("y", labelY);
        node.setAttribute("text-anchor", right ? "start" : "end");
        node.style.display = visible(point) ? "" : "none";
        if (visible(point)) customLabelBoxes.push({
          left: right ? labelX : labelX - labelWidth,
          right: right ? labelX + labelWidth : labelX,
          top: labelY - 12, bottom: labelY + 4,
        });
      }
      for (const { node, x, y } of modernMarkers) {
        const point = screen({ x, y });
        node.setAttribute("d", `M ${point.x} ${point.y - 10} L ${point.x + 10} ${point.y + 8} L ${point.x - 10} ${point.y + 8} Z`);
      }
      for (const { marker: centroid, label, triangle, x, y, rx, ry } of centroidMarkers) {
        const point = screen({ x, y });
        const representative = screen({ x: rx, y: ry });
        centroid.setAttribute("d", `M ${point.x} ${point.y - 6} L ${point.x + 6} ${point.y} L ${point.x} ${point.y + 6} L ${point.x - 6} ${point.y} Z`);
        label.setAttribute("x", point.x + 11);
        label.setAttribute("y", point.y - 10);
        label.style.display = visible(point) ? "" : "none";
        triangle.setAttribute("d", `M ${representative.x} ${representative.y - 12} L ${representative.x + 12} ${representative.y + 9} L ${representative.x - 12} ${representative.y + 9} Z`);
      }
      const occupiedLabels = [...customLabelBoxes];
      if (marker) {
        const target = screen({ x: targetX, y: targetY });
        marker.setAttribute("cx", target.x);
        marker.setAttribute("cy", target.y);
        inputLabelBox = window.G25PcaLayout.inputLabelLayout(target, inputLabelOffset,
          { width: inputLabelWidth, height: 24 }, bounds);
        inputLabelGroup.setAttribute("transform", `translate(${inputLabelBox.left} ${inputLabelBox.top})`);
        inputLabelGroup.style.display = visible(target) ? "" : "none";
        inputLabelLine.style.display = visible(target) && inputLabelBox.line ? "" : "none";
        if (inputLabelBox.line) for (const [name, value] of Object.entries(inputLabelBox.line)) {
          inputLabelLine.setAttribute(name, value);
        }
        if (visible(target)) {
          occupiedLabels.push({ left: target.x - 17, right: target.x + 17,
            top: target.y - 17, bottom: target.y + 17 });
          occupiedLabels.push(inputLabelBox);
        }
      }
      for (const { x, y } of centroidMarkers) {
        const point = screen({ x, y });
        if (visible(point)) occupiedLabels.push({ left: point.x - 20, right: point.x + 35,
          top: point.y - 24, bottom: point.y + 10 });
      }
      for (const { x, y } of modernMarkers) {
        const point = screen({ x, y });
        if (visible(point)) occupiedLabels.push({ left: point.x - 13, right: point.x + 13,
          top: point.y - 13, bottom: point.y + 11 });
      }
      for (const group of groups) {
        const node = groupLabels.get(group);
        const positions = groupPositions.get(group).map(screen).filter(visible);
        if (!positions.length) {
          node.style.display = "none";
          continue;
        }
        node.style.display = "";
        const anchorX = positions.reduce((sum, point) => sum + point.x, 0) / positions.length;
        const anchorY = positions.reduce((sum, point) => sum + point.y, 0) / positions.length;
        const labelWidth = Math.min(260, Math.max(45, node.textContent.length * 7 + 12));
        let best = null;
        for (const dy of [-15, 17, -33, 35, -51, 53]) {
          for (const dx of [0, -45, 45, -90, 90]) {
            const x = Math.max(bounds.left + labelWidth / 2 + 4,
              Math.min(bounds.right - labelWidth / 2 - 4, anchorX + dx));
            const y = Math.max(bounds.top + 16, Math.min(bounds.bottom - 5, anchorY + dy));
            const box = { left: x - labelWidth / 2, right: x + labelWidth / 2,
              top: y - 13, bottom: y + 4 };
            const overlap = occupiedLabels.reduce((sum, other) => sum +
              Math.max(0, Math.min(box.right, other.right) - Math.max(box.left, other.left)) *
              Math.max(0, Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top)), 0);
            const score = overlap * 10 + Math.hypot(x - anchorX, y - anchorY);
            if (!best || score < best.score) best = { x, y, box, score };
          }
        }
        occupiedLabels.push(best.box);
        node.setAttribute("x", best.x);
        node.setAttribute("y", best.y);
      }
      svg.classList.toggle("is-zoomed", scale > 1);
      zoomLevel.textContent = `${Math.round(scale * 100)}%`;
      zoomIn.disabled = scale >= 12;
      zoomOut.disabled = scale <= 1;
      zoomReset.disabled = scale <= 1;
    };
    const zoomAt = (factor, x, y) => {
      const next = Math.max(1, Math.min(12, scale * factor));
      panX = x - (x - panX) * next / scale;
      panY = y - (y - panY) * next / scale;
      scale = next;
      hideTooltip();
      updateZoom();
    };
    const svgPosition = (event) => {
      const rect = svg.getBoundingClientRect();
      return { x: (event.clientX - rect.left) * width / rect.width,
        y: (event.clientY - rect.top) * height / rect.height };
    };
    if (inputLabelGroup) {
      const targetPosition = () => ({ x: targetX * scale + panX, y: targetY * scale + panY });
      const labelOffset = () => {
        const target = targetPosition();
        return { x: inputLabelBox.left - target.x, y: inputLabelBox.top - target.y };
      };
      const moveLabel = (offset) => {
        inputLabelOffset = offset;
        hideTooltip();
        updateZoom();
        inputLabelOffset = labelOffset();
        pcaInputLabelOffsets.set(inputLabelKey, inputLabelOffset);
      };
      inputLabelGroup.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || event.isPrimary === false) return;
        event.preventDefault();
        event.stopPropagation();
        labelDrag = { id: event.pointerId, point: svgPosition(event), offset: labelOffset() };
        inputLabelGroup.focus({ preventScroll: true });
        inputLabelGroup.setPointerCapture(event.pointerId);
        inputLabelGroup.classList.add("is-dragging");
      });
      inputLabelGroup.addEventListener("pointermove", (event) => {
        if (!labelDrag || event.pointerId !== labelDrag.id) return;
        event.preventDefault();
        event.stopPropagation();
        const point = svgPosition(event);
        moveLabel({ x: labelDrag.offset.x + point.x - labelDrag.point.x,
          y: labelDrag.offset.y + point.y - labelDrag.point.y });
      });
      const stopLabelDrag = (event) => {
        if (!labelDrag || event.pointerId !== labelDrag.id) return;
        labelDrag = null;
        inputLabelGroup.classList.remove("is-dragging");
        if (inputLabelGroup.hasPointerCapture(event.pointerId)) inputLabelGroup.releasePointerCapture(event.pointerId);
      };
      for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
        inputLabelGroup.addEventListener(type, stopLabelDrag);
      }
      inputLabelGroup.addEventListener("keydown", (event) => {
        const steps = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
        const step = steps[event.key];
        if (!step && event.key !== "Home") return;
        event.preventDefault();
        event.stopPropagation();
        const offset = labelOffset(), amount = event.shiftKey ? 20 : 4;
        moveLabel(step ? { x: offset.x + step[0] * amount, y: offset.y + step[1] * amount }
          : defaultInputLabelOffset);
      });
    }
    const zoomButtonAnchor = () => {
      if (!marker) return center;
      const x = targetX * scale + panX;
      const y = targetY * scale + panY;
      return x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom
        ? { x, y } : center;
    };
    zoomIn.onclick = () => {
      const { x, y } = zoomButtonAnchor();
      zoomAt(1.25, x, y);
    };
    zoomOut.onclick = () => {
      const { x, y } = zoomButtonAnchor();
      zoomAt(1 / 1.25, x, y);
    };
    zoomReset.onclick = () => { scale = 1; panX = 0; panY = 0; updateZoom(); };
    svg.addEventListener("wheel", (event) => {
      const { x, y } = svgPosition(event);
      if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return;
      event.preventDefault();
      zoomAt(event.deltaY < 0 ? 1.2 : 1 / 1.2, x, y);
    }, { passive: false });
    svg.addEventListener("pointerdown", (event) => {
      if (scale <= 1 || event.button !== 0 ||
          event.target.closest(".pca-reference, .pca-neighbor, .pca-modern, .pca-target, .pca-centroid, .pca-representative, .pca-custom, .pca-input-label")) return;
      const { x, y } = svgPosition(event);
      if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      svg.setPointerCapture(event.pointerId);
      svg.classList.add("is-panning");
      event.preventDefault();
    });
    svg.addEventListener("pointermove", (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      const rect = svg.getBoundingClientRect();
      panX += (event.clientX - drag.x) * width / rect.width;
      panY += (event.clientY - drag.y) * height / rect.height;
      drag.x = event.clientX;
      drag.y = event.clientY;
      hideTooltip();
      updateZoom();
    });
    const stopDrag = (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      drag = null;
      svg.classList.remove("is-panning");
      if (svg.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId);
    };
    svg.addEventListener("pointerup", stopDrag);
    svg.addEventListener("pointercancel", stopDrag);
    updateZoom();
    for (const group of groups) {
      const item = document.createElement("span");
      item.className = "pca-legend-item";
      const swatch = document.createElement("span");
      swatch.className = "pca-legend-swatch";
      swatch.style.backgroundColor = groupColor(group);
      item.append(swatch, document.createTextNode(group.replaceAll("_", " ")));
      legend.append(item);
    }
    if (options.ungrouped) {
      const item = document.createElement("span");
      item.className = "pca-legend-item";
      const swatch = document.createElement("span");
      swatch.className = "pca-legend-swatch";
      swatch.style.backgroundColor = groupColor();
      item.append(swatch, document.createTextNode("Selected populations"));
      legend.append(item);
    }
    if (closestModern.length) {
      const modern = document.createElement("span");
      modern.className = "pca-legend-item";
      const swatch = document.createElement("span");
      swatch.className = "pca-legend-modern-swatch";
      if (options.groupStyle === "population" && highlightedIndex >= 0) {
        swatch.style.backgroundColor = groupColor(projection.points[highlightedIndex].ethnicity);
      }
      modern.append(swatch, document.createTextNode(isModern
        ? "Closest population" : `${closestModern.length} closest modern`));
      legend.append(modern);
    }
    if (customLabels.length) {
      const custom = document.createElement("span");
      custom.className = "pca-legend-item";
      const swatch = document.createElement("span");
      swatch.className = "pca-legend-custom-swatch";
      custom.append(swatch, document.createTextNode("Custom population"));
      legend.append(custom);
    }
    if (clusterFit) {
      const centroid = document.createElement("span");
      centroid.className = "pca-legend-item";
      centroid.textContent = "◇ Centroid";
      const representative = document.createElement("span");
      representative.className = "pca-legend-item";
      representative.textContent = "▲ Closest to centroid";
      legend.append(centroid, representative);
    } else if (!options.ungrouped) {
      const input = document.createElement("span");
      input.className = "pca-legend-item";
      input.textContent = `● ${inputName}`;
      legend.append(input);
    }
    return uniqueNeighborPairs;
  }

  function prepareAdmixedCopy(fit) {
    admixedOutput = core.formatLine(`${state.single.label}_admixed`, fit.values, coordinatePrecision());
    $("#copy-admixed").disabled = false;
  }

  function renderMedievalFit(fit, isModern = false, isDeepResult = false) {
    if (!core.fitMeetsMinimum(fit, state.minimumFitWeight)) {
      $("#medieval-breakdown-list").replaceChildren();
      $("#medieval-breakdown-status").textContent = "No fit meets the selected minimum component percentage.";
      $("#medieval-breakdown-distance").hidden = true;
      $("#copy-admixed").hidden = true;
      return;
    }
    prepareAdmixedCopy(fit);
    const status = $("#medieval-breakdown-status");
    const distance = $("#medieval-breakdown-distance");
    const list = $("#medieval-breakdown-list");
    status.textContent = `Estimated contributions · ${fit.groups.length} ${fit.groups.length === 1 ? "ethnicity" : "ethnicities"} · 100.0% total`;
    distance.textContent = `${isDeepResult ? "Deep fit distance" :
      isModern && state.deepAnalysis ? "Main fit distance" : "Fit distance"} ${fit.distance.toFixed(3)}`;
    toneG25Distance(distance, fit.distance);
    distance.hidden = false;
    const groupUnits = allocatePercentUnits(fit.groups.map((group) => group.weight), 1000);
    fit.groups.forEach((group, groupIndex) => {
      const details = document.createElement("details");
      details.className = "breakdown-group";
      const summary = document.createElement("summary");
      const name = document.createElement("span");
      name.className = "breakdown-name";
      name.textContent = group.ethnicity.replaceAll("_", " ");
      const share = document.createElement("strong");
      share.textContent = formatPercent(groupUnits[groupIndex]);
      const excludeGroup = excludeGroupButton(group.ethnicity, isModern ? "modern" : "medieval");
      summary.append(name, share, excludeGroup);
      const bar = document.createElement("div");
      bar.className = "breakdown-bar";
      const fill = document.createElement("span");
      fill.style.width = `${groupUnits[groupIndex] / 10}%`;
      bar.append(fill);
      const samples = document.createElement("ul");
      samples.className = "breakdown-samples";
      const sampleUnits = allocatePercentUnits(group.samples.map((sample) => sample.weight), groupUnits[groupIndex]);
      group.samples.forEach((component, sampleIndex) => {
        const item = document.createElement("li");
        const label = document.createElement("span");
        label.textContent = component.sample.replaceAll("_", " ");
        const weight = document.createElement("strong");
        weight.textContent = formatPercent(sampleUnits[sampleIndex]);
        item.append(label, weight, excludeButton({ label: isDeepResult ? component.sample : component.label,
          category: isModern ? "modern" : "medieval" }));
        samples.append(item);
      });
      details.append(summary, bar, samples);
      list.append(details);
    });
  }

  function renderDeepFit(data) {
    const pca = data.pcaId === "mixed" ? modernMixedPca
      : activeModernPcas().find((entry) => entry.id === data.pcaId);
    $("#medieval-breakdown-list").replaceChildren();
    renderMedievalFit(data.fit, true, true);
    $("#medieval-breakdown-status").textContent =
      `Deep analysis · ${data.fit.groups.length} ${data.fit.groups.length === 1 ? "group" : "groups"} · ${data.referenceCount} references`;
    const references = data.pcaId === "mixed" ? window.G25ModernPca.selectMixedDeepReferences(
      data.mainFit, activeModernPcas().map((entry) => ({ title: entry.title,
        references: allowedDeepPcaReferences(entry),
        deepMixedReferences: allowedDeepMixedPcaReferences(entry) }))) : pca ? window.G25ModernPca.selectDeepReferences(
      data.mainFit || data.fit, allowedDeepPcaReferences(pca)) : [];
    if (references.length < 3) {
      $("#medieval-pca-plot").textContent = "At least three deep references are needed for a PCA plot.";
      $("#medieval-pca-legend").replaceChildren();
      return;
    }
    $("#pca-heading-title").textContent = data.pcaId === "mixed" ? "Mixed · Deep" : `${pca.title} · Deep PCA`;
    renderMedievalPca(references, `${data.pcaId === "mixed" ? "Mixed" : pca.title} deep`, true, null, false,
      { groupStyle: data.pcaId === "mixed" ? "mixed" : "deep" });
  }

  function allocatePercentUnits(weights, totalUnits) {
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    const exact = weights.map((weight) => weight / totalWeight * totalUnits);
    const units = exact.map(Math.floor);
    const order = exact.map((value, index) => ({ index, remainder: value - units[index] }))
      .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
    const remaining = totalUnits - units.reduce((sum, value) => sum + value, 0);
    for (let i = 0; i < remaining; i += 1) units[order[i].index] += 1;
    return units;
  }

  function formatPercent(units) {
    return `${(units / 10).toFixed(1)}%`;
  }

  function renderSingleClosestTables() {
    if (!state.single || !references.length) return;
    const category = $("#analyse-match-category").value;
    const candidates = category === "all" ? references : references.filter((row) => row[0] === category);
    const closestCandidates = core.excludeTargetReferences(candidates, [state.single]);
    $("#single-ancient-matches-group").hidden = true;
    $("#actual-matches-title").textContent = `Up to ${state.closestCount} closest ${category === "all" ? "" : `${category} `}populations to ${state.single.label}`;
    renderMatchTable($("#actual-matches"), core.nearestMatches(state.single, closestCandidates, state.closestCount),
      { distanceKey: "distance", omitCategory: category !== "all" });
  }

  function renderMixtureStatus(selector, message) {
    const status = document.createElement("p");
    status.className = "mixture-status";
    status.textContent = message;
    $(selector).replaceChildren(status);
  }

  function updateStrictProgress(value, label) {
    $("#strict-four-progress-bar").value = value;
    $("#strict-four-progress-value").textContent = `${value}%`;
    $("#strict-four-progress-label").textContent = label;
  }

  function renderMixtureTable(selector, fits, count, title, emptyMessage, showWeights = false) {
    const table = document.createElement("table");
    table.className = "matches-table mixture-table";
    const head = document.createElement("thead");
    const heading = document.createElement("tr");
    for (const label of ["#", ...Array.from({ length: count }, (_, index) => `${title} ${index + 1}`), "Genetic distance (Euclidean)"]) {
      const cell = document.createElement("th");
      cell.textContent = label;
      heading.append(cell);
    }
    head.append(heading);
    table.append(head);
    const body = document.createElement("tbody");
    fits.forEach((fit, index) => {
      const row = document.createElement("tr");
      const parts = showWeights ? [...fit.parts].sort((first, second) => second.weight - first.weight) : fit.parts;
      const cells = [String(index + 1), ...parts.map((part) =>
        showWeights ? `${part.label} · ${(part.weight * 100).toFixed(1)}%`
          : part.label), fit.distance.toFixed(3)];
      cells.forEach((value, column) => {
        const cell = document.createElement("td");
        cell.textContent = value;
        if (column === cells.length - 1) toneG25Distance(cell, fit.distance);
        if (column > 0 && column <= parts.length) cell.append(excludeButton(parts[column - 1]));
        row.append(cell);
      });
      body.append(row);
    });
    if (!fits.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = count + 2;
      cell.className = "empty-matches";
      cell.textContent = emptyMessage || `At least ${count} distinct references are needed in this set.`;
      row.append(cell);
      body.append(row);
    }
    table.append(body);
    $(selector).replaceChildren(table);
  }

  function renderRelaxedTable() {
    $("#relaxed-count-value").textContent = String(state.relaxedCount);
    for (const category of ["modern", "ancient"]) {
      if (relaxedReady[category]) {
        renderMixtureTable(`#relaxed-${category}`, relaxedFits[category].slice(0, state.relaxedCount), 2, "Population",
          "No two-reference fit with two contributing populations was found.", true);
      }
    }
  }

  function renderStrictTable(kind) {
    const parent = kind === "parents";
    const count = parent ? state.strictParentCount : state.strictGrandparentCount;
    $(parent ? "#strict-parent-count-value" : "#strict-grandparent-count-value").textContent = String(count);
    if (strictReady[kind]) {
      renderMixtureTable(parent ? "#parent-estimates" : "#grandparent-estimates",
        strictFits[kind].slice(0, count), parent ? 2 : 4, parent ? "Parent" : "Grandparent",
        "No eligible modern references remain after excluding exact matches to the input.");
    }
  }

  function startMixtures(target, modernReferences, allReferences, requestId) {
    const receive = ({ kind, fits, value, message }) => {
      if (requestId !== mixtureRequest || state.mode !== 1) return;
      if (kind === "relaxedModern" || kind === "relaxedAncient") {
        const category = kind === "relaxedModern" ? "modern" : "ancient";
        relaxedFits[category] = fits;
        relaxedReady[category] = true;
        renderRelaxedTable();
        if (category === "modern") renderMixtureStatus("#relaxed-ancient", "Calculating unsupervised ancient fits…");
        else renderMixtureStatus("#parent-estimates", "Calculating strict two-way fits…");
      }
      if (kind === "strictParents") {
        strictFits.parents = fits;
        strictReady.parents = true;
        renderStrictTable("parents");
        renderMixtureStatus("#grandparent-estimates", "Building exact four-way search index…");
        updateStrictProgress(0, "Building exact four-way search index…");
      }
      if (kind === "strictProgress") {
        updateStrictProgress(value, value === 100 ? "Complete" : strictReady.grandparents
          ? "Current best fits · searching…" : value < 10
            ? "Building exact four-way search index…" : "Checking four-population combinations…");
      }
      if (kind === "strictGrandparentsUpdate") {
        strictFits.grandparents = fits;
        strictReady.grandparents = true;
        renderStrictTable("grandparents");
        $("#strict-four-progress-label").textContent = "Current best fits · searching…";
      }
      if (kind === "strictGrandparents") {
        strictFits.grandparents = fits;
        strictReady.grandparents = true;
        renderStrictTable("grandparents");
        updateStrictProgress(100, "Complete");
      }
      if (kind === "error") {
        if (!relaxedReady.modern) renderMixtureStatus("#relaxed-modern", message);
        if (!relaxedReady.ancient) renderMixtureStatus("#relaxed-ancient", message);
        renderMixtureStatus("#parent-estimates", message);
        renderMixtureStatus("#grandparent-estimates", message);
        updateStrictProgress(0, "Analysis unavailable");
      }
    };
    try {
      const source = `(${window.G25MixtureModule.toString()})(self);\n(${mixtureWorkerMain.toString()})();`;
      const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
      mixtureWorkerUrl = url;
      const worker = new Worker(url);
      mixtureWorker = worker;
      worker.onmessage = ({ data }) => {
        if (data.requestId !== mixtureRequest) return;
        receive(data);
        if (data.kind === "strictGrandparents" || data.kind === "error") {
          worker.terminate();
          if (mixtureWorker === worker) {
            URL.revokeObjectURL(mixtureWorkerUrl);
            mixtureWorker = null;
            mixtureWorkerUrl = null;
          }
        }
      };
      worker.onerror = () => {
        if (mixtureWorker !== worker) return;
        worker.terminate();
        URL.revokeObjectURL(mixtureWorkerUrl);
        mixtureWorker = null;
        mixtureWorkerUrl = null;
        receive({ kind: "error", message: "Background analysis could not start in this browser." });
      };
      worker.postMessage({ requestId, target, modernReferences, references: allReferences,
        minimumFitWeight: state.minimumFitWeight });
    } catch (error) {
      if (mixtureWorker) mixtureWorker.terminate();
      if (mixtureWorkerUrl) URL.revokeObjectURL(mixtureWorkerUrl);
      mixtureWorker = null;
      mixtureWorkerUrl = null;
      receive({ kind: "error", message: `Background analysis could not start: ${error.message}` });
    }
  }

  function renderMatches(targetComparison, selectedName, compareMode = false) {
    $("#remaining-admixture-panel").hidden = true;
    const panels = [$("#metrics-group"), $("#matches-panel"), $("#metric-controls"), $("#difference-panel"), $("#ratio-panel"), $("#d3-panel")];
    if (!targetComparison || !references.length) {
      panels.forEach((panel) => { panel.hidden = true; });
      preparedMatches = null;
      preparedContext = null;
      return;
    }
    panels.forEach((panel) => { panel.hidden = false; });
    const category = $("#match-category").value;
    const candidates = category === "all" ? references : references.filter((row) => row[0] === category);
    preparedMatches = core.prepareMatches(targetComparison.actual, targetComparison.calculated, candidates);
    preparedContext = { selectedName, compareMode };
    renderRemainingTables();
    const slider = $("#metric-limit");
    slider.max = String(preparedMatches.furthestDistance);
    slider.value = String(Math.min(state.metricLimit, Number(slider.max)));
    $("#metric-max-label").textContent = preparedMatches.furthestDistance.toFixed(3);
    renderRankedMatches();
  }

  function renderRemainingTables() {
    if (![0, 2, 4, 8].includes(state.mode) || !preparedMatches || !references.length) return;
    $("#remaining-admixture-panel").hidden = false;
    const { actual, calculated } = preparedMatches;
    const category = $("#remaining-category").value;
    const step = Number($("#remaining-step").value);
    const pool = category === "all" ? references : references.filter((row) => row[0] === category);
    const candidates = core.excludeTargetReferences(pool, [actual, calculated]);
    $("#remaining-a-title").textContent = `A: ${actual.label} ≈ % B: ${calculated.label} + remainder`;
    $("#remaining-b-title").textContent = `B: ${calculated.label} ≈ % A: ${actual.label} + remainder`;
    if (!candidates.length) {
      for (const [selector, source] of [["#remaining-a", "B"], ["#remaining-b", "A"]]) {
        renderRemainingAdmixture($(selector), [], source, "No other reference populations are available.");
      }
      return;
    }
    renderRemainingAdmixture($("#remaining-a"), core.visibleRemainingAdmixture(core.summarizeRemainingAdmixture(core.remainingAdmixture(actual, calculated, candidates, step), actual, calculated, candidates), candidates, [actual, calculated]), "B");
    renderRemainingAdmixture($("#remaining-b"), core.visibleRemainingAdmixture(core.summarizeRemainingAdmixture(core.remainingAdmixture(calculated, actual, candidates, step), calculated, actual, candidates), candidates, [actual, calculated]), "A");
  }

  function renderRemainingAdmixture(container, fits, sourceName,
    emptyMessage = "No remaining population improves on the direct A–B distance.") {
    const table = document.createElement("table");
    table.className = "matches-table";
    const head = table.createTHead().insertRow();
    for (const label of [`${sourceName} %`, "Remaining population", "Remainder %", "Fit distance"]) {
      const cell = document.createElement("th");
      cell.textContent = label;
      head.append(cell);
    }
    const body = table.createTBody();
    if (!fits.length) {
      const cell = body.insertRow().insertCell();
      cell.colSpan = 4;
      cell.className = "empty-matches";
      cell.textContent = emptyMessage;
    }
    const bestDistance = Math.min(...fits.filter((fit) => fit.best).map((fit) => fit.best.distance));
    for (const { percent, remainingPercent, best, isGroupBest } of fits) {
      const row = body.insertRow();
      if (isGroupBest) {
        row.className = "admixture-group-best-row";
        row.title = "Best fit in this consecutive population group";
      }
      if (best && best.distance === bestDistance) {
        row.classList.add("admixture-best-row");
        row.title = "Best fit in this table";
      }
      const values = [`${percent}%`, best ? `${best.label} · ${best.category}` : "No matching populations",
        `${remainingPercent}%`, best ? best.distance.toFixed(3) : "—"];
      values.forEach((value, index) => {
        const cell = row.insertCell();
        cell.textContent = value;
        if (index === 3 && best) toneG25Distance(cell, best.distance);
        if (best && value === `${best.label} · ${best.category}`) cell.append(excludeButton(best));
      });
    }
    container.replaceChildren(table);
  }

  function renderRankedMatches() {
    if (!preparedMatches) return;
    const metricLimit = Number($("#metric-limit").value);
    $("#metric-limit-value").textContent = metricLimit.toFixed(3);
    const { selectedName, compareMode } = preparedContext;
    const lists = core.rankMatches(preparedMatches, 10, metricLimit, state.closestCount, true);
    $("#actual-matches-title").textContent = compareMode
      ? `Up to ${state.closestCount} closest to A: ${preparedMatches.actual.label}`
      : `Up to ${state.closestCount} closest to entered ${selectedName}: ${preparedMatches.actual.label}`;
    $("#calculated-matches-title").textContent = compareMode
      ? `Up to ${state.closestCount} closest to B: ${preparedMatches.calculated.label}`
      : `Up to ${state.closestCount} closest to calculated ${selectedName}: ${preparedMatches.calculated.label}`;
    const comparisonKey = compareMode
      ? `A = ${preparedMatches.actual.label}. B = ${preparedMatches.calculated.label}. C = each population listed below. AC and BC are the respective distances to C.`
      : `A = entered ${selectedName}: ${preparedMatches.actual.label}. B = calculated ${selectedName}: ${preparedMatches.calculated.label}. C = each population listed below. AC and BC are the respective distances to C.`;
    document.querySelectorAll(".comparison-key").forEach((element) => { element.textContent = comparisonKey; });
    renderMatchTable($("#actual-matches"), lists.actual,
      { otherTargetName: compareMode ? "B" : `calculated ${selectedName}`, distanceKey: "ac" });
    renderMatchTable($("#calculated-matches"), lists.calculated,
      { otherTargetName: compareMode ? "A" : `entered ${selectedName}`, distanceKey: "bc" });
    const emptyMessage = `No entries have both AC and BC at or below ${metricLimit.toFixed(3)} in this reference set.`;
    renderMatchTable($("#smallest-difference"), lists.smallestDifference, { metric: "difference", emptyMessage });
    renderMatchTable($("#largest-difference"), lists.largestDifference, { metric: "difference", emptyMessage });
    renderMatchTable($("#smallest-ratio"), lists.smallestRatio, { metric: "ratio", emptyMessage });
    renderMatchTable($("#largest-ratio"), lists.largestRatio, { metric: "ratio", emptyMessage });
    renderMatchTable($("#smallest-d3"), lists.smallestD3, { metric: "d3", emptyMessage });
    renderMatchTable($("#largest-d3"), lists.largestD3, { metric: "d3", emptyMessage });
  }

  function renderMatchTable(container, matches, { otherTargetName = "", distanceKey = null, metric = null, omitCategory = false, emptyMessage = "No matching populations in this reference set." }) {
    const table = document.createElement("table");
    table.className = `matches-table${distanceKey ? " closest-table" : ""}`;
    const head = document.createElement("thead");
    const heading = document.createElement("tr");
    const headings = ["#", otherTargetName ? "Population / target" : "Population"];
    if (distanceKey) headings.push("Genetic distance");
    else headings.push("AC", "BC");
    if (metric === "difference") headings.push("AC − BC");
    if (metric === "ratio") headings.push("AC / BC");
    if (metric === "d3") headings.push("D3");
    for (const label of headings) {
      const cell = document.createElement("th");
      cell.textContent = label;
      heading.append(cell);
    }
    head.append(heading);
    table.append(head);
    const body = document.createElement("tbody");
    matches.forEach((match, index) => {
      const row = document.createElement("tr");
      if (match.category === "target") row.className = "target-row";
      const displayName = match.category === "target"
        ? `${otherTargetName}: ${match.label}` : omitCategory ? match.label : `${match.label} · ${match.category}`;
      const cells = [String(index + 1), displayName];
      if (distanceKey) cells.push(match[distanceKey].toFixed(3));
      else cells.push(match.ac.toFixed(3), match.bc.toFixed(3));
      if (metric === "difference") {
        cells.push(`${match.difference > 0 ? "+" : ""}${match.difference.toFixed(3)}`);
      }
      if (metric === "ratio") cells.push(match.ratio.toFixed(3));
      if (metric === "d3") cells.push(match.d3.toFixed(3));
      cells.forEach((text, column) => {
        const cell = document.createElement("td");
        cell.textContent = text;
        if (column === 2 || (!distanceKey && column === 3))
          toneG25Distance(cell, distanceKey ? match[distanceKey] : column === 2 ? match.ac : match.bc);
        if (column === 1) {
          cell.title = displayName;
          if (match.category !== "target") cell.append(excludeButton(match));
        }
        row.append(cell);
      });
      body.append(row);
    });
    if (!matches.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = headings.length;
      cell.className = "empty-matches";
      cell.textContent = emptyMessage;
      row.append(cell);
      body.append(row);
    }
    table.append(body);
    container.replaceChildren(table);
  }

  function renderReferences() {
    const query = normalizeSearch($("#reference-search").value);
    const category = $("#reference-category").value;
    const list = $("#reference-results");
    list.replaceChildren();
    if (!query) {
      const hint = document.createElement("div");
      hint.className = "reference-empty";
      hint.textContent = `Search ${references.length.toLocaleString()} modern and ancient references by name.`;
      list.append(hint);
      return;
    }
    let shown = 0;
    let total = 0;
    const words = query.split(/\s+/);
    for (const row of references) {
      if (category !== "all" && row[0] !== category) continue;
      const searchName = normalizeSearch(row[1]);
      if (!words.every((word) => searchName.includes(word))) continue;
      total += 1;
      if (shown >= 60) continue;
      const button = makeButton(row[1], () => setTarget({ category: row[0], label: row[1], values: row.slice(2), source: "reference" }));
      button.className = "reference-result";
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = row[0];
      button.append(badge);
      list.append(button);
      shown += 1;
    }
    if (!total) {
      const empty = document.createElement("div");
      empty.className = "reference-empty";
      empty.textContent = "No matching references. Try another name or paste a G25 row.";
      list.append(empty);
    } else if (total > shown) {
      const more = document.createElement("div");
      more.className = "reference-empty";
      more.textContent = `Showing ${shown} of ${total} matches. Refine your search to see more.`;
      list.append(more);
    }
  }

  async function copyText(text, button) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        try {
          await navigator.clipboard.writeText(text);
        } catch (_error) {
          fallbackCopy(text);
        }
      } else {
        fallbackCopy(text);
      }
      const previous = button.dataset.copyLabel || button.textContent;
      button.dataset.copyLabel = previous;
      button.textContent = "Copied!";
      window.setTimeout(() => { button.textContent = previous; }, 1400);
    } catch (error) {
      $("#result-status").textContent = `${error.message} Select and copy the row from the output box.`;
    }
  }

  function fallbackCopy(text) {
    const temporary = document.createElement("textarea");
    temporary.value = text;
    temporary.style.position = "fixed";
    temporary.style.opacity = "0";
    document.body.append(temporary);
    temporary.select();
    const copied = document.execCommand("copy");
    temporary.remove();
    if (!copied) throw new Error("Clipboard access was blocked.");
  }

  document.querySelectorAll(".mode-button").forEach((button) => {
    if (button.dataset.mode !== "family" && ![0, 1, 9, 10, 11].includes(Number(button.dataset.mode))) {
      button.hidden = true;
      return;
    }
    button.addEventListener("click", () => {
      const nextMode = button.dataset.mode === "family" ? state.familyMode : Number(button.dataset.mode);
      const input = [1, 9, 10].includes(state.mode) ? state.single
        : state.mode === 0 ? state.compare[0]
          : [2, 4, 8].includes(state.mode) ? state.offspring : null;
      if (input && nextMode !== state.mode) {
        const carried = cloneConversionItem(input);
        if ([1, 9, 10].includes(nextMode)) state.single = carried;
        else if (nextMode === 0) state.compare[0] = carried;
        else if ([2, 4, 8].includes(nextMode)) state.offspring = carried;
      }
      state.mode = nextMode;
      if (state.mode !== 10) state.deepAnalysis = false;
      render();
    });
  });
  document.querySelectorAll(".family-tab").forEach((button) => {
    button.addEventListener("click", () => {
      state.mode = Number(button.dataset.familyMode);
      render();
    });
  });
  $("#family-tabs").addEventListener("keydown", (event) => {
    const tabs = [...document.querySelectorAll(".family-tab")];
    const current = tabs.findIndex((tab) => Number(tab.dataset.familyMode) === state.mode);
    let next = current;
    if (event.key === "ArrowRight") next = (current + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (current - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    state.mode = Number(tabs[next].dataset.familyMode);
    render();
    tabs[next].focus();
  });
  $("#clear-all").addEventListener("click", () => {
    rawDataUI?.reset();
    pcaInputLabelOffsets.clear();
    state.single = null;
    visualiseLocks.clear();
    state.compare = [null, null];
    state.offspring = null;
    for (const mode of [2, 4, 8]) {
      familyLocks[mode].fill(false);
      familyReverts[mode] = null;
      state.slots[mode].fill(null);
      state.selectedIndexByMode[mode] = null;
    }
    state.metricLimit = 10;
    state.closestCount = 10;
    state.relaxedCount = 10;
    state.strictParentCount = 10;
    state.strictGrandparentCount = 10;
    state.male = false;
    state.medievalGroupLimit = 5;
    state.modernGroupLimit = "auto";
    state.modernPcaId = "auto";
    state.deepPcaId = "auto";
    state.deepAnalysis = false;
    modernMainFit = null;
    state.visualiseCategory = "modern";
    state.visualiseLimit = null;
    state.minimumFitWeight = 0;
    state.visualiseNeighborCount = 10;
    state.visualiseNeighborScope = "hide";
    state.visualiseNearestCount = 1;
    state.visualiseNeighborRankCount = 10;
    state.visualiseClustersEnabled = true;
    state.visualiseClusterK = null;
    state.visualisePcView = false;
    state.visualisePcX = 1;
    state.visualisePcY = 2;
    state.visualisePcCount = 5;
    modernMixedPca = null;
    modernMixedDirty = true;
    modernPcaFitDistances.clear();
    familyMessage = "";
    render();
  });
  for (const key of ["suggestions", "closest", "remaining", "metrics"]) {
    $("#" + key + "-accordion-toggle").addEventListener("click", () => {
      comparisonAccordionOpen[key] = !comparisonAccordionOpen[key];
      renderComparisonAccordions();
    });
  }
  $("#open-populations").addEventListener("click", () => {
    renderBlacklist();
    $("#population-panel").showModal();
    $(populationListMode === "custom" ? "#custom-paste" : "#blacklist-search").focus();
  });
  $("#close-populations").addEventListener("click", () => $("#population-panel").close());
  for (const [selector, mode] of [["#population-mode-exclude", "exclude"],
    ["#population-mode-only", "only"], ["#population-mode-custom", "custom"]]) {
    $(selector).addEventListener("click", () => {
      populationListMode = mode;
      renderBlacklist();
    });
  }
  $("#blacklist-search").addEventListener("input", renderBlacklistSearch);
  for (const [selector, category] of [["#population-add-matches", null],
    ["#population-add-modern-matches", "modern"], ["#population-add-ancient-matches", "ancient"]]) {
    $(selector).addEventListener("click", () => addMatchingPopulations(category));
  }
  $("#custom-add").addEventListener("click", addCustomReferences);
  $("#custom-convert").addEventListener("click", convertCustomReferences);
  $("#custom-paste").addEventListener("input", () => { $("#custom-convert").disabled = false; });
  $("#custom-blacklist-all").addEventListener("click", () => setAllCustomReferences(false));
  $("#custom-only-all").addEventListener("click", () => setAllCustomReferences(true));
  $("#custom-toggle").addEventListener("change", (event) => {
    customEnabled = event.currentTarget.checked;
    state.deepAnalysis = false;
    modernMainFit = null;
    modernMixedDirty = true;
    modernPcaFitDistances.clear();
    persistCustomReferences();
    updateSelectedReferences(activeReferenceRows());
    render();
  });
  $("#blacklist-clear").addEventListener("click", () => {
    blacklist.clear();
    refreshBlacklist();
  });
  $("#whitelist-clear").addEventListener("click", () => {
    whitelist.clear();
    refreshBlacklist();
  });
  $("#custom-clear").addEventListener("click", () => {
    if (!customReferences.size) return;
    const count = customReferences.size;
    for (const key of customReferences.keys()) {
      blacklist.delete(key);
      whitelist.delete(key);
    }
    customReferences.clear();
    customNativeValues.clear();
    persistCustomReferences();
    updateSelectedReferences(activeReferenceRows());
    $("#custom-status").textContent = `Deleted ${count} custom ${count === 1 ? "reference" : "references"}.`;
    refreshBlacklist();
  });
  $("#family-optimise").addEventListener("click", optimiseFamily);
  $("#male-toggle").addEventListener("change", (event) => {
    state.male = event.currentTarget.checked;
    render();
  });
  $("#medieval-group-limit").addEventListener("change", (event) => {
    state.medievalGroupLimit = Number(event.currentTarget.value);
    renderSingle();
  });
  $("#visualise-category").addEventListener("change", (event) => {
    state.visualiseCategory = event.currentTarget.value;
    visualiseLocks.clear();
    $("#visualise-lock-search").value = "";
    render();
  });
  $("#visualise-lock-search").addEventListener("input", () => {
    renderVisualiseLockSearch(references.filter((row) => row[0] === state.visualiseCategory));
  });
  $("#visualise-limit").addEventListener("change", (event) => {
    if (visualiseLocks.size > 5) {
      event.currentTarget.value = String(visualiseLocks.size);
      return;
    }
    const limit = event.currentTarget.value === "unlimited" ? null : Number(event.currentTarget.value);
    if (limit !== null && limit < visualiseLocks.size) {
      event.currentTarget.value = state.visualiseLimit === null ? "unlimited" : String(state.visualiseLimit);
      return;
    }
    state.visualiseLimit = limit;
    render();
  });
  $("#visualise-neighbor-count").addEventListener("input", (event) => {
    state.visualiseNeighborCount = Math.max(5, Math.min(100, Number(event.currentTarget.value)));
    $("#visualise-neighbor-value").textContent = String(state.visualiseNeighborCount);
    renderVisualisePca();
  });
  $("#visualise-neighbor-scope").addEventListener("change", (event) => {
    state.visualiseNeighborScope = event.currentTarget.value;
    redrawVisualiseOnlyUsePca();
  });
  $("#visualise-nearest-count").addEventListener("input", (event) => {
    state.visualiseNearestCount = Math.max(1, Math.min(10, Number(event.currentTarget.value)));
    redrawVisualiseOnlyUsePca();
  });
  $("#visualise-neighbor-rank-count").addEventListener("input", (event) => {
    state.visualiseNeighborRankCount = Math.max(5, Math.min(100, Number(event.currentTarget.value)));
    renderVisualiseNeighborRanks();
  });
  $("#visualise-cluster-toggle").addEventListener("change", (event) => {
    state.visualiseClustersEnabled = event.currentTarget.checked;
    renderVisualise();
  });
  $("#visualise-cluster-count").addEventListener("input", (event) => {
    state.visualiseClusterK = Number(event.currentTarget.value);
    renderVisualiseClusters();
  });
  $("#visualise-pc-toggle").addEventListener("change", (event) => {
    state.visualisePcView = event.currentTarget.checked;
    redrawVisualiseOnlyUsePca();
  });
  for (const axis of ["x", "y"]) {
    const select = $("#visualise-pc-" + axis);
    for (let coordinate = 1; coordinate <= 25; coordinate += 1) {
      const option = document.createElement("option");
      option.value = String(coordinate);
      option.textContent = `PC${coordinate}`;
      select.append(option);
    }
    select.addEventListener("change", (event) => {
      state[axis === "x" ? "visualisePcX" : "visualisePcY"] = Number(event.currentTarget.value);
      redrawVisualiseOnlyUsePca();
    });
  }
  $("#visualise-pc-count").addEventListener("input", (event) => {
    state.visualisePcCount = Math.max(5, Math.min(100, Number(event.currentTarget.value)));
    renderVisualisePcExtremes();
  });
  $("#modern-group-limit").addEventListener("change", (event) => {
    const limit = event.currentTarget.value === "auto" ? "auto" : Number(event.currentTarget.value);
    state.modernGroupLimit = limit;
    renderSingle();
  });
  $("#modern-deep-toggle").addEventListener("change", (event) => {
    if (event.currentTarget.checked) {
      if (!modernMainFit?.ready || !canExpandMainFit(modernMainFit.fit, modernMainFit.pcaId)) {
        event.currentTarget.checked = false;
        return;
      }
      state.deepPcaId = modernMainFit.pcaId;
    }
    state.deepAnalysis = event.currentTarget.checked;
    renderSingle();
  });
  const modernPcaChooser = $("#modern-pca-chooser");
  modernPcaChooser.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      modernPcaChooser.open = false;
      $("#modern-pca-current").focus();
      event.preventDefault();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    modernPcaChooser.open = true;
    const options = [...$("#modern-pca-options").children];
    if (!options.length) return;
    const current = options.indexOf(document.activeElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1
      : event.key === "ArrowUp" ? (current < 0 ? options.length - 1 : Math.max(0, current - 1))
        : Math.min(options.length - 1, current + 1);
    options[next].focus();
    event.preventDefault();
  });
  if (typeof document.addEventListener === "function") {
    document.addEventListener("pointerdown", (event) => {
      if (!modernPcaChooser.contains(event.target)) modernPcaChooser.open = false;
    });
  }
  function setReferenceScope(scope) {
    state.turkish = scope === "turkish";
    state.illustrative = scope === "illustrative";
    if (state.illustrative) {
      state.visualiseCategory = "modern";
      $("#suggestion-category").value = "all";
    }
    state.deepAnalysis = false;
    modernMainFit = null;
    visualiseLocks.clear();
    modernMixedPca = null;
    modernMixedDirty = true;
    modernPcaFitDistances.clear();
    state.modernPcaId = "auto";
    if (!state.turkish && (state.analysisView === "early" || state.analysisView === "late")) {
      state.analysisView = "modern";
    }
    updateSelectedReferences(activeReferenceRows(), true);
    render();
  }
  $("#turkish-toggle").addEventListener("change", (event) => {
    setReferenceScope(event.currentTarget.checked ? "turkish" : "global");
  });
  $("#illustrative-toggle").addEventListener("change", (event) => {
    setReferenceScope(event.currentTarget.checked ? "illustrative" : "global");
  });
  $("#illustrative-space").addEventListener("change", (event) => {
    state.illustrativeSpace = event.currentTarget.value;
    modernMixedPca = null;
    modernMixedDirty = true;
    modernPcaFitDistances.clear();
    modernMainFit = null;
    state.deepAnalysis = false;
    render();
  });
  $("#restrict-fitting").addEventListener("change", (event) => {
    const minimum = Number(event.currentTarget.value);
    if (![0, 0.03, 0.05, 0.1].includes(minimum)) return;
    state.minimumFitWeight = minimum;
    state.deepAnalysis = false;
    modernMainFit = null;
    modernMixedPca = null;
    modernMixedDirty = true;
    modernPcaFitDistances.clear();
    render();
  });
  const analysisTabViews = ["neolithic", "early", "late", "modern"];
  const analysisTabSelectors = ["#neolithic-tab", "#early-medieval-tab", "#late-medieval-tab", "#modern-analysis-tab"];
  for (const [index, selector] of analysisTabSelectors.entries()) {
    const view = analysisTabViews[index];
    const button = $(selector);
    button.addEventListener("click", () => {
      if (state.analysisView === view) return;
      state.analysisView = view;
      state.deepAnalysis = false;
      modernMainFit = null;
      render();
    });
    button.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const direction = event.key === "ArrowRight" ? 1 : -1;
      const visible = analysisTabSelectors.map((candidate) => $(candidate)).filter((candidate) => !candidate.hidden);
      const current = visible.indexOf(button);
      const other = visible[(current + direction + visible.length) % visible.length];
      other.click();
      other.focus();
    });
  }
  $("#reference-search").addEventListener("input", renderReferences);
  $("#reference-category").addEventListener("change", renderReferences);
  $("#remaining-step").addEventListener("change", renderRemainingTables);
  $("#remaining-category").addEventListener("change", renderRemainingTables);
  $("#analyse-match-category").addEventListener("change", renderSingleClosestTables);
  $("#match-category").addEventListener("change", render);
  $("#suggestion-category").addEventListener("change", renderSuggestionTable);
  $("#suggestion-count").addEventListener("input", (event) => {
    state.closestCount = Number(event.currentTarget.value);
    renderSuggestionTable();
  });
  $("#closest-count").addEventListener("input", (event) => {
    state.closestCount = Number(event.currentTarget.value);
    $("#closest-count-value").textContent = String(state.closestCount);
    if (state.mode === 1) renderSingleClosestTables();
    else renderRankedMatches();
  });
  $("#relaxed-count").addEventListener("input", (event) => {
    state.relaxedCount = Number(event.currentTarget.value);
    renderRelaxedTable();
  });
  $("#strict-parent-count").addEventListener("input", (event) => {
    state.strictParentCount = Number(event.currentTarget.value);
    renderStrictTable("parents");
  });
  $("#strict-grandparent-count").addEventListener("input", (event) => {
    state.strictGrandparentCount = Number(event.currentTarget.value);
    renderStrictTable("grandparents");
  });
  $("#metric-limit").addEventListener("input", () => {
    state.metricLimit = Number($("#metric-limit").value);
    renderRankedMatches();
  });
  $("#close-picker").addEventListener("click", () => picker.close());
  picker.addEventListener("close", () => { state.pickerTarget = null; });
  $("#use-pasted").addEventListener("click", () => {
    try {
      const record = core.parseLine($("#pasted-line").value);
      setTarget(record);
    } catch (error) {
      $("#paste-error").textContent = error.message;
    }
  });
  $("#copy-result").addEventListener("click", (event) => copyText(state.output, event.currentTarget));
  $("#copy-admixed").addEventListener("click", (event) => {
    if (admixedOutput) copyText(admixedOutput, event.currentTarget);
  });
  rebuildGroupExclusions();
  $("#compare-export").addEventListener("click", () => {
    const button = $("#compare-export");
    if (button.disabled || !state.compare.every(Boolean)) return;
    const status = $("#compare-export-status");
    button.disabled = true;
    try {
      const [a, b] = state.compare;
      const category = $("#match-category").value;
      const remainingCategory = $("#remaining-category").value;
      const report = window.G25ReportPdf.buildCompareReport({ a, b,
        references: category === "all" ? references : references.filter((row) => row[0] === category),
        remainingReferences: remainingCategory === "all" ? references
          : references.filter((row) => row[0] === remainingCategory),
        referenceLabel: activeReferenceLabel(), metricLimit: 10 });
      const pdf = window.G25ReportPdf.createPdf(report);
      const url = URL.createObjectURL(pdf);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${a.label}_vs_${b.label}`.replace(/[^a-zA-Z0-9_-]/g, "_") + "_compare.pdf";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent = "Compare PDF downloaded.";
    } catch (error) {
      status.textContent = `PDF export failed: ${error.message}`;
    } finally {
      button.disabled = false;
    }
  });
  const analysePdfUI = window.G25AnalysePdfUI?.init(() => ({
    target: state.single,
    references,
    referenceLabel: activeReferenceLabel(),
    minimumFitWeight: state.minimumFitWeight,
  }));
  const rawDataUI = window.G25RawDataUI?.init((sample) => {
    const profiles = Array.isArray(sample) ? sample : [sample];
    for (const profile of profiles) {
      const row = ["modern", profile.label, ...profile.values];
      const key = populationKey(row);
      customReferences.set(key, row);
      customNativeValues.delete(key);
    }
    persistCustomReferences();
    const analysisProfiles = profiles.map((profile) => {
      const g25Values = profile.values.slice();
      if (!usesIllustrativeSpace()) return { ...profile, values: g25Values };
      const values = window.G25Illustrative.toIllustrative(g25Values);
      return { ...profile, values, spaces: { g25: g25Values, illustrative: values } };
    });
    if (Array.isArray(sample)) {
      state.compare = analysisProfiles;
      state.mode = 0;
    } else {
      state.single = analysisProfiles[0];
      state.mode = 1;
    }
    state.deepAnalysis = false;
    modernMainFit = null;
    visualiseLocks.clear();
    state.modernPcaId = "auto";
    modernMixedDirty = true;
    modernMixedPca = null;
    modernPcaFitDistances.clear();
    render();
  }, () => ({ rows: allowedReferences(activeReferenceRows()),
    label: activeReferenceLabel(),
    minimumFitWeight: state.minimumFitWeight,
    space: state.illustrativeSpace }));
  render();
})();
