# Growth Analyzer

Electron desktop application for loading growth-analysis Excel workbooks and calculating growth summaries, uptake rates, comparison plots, and rate plots. The numerical analysis remains in Python; the desktop GUI communicates with it through a local, process-isolated JSON bridge.

## Setup

Python dependencies are managed by Poetry. Electron 43 is managed by pnpm/npm and requires
Node.js 22.12.0 or newer. After installing or updating Node.js, open a new terminal before
installing the JavaScript dependencies.

```powershell
poetry install
pnpm install
```

## Run

Launch through Python so Electron automatically uses the same Python environment for analysis:

```powershell
poetry run python main.py
```

You can also launch Electron directly after setting the Python executable explicitly:

```powershell
$env:GROWTH_ANALYZER_PYTHON = (poetry env info --executable)
pnpm start
```

## Time-course analysis

- Analysis renders one plot per sample and selected workbook item in a sample-row by item-column matrix.
- Analysis highlights the calculation ranges configured on the Data tab and can focus each plot on those ranges.
- Analysis, Comparison, and Rate previews use scalable SVG output at their natural generated size.

## Graph font and sample names

- All graph text, including axes, ticks, titles, and legends, uses the bundled Noto Sans JP font in previews and exports. No system font installation is needed.
- Edit sample display names in Analysis's `Sample names` list or the `Samples` lists in Comparison and Rate. The original name remains visible above each field; a blank field restores it on the graph.
- Display names are shared across all three tabs and saved in JSON, startup defaults, and `.growthdata` archives. Original workbook columns and calculation identifiers remain unchanged.
- Rate's `Sample name` axis mode keeps samples separate even when their display names match. `Group name` continues to group by original-name prefixes; `Custom labels` retains grouping by matching labels.
- The font's redistribution license is included in `assets/fonts/OFL.txt`.

## Startup defaults

- `Save Defaults` stores Data calculation, Analysis, Comparison, Rate, Tukey-Kramer, quality-threshold, labels, and colors in one `growth-analyzer-defaults.json` file under Electron's user-data directory.
- Plot-selection state is intentionally excluded from startup defaults: selected Analysis items, Comparison sheets/samples, and Rate samples/items start from their built-in selections when a workbook is opened. Explicit `Save JSON` files can still preserve those selections.
- The saved JSON is loaded automatically before the first workbook is opened, so all saved values become the next startup defaults.
- `Save JSON` and `Load JSON` use the same combined configuration schema for portable configuration files.

## Custom data bar plots

- Open a workbook, then choose **Data → Custom data**. Add an item (include its unit in the name) and enter one value per sample. The first item pre-fills the workbook's sample names; additional samples can be added freely.
- **Paste table from Excel** accepts a tab-separated table with a header row (`Sample`, followed by item names). It adds new items/samples and updates matching cells. Empty cells are missing values; zero, negative values, and scientific notation are supported. Invalid numbers and duplicate names are rejected before importing.
- **Plot custom data in Rate** selects the custom items and their samples. Calculated rates and custom items can also be selected together in Rate. Colors, grouping, SD/SE/95% CI error bars, swarm points, axes, and figure exports use the same settings. Use distinct replicate names such as `A.1`, `A.2`, then choose **Group name** to aggregate them.
- Custom values are preserved on recalculation and saved in **Save JSON** and `.growthdata`. **Export Results** includes a `Custom_Data` sheet and custom-item group statistics/Tukey–Kramer results. Custom values are not fitted or converted to per-hour rates.
- Opening a different workbook starts with empty custom data. **Save Defaults** saves styling without the custom measurements.

## Rate tab defaults

- Plot mode: `Separate`
- Separator: `.`
- X-axis values: sample names; separator-derived groups and arbitrary labels are also supported
- Y-axis values: calculated specific-rate values, with label, linear/log scale, range, and ticks configurable per rate graph
- Default palette: color-vision-deficiency-friendly Okabe-Ito; Tableau and ColorBrewer categorical presets are included.
- Viridis, Plasma, Inferno, Magma, Cividis, and Turbo continuous palettes can be divided into 2–64 configurable color segments shared by Rate and Comparison.
- Bar colors: configurable per sample, group, or rate item after applying a preset
- Swarm points can be overlaid on bars with configurable jitter and marker size
- In Group name mode, `Group colors & markers` and `Color, Marker & Line intervals` use the same collapsed controls and cycle/repeat behavior as Comparison. Only selected samples with values in selected rate items contribute groups; changing selection compacts automatic styles. Manual group styles are retained and shared across tabs, while each tab cycles its own selection independently.
- Rate group line styles apply to bar outlines and marker styles to swarm points; marker edge color/width and bar outline width are configurable. Styles are included in figure/legend exports, JSON, and saved defaults.
- Separate plots automatically use multiple columns when the available plot area is wide enough
- Titles, axis names, tick labels, legends, and grids can be independently shown or hidden
- Figure Settings include single-column, one-and-half-column, double-column, square, and custom sizes
- Every color control supports both a free color picker and direct assignment of the selected palette's 1st, 2nd, etc. color
- The Rate plot X-axis tick-label angle can be set from -180° to 180°.
- Rate figures can be exported as one grid figure or as individual files. Grid rows and columns can be fixed independently or left on Auto.
- `Export Legend` saves the active Rate color mapping independently, even when the in-figure legend is hidden.

## Comparison customization

- Multiple workbook sheets can be selected and displayed as independent comparison plots.
- `Group colors & markers` shows only groups with selected samples in the selected sheets. Color, Marker, and Line intervals count only these groups, restarting from the first selected group when selection changes. Individual style overrides are preserved; changing an interval reapplies that style to the selected groups.
- Comparison configuration sections start collapsed. Visibility includes error-band controls and optional legend rows/columns (blank means Auto); explicit columns take priority over rows. Below these fields, `Arrange legend vertically` switches the order from left-to-right (default) to top-to-bottom. Legend layout applies to previews, exported figures, and standalone legends.
- Comparison axis labels, scale, limits, explicit ticks, and tick intervals can be set once as common values; `Item overrides` can replace them independently for selected sheets.
- Marker edge color and width are configurable for Comparison traces.
- `Group colors & markers` provides individual line styles and independent Color, Marker, and Line intervals. With interval 3, an unchecked `Repeat each` box cycles 1 → 2 → 3 → 1; a checked box assigns 1 → 1 → 1 → 2 → 2 → 2, then continues through all available styles. Color uses the selected palette. Interval changes reassign only that style; individual overrides, intervals, and checkbox states are preserved in JSON/defaults.
- All selected Comparison figures can be exported together by choosing one output folder.
- Sample traces and separator-derived group means are supported.
- Group plots can show Sample SD, SE, or 95% CI bands.
- The Okabe-Ito and other Rate palettes, individual sample/group colors, and palette-index assignment are shared with Rate. Group mode shows the effective group color in sample rows, and color controls that do not affect the current plot are disabled or hidden.
- Titles, axis names, tick labels, legend, grid, dimensions, font size, line width, and marker size are configurable.
- Comparison figures can be exported as matplotlib-generated PNG or SVG, and their settings can be saved to or loaded from JSON.
- `Export Legend` saves the current Comparison legend independently, even when the in-figure legend is hidden.
- All plots displayed or exported by the Electron GUI are rendered by matplotlib
- On a log Y axis, zero and negative values are omitted instead of being converted to zero; nonpositive manual limits and ticks are ignored.

## Publication output formats

- Rate and Comparison figures and their independent legends can be exported as SVG, PNG, PDF, TIFF, or EPS.
- Output format, raster DPI (72–2400), and transparent background are configured independently for Rate and Comparison and are preserved in JSON settings.
- Exports are regenerated on demand by matplotlib at the selected quality; EPS uses an opaque background because PostScript does not support transparency.

## Specific-rate calculations

- Blank, whitespace-only, NaN, and infinite measurements are omitted from plots, group statistics, regressions, and Tukey–Kramer tests; a genuine numeric zero remains valid where the calculation permits it.
- Specific growth rate is the least-squares slope of `ln(OD * dry-cell-weight coefficient)` against Time.
- Specific uptake/production rate is the least-squares slope of concentration against cumulative biomass `integral(X dt)`.
- The calculation table visibly exposes the normalized rate, raw fitted slope, intercept, R-squared, slope SE, number of fitted points, and fitted Time range for every sample and rate item.
- Specific uptake/production rates integrate biomass by the trapezoidal rule between finite OD measurements at their actual times. Missing OD rows are excluded from fitting; they do not invalidate later measurements. Missing or infinite concentration values are also excluded.
- Rows containing a finite R-squared value at or below the configurable warning threshold are highlighted in red.
- Fits that cannot be calculated are labeled as insufficient-points or fit-failed results instead of appearing as unexplained blank cells.
- Time can be declared as hours, minutes, or seconds. Results and slope SE are normalized to `/h`.
- Y-value and common Time filters are applied consistently to growth and uptake/production regressions.
- The Data tab can enable a custom Time range for each sample. An enabled custom row overrides the common Time range for both Growth and every uptake/production fit of that sample; rows left disabled continue to use the common range.

## Tukey–Kramer multiple comparisons

- The Data tab runs Tukey–Kramer HSD on any calculated rate metric.
- Replicates can be grouped by the sample-name prefix with a configurable separator (default `.`).
- Results include per-group n, mean, SD, SE, and 95% CI, followed by adjusted pairwise p-values, simultaneous confidence intervals, and significance decisions.
- The metric, grouping mode, separator, and alpha value are preserved in the plot configuration JSON.

## Results workbook

`Export Results` writes an Excel workbook and a ZIP-based `.growthdata` archive
with the same base name. The Excel workbook contains:

- Every compatible source time-course sheet as `Raw_*`
- Cumulative biomass as `Cumulative_Biomass`
- Per-sample, per-metric regression and slope details as `Slope_Results`
- Grouped values and group statistics including SD, SE, and 95% CI
- Tukey-Kramer results calculated for every rate metric

The `.growthdata` archive is self-contained. It includes the original source
workbook unchanged, normalized raw-data CSV tables, the complete UI
configuration and analysis state, JSON rate results, intermediate and
statistical result tables, workbook metadata, a manifest, and the exported
Excel workbook.

`Save` writes only the self-contained `.growthdata` archive. Saving an Excel
workbook asks for a name the first time; after that, and when an existing
`.growthdata` file is open, `Save` overwrites that archive directly.

Excel workbooks (`.xlsx` and `.xls`) and `.growthdata` archives can also be
opened by dragging one file onto the Growth Analyzer window.

The Windows NSIS installer registers `.growthdata` as a `Growth Analyzer Data`
file type with the Growth Analyzer icon. The registration is installed for all
users and removed when the application is uninstalled. Opening an associated
file restores its embedded raw workbook, saved analysis settings, and saved
Rate results. It can then be recalculated or exported again without the
original workbook beside it.

## Windows installer build

From the project root, run:

```powershell
poetry install --no-root
npm install
poetry run pyinstaller --noconfirm --clean --distpath build/python --workpath build/pyinstaller growth-analyzer-backend.spec
npm run build
```

The installer is written to `%LOCALAPPDATA%\GrowthAnalyzerBuild`.
The backend is a directory build: Electron includes the complete
`build/python/growth-analyzer-backend/` directory, including `_internal`.
Do not copy only the executable. This avoids unpacking Python and plotting
libraries into a temporary directory on every graph request.
Analysis previews appear in batches of four; Comparison renders sheets in
sequence to limit concurrent backend processes. A backend request that does
not finish within 180 seconds reports an error instead of waiting indefinitely.

## Tests

```powershell
poetry run python -m unittest discover -s tests -v
pnpm run test:js
```
