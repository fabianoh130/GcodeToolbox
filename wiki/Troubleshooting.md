# Troubleshooting

This page lists common errors and practical fixes.

## Input Validation Errors

### "`<field>` must be a positive number."

Cause:
- One or more numeric fields are zero/negative where a positive value is required.

Fix:
- Check all visible numeric inputs in the active operation section.

### "Stepdown cannot be greater than total depth."

Cause:
- Stepdown value exceeds total depth.

Fix:
- Reduce stepdown or increase total depth.

### "Stepover (in mm) cannot be greater than tool diameter."

Cause:
- Effective stepover is too large for the selected tool.

Fix:
- Reduce stepover or use a larger tool.

### "Lead-in above material cannot be negative."

Cause:
- Lead-in above value is below zero.

Fix:
- Set lead-in to `0` or a positive value.

## Geometry and Tool Size Errors

### "The pocket/contour is smaller than the tool diameter."

Cause:
- Tool cannot physically fit in target geometry.

Fix:
- Use a smaller cutter or increase shape size.

### "The tool does not fit inside the letters..."

Cause:
- Letter details are narrower than tool diameter.

Fix:
- Increase letter size and/or reduce tool diameter.

### "Corner radius must be less than half the smallest dimension."

Cause:
- Rounded corner radius is too large for the selected rectangle/square size.

Fix:
- Lower radius or switch to circle if fully rounded shape is desired.

## DXF-Specific Issues

### "No DXF file selected."

Fix:
- Select a `.dxf` file and regenerate.

### "No closed contours found in the DXF file."

Cause:
- Open or invalid geometry.

Fix:
- Repair contours in CAD and export a clean 2D DXF.

### "DXF parser not loaded."

Cause:
- The DXF parser file did not load.

Fix:
- Reload the page and check that the `vendor` folder is next to `index.html`.

### "Failed to parse DXF..." / "Error processing DXF..."

Cause:
- Corrupt/unsupported DXF, non-2D content, or geometry issues.

Fix:
- Re-export DXF from CAD as simple 2D geometry and retry.

### "The file only contains open lines."

Cause:
- The lines do not form a closed shape. Ends must be within 0.01 mm of each other.

Fix:
- Close the contour in CAD, or choose engraving.

### "Skipped DXF entities that are not supported"

Cause:
- The file contains blocks (INSERT) or other entities the app cannot read.

Fix:
- Explode blocks in CAD and export again.

### The imported part has the wrong size

Cause:
- The unit in the file is wrong. Files marked as inch, foot, cm or m are converted to mm.

Fix:
- Set the correct unit in CAD, or adjust **Scale**.

### Offset or contour-size errors for DXF

Cause:
- Tool too large for narrow areas or invalid contour topology.

Fix:
- Use a smaller tool or simplify/clean geometry.

## Operation Combination Warnings

### Contour + Tabs + Ramp

Behavior:
- Ramp can pass through tab zones in some cases.

Action:
- Carefully inspect preview and generated G-code.

## Check Before Download

### "Rapid moves go through material"

Fix:
- Look at the line mentioned in the message. Check the safe height, Z origin and stock thickness. Do not run the file until this is solved.

### "The tool goes ... below the stock"

- A few tenths of a millimeter is normal when cutting through on a sacrificial board. More means the depth or stock thickness is wrong.

### "The shape extends beyond the stock"

- Check **Zero point on the stock** and the stock size.

## Feed Calculator

### The recommended rpm is much lower than expected

Cause:
- The maximum feed or spindle maximum in Machine settings limits it. The text next to the recommendation tells which one.

### A saved tool still shows the old values

Fix:
- Open the tool, click **Starting values** and then **Save**.

## Copy/Download Issues

### "Copy to clipboard failed."

Cause:
- Browser security restrictions or unsupported context.

Fix:
- Use **Download .nc** as fallback.
- If possible, use a secure browser context.

### Download button is disabled

Cause:
- G-code is not generated yet or generation failed.

Fix:
- Resolve errors and click **Generate gcode** first.

## Settings Import/Export Problems

### Import error after loading settings JSON

Cause:
- Invalid/malformed file or unsupported values.

Fix:
- Re-export a known-good config and compare format.
- Re-import only valid JSON exported by the app.
