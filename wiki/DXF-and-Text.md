# DXF and Text

## DXF Workflow

Use `DXF/SVG (contours)` when your geometry comes from CAD.

### Supported Flow

1. Select **DXF/SVG (contours)** in operation type.
2. Click **Choose file** and load a `.dxf` or `.svg`.
3. Select orientation (0, 90, -90, 180).
4. Set tool/cutting parameters.
5. Generate and inspect preview.

### DXF Expectations

Best results with:

- 2D geometry
- Closed contours
- Clean, non-self-intersecting shapes

Supported: LINE, ARC, CIRCLE, ELLIPSE, SPLINE (non-rational), POLYLINE and LWPOLYLINE. Loose lines and arcs are joined when their ends are within 0.01 mm. Units in the file are converted to mm. Skipped entities (such as blocks) are reported.

### Pockets, Holes and Separate Parts

- Pocket: contours inside the pocket stay standing as islands. A contour inside an island is milled out again.
- Outside contour: holes inside a part are cut on the inside, separate parts are each cut on the outside.
- If offsets fail, the tool may be too large for narrow sections. Passages narrower than the tool are left uncut.

## Text Engraving Workflow

Use `Letters (engraving)` to generate text toolpaths.

### Steps

1. Select **Letters (engraving)**.
2. Enter text.
3. Set letter size and orientation.
4. Choose outline or V-carve.
5. Generate and validate.

### V-carve

Choose **V-carve** as letter operation. The depth follows the width of the letter, up to the total depth. Fill in the angle, tip width and diameter of the V-bit. Use a separate file for steps with another tool.

## Offline Use

The libraries and engraving font are included, so everything works without internet, also via `file://`.

## Quality Tips for DXF and Text

- Use smaller tools for narrow details.
- Keep geometry scale and units consistent.
- Check simulation before machining.
- For text, verify stroke/detail clearance versus tool diameter.
