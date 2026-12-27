# Gcode toolbox
This is a webapp that will help you generate gcode for simple operations in a fast way.

<img width="100%" alt="Gcode toolbox with a pocket with islands" src="docs/images/app.png" />


# What it can do
* **Shapes**: circle, rectangle, ellipse, hexagon and slot, as pocket or contour (with tabs)
* **Facing**, **counterbore holes**, **hole patterns** and **thread milling**
* **DXF/SVG import**: contours, engraving and pockets with islands
* **Letters**: outline engraving or V-carve
* **Chain** several steps into one file (one tool per file, there is no tool change)
* **Multiple pieces** in a grid, or fill the whole sheet
* **Tool library** with settings per material and a **calculator** that recommends rpm and feed
* **Preview** with stock and playback, and a **check before download**
* mm and inch, in English, Dutch, German, French and Spanish

# How to use this app
This app is designed as a webpage. This was done to make it easy to run without any advanced technical knowledge and still be compatible across operating systems. There are 2 ways to use this app:

## Online
The latest version of the web app can be viewed online [here (GitHub Pages).](https://fabianoh130.github.io/GcodeToolbox/).

## Offline (local)
To use this app offline simply download the .zip and extract it. Afterwards you can open the index.html with your browser. Keep all files and folders together. No internet connection is needed: all libraries and the font are included. 
Once in the app use the parameters to choose and configure your operation and click the generate button. Afterwards you get the possibility to download the file or simply copy the gcode and open it with your machine. Enjoy!



## First time
1. Open **Settings > Machine settings** and fill in the travel, maximum feed and spindle range of your machine.
2. Open **Tools & feed calculator** to add your cutters. The recommended rpm and feed stay within those limits.
3. Fill in the stock size, so the check before download can do its work.

More explanation is in the [wiki folder](wiki/Home.md).

# Bugs or ideas?
Im still working on this project. If you encounter any bugs or have ideas for new functionality, please feel free to leave an issue and ill try to get back to you as soon as i can.

# Future plans
Things im considering doing in the future versions:
* Open for suggestions ...

# Development
The app is plain HTML, CSS and JavaScript without a build step.

| File | Contents |
| --- | --- |
| `main.js` | Form, toolpaths, preview and G-code output |
| `toolpath-regions.js` | Pockets with islands and V-carve |
| `job-check.js` | Stock, multiple pieces and the check before download |
| `tool-library.js` | Tool library and feed calculator |
| `svg-import.js` | SVG import |
| `translations.js` | All texts |
| `vendor/` | Bundled libraries, see `vendor/README.md` |

Run the tests with Node.js. They check the generated G-code itself and also run on GitHub:

```
node scripts/test-gcode.js
```

# Support this project
If you like this project and want to support me, feel free to do so via [this link](https://ko-fi.com/fabianoh130).

# Disclaimer
Always review the generated code before running it on your machine.

The check before download does not know about clamps, the tool holder or pre-drilled holes for thread milling. It does not replace a simulator or a dry run. The feed calculator gives starting values: compare them with the manufacturer's chart.

This project was created out of my own need for a practical toolbox, and I want to make it available for others. I am not responsible for any damage, errors, or issues caused by using this app or the code it generates. Use it at your own risk.

# Version

## 4.5.1
* The feed calculator now **recommends the rpm** from the workpiece material, tool diameter and tool material (carbide or HSS), limited by the spindle range and maximum feed of your machine. It used to start at a fixed 18000 rpm
* Warning when the cutting speed is above the usual range
* Lighter starting values for cutters above 8 mm: chip load no longer grows and the depth per pass decreases
* Spindle minimum and maximum in Machine settings
* Fixed the squeezed Play and Reset buttons on small screens; both now have a clear icon

## 4.5.0
New
* **Check before download**: simulates the job and reports rapid moves through material, cutting below the stock, shapes that do not fit and jobs larger than the machine travel. Downloading with errors asks for confirmation
* **Stock** length, width, thickness and zero point, shown in the preview. Thickness is required when Z0 = bottom / bed
* **Multiple pieces**: a grid, or fill the sheet with as many pieces as fit
* **Pockets with islands** from DXF/SVG
* **V-carve letters**: depth follows the width of the letter, with a flat bottom where the letter is too wide
* **Tool library** with settings per material and a **feed calculator** (rpm x flutes x chip load)
* Machine travel and maximum feed in Machine settings; the settings export includes the tool library

Safety fixes
* Fixed imported pockets being cut **outside** the line when the contour was drawn counter-clockwise (including every circle)
* Fixed the safe height ignoring the Z origin and Z offset: with Z0 = bottom the tool could move below the top of the stock
* Chained steps with Z0 = bottom now share the same stock thickness, so shallower steps start at the top of the stock
* Fixed imported pockets with a narrow passage only cutting one side, and strips left uncut with a stepover above 50%
* Separate parts next to each other in one file are now all cut on the outside; only real holes are cut on the inside
* Ramp entry in imported pockets now follows the pocket, so it no longer cuts into the wall
* Generated G-code is always cleared when generating fails, so old code can no longer be downloaded

Import
* DXF: lines, arcs and open polylines are joined into closed contours; added POLYLINE, ELLIPSE and SPLINE
* DXF: units in the file (inch, foot, cm, m) are converted to mm. If you scaled inch files by hand, set the scale back to 100%
* Skipped entities and open lines are now reported

G-code
* **Use arcs (G2/G3)** is back in Machine settings, with rewritten arc fitting (max 0.01 mm deviation, off by default)
* Comments no longer contain nested parentheses or non-ASCII characters (both can cause errors on GRBL)
* Spindle speed can now also be set in Simple mode; a comment is added when no speed is set
* Outline engraving no longer writes a made-up tool diameter

Interface
* Tool diameter, depth and stepover are remembered when switching between facing, letters, thread milling and other operations
* Thread milling defaults now work (4 mm tool for M6); duplicate error message removed
* Feed rates that are not a multiple of 50 no longer block generating
* Corner radius hidden for facing; smoother rounded corners
* Playback highlights the right G-code line, also with coolant, chained steps and arcs
* Works fully offline: libraries and the engraving font are included
* Added missing German, French and Spanish translations

## 4.4.6
* Fixed app not generating G-code (setupUI crashed on pecking visibility during init)

## 4.4.5
* Fixed rectangle width/height fields incorrectly shown for Circle and other non-rectangle shapes

## 4.4.4
* Fixed rectangle height field incorrectly shown when Slot shape is selected
* Plunge pecking hidden and disabled for Slot (not applicable to line milling)

## 4.4.3
* Fixed Square toggle label/button order (label left, toggle right)
* Square checkbox now only shown for Rectangle shape (hidden for Facing and other shapes)
* Restored separate width/height rows for rectangle (height field layout)

## 4.4.2
* Slot milling is now a shape in the Shape menu (**Slot**) with length, X/Y axis and one-way / both-ways direction
* Fixed the Square checkbox snapping back on when unchecked
* Restored drill/line behavior when a pocket or inside contour exactly matches the tool diameter (regression in 4.4.0)

## 4.4.1
* Fixed shape fields missing after upgrade when a saved **square** shape was still selected
* Header version now shows v4.4.1

## 4.4.0
* Merged square and rectangle into one shape with a **Square** checkbox (width links height)
* New **Slot milling** operation with one-way / both-ways direction (replaces pocket workaround for tool-width grooves)

## 4.3.4
* Fixed contour tabs only being cut on the final depth pass when using ramp entry or multiple stepdowns

## 4.3.3
* Bust browser cache for JS/CSS on each release so GitHub Pages updates are picked up immediately

## 4.3.2
* Fixed facing stepover resetting to 100% on generate (stepover unit toggle re-converted % values as mm)

## 4.3.1
* Fixed hints overflowing off-screen on mobile (stepover, entry speed, facing, chain baseline)

## 4.3
* Fixed form UI not fully refreshing when switching between steps in chained operations (e.g. shape submenu not updating)

## 4.2
* SVG contour import (same pipeline as DXF)
* DXF support screw holes — place extra holes on a top-view canvas with a pause to screw down your stock for better support.
* Optional plunge pecking with configurable peck depth
* Configurable plunge and ramp entry speed (default 33% of feed rate)
* Download prompt asks for filename before saving G-code
* Tool diameter added to G-code header comment
* Fixed bug with decimal input for tool diameter

## 4.1
* Bugfixes for threadmilling retracts
* Added thread mill direction
* Depth levels rounded to three decimals (thanks to 35thpercentile)
* Regenerate indicator bug fixed (thanks to 35thpercentile)

## 4.0
* Added the option to chain operations
* Fixes of reported bugs in facing operation
* Added thread milling opperation
* Added engraving to DXF operation where the pad follows the DXF lines.
* Merged the Patterened holes into one operation
* Fixed some bugs with the engraving logic
* Changed origin offset to offset from origin

## 3.8
* Added origin offset
* Fixed a bug where finishing pass was showed in facing operation
* Added Cross and contour finish to facing
* Fixed a bug where the playback would skip some steps when de speed was changed
* Added the playback speed to the local storage save so it doesnt have to be set each time


## 3.7
* Fixed an issue reported by a user where the copy gcode button did not work when ran in a Docker environment.

## 3.6
* Fixed a bug where the finnishing pass wasnt calculated corectly if the Endmill and hole are close in size
* Added the possibility to give the finnishing pass another speed
* Added the possibility to give a bit of overlap in the finnishing pass

## 3.5
* Default stepover changed from 50% tot 66%
* Added option to choose Facing direction
* Changed Default values for facing
* Fixed a bug with facing where the tool wouldnt reach the full given internal size.
* Added the option to evenly distribute the steppover distance in facing.
* Added extra Machine setting options
  * Coolant
  * Inverse axis

## 3.4
* Default language is English now
* Added first time instructions
  
## 3.3
* Added finishing pass to pocket operations. 
* Added fixed footer with the buttons.
  
## 3.2
* Fixed minor bugs
* Preview smoothing (15fps interval calculation)
* Added Circulair hole patern
* Added change indicator

## V3.1
* Fixed minor bugs
* The Preview now indicates when settings have been modified after generation
* Squares and rectangles now support rounded corners

## V3.0
* Added advanced/simple mode
* Added Import and export settings
* Settings are now saved in localstorage so you can pick up where you left.
* Bugfixes in more complex .dxf paths 


## V2.0
* Added .dxf support (tested with .dxf's from Fusion360)
* Added hexagon to shapes
* Patterned holes shows total lenght
* Keep tool down on facing operations
* Gcode preview shows the requested shape. this makes validating the path easier.
* Added dimensions bars to all views except isometric
* Fixed letter scale bug
* Added version number to UI. Click to go to the github download page.


## V1.1
* Fixed bug where in inch mode 0.25 was not allowed
* Fixed bug where in inch mode the preview speed was slow
* Added spindle speed control upon a users request. 

## V1.0
* Multiple operation types
> * Shapes (Pocket, inner and outer contour)
> > * Circle
> > * Square
> > * Rectangle
> > * Oval
> * Facing
> * Engraving letters
> * Countersunk bolts
> * Patterned holes (with preset for Festool MFT)
* Gcode previewer that shows the toolpath in action
* Multiple origin positions
* Multiple depth cutting
* Supports both plunges and ramps
* Tabs for contour
* Light and dark theme
* Multilingual
* Mm en inch support


