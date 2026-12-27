#!/usr/bin/env node
/**
 * Regressietests op de gegenereerde G-code. Geen browser of npm-pakketten nodig.
 * Run: node scripts/test-gcode.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const ROOT = path.join(__dirname, "..");
const store = {};
const ctx = vm.createContext({
  console, setTimeout, clearTimeout, atob,
  localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
  document: { readyState: "loading", addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
  navigator: { userAgent: "node", appName: "" },
});
ctx.window = ctx;
ctx.self = ctx;
["vendor/dxf-parser.js", "vendor/clipper.js", "vendor/opentype.min.js", "vendor/delaunator.min.js", "translations.js", "font-base64.js",
  "toolpath-regions.js", "job-check.js", "tool-library.js", "main.js"].forEach((f) =>
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, { filename: f }));
const call = (name, ...args) => vm.runInContext(name, ctx)(...args);

// ---------- hulpjes ----------
function params(over = {}) {
  const cut = {
    toolDiameter: 6, totalDepth: 6, stepdown: 6, stepover: 3, feedrate: 800, entryFeedrateMm: 264, safeHeight: 10, leadInAboveMm: 2,
    finishingPassEnabled: false, finishingPassDistance: 0, finishingPassSpeedOverridePct: 100, finishingPassOverlap: 0,
    entrySpeedUnit: "percent", entrySpeedValue: 33, plungePeckDepthMm: 1, plungePeckRetractMm: 1, entryMethod: "plunge", rampAngleMax: 3,
    ...over.cut,
  };
  return {
    shape: "circle", operation: "pocket", shapeParams: { type: "circle", diameter: 50 }, contourType: "outside", letterMode: "outline",
    facingMode: "full", facingDirection: "x", facingFinishMode: "off", tabs: { enabled: false }, ...over,
    cutParams: cut,
    originParams: { xyOrigin: "center", zOrigin: "stock_top", zOffset: 0, originOffsetX: 0, originOffsetY: 0, ...over.origin },
  };
}
const job = (...list) => call("jobToolpathsToGcode", list.map((p) => ({ toolpath: call("generateToolpath", p), params: p })));
function vector(dxf, over = {}) {
  const contours = call("parseDxfToContours", dxf);
  assert(contours.length > 0, "geen contouren");
  return params({ shape: "vector_import", shapeParams: { type: "vector" }, dxfContours: contours, origin: { xyOrigin: "bottom_left" }, ...over });
}
/** Volledig pad inclusief bogen, als dichte puntenreeks. */
function trace(gcode) {
  const pts = [];
  let x = null, y = null, z = null, f = null;
  let radiusError = 0;
  gcode.split("\n").forEach((line) => {
    const code = line.replace(/\(.*\)/, "");
    const g = code.match(/^G([0123])\b/);
    if (!g) return;
    const w = (k) => { const m = code.match(new RegExp(`${k}(-?[\\d.]+)`)); return m ? Number(m[1]) : null; };
    const nx = w("X") ?? x, ny = w("Y") ?? y, nz = w("Z") ?? z;
    f = w("F") ?? f;
    const type = Number(g[1]);
    if (type >= 2) {
      const cx = x + w("I"), cy = y + w("J");
      const r0 = Math.hypot(x - cx, y - cy);
      radiusError = Math.max(radiusError, Math.abs(r0 - Math.hypot(nx - cx, ny - cy)));
      const a0 = Math.atan2(y - cy, x - cx);
      let d = Math.atan2(ny - cy, nx - cx) - a0;
      if (type === 3 && d <= 0) d += 2 * Math.PI;
      if (type === 2 && d >= 0) d -= 2 * Math.PI;
      const n = Math.max(2, Math.ceil(Math.abs(d) * r0 / 0.1));
      for (let k = 1; k <= n; k++) pts.push({ x: cx + r0 * Math.cos(a0 + d * k / n), y: cy + r0 * Math.sin(a0 + d * k / n), z: nz, type, f });
    } else if (x != null && nx != null) {
      const n = Math.max(1, Math.ceil(Math.hypot(nx - x, ny - y) / 0.1));
      for (let k = 1; k <= n; k++) pts.push({ x: x + (nx - x) * k / n, y: y + (ny - y) * k / n, z: z + (nz - z) * k / n, type, f, xy: Math.hypot(nx - x, ny - y) > 1e-6 });
    } else pts.push({ x: nx, y: ny, z: nz, type, f });
    x = nx; y = ny; z = nz;
  });
  return { pts, radiusError };
}
function cutBounds(gcode) {
  const c = trace(gcode).pts.filter((p) => p.type > 0 && p.x != null);
  return [Math.min(...c.map((p) => p.x)), Math.max(...c.map((p) => p.x)), Math.min(...c.map((p) => p.y)), Math.max(...c.map((p) => p.y))];
}
const near = (a, b, tol = 0.02) => a.forEach((v, i) => assert(Math.abs(v - b[i]) <= tol, `${a.map((n) => n.toFixed(3))} != ${b}`));
const minZ = (gcode) => Math.min(...trace(gcode).pts.filter((p) => p.z != null).map((p) => p.z));
function assertRapidsAbove(gcode, top) {
  (gcode.match(/^G0 Z(-?[\d.]+)$/gm) || []).forEach((l) => assert(Number(l.slice(4)) > top, `${l} onder bovenkant ${top}`));
  trace(gcode).pts.filter((p) => p.type === 0 && p.xy).forEach((p) => assert(p.z > top, `G0 zijwaarts op Z${p.z}`));
}
// DXF-bouwstenen
const ent = (type, codes) => `0\n${type}\n8\n0\n${codes.map(([c, v]) => `${c}\n${v}\n`).join("")}`;
const dxf = (body, header = "") => `${header}0\nSECTION\n2\nENTITIES\n${body}0\nENDSEC\n0\nEOF\n`;
const line = (a, b, c, d) => ent("LINE", [[10, a], [20, b], [11, c], [21, d]]);
const arc = (x, y, r, s, e) => ent("ARC", [[10, x], [20, y], [40, r], [50, s], [51, e]]);
const circle = (x, y, r) => ent("CIRCLE", [[10, x], [20, y], [40, r]]);
const lw = (pts, closed = 1) => ent("LWPOLYLINE", [[90, pts.length], [70, closed], ...pts.flatMap(([x, y, b]) => [[10, x], [20, y], ...(b ? [[42, b]] : [])])]);
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const roundedRect = line(5, 0, 45, 0) + arc(45, 25, 5, 0, 90) + line(50, 25, 50, 5) + arc(45, 5, 5, 270, 0)
  + line(45, 30, 5, 30) + arc(5, 25, 5, 90, 180) + line(0, 25, 0, 5) + arc(5, 5, 5, 180, 270);
const dumbbell = [[0, 0], [30, 0], [30, 13], [50, 13], [50, 0], [80, 0], [80, 30], [50, 30], [50, 17], [30, 17], [30, 30], [0, 30]];

// ---------- tests ----------
const tests = {
  "DXF-pocket blijft binnen de lijn, in beide tekenrichtingen": () => {
    [rect(0, 0, 60, 40), rect(0, 0, 60, 40).reverse()].forEach((pts) => near(cutBounds(job(vector(dxf(lw(pts))))), [3, 57, 3, 37]));
    near(cutBounds(job(vector(dxf(circle(30, 30, 30))))), [3, 57, 3, 57], 0.05);
  },
  "Pocket met smalle doorgang freest beide helften, zonder de doorgang te raken": () => {
    const g = job(vector(dxf(lw(dumbbell))));
    near(cutBounds(g), [3, 77, 3, 27]);
    const corner = Math.min(...trace(g).pts.filter((p) => p.z < 0).map((p) => Math.hypot(p.x - 30, p.y - 13)));
    assert(corner > 2.97, `te dicht op de hoek: ${corner}`);
    assert(!trace(g).pts.some((p) => p.z < 0 && p.x > 27.8 && p.x < 52.2), "frees raakt de wand van de doorgang");
  },
  "Pocket met nabewerking komt op maat": () => {
    near(cutBounds(job(vector(dxf(lw(rect(0, 0, 60, 40))), { cut: { finishingPassEnabled: true, finishingPassDistance: 0.5 } }))), [3, 57, 3, 37]);
  },
  "Pocketvloer wordt helemaal geraakt": () => {
    const pts = trace(job(vector(dxf(lw(rect(0, 0, 60, 40)))))).pts.filter((p) => p.type > 0 && p.z < -5.9);
    for (let x = 3; x <= 57; x += 1.5) for (let y = 3; y <= 37; y += 1.5) {
      assert(pts.some((p) => Math.hypot(p.x - x, p.y - y) <= 3), `niet gefreesd: ${x},${y}`);
    }
  },
  "Z0 = onderkant: veilige hoogte en snede volgen de materiaaldikte": () => {
    const g = job(params({ cut: { totalDepth: 5, stepdown: 5 }, origin: { zOrigin: "stock_bottom", stockThickness: 18 } }));
    assertRapidsAbove(g, 18);
    assert.strictEqual(minZ(g), 13);
  },
  "Gekoppelde stappen delen dezelfde bovenkant": () => {
    const origin = { zOrigin: "stock_bottom", stockThickness: 18 };
    const g = job(params({ cut: { totalDepth: 18, stepdown: 18 }, origin }), params({ shapeParams: { type: "circle", diameter: 70 }, cut: { totalDepth: 5, stepdown: 5 }, origin }));
    assertRapidsAbove(g, 18);
    assert.strictEqual(minZ(g.slice(g.lastIndexOf("(Operation"))), 13);
  },
  "Z-offset schuift ook de veilige hoogte": () => {
    [20, -20].forEach((zOffset) => assertRapidsAbove(job(params({ origin: { zOffset } })), zOffset));
  },
  "Pauze na supportgaten staat boven het materiaal": () => {
    const g = job(vector(dxf(circle(30, 30, 30)), {
      operation: "contour",
      origin: { xyOrigin: "bottom_left", zOrigin: "stock_bottom", stockThickness: 18 },
      dxfSupportHoles: { enabled: true, diameter: 6, points: [{ x: 30, y: 30 }], pauseAfter: true, pausePoint: { x: 0, y: 0 } },
    }));
    assert(/^M0$/m.test(g));
    assertRapidsAbove(g, 18);
  },
  "LINE + ARC wordt één gesloten contour": () => {
    const contours = call("parseDxfToContours", dxf(roundedRect));
    assert.strictEqual(contours.length, 1);
    near(cutBounds(job(vector(dxf(roundedRect), { operation: "contour" }))), [-3, 53, -3, 33]);
    near(cutBounds(job(vector(dxf(roundedRect)))), [3, 47, 3, 27]);
    assert.strictEqual(call("parseDxfToContours", dxf(roundedRect + circle(25, 15, 5))).length, 2);
  },
  "POLYLINE, bulge, ELLIPSE en SPLINE": () => {
    const poly = `0\nPOLYLINE\n8\n0\n66\n1\n70\n1\n${rect(0, 0, 50, 30).map(([x, y]) => ent("VERTEX", [[10, x], [20, y]])).join("")}0\nSEQEND\n`;
    near(cutBounds(job(vector(dxf(poly), { operation: "contour" }))), [-3, 53, -3, 33]);
    // twee halve cirkels (bulge 1), beide richtingen
    [1, -1].forEach((b) => {
      const [c] = call("parseDxfToContours", dxf(lw([[0, 0, b], [40, 0, b]])));
      c.forEach((p) => assert(Math.abs(Math.hypot(p.x - 20, p.y) - 20) < 1e-6));
      assert(Math.max(...c.map((p) => p.y)) > 19.9 && Math.min(...c.map((p) => p.y)) < -19.9);
    });
    // kwartcirkel: positieve bulge buigt rechts van de rijrichting
    const q = call("dxfPolylineToPoints", [{ x: 0, y: 0, bulge: Math.tan(Math.PI / 8) }, { x: 10, y: 10 }], false);
    q.forEach((p) => assert(Math.abs(Math.hypot(p.x, p.y - 10) - 10) < 1e-6));
    const ell = ent("ELLIPSE", [[10, 0], [20, 0], [11, 20], [21, 0], [40, 0.5], [41, 0], [42, 2 * Math.PI]]);
    near(cutBounds(job(vector(dxf(ell), { operation: "contour", origin: { xyOrigin: "center" } }))), [-23, 23, -13, 13], 0.1);
    // Bézier als spline
    const spl = call("sampleDxfSpline", { degreeOfSplineCurve: 3, knotValues: [0, 0, 0, 0, 1, 1, 1, 1], controlPoints: [{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 0 }] });
    near([spl[12].x, spl[12].y, spl[24].x, spl[24].y], [5, 7.5, 10, 0], 1e-6);
  },
  "DXF in inches wordt omgerekend; overgeslagen onderdelen worden gemeld": () => {
    const header = "0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n1\n0\nENDSEC\n";
    const [c] = call("parseDxfToContours", dxf(lw(rect(0, 0, 2, 1)), header));
    near([Math.max(...c.map((p) => p.x))], [50.8]);
    vm.runInContext("importWarnings = []", ctx);
    call("parseDxfToContours", dxf(circle(0, 0, 5) + line(20, 0, 30, 0) + ent("SPLINE", [[70, 4], [71, 3]])));
    assert.strictEqual(vm.runInContext("importWarnings.length", ctx), 2);
  },
  "Open lijnen worden niet stiekem gesloten": () => {
    assert.throws(() => job(vector(dxf(lw([[0, 0], [30, 0], [30, 30]], 0)))));
  },
  "Losse delen naast elkaar worden allebei buitenom gefreesd, gaten binnenom": () => {
    const g = job(vector(dxf(lw(rect(0, 0, 60, 40)) + lw(rect(100, 0, 20, 20)) + circle(30, 20, 10)), { operation: "contour" }));
    const pts = trace(g).pts.filter((p) => p.type > 0 && p.z < -5.9);
    near([Math.max(...pts.map((p) => p.x)), Math.min(...pts.filter((p) => p.x > 80).map((p) => p.x))], [123, 97]);
    near([Math.max(...pts.filter((p) => Math.hypot(p.x - 30, p.y - 20) < 12).map((p) => Math.hypot(p.x - 30, p.y - 20)))], [7], 0.05);
  },
  "G2/G3 volgt exact hetzelfde pad als G1": () => {
    const cases = {
      cirkelpocket: {}, cirkelcontour: { operation: "contour" }, binnencontour: { operation: "contour", contourType: "inside" },
      zeshoek: { shape: "hexagon", shapeParams: { type: "hexagon", height: 40 } },
      ellips: { shape: "ellipse", shapeParams: { type: "ellipse", major: 60, minor: 40 } },
      rechthoek: { shape: "rectangle", shapeParams: { type: "rectangle", width: 60, height: 40, cornerRadius: 10 }, operation: "contour" },
      helix: { cut: { entryMethod: "ramp", totalDepth: 6, stepdown: 3 } },
      nabewerking: { cut: { finishingPassEnabled: true, finishingPassDistance: 0.3, finishingPassSpeedOverridePct: 50, finishingPassOverlap: 2 } },
    };
    Object.entries(cases).forEach(([name, over]) => {
      const g1 = job(params(over));
      const g2 = job(params({ ...over, cut: { ...over.cut, useArcsEnabled: true } }));
      const a = trace(g1), b = trace(g2);
      assert(b.radiusError < 0.005, `${name}: straalfout ${b.radiusError}`);
      if (name !== "zeshoek") assert(/^G[23] /m.test(g2), `${name}: geen bogen`);
      // Volgorde telt: loop beide paden tegelijk af op booglengte.
      const walk = (pts) => { let d = 0; return pts.map((p, i) => { if (i) d += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y, p.z - pts[i - 1].z); return { ...p, d }; }); };
      const wa = walk(a.pts.filter((p) => p.x != null)), wb = walk(b.pts.filter((p) => p.x != null));
      assert(Math.abs(wa.at(-1).d / wb.at(-1).d - 1) < 0.002, `${name}: lengte ${wa.at(-1).d} vs ${wb.at(-1).d}`);
      let j = 0;
      const ratio = wb.at(-1).d / wa.at(-1).d;
      for (let i = 0; i < wa.length; i += 5) {
        while (j < wb.length - 1 && wb[j].d < wa[i].d * ratio) j++;
        let best = Infinity, feed = false;
        for (let k = Math.max(0, j - 30); k < Math.min(wb.length, j + 30); k++) {
          const q = wb[k];
          const dist = Math.hypot(q.x - wa[i].x, q.y - wa[i].y, q.z - wa[i].z);
          if (dist < 0.12 && q.f === wa[i].f) feed = true;
          best = Math.min(best, dist);
        }
        assert(best < 0.12, `${name}: wijkt ${best.toFixed(3)} mm af`);
        assert(feed, `${name}: andere voeding`);
      }
    });
  },
  "Commentaar: geen geneste haakjes, alleen ASCII, in alle talen": () => {
    ["en", "nl", "de", "fr", "es"].forEach((lang) => {
      vm.runInContext(`currentLang = "${lang}"`, ctx);
      job(params()).split("\n").forEach((l) => {
        assert(/^[\x20-\x7e]*$/.test(l), l);
        assert((l.match(/\(/g) || []).length <= 1 && (l.match(/\)/g) || []).length <= 1, l);
      });
    });
    vm.runInContext('currentLang = "en"', ctx);
  },
  "Graveren schrijft geen verzonnen freesdiameter; M3 zonder S wordt gemeld": () => {
    const g = job(vector(dxf(circle(0, 0, 10)), { operation: "contour", contourType: "engraving", cut: { isEngraving: true, toolDiameter: 4 } }));
    assert(!/Tool diameter/.test(g));
    assert(/No spindle speed/.test(g));
    assert(/^M3 S12000 /m.test(job(params({ cut: { spindleSpeedEnabled: true, spindleSpeed: 12000 } }))));
  },
  "Pocket met eilanden: eilanden blijven heel, de rest wordt leeggefreesd": () => {
    const island = rect(40, 15, 15, 15);
    const file = dxf(lw(rect(0, 0, 80, 60)) + circle(20, 40, 8) + lw(island) + circle(47.5, 22.5, 4.5));
    [["plunge", false], ["ramp", false], ["plunge", true]].forEach(([entryMethod, finishingPassEnabled]) => {
      [3, 3.96].forEach((stepover) => {
        const p = vector(file, { cut: { entryMethod, stepover, finishingPassEnabled, finishingPassDistance: 0.3, finishingPassSpeedOverridePct: 50 } });
        const pts = trace(job(p)).pts.filter((q) => q.type > 0 && q.z < 0);
        const inBox = (q, m) => q.x > 40 - m && q.x < 55 + m && q.y > 15 - m && q.y < 30 + m;
        pts.forEach((q) => {
          assert(q.x > 2.98 && q.x < 77.02 && q.y > 2.98 && q.y < 57.02, `buiten de rand ${q.x},${q.y}`);
          assert(Math.hypot(q.x - 20, q.y - 40) > 10.98, "raakt rond eiland");
          // Binnen het vierkante eiland mag alleen het ronde gat (r 4,5 - frees 3 = 1,5).
          if (inBox(q, 0)) assert(Math.hypot(q.x - 47.5, q.y - 22.5) < 1.52, `raakt vierkant eiland ${q.x},${q.y}`);
          else assert(Math.hypot(Math.max(40 - q.x, 0, q.x - 55), Math.max(15 - q.y, 0, q.y - 30)) > 2.98, "raakt vierkant eiland");
        });
        const deep = pts.filter((q) => q.z < -5.99);
        for (let x = 3; x <= 77; x += 1) for (let y = 3; y <= 57; y += 1) {
          if (Math.hypot(x - 20, y - 40) < 11.05 || inBox({ x, y }, 3.05)) continue;
          assert(deep.some((q) => (q.x - x) ** 2 + (q.y - y) ** 2 <= 9.05), `niet gefreesd ${x},${y} (${entryMethod}, ${stepover})`);
        }
      });
    });
  },
  "V-carve: precies tot de letterrand, nooit erbuiten": () => {
    const font = vm.runInContext("opentype.parse(Uint8Array.from(atob(LETTER_FONT_BASE64), (c) => c.charCodeAt(0)).buffer)", ctx);
    [[60, 0, 20, 20], [90, 0.2, 20, 3], [30, 0, 3, 1.5]].forEach(([vBitAngle, vBitTip, totalDepth, stepdown]) => {
      const p = params({
        shape: "letters", letterMode: "vcarve", letterFont: font, shapeParams: { type: "letters", text: "AS&", fontSize: 20, letterOrientation: 0 },
        origin: { xyOrigin: "bottom_left" }, cut: { toolDiameter: 12, totalDepth, stepdown, vBitAngle, vBitTip },
      });
      const toolpath = call("generateToolpath", p);
      const letters = call("getLetterPathsFromFont", "AS&", 20, "bottom_left", font);
      const xs = letters.flat().map((q) => q.x), ys = letters.flat().map((q) => q.y);
      const minX = Math.min(...xs), minY = Math.min(...ys);
      const contours = letters.map((c) => c.map((q) => ({ x: q.x - minX, y: q.y - minY })));
      near([toolpath.resultBounds.minX, toolpath.resultBounds.minY], [0, 0], 1e-6);
      const edge = (q) => {
        let d = Infinity;
        contours.forEach((c) => { for (let i = 1; i < c.length; i++) {
          const a = c[i - 1], b = c[i];
          const l = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
          const f = l ? Math.max(0, Math.min(1, ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / l)) : 0;
          d = Math.min(d, Math.hypot(q.x - a.x - f * (b.x - a.x), q.y - a.y - f * (b.y - a.y)));
        } });
        return d;
      };
      const inside = (q) => contours.filter((c) => call("isPointInContour", q, c)).length % 2 === 1;
      const tan = Math.tan((vBitAngle * Math.PI) / 360);
      const cuts = trace(job(p)).pts.filter((q) => q.type > 0 && q.z < 0);
      const sample = cuts.filter((_, i) => i % 7 === 0);
      sample.forEach((q) => assert(-q.z * tan + vBitTip / 2 <= edge(q) + 0.03, `snijdt ${(-q.z * tan + vBitTip / 2 - edge(q)).toFixed(3)} mm over de rand`));
      let checked = 0;
      let worst = 0;
      const maxX = Math.max(...xs) - minX, maxY = Math.max(...ys) - minY;
      for (let x = 0.33; x < maxX; x += 0.9) for (let y = 0.33; y < maxY; y += 0.9) {
        if (!inside({ x, y })) continue;
        const want = Math.min(totalDepth, Math.max(0, (edge({ x, y }) - (vBitTip ? vBitTip / 2 : 0)) / tan));
        let got = 0;
        cuts.forEach((q) => { got = Math.max(got, -q.z - Math.max(0, Math.hypot(q.x - x, q.y - y) - vBitTip / 2) / tan); });
        checked++;
        worst = Math.max(worst, want - got);
      }
      assert(checked > 100);
      assert(worst < 0.35, // kleine ribbels in de vlakke bodem mogen
        `${vBitAngle} graden: ${worst.toFixed(3)} mm te ondiep`);
    });
  },
  "Meerdere stuks: raster en plaat vullen": () => {
    const settings = { stockX: null, stockY: null, stockThickness: null, stockOrigin: "same", copies: "grid", countX: 3, countY: 2, gap: 4 };
    const one = [{ params: params({ operation: "contour", origin: { xyOrigin: "bottom_left" } }) }];
    one[0].toolpath = call("generateToolpath", one[0].params);
    const grid = call("applyCopies", one, settings);
    assert.strictEqual(grid.count, 6);
    const b = call("getCutBounds", grid.steps); // stuk = 50 + 2 x 6 mm snede
    near([b.minX, b.maxX, b.minY, b.maxY], [-6, -6 + 3 * 62 + 2 * 4, -6, -6 + 2 * 62 + 4], 0.1);
    assertRapidsAbove(call("jobToolpathsToGcode", grid.steps), 0);
    const fill = call("applyCopies", one, { ...settings, copies: "fill", stockX: 200, stockY: 130 });
    assert.strictEqual(fill.count, 6);
    const f = call("getCutBounds", fill.steps);
    assert(f.minX >= 0 && f.maxX <= 200 && f.minY >= 0 && f.maxY <= 130);
    assert.throws(() => call("applyCopies", one, { ...settings, copies: "fill", stockX: 50, stockY: 50 }));
    // Supportgaten: alle gaten eerst, daarna precies één pauze.
    const support = vector(dxf(circle(30, 30, 30)), { operation: "contour", dxfSupportHoles: { enabled: true, diameter: 6, points: [{ x: 30, y: 30 }], pauseAfter: true, pausePoint: { x: 0, y: 0 } } });
    const g = call("jobToolpathsToGcode", call("applyCopies", [{ toolpath: call("generateToolpath", support), params: support }], settings).steps);
    assert.strictEqual(g.match(/^M0$/gm).length, 1);
    assertRapidsAbove(g, 0);
  },
  "Controle: geen vals alarm bij alle bewerkingen": () => {
    const shapes = {
      circle: { diameter: 50 }, rectangle: { width: 60, height: 40, cornerRadius: 5 }, hexagon: { height: 40 }, ellipse: { major: 60, minor: 40 },
      slot: { length: 60, slotOrientation: "x" }, patterned_holes: { diameter: 20, spacingX: 96, spacingY: 96, countX: 2, countY: 2 },
      circular_pattern_holes: { count: 6, diameter: 10, circleDiameter: 80, startAngle: 0 },
      counterbore_bolt: { headDiameter: 14, counterboreDepth: 3, boltDiameter: 8, boltHoleDepth: 3 }, facing: { width: 90, height: 60, cornerRadius: 0 },
      thread_milling: { majorDiameter: 12, pitch: 1.75, holeDiameter: 10.2, threadDepth: 12, threadMillType: "internal", threadCutDirection: "bottom_to_top", threadHand: "right" },
    };
    Object.entries(shapes).forEach(([shape, sp]) => ["pocket", "contour"].forEach((op) => ["plunge", "ramp"].forEach((entryMethod) => [false, true].forEach((extra) => {
      const p = params({
        shape, shapeParams: { type: shape, ...sp }, operation: shape === "facing" ? "facing" : shape === "slot" ? "slot" : op, contourType: "inside",
        tabs: { enabled: extra && op === "contour", interval: 40, width: 8, height: 1 }, facingFinishMode: extra ? "cross" : "off",
        cut: { entryMethod, stepdown: 3, plungePeckingEnabled: extra, finishingPassEnabled: extra, finishingPassDistance: 0.3 },
        origin: { zOrigin: "stock_bottom", stockThickness: 18 },
      });
      if (shape === "patterned_holes" && op === "contour") return;
      const steps = [{ toolpath: call("generateToolpath", p), params: p }];
      job(p);
      const errors = call("checkJob", steps, { stockX: 300, stockY: 300, stockThickness: 18, stockOrigin: "center", machineX: 500, machineY: 500, machineZ: 100 }).filter((c) => c.level !== "ok");
      assert.strictEqual(errors.length, 0, `${shape} ${op} ${entryMethod} ${extra}: ${errors.map((e) => e.text).join(" ")}`);
    }))));
  },
  "Controle vindt fouten": () => {
    const p = params();
    const toolpath = call("generateToolpath", p);
    const settings = { stockX: 100, stockY: 100, stockThickness: 18, stockOrigin: "center", machineX: 300, machineY: 300, machineZ: 80 };
    const errors = (tp, prm, over = {}) => { call("jobToolpathsToGcode", [{ toolpath: tp, params: prm }]); return call("checkJob", [{ toolpath: tp, params: prm }], { ...settings, ...over }).filter((c) => c.level === "error").length; };
    assert.strictEqual(errors(toolpath, p), 0);
    const bad = { ...toolpath, moves: [...toolpath.moves, { x: 40, y: 0, z: 10, type: "rapid" }, { x: 40, y: 0, z: -2, type: "rapid" }] };
    assert.strictEqual(errors(bad, p), 1, "G0 in materiaal");
    const sideways = { ...toolpath, moves: [...toolpath.moves.slice(0, -1), { x: 45, y: 0, z: -6, type: "rapid" }] };
    assert.strictEqual(errors(sideways, p), 1, "G0 zijwaarts door de wand");
    assert.strictEqual(errors(toolpath, p, { stockThickness: 3 }), 1, "door het bed");
    assert.strictEqual(errors(toolpath, p, { stockX: 40 }), 1, "buiten materiaal");
    assert.strictEqual(errors(toolpath, p, { machineX: 40, machineZ: 12 }), 2, "machinebereik");
  },
  "Aanbevolen toerental": () => {
    const rpm = (d, material, limits, cutter = "carbide", chip = 0.1) => call("recommendRpm", { diameterMm: d, flutes: 2, cutter }, material, chip, limits);
    assert.strictEqual(rpm(6, "hardwood").rpm, 19800); // 375 m/min
    assert.strictEqual(rpm(6, "hardwood", {}, "hss").rpm, 9900);
    assert.strictEqual(rpm(25, "softwood").rpm, 5700);
    assert.strictEqual(rpm(6, "aluminium").rpm, 13200);
    assert.deepStrictEqual([rpm(3, "softwood").rpm, rpm(3, "softwood").limit], [24000, "spindleMax"]);
    assert.deepStrictEqual([rpm(3, "softwood", { maxRpm: 18000 }).rpm, rpm(25, "softwood", { minRpm: 8000 }).limit], [18000, "spindleMin"]);
    const feed = rpm(6, "hardwood", { maxFeedMm: 2000 });
    assert.deepStrictEqual([feed.rpm, feed.limit], [10000, "feed"]);
    const s = call("suggestToolSettings", { diameterMm: 6, flutes: 2 }, "softwood", { maxFeedMm: 2000 });
    assert(call("computeFeedMm", s.rpm, 2, s.chipMm) <= 2000);
  },
  "Grote frezen worden niet zwaarder belast dan 8 mm": () => {
    const s = (diameterMm, material) => call("suggestToolSettings", { diameterMm, flutes: 2 }, material);
    near([s(6, "hardwood").chipMm, s(6, "hardwood").stepdownMm], [0.12, 2.1], 1e-6); // ongewijzigd
    near([s(8, "hardwood").chipMm, s(8, "hardwood").stepdownMm], [0.16, 2.8], 1e-6);
    near([s(25, "hardwood").chipMm, s(25, "hardwood").stepdownMm], [0.16, 0.9], 1e-6);
    ["softwood", "hardwood", "plywood", "mdf", "acrylic", "hdpe", "aluminium"].forEach((m) => {
      const load = (d) => s(d, m).stepdownMm * d * s(d, m).chipMm;
      [10, 12, 20, 25, 40, 60].forEach((d) => assert(load(d) <= load(8) * 1.15, `${m} ${d} mm te zwaar`));
    });
  },
  "Voedingcalculator en bibliotheek": () => {
    near([call("computeFeedMm", 18000, 2, 0.12)], [4320], 1e-6);
    assert.strictEqual(call("getDepthChipFactor", 6, 6), 1);
    assert.strictEqual(call("getDepthChipFactor", 12, 6), 0.75);
    assert.strictEqual(call("getDepthChipFactor", 30, 6), 0.5);
    const tool = { id: "a", name: "<b>x</b>", type: "flat", diameterMm: 6, flutes: 2, angle: 60, tipMm: 0, settings: { mdf: { rpm: 18000, chipMm: 0.2, stepdownMm: 3, stepoverPct: 45 }, slecht: { rpm: "veel" } } };
    call("saveToolLibrary", { version: 1, tools: [tool], materials: [] });
    call("mergeToolLibrary", { tools: [{ ...tool, name: "Nieuw" }, { id: "b", diameterMm: -1 }, null, { id: "c", diameterMm: 3 }], materials: [{ id: "m", name: "Kurk" }] });
    const lib = call("loadToolLibrary");
    assert.deepStrictEqual([...lib.tools.map((x) => x.name)], ["Nieuw", "3 mm"]);
    assert.deepStrictEqual(Object.keys(lib.tools[0].settings), ["mdf"]);
    assert.strictEqual(lib.materials.length, 1);
  },
  "Vertalingen zijn compleet": () => {
    const sets = vm.runInContext("typeof TRANSLATIONS !== 'undefined' ? TRANSLATIONS : (typeof translations !== 'undefined' ? translations : null)", ctx);
    if (!sets) return;
    const keys = Object.keys(sets.en);
    Object.entries(sets).forEach(([lang, set]) => keys.forEach((k) => assert(set[k] != null, `${lang}: ${k} ontbreekt`)));
  },
};

let failed = 0;
Object.entries(tests).forEach(([name, fn]) => {
  try { fn(); console.log(`OK   ${name}`); } catch (e) { failed++; console.error(`FAIL ${name}\n     ${e.message}`); if (process.env.DEBUG) console.error(e.stack); }
});
console.log(failed ? `\n${failed} test(s) mislukt.` : `\nAlle ${Object.keys(tests).length} tests geslaagd.`);
process.exit(failed ? 1 : 0);
