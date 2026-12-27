# Operations and Shapes

This page explains what each operation type does and which inputs are required.

## Operation Type (first dropdown)

You can choose:

- **Shapes**
- **Facing**
- **Letters (engraving)**
- **Counterbore bolt**
- **Thread milling**
- **Hole patterns**
- **DXF/SVG (contours)**

Depending on your selection, the form shows only the relevant fields.

## Shapes

Available shapes:

- Circle
- Rectangle
- Ellipse
- Hexagon
- Slot

For a rectangle, you can also use rounded corners.

Then choose **Operation**:

- **Pocket**: clear material inside the shape.
- **Contour**: machine along the contour (outside or inside where applicable).

### Contour Options

When `Contour` is selected:

- **Contour type**: outside or inside
- Optional **Tabs**:
  - Interval along contour
  - Tab width
  - Tab height (remaining material)

## Facing

Use facing to flatten a rectangular or square area.

Options:

- **Facing mode**:
  - `Within` (stays inside area)
  - `Full` (ensures full area coverage)
- Advanced:
  - Facing direction (`X` or `Y`)
  - Even spacing toggle

## Letters (Engraving)

Input fields:

- Text
- Letter size
- Letter operation: outline or V-carve
- Text orientation

Tip: for fine lettering, use a small or V-shaped tool.

## Counterbore Bolt

Use this for a bolt-hole feature with a wider head recess.

Main fields:

- Head diameter
- Counterbore depth
- Bolt diameter

The tool validates sensible geometry relationships (for example head diameter cannot be smaller than bolt diameter).

## Thread Milling

Mill a thread in a pre-drilled hole. Choose a preset or fill in the hole, major diameter, pitch and depth. The cutter must be smaller than the hole.

## Patterned Holes

Create a grid of holes.

Fields include:

- Hole diameter
- Center spacing X/Y
- Hole count X/Y
- Optional preset(s), such as MFT-style spacing

## Circular Pattern Holes

Create holes on a bolt circle.

Fields include:

- Number of holes
- Hole diameter
- Start angle
- Circle diameter
- Optional center hole + center hole diameter

## DXF/SVG (Contours)

Import a `.dxf` or `.svg` file and machine the closed contours as contour, engraving or pocket. See [DXF and Text](DXF-and-Text.md).

## V-carve Letters

Choose **V-carve** as letter operation and enter the V-bit angle, tip width and diameter. Total depth is the maximum depth.

## Pockets with Islands

Contours inside an imported pocket stay standing. A contour inside an island is milled out again.

## Multiple Pieces

**Grid** repeats the whole job (all steps). **Fill the sheet** places as many pieces as fit in a rectangular grid and centers them on the stock.
