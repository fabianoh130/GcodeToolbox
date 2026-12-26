/**
 * Gebieden met eilanden: pockets en V-carve.
 * Een gebied = { outer: punten[], holes: punten[][] }, alle contouren gesloten (eerste punt = laatste punt).
 */
const REGION_SCALE = 10000;

/** Verdeel losse contouren in gebieden: even nesting = buitenrand, oneven = eiland (blijft staan). */
function buildRegions(contours) {
  const items = contours
    .filter((c) => c.length >= 4 && Math.abs(polygonSignedArea2(c)) > 1e-6)
    .map((path) => ({ path, area: Math.abs(polygonSignedArea2(path)) }));
  items.forEach((item) => {
    item.parents = items.filter((other) => other !== item && other.area > item.area && isPointInContour(item.path[0], other.path));
  });
  return items
    .filter((item) => item.parents.length % 2 === 0)
    .map((item) => ({
      outer: item.path,
      holes: items
        .filter((hole) => hole.parents.length === item.parents.length + 1 && hole.parents.includes(item))
        .map((hole) => hole.path),
    }));
}

function isPointInRegion(p, region) {
  return isPointInContour(p, region.outer) && !region.holes.some((hole) => isPointInContour(p, hole));
}

function regionToClipper(region) {
  const toPath = (points, ccw) => {
    const path = points.slice(0, -1).map((p) => ({ X: Math.round(p.x * REGION_SCALE), Y: Math.round(p.y * REGION_SCALE) }));
    if (ClipperLib.Clipper.Orientation(path) !== ccw) path.reverse();
    return path;
  };
  return ClipperLib.Clipper.CleanPolygons([toPath(region.outer, true), ...region.holes.map((hole) => toPath(hole, false))], 0.002 * REGION_SCALE)
    .filter((path) => path.length >= 3);
}

function clipperToRegions(tree) {
  const fromPath = (path) => {
    const points = path.map((p) => ({ x: p.X / REGION_SCALE, y: p.Y / REGION_SCALE, z: 0 }));
    points.push({ ...points[0] });
    return points;
  };
  return ClipperLib.JS.PolyTreeToExPolygons(tree)
    .filter((ex) => ex.outer.length >= 3)
    .map((ex) => ({ outer: fromPath(ex.outer), holes: ex.holes.filter((h) => h.length >= 3).map(fromPath) }));
}

/** Gebied `distance` mm naar binnen; kan verdwijnen of in delen uiteenvallen. @returns gebieden[] */
function insetRegion(region, distance) {
  const offset = new ClipperLib.ClipperOffset(2, 0.005 * REGION_SCALE);
  offset.AddPaths(regionToClipper(region), ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const tree = new ClipperLib.PolyTree();
  offset.Execute(tree, -distance * REGION_SCALE);
  return clipperToRegions(tree);
}

/** `region` min alle `others`, die eerst `grow` mm groter worden gemaakt (scherpe hoeken blijven scherp). */
function subtractRegions(region, others, grow) {
  const offset = new ClipperLib.ClipperOffset(4, 0.005 * REGION_SCALE);
  others.forEach((other) => offset.AddPaths(regionToClipper(other), ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon));
  const grown = new ClipperLib.Paths();
  offset.Execute(grown, grow * REGION_SCALE);
  const clipper = new ClipperLib.Clipper();
  clipper.AddPaths(regionToClipper(region), ClipperLib.PolyType.ptSubject, true);
  clipper.AddPaths(grown, ClipperLib.PolyType.ptClip, true);
  const tree = new ClipperLib.PolyTree();
  clipper.Execute(ClipperLib.ClipType.ctDifference, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return clipperToRegions(tree);
}

/** Alle ringen om een gebied leeg te frezen, van binnen naar buiten. */
function pocketRingsForRegion(region, stepover, toolRadius) {
  const rings = [];
  const stack = [region];
  while (stack.length > 0) {
    if (rings.length >= MAX_POCKET_RINGS) throw new Error(t("error.tooManyRings"));
    const current = stack.pop();
    rings.push(current.outer, ...current.holes);
    const children = insetRegion(current, stepover);
    // Bij een grote stepover kan tussen of naast de ringen een strook blijven staan: die apart nalopen.
    const reach = toolRadius * 0.95;
    if (stepover > reach) {
      insetRegion(current, reach)
        .flatMap((extra) => subtractRegions(extra, children, stepover - reach))
        .filter((rest) => Math.abs(polygonSignedArea2(rest.outer)) / 2 > 0.02 * toolRadius * toolRadius)
        .forEach((rest) => rings.push(rest.outer, ...rest.holes));
    }
    stack.push(...children);
  }
  return rings.reverse();
}

/** Begin een gesloten ring op het punt dat het dichtst bij `from` ligt. */
function rotateRingToNearest(ring, from) {
  let best = { d: Infinity, i: 0, p: ring[0] };
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i];
    const b = ring[i + 1];
    const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const f = len2 > 0 ? Math.max(0, Math.min(1, ((from.x - a.x) * (b.x - a.x) + (from.y - a.y) * (b.y - a.y)) / len2)) : 0;
    const p = { x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y), z: 0 };
    const d = Math.hypot(p.x - from.x, p.y - from.y);
    if (d < best.d) best = { d, i, p };
  }
  const open = ring.slice(0, -1);
  return [best.p, ...open.slice(best.i + 1), ...open.slice(0, best.i + 1), { ...best.p }];
}

/** Mag de frees op diepte recht van a naar b? Alleen kort en binnen het toegestane gebied. */
function canLinkInRegion(a, b, region, maxLength) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length > maxLength) return false;
  const n = Math.ceil(length / 0.2);
  for (let i = 1; i < n; i++) {
    if (!isPointInRegion({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }, region)) return false;
  }
  return true;
}

function retractTo(moves, safeZ) {
  const last = moves[moves.length - 1];
  if (last && last.z < safeZ - 1e-6) moves.push({ x: last.x, y: last.y, z: safeZ, type: "rapid" });
}

/**
 * Frees ringen op één diepte. Blijft waar dat kan op diepte tussen de ringen; de ramp volgt de ring zelf,
 * zodat de insteek nooit in de wand of een eiland komt.
 */
function appendRegionRings(moves, rings, region, depthZ, cutParams, entryMethod, safeZ, maxLink) {
  const leadIn = Math.max(0, cutParams.leadInAboveMm ?? 2);
  let down = false;
  rings.forEach((original) => {
    const last = moves[moves.length - 1];
    const ring = last ? rotateRingToNearest(original, last) : original;
    const start = ring[0];
    if (down && canLinkInRegion(last, start, region, maxLink)) {
      moves.push({ x: start.x, y: start.y, z: depthZ, type: "cut" });
    } else {
      retractTo(moves, safeZ);
      const length = ring.reduce((sum, p, i) => (i ? sum + distance2D(ring[i - 1], p) : 0), 0);
      if (entryMethod === EntryMethod.RAMP && length > 0.5) {
        moves.push({ x: start.x, y: start.y, z: safeZ, type: "rapid" });
        moves.push({ x: start.x, y: start.y, z: Math.min(leadIn, safeZ), type: "rapid" });
        const drop = Math.min(leadIn, safeZ) - depthZ;
        const rampLength = drop / Math.tan(degToRad(cutParams.rampAngleMax || 3));
        const laps = Math.max(1, Math.ceil(rampLength / length));
        const feedrateMmMin = computeEntryFeedrateMm(cutParams);
        let done = 0;
        for (let lap = 0; lap < laps; lap++) {
          for (let i = 1; i < ring.length; i++) {
            done += distance2D(ring[i - 1], ring[i]);
            moves.push({ x: ring[i].x, y: ring[i].y, z: depthZ + drop * (1 - Math.min(1, done / (laps * length))), type: "cut", feedrateMmMin });
          }
        }
        moves[moves.length - 1].z = depthZ;
      } else {
        addLayerForPath(moves, [start], depthZ, cutParams, false, EntryMethod.PLUNGE, true, safeZ);
      }
    }
    for (let i = 1; i < ring.length; i++) moves.push({ x: ring[i].x, y: ring[i].y, z: depthZ, type: "cut" });
    down = true;
  });
}

/** Volledige pocket voor geïmporteerde contouren, met eilanden. */
function appendRegionPockets(moves, contours, depths, cutParams, entryMethod, safeZ) {
  const toolRadius = cutParams.toolDiameter / 2;
  const finish = cutParams.finishingPassEnabled && cutParams.finishingPassDistance > 0 ? cutParams.finishingPassDistance : 0;
  const areas = buildRegions(contours).flatMap((region) => insetRegion(region, toolRadius));
  if (areas.length === 0) throw new Error(t("error.dxfNoPocketableContours"));
  const maxLink = Math.max(cutParams.stepover * 1.6, toolRadius * 0.5);
  areas.forEach((area) => {
    const rough = finish > 0 ? insetRegion(area, finish) : [];
    const roughAreas = rough.length ? rough : [area];
    const jobs = roughAreas.map((r) => ({ region: r, rings: pocketRingsForRegion(r, cutParams.stepover, toolRadius) }));
    depths.forEach((depthZ) => {
      jobs.forEach(({ region, rings }) => appendRegionRings(moves, rings, region, depthZ, cutParams, entryMethod, safeZ, maxLink));
    });
    if (finish > 0) {
      const start = moves.length;
      [area.outer, ...area.holes].forEach((ring) => appendRegionRings(moves, [ring], area, depths[depths.length - 1], cutParams, entryMethod, safeZ, 0));
      const feed = (cutParams.feedrate * (cutParams.finishingPassSpeedOverridePct || 100)) / 100;
      moves.slice(start).forEach((m) => { if (m.type === "cut" && !m.feedrateMmMin) m.feedrateMmMin = feed; });
    }
    retractTo(moves, safeZ);
  });
}

// ---------------------------------------------------------------- V-carve

/** Diepte (positief) waarop een V-frees een halve breedte `halfWidth` precies vult. */
function vBitDepth(halfWidth, angleDeg, tipDiameter) {
  return Math.max(0, (halfWidth - tipDiameter / 2) / Math.tan(degToRad(angleDeg / 2)));
}

/** 3D-lijn vereenvoudigen (Douglas-Peucker). */
function simplify3D(points, tolerance) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const a = points[i];
    const d = { x: points[j].x - a.x, y: points[j].y - a.y, z: points[j].z - a.z };
    const len2 = d.x * d.x + d.y * d.y + d.z * d.z;
    let worst = tolerance;
    let index = -1;
    for (let k = i + 1; k < j; k++) {
      const p = points[k];
      const f = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y + (p.z - a.z) * d.z) / len2)) : 0;
      const dist = Math.hypot(p.x - a.x - f * d.x, p.y - a.y - f * d.y, p.z - a.z - f * d.z);
      if (dist > worst) { worst = dist; index = k; }
    }
    if (index > 0) { keep[index] = 1; stack.push([i, index], [index, j]); }
  }
  return points.filter((_, k) => keep[k]);
}

function distanceToRegionEdge(p, region) {
  let best = Infinity;
  [region.outer, ...region.holes].forEach((contour) => {
    for (let i = 1; i < contour.length; i++) {
      const a = contour[i - 1];
      const dx = contour[i].x - a.x;
      const dy = contour[i].y - a.y;
      const len2 = dx * dx + dy * dy;
      const f = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
      const ex = p.x - a.x - f * dx;
      const ey = p.y - a.y - f * dy;
      best = Math.min(best, ex * ex + ey * ey);
    }
  });
  return Math.sqrt(best);
}

/**
 * Middenlijn van een gebied met de afstand tot de rand (`r`), via het Voronoi-diagram van randpunten.
 * @returns {{ x:number, y:number, r:number }[][]} lijnen
 */
function medialAxis(region, spacing) {
  const sites = [];
  [region.outer, ...region.holes].forEach((contour, contourIndex) => {
    const first = sites.length;
    const n = contour.length - 1;
    for (let i = 0; i < n; i++) {
      const prev = contour[(i + n - 1) % n];
      const a = contour[i];
      const b = contour[i + 1];
      const turn = Math.abs(Math.atan2(
        (a.x - prev.x) * (b.y - a.y) - (a.y - prev.y) * (b.x - a.x),
        (a.x - prev.x) * (b.x - a.x) + (a.y - prev.y) * (b.y - a.y)
      ));
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / spacing));
      for (let k = 0; k < steps; k++) {
        sites.push({ x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps, contourIndex, corner: k === 0 && turn > 0.4 });
      }
    }
    const count = sites.length - first;
    for (let i = first; i < sites.length; i++) sites[i].next = first + ((i - first + 1) % count);
  });
  const delaunay = new Delaunator(Float64Array.from(sites.flatMap((s) => [s.x, s.y])));
  const { triangles, halfedges } = delaunay;
  const count = triangles.length / 3;
  const nodes = [];
  for (let k = 0; k < count; k++) {
    const [a, b, c] = [triangles[3 * k], triangles[3 * k + 1], triangles[3 * k + 2]].map((i) => sites[i]);
    const bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y;
    const det = 2 * (bx * cy - by * cx);
    const ux = (cy * (bx * bx + by * by) - by * (cx * cx + cy * cy)) / det;
    const uy = (bx * (cx * cx + cy * cy) - cx * (bx * bx + by * by)) / det;
    const p = { x: a.x + ux, y: a.y + uy, r: Math.hypot(ux, uy), corner: [a, b, c].find((s) => s.corner) };
    p.inside = Number.isFinite(p.x) && Number.isFinite(p.y) && isPointInRegion(p, region);
    nodes.push(p);
  }
  // Samenvallende knopen (punten op één cirkel) samenvoegen, zodat lijnen aaneengesloten blijven.
  const ids = new Map();
  const nodeId = (k) => {
    const key = `${Math.round(nodes[k].x * 2000)},${Math.round(nodes[k].y * 2000)}`;
    if (!ids.has(key)) ids.set(key, k);
    return ids.get(key);
  };
  const links = new Map();
  const addLink = (a, b) => {
    if (!links.has(a)) links.set(a, new Set());
    if (!links.has(b)) links.set(b, new Set());
    links.get(a).add(b);
    links.get(b).add(a);
  };
  for (let e = 0; e < halfedges.length; e++) {
    const o = halfedges[e];
    if (o <= e) continue;
    const k1 = Math.floor(e / 3), k2 = Math.floor(o / 3);
    if (!nodes[k1].inside || !nodes[k2].inside) continue;
    const pi = triangles[e], qi = triangles[e % 3 === 2 ? e - 2 : e + 1];
    const p = sites[pi], q = sites[qi];
    if (p.next === qi || q.next === pi) continue; // buurpunten op dezelfde rand
    // Alleen lijnen waar twee duidelijk verschillende randen even ver weg liggen (> 40 graden).
    if (Math.hypot(p.x - q.x, p.y - q.y) < 0.68 * Math.min(nodes[k1].r, nodes[k2].r)) continue;
    const a = nodeId(k1), b = nodeId(k2);
    if (a === b) continue;
    // Tussenpunten: halverwege kan de rand dichterbij zijn dan aan beide uiteinden.
    const steps = Math.ceil(Math.hypot(nodes[a].x - nodes[b].x, nodes[a].y - nodes[b].y) / spacing);
    let from = a;
    for (let i = 1; i < steps; i++) {
      const x = nodes[a].x + ((nodes[b].x - nodes[a].x) * i) / steps;
      const y = nodes[a].y + ((nodes[b].y - nodes[a].y) * i) / steps;
      nodes.push({ x, y, r: Math.min(Math.hypot(x - p.x, y - p.y), Math.hypot(x - q.x, y - q.y)) });
      addLink(from, nodes.length - 1);
      from = nodes.length - 1;
    }
    addLink(from, b);
  }
  // Uiteinden doortrekken tot in de scherpe hoek.
  [...links.keys()].forEach((k) => {
    const node = nodes[k];
    if (links.get(k).size === 1 && node.corner && node.r < 3 * spacing) {
      nodes.push({ x: node.corner.x, y: node.corner.y, r: 0 });
      addLink(k, nodes.length - 1);
    }
  });
  if (links.size === 0) {
    const inside = nodes.filter((n) => n.inside);
    if (!inside.length) return [];
    const deepest = inside.reduce((a, b) => (b.r > a.r ? b : a));
    return [[{ x: deepest.x, y: deepest.y, r: distanceToRegionEdge(deepest, region) }]];
  }
  const lines = [];
  const walk = (start) => {
    const line = [nodes[start]];
    let current = start;
    let previous = null;
    while (links.get(current)?.size) {
      const options = [...links.get(current)];
      const heading = previous == null ? null
        : Math.atan2(nodes[current].y - nodes[previous].y, nodes[current].x - nodes[previous].x);
      const bend = (k) => heading == null ? 0
        : 1 - Math.cos(Math.atan2(nodes[k].y - nodes[current].y, nodes[k].x - nodes[current].x) - heading);
      const next = options.reduce((a, b) => (bend(b) < bend(a) ? b : a));
      links.get(current).delete(next);
      links.get(next).delete(current);
      line.push(nodes[next]);
      previous = current;
      current = next;
    }
    if (line.length > 1) lines.push(line);
  };
  [...links.keys()].filter((k) => links.get(k).size === 1).forEach(walk);
  links.forEach((_, k) => { while (links.get(k).size) walk(k); });
  // Afstand tot de echte rand: de randpunten zelf liggen iets uit elkaar.
  return lines.map((line) => line.map(({ x, y, r }) => ({ x, y, r: Math.min(r, distanceToRegionEdge({ x, y }, region)) })));
}

/**
 * V-carve: diepte volgt de breedte. Breder dan de V-frees op maximale diepte aankan = vlakke bodem.
 * @returns {{ flat: boolean }}
 */
function appendVCarve(moves, contours, cutParams, safeZ, detailMm) {
  const { vBitAngle, vBitTip, toolDiameter, totalDepth, stepdown } = cutParams;
  const tan = Math.tan(degToRad(vBitAngle / 2));
  // Nooit dieper dan de snijkant van de frees breed is.
  const maxDepth = Math.min(totalDepth, (toolDiameter - vBitTip) / 2 / tan);
  const maxRadius = vBitTip / 2 + maxDepth * tan;
  const spacing = Math.max(0.04, Math.min(0.4, detailMm));
  // Ribbels in de vlakke bodem blijven zo ongeveer 0,2 mm hoog, los van de hoek van de frees.
  const flatStep = Math.max(vBitTip * 0.7, Math.min(0.5, Math.max(0.1, 0.4 * tan)));
  const leadIn = Math.max(0, cutParams.leadInAboveMm ?? 2);
  const entryFeed = computeEntryFeedrateMm(cutParams);
  const passes = Math.max(1, Math.ceil(maxDepth / stepdown - 1e-9));
  let flat = false;

  const lines = [];
  const flats = [];
  buildRegions(contours).forEach((region) => {
    medialAxis(region, spacing).forEach((line) => {
      // Ver binnen de vlakke bodem is de middenlijn overbodig; net erover blijft hij staan,
      // zodat een smalle strook die tussen de ringen wegvalt toch op diepte komt.
      let part = [];
      const flush = () => { if (part.length > 1 || (line.length === 1 && part.length)) lines.push(part); part = []; };
      line.forEach((p) => {
        // Te breed (vlakke bodem) of smaller dan de punt van de frees: niet snijden.
        if (p.r > maxRadius + flatStep || (vBitTip > 0 && p.r <= vBitTip / 2)) flush();
        else part.push(p);
      });
      flush();
    });
    insetRegion(region, maxRadius).forEach((area) => {
      flat = true;
      flats.push({ area, rings: pocketRingsForRegion(area, flatStep, flatStep / 2) });
    });
  });
  const depthLines = lines.map((line) =>
    simplify3D(line.map((p) => ({ x: p.x, y: p.y, z: -Math.min(maxDepth, vBitDepth(p.r, vBitAngle, vBitTip)) })), 0.004));

  for (let pass = 1; pass <= passes; pass++) {
    const floor = pass === passes ? -maxDepth : -pass * stepdown;
    const done = -(pass - 1) * stepdown;
    flats.forEach(({ area, rings }) => appendRegionRings(moves, rings, area, floor, cutParams, EntryMethod.PLUNGE, safeZ, flatStep * 2));
    // Delen die in een vorige laag al op diepte zijn, overslaan.
    let todo = [];
    depthLines.forEach((line) => {
      if (pass === 1) { todo.push(line); return; }
      let part = [];
      line.forEach((p, i) => {
        const needed = p.z < done - 1e-6 || (line[i - 1]?.z < done - 1e-6) || (line[i + 1]?.z < done - 1e-6);
        if (needed) part.push(p);
        else { if (part.length > 1) todo.push(part); part = []; }
      });
      if (part.length > 1 || (line.length === 1 && part.length)) todo.push(part);
    });
    while (todo.length) {
      const last = moves[moves.length - 1] ?? { x: 0, y: 0 };
      let best = { d: Infinity };
      todo.forEach((line, i) => {
        [false, true].forEach((reverse) => {
          const p = reverse ? line[line.length - 1] : line[0];
          const d = Math.hypot(p.x - last.x, p.y - last.y);
          if (d < best.d - 1e-9) best = { d, i, reverse };
        });
      });
      let [line] = todo.splice(best.i, 1);
      if (best.reverse) line = line.slice().reverse();
      const at = (p) => Math.max(p.z, floor);
      if (!(best.d < 1e-3 && last.type === "cut" && Math.abs(last.z - at(line[0])) < 1e-3)) {
        retractTo(moves, safeZ);
        moves.push({ x: line[0].x, y: line[0].y, z: safeZ, type: "rapid" });
        moves.push({ x: line[0].x, y: line[0].y, z: Math.min(leadIn, safeZ), type: "rapid" });
        moves.push({ x: line[0].x, y: line[0].y, z: at(line[0]), type: "cut", feedrateMmMin: entryFeed });
      }
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1];
        const b = line[i];
        // Knikpunt waar de lijn onder de laagdiepte duikt, anders zou de frees te ondiep blijven.
        if ((a.z < floor) !== (b.z < floor) && Math.abs(a.z - b.z) > 1e-9) {
          const f = (floor - a.z) / (b.z - a.z);
          moves.push({ x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y), z: floor, type: "cut" });
        }
        moves.push({ x: b.x, y: b.y, z: at(b), type: "cut" });
      }
    }
    retractTo(moves, safeZ);
  }
  return { flat };
}
