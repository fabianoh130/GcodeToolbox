# Cutting Parameters

This page covers tool and motion settings that affect machining quality and safety.

## Core Parameters

- **Tool diameter**: cutter diameter used for offsets and path calculation.
- **Total depth**: final target depth.
- **Feedrate (F)**: cutting speed in units/min.
- **Safe height Z**: retract height for safe travel.

## Multiple Depths (Stepdown)

Enable **Multiple depths** to cut in layers.

- **Stepdown per layer** must not exceed total depth.
- Smaller stepdowns reduce tool load but increase runtime.

## Stepover

Stepover controls distance between adjacent tool passes.

- Can be set in `%` (of tool diameter) or in `mm`.
- 100% equals one full tool diameter.
- Too large stepover can leave material or produce invalid toolpaths.

## Finishing Pass (Advanced)

Optional final clean-up pass for better wall finish.

Parameters:

- Enable/disable finishing pass
- Finishing pass distance
- Finishing speed override (percentage)
- Finishing overlap

Use this when dimensional finish and surface quality are more important than cycle time.

## Entry Method (Advanced)

Choose how the tool enters material:

- **Plunge**: direct vertical entry.
- **Ramp**: angled entry using max ramp angle.

For contour operations, you can also toggle **Plunge outside part** in supported combinations.

## Tabs and Entry Interaction

When using **Contour + Tabs + Ramp**, ramp segments may pass through tab zones.  
The app warns this combination is not fully validated, so always inspect the preview before exporting.

## Unit Handling

The app supports `mm` and `inch` display modes.

- Internally, path calculations are normalized consistently.
- Always verify your machine/controller expects the same units as your generated file.

## Recommended Starting Values

For first tests on unknown setups:

- Conservative feedrate
- Modest stepdown
- Medium stepover
- Higher safe Z for clamp clearance

Then optimize after validating motion in simulation and test cuts.

## Tool Library and Feed Calculator

Feed = rpm x flutes x chip load. Settings are saved per tool and per material in this browser; use the settings export as a backup. The built-in starting values are a percentage of the tool diameter up to 8 mm. Above that, chip load stays the same and the depth per pass decreases, so the load on the machine does not keep growing: always compare them with the manufacturer's chart.

### Recommended Rpm

Rpm = cutting speed (m/min) x 1000 / (3.14 x diameter in mm)

| Material | Carbide | HSS |
| --- | --- | --- |
| Softwood, MDF | 450 m/min | 225 m/min |
| Plywood | 425 m/min | 213 m/min |
| Hardwood | 375 m/min | 188 m/min |
| HDPE | 350 m/min | 175 m/min |
| Acrylic | 300 m/min | 150 m/min |
| Aluminium | 250 m/min | 125 m/min |

These are guide values within the ranges published by BZT and Stepcraft. The result is limited to the spindle range and maximum feed in Machine settings (24000 rpm if no maximum is filled in). Your own materials use the hardwood value. Never exceed the maximum rpm marked on the tool.
