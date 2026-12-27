/**
 * Freesbibliotheek met instellingen per materiaal, en de voedingcalculator.
 * Alles staat in mm in localStorage; het venster toont de gekozen eenheid.
 */
const TOOL_LIBRARY_STORAGE_KEY = "gcode-tool-library";

/**
 * Voorzichtige startwaarden voor hobbymachines, als deel van de freesdiameter.
 * chip = spaandikte per snijkant, down = diepte per laag, over = stepover in %.
 * vc = snijsnelheid voor hardmetaal in m/min, vcMax = bovenkant van het gangbare bereik
 * (richtwaarden van BZT en Stepcraft; vc ligt in de middenmoot van dat bereik).
 */
const TOOL_MATERIALS = {
  softwood: { chip: 0.03, down: 0.5, over: 45, vc: 450, vcMax: 600 },
  hardwood: { chip: 0.02, down: 0.35, over: 40, vc: 375, vcMax: 500 },
  plywood: { chip: 0.03, down: 0.5, over: 45, vc: 425, vcMax: 600 },
  mdf: { chip: 0.035, down: 0.5, over: 45, vc: 450, vcMax: 600 },
  acrylic: { chip: 0.02, down: 0.3, over: 40, vc: 300, vcMax: 500 },
  hdpe: { chip: 0.03, down: 0.5, over: 45, vc: 350, vcMax: 500 },
  aluminium: { chip: 0.01, down: 0.1, over: 30, vc: 250, vcMax: 350 },
};
/**
 * Tot deze diameter groeien spaandikte en laagdiepte mee. Daarboven blijft de spaandikte gelijk en
 * neemt de diepte af, zodat de spaandoorsnede (diepte × breedte) en dus de belasting niet verder oploopt.
 */
const FULL_LOAD_DIAMETER_MM = 8;
/** HSS verdraagt minder snijsnelheid dan hardmetaal. */
const HSS_SPEED_FACTOR = 0.5;
/** Aangenomen maximum zolang het spindelbereik niet is ingevuld. */
const DEFAULT_SPINDLE_MAX_RPM = 24000;

/**
 * Aanbevolen toerental: n = vc × 1000 / (π × d), begrensd door de spindel en de maximale voeding.
 * @param {{ minRpm?: number, maxRpm?: number, maxFeedMm?: number }} [limits]
 * @returns {{ rpm: number, vc: number, target: number, limit: ""|"spindleMax"|"spindleMin"|"feed" }}
 */
function recommendRpm(tool, material, chipMm, limits = {}) {
  const base = TOOL_MATERIALS[material] ?? TOOL_MATERIALS.hardwood;
  const target = base.vc * (tool.cutter === "hss" ? HSS_SPEED_FACTOR : 1);
  const maxRpm = limits.maxRpm > 0 ? limits.maxRpm : DEFAULT_SPINDLE_MAX_RPM;
  const minRpm = limits.minRpm > 0 ? Math.min(limits.minRpm, maxRpm) : 0;
  let rpm = (target * 1000) / (Math.PI * tool.diameterMm);
  let limit = "";
  if (rpm > maxRpm) { rpm = maxRpm; limit = "spindleMax"; }
  const feedRpm = limits.maxFeedMm > 0 && chipMm > 0 ? limits.maxFeedMm / (tool.flutes * chipMm) : Infinity;
  if (rpm > feedRpm) { rpm = feedRpm; limit = "feed"; }
  rpm = Math.max(100, Math.floor(rpm / 100) * 100);
  if (rpm < minRpm) { rpm = minRpm; limit = "spindleMin"; }
  return { rpm, vc: getCuttingSpeed(rpm, tool.diameterMm), target, limit };
}

/** Snijsnelheid in m/min. */
function getCuttingSpeed(rpm, diameterMm) {
  return (Math.PI * diameterMm * rpm) / 1000;
}

/** Voeding in mm/min = toerental × snijkanten × spaandikte. */
function computeFeedMm(rpm, flutes, chipMm) {
  return rpm * flutes * chipMm;
}

/** Diep snijden voert spanen slechter af: minder spaandikte vanaf 1× de diameter, helft vanaf 3×. */
function getDepthChipFactor(stepdownMm, diameterMm) {
  const ratio = stepdownMm / diameterMm;
  if (!(ratio > 1)) return 1;
  return Math.max(0.5, 1 - 0.25 * (ratio - 1));
}

/** Startwaarden voor een frees in een materiaal. */
function suggestToolSettings(tool, material, limits) {
  const base = TOOL_MATERIALS[material] ?? TOOL_MATERIALS.hardwood;
  const round = (v, step) => Math.max(step, Math.round(v / step) * step);
  const loadDiameter = Math.min(tool.diameterMm, FULL_LOAD_DIAMETER_MM);
  const stepdownMm = round(loadDiameter * base.down * (loadDiameter / tool.diameterMm), 0.05);
  const chipMm = round(loadDiameter * base.chip * getDepthChipFactor(stepdownMm, tool.diameterMm), 0.001);
  return {
    rpm: recommendRpm(tool, material, chipMm, limits).rpm,
    chipMm,
    stepdownMm,
    stepoverPct: base.over,
  };
}

/** Alleen geldige frezen en getallen doorlaten (ook bij import uit een bestand). */
function sanitizeToolLibrary(data) {
  const num = (v, min, max) => (Number.isFinite(v) && v >= min && v <= max ? v : null);
  const materials = (Array.isArray(data?.materials) ? data.materials : [])
    .filter((m) => m && typeof m.id === "string" && typeof m.name === "string" && m.name.trim())
    .map((m) => ({ id: m.id, name: m.name.trim().slice(0, 40) }));
  const tools = (Array.isArray(data?.tools) ? data.tools : []).flatMap((tool) => {
    const diameterMm = num(tool?.diameterMm, 0.05, 200);
    if (!diameterMm || typeof tool.id !== "string") return [];
    const settings = {};
    Object.entries(tool.settings ?? {}).forEach(([material, s]) => {
      const clean = {
        rpm: num(s?.rpm, 1, 200000), chipMm: num(s?.chipMm, 0.0001, 5),
        stepdownMm: num(s?.stepdownMm, 0.001, 200), stepoverPct: num(s?.stepoverPct, 1, 100),
      };
      if (Object.values(clean).every((v) => v != null)) settings[material] = clean;
    });
    return [{
      id: tool.id,
      name: String(tool.name || "").trim().slice(0, 60) || `${diameterMm} mm`,
      type: tool.type === "vbit" ? "vbit" : "flat",
      cutter: tool.cutter === "hss" ? "hss" : "carbide",
      diameterMm,
      flutes: Math.round(num(tool.flutes, 1, 20) ?? 2),
      angle: num(tool.angle, 5, 170) ?? 60,
      tipMm: num(tool.tipMm, 0, diameterMm) ?? 0,
      settings,
    }];
  });
  return { version: 1, tools, materials };
}

function loadToolLibrary() {
  try {
    return sanitizeToolLibrary(JSON.parse(localStorage.getItem(TOOL_LIBRARY_STORAGE_KEY) || "{}"));
  } catch (_) {
    return sanitizeToolLibrary({});
  }
}

/** @returns {boolean} false als de browser niet wil opslaan */
function saveToolLibrary(library) {
  try {
    localStorage.setItem(TOOL_LIBRARY_STORAGE_KEY, JSON.stringify(library));
    return true;
  } catch (_) {
    return false;
  }
}

/** Voeg een geïmporteerde bibliotheek toe; zelfde id = vervangen. */
function mergeToolLibrary(imported) {
  const current = loadToolLibrary();
  const incoming = sanitizeToolLibrary(imported);
  const merge = (a, b) => [...a.filter((x) => !b.some((y) => y.id === x.id)), ...b];
  return saveToolLibrary({ version: 1, tools: merge(current.tools, incoming.tools), materials: merge(current.materials, incoming.materials) });
}

/** Venster en keuzelijsten koppelen. */
function initToolLibraryUI() {
  const el = (id) => document.getElementById(id);
  const overlay = el("tool-library-overlay");
  const toolSelect = el("tool-select");
  const materialSelect = el("material-select");
  if (!overlay || !toolSelect || !materialSelect) return;
  let editingId = "";
  let applying = false;
  let autoRpm = true; // false zodra je zelf een toerental invult of een opgeslagen waarde ziet

  const unit = () => getDisplayUnit();
  const show = (mm, digits) => String(Number(fromMm(mm, unit()).toFixed(digits + (unit() === "inch" ? 1 : 0))));
  const readMm = (id) => toMm(toNumber(el(id).value), unit());
  const limits = () => ({
    minRpm: toNumber(el("spindle-min-rpm")?.value),
    maxRpm: toNumber(el("spindle-max-rpm")?.value),
    maxFeedMm: readMm("machine-max-feed"),
  });
  const status = (text, isError = false) => {
    el("tl-status").textContent = text;
    el("tl-status").classList.toggle("tl-status--error", isError);
  };

  function fillSelect(select, options, value) {
    select.replaceChildren(...options.map(([v, label]) => {
      const option = document.createElement("option");
      option.value = v;
      option.textContent = label;
      return option;
    }));
    select.value = options.some(([v]) => v === value) ? value : options[0][0];
  }

  function renderSelects() {
    const library = loadToolLibrary();
    const materials = [
      ...Object.keys(TOOL_MATERIALS).map((id) => [id, t(`material.${id}`)]),
      ...library.materials.map((m) => [m.id, m.name]),
    ];
    let stored = "";
    try { stored = localStorage.getItem("gcode-material") || ""; } catch (_) {}
    fillSelect(materialSelect, materials, materialSelect.value || stored);
    fillSelect(el("tl-material"), materials, el("tl-material").value || materialSelect.value);
    const tools = library.tools.map((tool) => [tool.id, tool.name]);
    fillSelect(toolSelect, [["", t("tools.none")], ...tools], toolSelect.value);
    fillSelect(el("tl-tool"), [["", t("tools.new")], ...tools], editingId);
  }

  function readTool() {
    const type = el("tl-type").value === "vbit" ? "vbit" : "flat";
    const diameterMm = readMm("tl-diameter");
    const tip = readMm("tl-tip");
    return {
      type,
      cutter: el("tl-cutter").value === "hss" ? "hss" : "carbide",
      name: el("tl-name").value.trim(),
      diameterMm,
      flutes: Math.round(toNumber(el("tl-flutes").value)),
      angle: toNumber(el("tl-angle").value),
      tipMm: type === "vbit" && Number.isFinite(tip) ? tip : 0,
    };
  }

  function readSettings() {
    return {
      rpm: toNumber(el("tl-rpm").value),
      chipMm: readMm("tl-chip"),
      stepdownMm: readMm("tl-stepdown"),
      stepoverPct: toNumber(el("tl-stepover").value),
    };
  }

  const isValidTool = (tool) => tool.diameterMm > 0 && tool.flutes >= 1
    && (tool.type !== "vbit" || (tool.angle >= 5 && tool.angle <= 170 && tool.tipMm >= 0 && tool.tipMm < tool.diameterMm));
  const isValidSettings = (s) => s.rpm > 0 && s.chipMm > 0 && s.stepdownMm > 0 && s.stepoverPct >= 1 && s.stepoverPct <= 100;

  function renderFeed() {
    const tool = readTool();
    const s = readSettings();
    document.querySelectorAll(".tl-vbit-only").forEach((row) => row.classList.toggle("hidden", tool.type !== "vbit"));
    const ok = tool.flutes >= 1 && s.rpm > 0 && s.chipMm > 0;
    const feed = ok ? computeFeedMm(s.rpm, tool.flutes, s.chipMm) : NaN;
    const feedUnit = unit() === "inch" ? "in/min" : "mm/min";
    el("tl-feed").textContent = ok ? `${formatFeedrateForGcode(feed, unit() === "inch")} ${feedUnit}` : "-";
    const maxFeed = readMm("machine-max-feed");
    let hint = "";
    const material = el("tl-material").value;
    const known = tool.diameterMm > 0 && tool.flutes >= 1;
    const advice = known ? recommendRpm(tool, material, s.chipMm, limits()) : null;
    if (advice) {
      let text = t("tools.rpmAdvice", { rpm: advice.rpm, vc: Math.round(advice.vc) });
      if (advice.limit) text += ` ${t(`tools.rpmLimit.${advice.limit}`, { vc: Math.round(advice.target) })}`;
      if (!TOOL_MATERIALS[material]) text += ` ${t("tools.rpmCustomMaterial")}`;
      const base = TOOL_MATERIALS[material] ?? TOOL_MATERIALS.hardwood;
      const maxSpeed = base.vcMax * (tool.cutter === "hss" ? HSS_SPEED_FACTOR : 1);
      if (s.rpm > 0 && getCuttingSpeed(s.rpm, tool.diameterMm) > maxSpeed * 1.02) {
        hint = t("tools.rpmTooHigh", { vc: Math.round(getCuttingSpeed(s.rpm, tool.diameterMm)), max: maxSpeed });
      }
      el("tl-rpm-advice").textContent = text;
    } else {
      el("tl-rpm-advice").textContent = "";
    }
    el("tl-rpm-use-btn").disabled = !advice || advice.rpm === s.rpm;
    const feedTooHigh = ok && maxFeed > 0 && feed > maxFeed + 1;
    if (feedTooHigh) {
      hint = `${hint} ${t("tools.aboveMaxFeed", { max: show(maxFeed, 0), rpm: Math.floor(maxFeed / (tool.flutes * s.chipMm) / 100) * 100 })}`.trim();
    } else if (!hint && tool.diameterMm > 0 && s.stepdownMm > tool.diameterMm) {
      hint = t("tools.deepCut", { pct: Math.round((1 - getDepthChipFactor(s.stepdownMm, tool.diameterMm)) * 100) });
    }
    el("tl-feed-hint").textContent = hint;
  }

  function showSettings(s) {
    el("tl-rpm").value = String(s.rpm);
    el("tl-chip").value = show(s.chipMm, 4);
    el("tl-stepdown").value = show(s.stepdownMm, 2);
    el("tl-stepover").value = String(s.stepoverPct);
    renderFeed();
  }

  /** Opgeslagen waarden voor dit materiaal, anders een startwaarde. */
  function showForMaterial() {
    const saved = loadToolLibrary().tools.find((tool) => tool.id === editingId)?.settings[el("tl-material").value];
    const tool = readTool();
    autoRpm = !saved;
    if (saved) showSettings(saved);
    else if (tool.diameterMm > 0 && tool.flutes >= 1) showSettings(suggestToolSettings(tool, el("tl-material").value, limits()));
    status(saved ? "" : t("tools.suggested"));
  }

  function openTool(id) {
    editingId = id;
    const saved = loadToolLibrary().tools.find((tool) => tool.id === id);
    const tool = saved ?? {
      name: "", type: "flat", cutter: "carbide", flutes: 2, angle: 60, tipMm: 0,
      diameterMm: toMm(toNumber(el("tool-diameter").value), unit()) || 6,
    };
    el("tl-tool").value = saved ? id : "";
    el("tl-name").value = tool.name;
    el("tl-type").value = tool.type;
    el("tl-cutter").value = tool.cutter;
    el("tl-diameter").value = show(tool.diameterMm, 3);
    el("tl-flutes").value = String(tool.flutes);
    el("tl-angle").value = String(tool.angle);
    el("tl-tip").value = show(tool.tipMm, 3);
    el("tl-delete-btn").disabled = !saved;
    showForMaterial();
  }

  function setField(id, value) {
    const field = el(id);
    if (!field || field.disabled) return;
    if (field.type === "checkbox") field.checked = value;
    else field.value = value;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /** Zet frees en snijwaarden in het formulier. Vergrendelde velden (latere stappen) blijven staan. */
  function applyToForm(tool, s) {
    applying = true;
    const inch = unit() === "inch";
    if (!isChainBaselineLocked()) {
      setField("tool-diameter", show(tool.diameterMm, 3));
      setField("spindle-speed-enabled", true);
      setField("spindle-speed", String(s.rpm));
    }
    if (tool.type === "vbit") {
      setField("vbit-angle", String(tool.angle));
      setField("vbit-tip", show(tool.tipMm, 3));
    }
    setField("feedrate", String(formatFeedrateForGcode(computeFeedMm(s.rpm, tool.flutes, s.chipMm), inch)));
    const depth = toMm(toNumber(el("total-depth").value), unit());
    const layered = depth > s.stepdownMm + 1e-6;
    setField("multiple-depths", layered);
    // De schakelaar vult zelf een standaard stepdown in (na deze beurt); daarna pas onze waarde.
    if (layered) setTimeout(() => setField("stepdown", show(s.stepdownMm, 2)), 0);
    const percent = document.querySelector('input[name="stepover-unit"][value="percent"]');
    if (percent && !percent.checked) percent.click();
    setField("stepover", String(s.stepoverPct));
    applying = false;
  }

  function applySelected() {
    const tool = loadToolLibrary().tools.find((item) => item.id === toolSelect.value);
    if (!tool) return;
    applyToForm(tool, tool.settings[materialSelect.value] ?? suggestToolSettings(tool, materialSelect.value, limits()));
  }

  function storeMaterial() {
    try { localStorage.setItem("gcode-material", materialSelect.value); } catch (_) {}
  }

  toolSelect.addEventListener("change", applySelected);
  materialSelect.addEventListener("change", () => { storeMaterial(); applySelected(); });
  // Zelf een andere diameter invullen = niet meer de gekozen frees.
  el("tool-diameter").addEventListener("input", () => { if (!applying) toolSelect.value = ""; });

  el("tool-library-btn").addEventListener("click", () => {
    renderSelects();
    el("tl-material").value = materialSelect.value;
    openTool(toolSelect.value);
    overlay.classList.remove("hidden");
  });
  const close = () => overlay.classList.add("hidden");
  el("tl-close-btn").addEventListener("click", close);
  overlay.addEventListener("click", (ev) => { if (ev.target === overlay) close(); });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") close(); });

  el("tl-tool").addEventListener("change", () => openTool(el("tl-tool").value));
  el("tl-material").addEventListener("change", showForMaterial);
  el("tl-suggest-btn").addEventListener("click", () => {
    const tool = readTool();
    if (!isValidTool(tool)) { status(t("tools.invalid"), true); return; }
    autoRpm = true;
    showSettings(suggestToolSettings(tool, el("tl-material").value, limits()));
    status(t("tools.suggested"));
  });
  /** Neem het aanbevolen toerental over; de voeding rekent mee. */
  function useRecommendedRpm() {
    const tool = readTool();
    if (!(tool.diameterMm > 0) || !(tool.flutes >= 1)) return;
    el("tl-rpm").value = String(recommendRpm(tool, el("tl-material").value, readMm("tl-chip"), limits()).rpm);
    autoRpm = true;
    renderFeed();
  }
  el("tl-rpm-use-btn").addEventListener("click", useRecommendedRpm);
  el("tl-rpm").addEventListener("input", () => { autoRpm = false; });
  // Zolang je zelf geen toerental invult, beweegt het mee met frees en spaandikte.
  ["tl-cutter", "tl-flutes", "tl-diameter", "tl-chip"].forEach((id) => el(id).addEventListener("change", () => { if (autoRpm) useRecommendedRpm(); }));
  ["tl-type", "tl-cutter", "tl-diameter", "tl-flutes", "tl-angle", "tl-tip", "tl-rpm", "tl-chip", "tl-stepdown", "tl-stepover"]
    .forEach((id) => el(id).addEventListener("input", renderFeed));
  // Nieuwe frees: startwaarden meebewegen met de diameter zolang er niets is opgeslagen.
  el("tl-diameter").addEventListener("change", () => {
    if (editingId) return;
    const ownRpm = autoRpm ? null : el("tl-rpm").value;
    showForMaterial();
    if (ownRpm) { el("tl-rpm").value = ownRpm; autoRpm = false; renderFeed(); }
  });

  el("tl-add-material-btn").addEventListener("click", () => {
    const name = window.prompt(t("tools.materialPrompt"))?.trim();
    if (!name) return;
    const library = loadToolLibrary();
    const id = `custom-${Date.now().toString(36)}`;
    library.materials.push({ id, name: name.slice(0, 40) });
    if (!saveToolLibrary(library)) { status(t("tools.saveFailed"), true); return; }
    renderSelects();
    el("tl-material").value = id;
    showForMaterial();
  });

  /** @returns {object|null} de opgeslagen frees */
  function saveCurrent() {
    const tool = readTool();
    const settings = readSettings();
    if (!isValidTool(tool) || !isValidSettings(settings)) { status(t("tools.invalid"), true); return null; }
    const library = loadToolLibrary();
    const existing = library.tools.find((item) => item.id === editingId);
    const saved = {
      ...tool,
      id: existing?.id ?? `tool-${Date.now().toString(36)}`,
      name: tool.name || `${tool.type === "vbit" ? `V ${tool.angle}°` : "Ø"} ${show(tool.diameterMm, 3)} ${unit() === "inch" ? "in" : "mm"} ${tool.flutes}F`,
      settings: { ...(existing?.settings ?? {}), [el("tl-material").value]: settings },
    };
    if (existing) library.tools[library.tools.indexOf(existing)] = saved;
    else library.tools.push(saved);
    if (!saveToolLibrary(library)) { status(t("tools.saveFailed"), true); return null; }
    editingId = saved.id;
    renderSelects();
    el("tl-name").value = saved.name;
    el("tl-delete-btn").disabled = false;
    status(t("tools.saved"));
    return saved;
  }

  el("tl-save-btn").addEventListener("click", saveCurrent);
  el("tl-use-btn").addEventListener("click", () => {
    const tool = readTool();
    const settings = readSettings();
    if (!isValidTool(tool) || !isValidSettings(settings)) { status(t("tools.invalid"), true); return; }
    applyToForm(tool, settings);
    materialSelect.value = el("tl-material").value;
    storeMaterial();
    toolSelect.value = editingId;
    close();
  });
  el("tl-delete-btn").addEventListener("click", () => {
    const library = loadToolLibrary();
    const tool = library.tools.find((item) => item.id === editingId);
    if (!tool || !window.confirm(t("tools.deleteConfirm", { name: tool.name }))) return;
    library.tools = library.tools.filter((item) => item !== tool);
    saveToolLibrary(library);
    editingId = "";
    renderSelects();
    openTool("");
  });

  document.addEventListener("languagechange", renderSelects);
  document.addEventListener("toollibrarychange", renderSelects);
  document.addEventListener("unitchange", () => { if (!overlay.classList.contains("hidden")) openTool(editingId); });
  renderSelects();
}
