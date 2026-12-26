/**
 * Materiaal, meerdere stuks en controle vóór download. Werkt op de complete job (alle stappen samen).
 */

/** Materiaal, aantallen en machinebereik uit het formulier, in mm (leeg veld = null). */
function readJobSettings() {
  const unit = getDisplayUnit();
  const el = (id) => document.getElementById(id);
  const mm = (id) => {
    const v = toNumber(el(id)?.value);
    return Number.isFinite(v) && v > 0 ? toMm(v, unit) : null;
  };
  const int = (id) => Math.max(1, Math.floor(toNumber(el(id)?.value) || 1));
  const gap = toNumber(el("copies-gap")?.value);
  return {
    stockX: mm("stock-length"),
    stockY: mm("stock-width"),
    stockThickness: mm("stock-thickness"),
    stockOrigin: el("stock-origin")?.value || "same",
    copies: el("copies-mode")?.value || "off",
    countX: int("copies-x"),
    countY: int("copies-y"),
    gap: Number.isFinite(gap) && gap >= 0 ? toMm(gap, unit) : 0,
    machineX: mm("machine-size-x"),
    machineY: mm("machine-size-y"),
    machineZ: mm("machine-size-z"),
  };
}

/** Materiaalblok in dezelfde coördinaten als het toolpath, of null zonder afmetingen. */
function getStockBox(job, originParams) {
  if (!job.stockX || !job.stockY) return null;
  const origin = job.stockOrigin === "same" ? originParams.xyOrigin : job.stockOrigin;
  const right = origin === XYOrigin.BOTTOM_RIGHT || origin === XYOrigin.TOP_RIGHT;
  const top = origin === XYOrigin.TOP_LEFT || origin === XYOrigin.TOP_RIGHT;
  const minX = origin === XYOrigin.CENTER ? -job.stockX / 2 : right ? -job.stockX : 0;
  const minY = origin === XYOrigin.CENTER ? -job.stockY / 2 : top ? -job.stockY : 0;
  const topZ = getStockTopZ(originParams);
  return {
    minX, maxX: minX + job.stockX, minY, maxY: minY + job.stockY,
    topZ, bottomZ: job.stockThickness ? topZ - job.stockThickness : null,
  };
}

function getStockTopZ(originParams) {
  return (originParams.zOrigin === ZOrigin.STOCK_BOTTOM ? originParams.stockThickness || 0 : 0) + (originParams.zOffset || 0);
}

/** Bereik van alle snijbewegingen, inclusief de breedte van de frees. */
function getCutBounds(steps) {
  const b = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  steps.forEach(({ toolpath, params }) => {
    const r = params.cutParams.isEngraving || params.cutParams.vBitAngle ? 0 : params.cutParams.toolDiameter / 2;
    toolpath.moves.forEach((m) => {
      if (m.type !== "cut") return;
      b.minX = Math.min(b.minX, m.x - r);
      b.maxX = Math.max(b.maxX, m.x + r);
      b.minY = Math.min(b.minY, m.y - r);
      b.maxY = Math.max(b.maxY, m.y + r);
    });
  });
  return b;
}

/** Verschuivingen per kopie. */
function getCopyOffsets(steps, job) {
  const b = getCutBounds(steps);
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  const pitchX = w + job.gap;
  const pitchY = h + job.gap;
  let { countX, countY } = job;
  let startX = 0;
  let startY = 0;
  const { originParams } = steps[0].params;
  if (job.copies === "fill") {
    const stock = getStockBox(job, originParams);
    if (!stock) throw new Error(t("error.copiesNeedStock"));
    countX = Math.floor((job.stockX + job.gap + 1e-6) / pitchX);
    countY = Math.floor((job.stockY + job.gap + 1e-6) / pitchY);
    if (countX < 1 || countY < 1) throw new Error(t("error.copiesDoNotFit"));
    startX = (stock.minX + stock.maxX) / 2 - (countX * pitchX - job.gap) / 2 - b.minX;
    startY = (stock.minY + stock.maxY) / 2 - (countY * pitchY - job.gap) / 2 - b.minY;
  } else {
    // Het hele blok houdt hetzelfde nulpunt als één stuk.
    const origin = originParams.xyOrigin;
    if (origin === XYOrigin.CENTER) {
      startX = (-(countX - 1) * pitchX) / 2;
      startY = (-(countY - 1) * pitchY) / 2;
    }
    if (origin === XYOrigin.BOTTOM_RIGHT || origin === XYOrigin.TOP_RIGHT) startX = -(countX - 1) * pitchX;
    if (origin === XYOrigin.TOP_LEFT || origin === XYOrigin.TOP_RIGHT) startY = -(countY - 1) * pitchY;
  }
  if (countX * countY > 500) throw new Error(t("error.copiesTooMany"));
  const offsets = [];
  for (let j = 0; j < countY; j++) {
    for (let k = 0; k < countX; k++) {
      const i = j % 2 ? countX - 1 - k : k; // slingerend: kortere verplaatsingen
      offsets.push({ dx: startX + i * pitchX, dy: startY + j * pitchY });
    }
  }
  return offsets;
}

/** Herhaal elke stap voor alle kopieën. Eerst stap 1 op alle stukken, dan stap 2, enzovoort. */
function applyCopies(steps, job) {
  if (job.copies === "off") return { steps, count: 1 };
  const offsets = getCopyOffsets(steps, job);
  const shiftPath = (path, o) => path.map((p) => ({ ...p, x: p.x + o.dx, y: p.y + o.dy }));
  const result = steps.map(({ toolpath, params }) => {
    const { moves } = toolpath;
    const pauseIndex = moves.findIndex((m) => m.type === "pause");
    // Supportgaten: eerst alle gaten in alle stukken, dan één pauze, dan pas de rest.
    const segments = pauseIndex < 0 ? [moves] : [moves.slice(0, pauseIndex), moves.slice(pauseIndex + 1)];
    const top = moves.reduce((z, m) => Math.max(z, m.z), -Infinity);
    const out = [];
    let newPauseIndex = null;
    segments.forEach((segment, s) => {
      if (s === 1) {
        const p = moves[pauseIndex];
        retractTo(out, top);
        out.push({ ...p, type: "rapid", z: top });
        newPauseIndex = out.length;
        out.push({ ...p });
      }
      offsets.forEach((o) => {
        retractTo(out, top);
        segment.forEach((m) => out.push({ ...m, x: m.x + o.dx, y: m.y + o.dy }));
      });
    });
    const next = { ...toolpath, moves: out };
    if (toolpath.resultPaths) next.resultPaths = offsets.flatMap((o) => toolpath.resultPaths.map((p) => shiftPath(p, o)));
    if (toolpath.resultPathsWithDepth) {
      next.resultPathsWithDepth = offsets.flatMap((o) => toolpath.resultPathsWithDepth.map((item) => ({ ...item, path: shiftPath(item.path, o) })));
    }
    const paths = next.resultPaths ?? next.resultPathsWithDepth?.map((item) => item.path);
    if (paths) next.resultBounds = computeBoundsFromPaths(paths);
    if (toolpath.dxfSupportHolePoints) next.dxfSupportHolePoints = offsets.flatMap((o) => shiftPath(toolpath.dxfSupportHolePoints, o));
    if (newPauseIndex != null) next.dxfSupportPauseIndex = newPauseIndex;
    return { toolpath: next, params };
  });
  return { steps: result, count: offsets.length };
}

/**
 * Hoogtekaart van het materiaal: speelt de job af en meldt elke G0 die door nog aanwezig materiaal gaat.
 * @returns {{ hits: number, firstMove: number|null }}
 */
function findRapidCollisions(steps, stock, topZ) {
  const cut = getCutBounds(steps);
  if (!Number.isFinite(cut.minX)) return { hits: 0, firstMove: null };
  // Zonder afmetingen: ga uit van materiaal onder het hele freesgebied.
  const box = stock ?? cut;
  const minRadius = Math.min(...steps.map(({ params }) => params.cutParams.toolDiameter / 2));
  const cell = Math.max(0.1, minRadius / 5, (box.maxX - box.minX) / 500, (box.maxY - box.minY) / 500);
  const nx = Math.ceil((box.maxX - box.minX) / cell) + 1;
  const ny = Math.ceil((box.maxY - box.minY) / cell) + 1;
  const height = new Float32Array(nx * ny).fill(topZ);
  const Z_TOL = 0.02;
  let hits = 0;
  let firstMove = null;
  let moveIndex = 0;
  let pos = null;
  steps.forEach(({ toolpath, params }) => {
    const { cutParams, shape } = params;
    const v = cutParams.vBitAngle ? { tip: cutParams.vBitTip / 2, tan: Math.tan(degToRad(cutParams.vBitAngle / 2)) } : null;
    const radius = cutParams.isEngraving ? 0.25 : cutParams.toolDiameter / 2;
    // Draadfrezen gebeurt in een voorgeboord gat dat hier niet bekend is.
    const skip = shape === ShapeType.THREAD_MILLING;
    /** Voor elke cel onder de frees: fn(index, hoogte van de snijkant) */
    const underTool = (x, y, z, r, fn) => {
      const x0 = Math.max(0, Math.ceil((x - r - box.minX) / cell));
      const x1 = Math.min(nx - 1, Math.floor((x + r - box.minX) / cell));
      const y0 = Math.max(0, Math.ceil((y - r - box.minY) / cell));
      const y1 = Math.min(ny - 1, Math.floor((y + r - box.minY) / cell));
      for (let j = y0; j <= y1; j++) {
        const dy = box.minY + j * cell - y;
        for (let i = x0; i <= x1; i++) {
          const dx = box.minX + i * cell - x;
          const d2 = dx * dx + dy * dy;
          if (d2 > r * r) continue;
          const edge = v ? z + Math.max(0, Math.sqrt(d2) - v.tip) / v.tan : z;
          if (fn(j * nx + i, edge)) return true;
        }
      }
      return false;
    };
    toolpath.moves.forEach((m) => {
      const index = moveIndex++;
      const from = pos ?? { x: m.x, y: m.y, z: m.z };
      pos = { x: m.x, y: m.y, z: m.z };
      if (skip || m.type === "pause") return;
      const lowest = Math.min(from.z, m.z);
      if (lowest >= topZ - Z_TOL) return;
      const n = Math.max(1, Math.ceil(Math.hypot(m.x - from.x, m.y - from.y) / cell), Math.ceil((v ? Math.abs(m.z - from.z) : 0) / 0.5));
      if (m.type === "cut") {
        for (let k = 0; k <= n; k++) {
          const f = k / n;
          underTool(from.x + (m.x - from.x) * f, from.y + (m.y - from.y) * f, from.z + (m.z - from.z) * f, radius + cell * 0.5, (i, z) => {
            if (z < height[i]) height[i] = z;
            return false;
          });
        }
        return;
      }
      // Recht omhoog trekken kan nooit door materiaal gaan.
      if (Math.hypot(m.x - from.x, m.y - from.y) < 1e-6 && m.z >= from.z) return;
      const checkRadius = Math.max(cell * 0.5, radius - cell);
      let hit = false;
      for (let k = 0; k <= n && !hit; k++) {
        const f = k / n;
        hit = underTool(from.x + (m.x - from.x) * f, from.y + (m.y - from.y) * f, from.z + (m.z - from.z) * f, checkRadius, (i, z) => height[i] > z + Z_TOL + (v ? cell / v.tan : 0));
      }
      if (hit) {
        hits++;
        if (firstMove == null) firstMove = index;
      }
    });
  });
  return { hits, firstMove };
}

/**
 * Alle controles op de complete job.
 * @returns {{ level: "ok"|"info"|"warning"|"error", text: string }[]}
 */
function checkJob(steps, job) {
  const results = [];
  const add = (level, key, vars) => results.push({ level, text: t(key, vars) });
  const unit = getDisplayUnit();
  const len = (mm) => `${Number(fromMm(mm, unit).toFixed(unit === "inch" ? 3 : 1))} ${unit === "inch" ? "in" : "mm"}`;
  const { originParams } = steps[0].params;
  const topZ = getStockTopZ(originParams);
  const stock = getStockBox(job, originParams);

  const { hits, firstMove } = findRapidCollisions(steps, stock, topZ);
  if (hits > 0) add("error", "check.rapidHit", { n: hits, line: getGcodeLineForMove(firstMove) + 1 });
  else add("ok", "check.rapidOk");

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  steps.forEach(({ toolpath }) => toolpath.moves.forEach((m) => {
    minX = Math.min(minX, m.x); maxX = Math.max(maxX, m.x);
    minY = Math.min(minY, m.y); maxY = Math.max(maxY, m.y);
    minZ = Math.min(minZ, m.z); maxZ = Math.max(maxZ, m.z);
  }));

  if (job.stockThickness) {
    const below = topZ - job.stockThickness - minZ;
    if (below > 0.5) add("error", "check.depthThrough", { d: len(below) });
    else if (below > 1e-3) add("warning", "check.depthThrough", { d: len(below) });
    else add("ok", "check.depthOk");
  } else {
    add("info", "check.depthUnknown");
  }

  if (stock) {
    // Vlakken mag bewust over de rand; de rest van de vorm moet op het materiaal passen.
    const parts = steps.filter(({ params }) => params.shape !== ShapeType.FACING);
    let over = 0;
    parts.forEach((step) => {
      const b = step.toolpath.resultBounds ?? getCutBounds([step]);
      over = Math.max(over, stock.minX - b.minX, b.maxX - stock.maxX, stock.minY - b.minY, b.maxY - stock.maxY);
    });
    if (over > 0.01) add("error", "check.stockOutside", { d: len(over) });
    else add("ok", "check.stockOk");
  } else {
    add("info", "check.stockUnknown");
  }

  const ranges = [["X", maxX - minX, job.machineX], ["Y", maxY - minY, job.machineY], ["Z", maxZ - minZ, job.machineZ]];
  const known = ranges.filter(([, , max]) => max);
  known.filter(([, need, max]) => need > max + 1e-6)
    .forEach(([axis, need, max]) => add("error", "check.machineOutside", { axis, need: len(need), max: len(max) }));
  if (!known.length) add("info", "check.machineUnknown");
  else if (known.every(([, need, max]) => need <= max + 1e-6)) add("ok", "check.machineOk");

  const vCarveSteps = steps.filter(({ params }) => params.cutParams.vBitAngle).length;
  if (vCarveSteps > 0 && vCarveSteps < steps.length) add("warning", "check.vBitMixed");
  return results;
}

/** Teken het materiaalblok in de preview. */
function drawStockBox(ctx, stock, projectPoint, toCanvas, center, depthScale, viewMode) {
  const corners = getStockCorners(stock).map((p) =>
    toCanvas(projectPoint(p.x - center.x, p.y - center.y, (center.z - p.z) * depthScale)));
  const trace = (indices) => {
    ctx.beginPath();
    indices.forEach((c, i) => (i ? ctx.lineTo(corners[c].x, corners[c].y) : ctx.moveTo(corners[c].x, corners[c].y)));
    ctx.closePath();
  };
  ctx.save();
  ctx.fillStyle = "rgba(202, 138, 4, 0.10)";
  ctx.strokeStyle = "rgba(180, 120, 20, 0.75)";
  ctx.lineWidth = 1.5;
  const side = viewMode === PreviewViewMode.FRONT ? [0, 1, 5, 4] : viewMode === PreviewViewMode.SIDE ? [0, 3, 7, 4] : [0, 1, 2, 3];
  trace(side);
  ctx.fill();
  ctx.stroke();
  if (viewMode === PreviewViewMode.ISO && stock.bottomZ != null) {
    trace([4, 5, 6, 7]);
    ctx.stroke();
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(corners[i].x, corners[i].y);
      ctx.lineTo(corners[i + 4].x, corners[i + 4].y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function getStockCorners(stock) {
  const bottomZ = stock.bottomZ ?? stock.topZ;
  return [stock.topZ, bottomZ].flatMap((z) => [
    { x: stock.minX, y: stock.minY, z }, { x: stock.maxX, y: stock.minY, z },
    { x: stock.maxX, y: stock.maxY, z }, { x: stock.minX, y: stock.maxY, z },
  ]);
}
