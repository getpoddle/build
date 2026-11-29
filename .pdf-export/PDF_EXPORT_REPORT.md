# PDF Export Enhancement — Visual Fidelity and Enterprise Reporting

Status: implementation complete; visual verification in a browser is pending (no browser in this environment — checklist in §8).

## 1. Audited generators

| Generator | File | Rendering method |
|---|---|---|
| Discussion Transcript | `src/lib/pdfExport.ts` `exportChatToPDF` | HTML + inline SVG in a print window |
| War Room Strategic Intelligence Report | `src/lib/pdfExport.ts` `exportWarRoomToPDF` | HTML + inline SVG in a print window |
| Board-Ready Brief | `src/lib/pdfExport.ts` `exportBoardBriefToPDF` | HTML + inline SVG in a print window |
| Decision Record (Decision Trail) | `src/lib/pdfExport.ts` `exportDecisionTrailToPDF` | HTML (text only) in a print window |
| Executive Governance Report | `src/lib/governanceReport.ts` `exportGovernanceReport` | jsPDF (text + flat bars) |

## 2. Root cause of missing charts (established by inspection)

1. `pdfExport.ts` already contained SVG chart generators used only by the chat export; the War Room and Board Brief generators never called the donut/histogram ones because their export interfaces carry different data shapes.
2. The Decision Record PDF had zero graphics despite chartable data (evidence classifications, verification statuses, event types, confidence) being present in the export payload.
3. The Governance Report rendered everything as text plus flat rectangles; the app's dashboard donut/trend/radar components had no PDF counterpart.
4. `html2canvas` is bundled but imported nowhere — "missing charts" was not a screenshot-fidelity bug; the rendering paths did not exist.

## 3. Files modified

- `src/lib/pdfExport.ts`
  - New shared builders: `svgDistributionDonut` (donut + visible legend with counts and percentages) and `svgHBarChart` (horizontal bars with labels and values), both with `break-inside: avoid` so charts never split across pages.
  - War Room: added a "Risk Exposure by Severity & Category" row with severity and category donuts above the existing severity × category matrix.
  - Board Brief: added a severity donut inside Key Risks.
  - Decision Record: added an evidence classification donut, verification-status bars, an average-confidence bar (Section 5) and an event-type distribution chart (Section 10).
  - Refactor: each generator is now a pure `build*ExportHtml()` function (exported, unit-testable) with the existing export function as a thin wrapper — behaviour, content, logging and access paths unchanged.
- `src/lib/governanceReport.ts`
  - New jsPDF-native vector charts: `lineChart` (monthly health trend with gap-aware connectors), `countChart` (registrations per month), `distChart` (labelled distribution bars with percentages for origins, severity, velocity, trajectory, audit activity), `radar` (decision-quality radar drawn with jsPDF line primitives).
  - New exported `buildGovernanceReportPdf()` returning the built document; `exportGovernanceReport` is now a thin save wrapper. All existing text sections, caveats, currency separation and the page-number footer are preserved.
- `src/tests/pdfExportRendering.test.ts` (new): 12 tests covering every new chart, colour semantics, empty-data fallbacks, PDF validity, and currency separation.

## 4. Visualization types introduced

- Distribution donuts (severity, risk category, evidence classification) — vector SVG with printed legends.
- Horizontal labelled bar charts (verification status, average confidence, event-type distribution) — vector SVG.
- Monthly trend charts (registrations bar chart, health line chart) — jsPDF vector primitives.
- Decision-quality radar — jsPDF vector primitives.
- Distribution bars with percentages (origins, severity, velocity, trajectory, audit activity) — jsPDF vector primitives.

## 5. Safeguards preserved

- All chart values are derived from the same arrays already rendered as text/lists in the same document — no recalculation, no new data sources, no external chart services.
- Colour semantics unchanged: severity colours (critical `#dc2626`, high `#f59e0b`, medium `#b8860b`, low `#94a3b8`), risk category colours, classification colours, teal `#0d9488` for the governance report, score-colour thresholds.
- Charts are on a light print background; charts never split across pages (`break-inside: avoid`); legends render beside every donut.
- Currency rows in the Governance Report remain separate (never combined); asserted by test.
- Decision Record version integrity untouched: no draft substituted for authorized records; all 12 text sections retained.
- No database, schema, access-control or approval-logic changes; export invocation points and `pdf_exports` logging unchanged.

## 6. Tests executed

- `npm run typecheck` — pass.
- `npm run build` — pass (11.2s).
- Full test suite — 361 passed, 6 skipped, 10 todo, 0 failures (16 files), including 12 new PDF rendering tests.

## 7. Visual verification status — honest report

I could not open a browser in this environment, so I have NOT visually inspected rendered PDFs. Programmatic verification covers: valid PDF header, multi-page output, chart text/labels present in the document, colour values present in markup, graceful empty-data behaviour. What remains for manual inspection:

1. Export each report type in the app; confirm charts appear, print-preview pagination keeps charts whole.
2. Check the War Room donut legend wrapping on narrow prints.
3. Check the governance report radar labels do not collide at four axes.
4. Confirm health trend line connects only consecutive months (gaps break the line by design).

## 8. Limitations

- jsPDF charts use only Web-safe helvetica and ASCII (same constraint as the existing `clean()` helper); non-Latin labels are replaced, as documented in the report's methodology section.
- Board Brief risk data carries severity only (no category), so no category donut is possible there.
- The governance report draws radar rings as polygons (jsPDF has no native circle-outline primitive at arbitrary stroke widths); visually equivalent at print scale.
