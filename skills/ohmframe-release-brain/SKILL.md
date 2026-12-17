---
name: ohmframe-release-brain
description: Design-for-manufacturing review, should-cost and tolerance checks for a CAD part with the Ohmframe MCP tools. Use when the user asks whether a part can be made, what it will cost, why a design is hard to machine, mould or bend, or to review a STEP file before release.
---

# Ohmframe Release Brain

Review a part before release: manufacturability (DFM), should-cost, tolerance stack-ups and GD&T. The tools come from the `ohmframe` MCP server (`@ohmframe/mcp-server`).

## Rule that never bends

**Never send the CAD file itself.** Do not read a STEP, IGES, STL or mesh file and paste its contents into a tool call, and do not upload images of the model unless the user asks for it. Extract features locally and send the feature JSON only. The workspace may enforce this (`egress_policy` errors); respect it rather than working around it.

## Workflow

1. **Find the file.** Ask for the STEP file path if the user has not given one. Ask for the process (CNC machining, sheet metal, injection moulding, die casting, 3D printing) and the material if they matter and are unknown.

2. **Extract features locally.** Run, in the user's shell:

   ```bash
   uvx ohmframe-step-features part.step --process cnc_machining --material "aluminium 6061-T6" -o part.features.json
   ```

   - It runs offline and prints a one-line summary to stderr (feature count and size).
   - Size must stay under 256 KB; add `--compact` if it is close.
   - If the command fails with exit code 1, the STEP file could not be read. Tell the user; do not guess features.

3. **Check manufacturability.** Read `part.features.json` and call `dfm_analyze` with `{ "featureSet": <the JSON>, "process": "<process>" }`. Cost: 3 credits; an unchanged re-check within 30 days is free.

4. **Report the result** in this order:
   - **Critical and major failures first**, each with the rule, the measured value, the expected value and the fix. Name the features (`p1`, `h3`) and offer to point at faces (`faceIds`).
   - Warnings, briefly.
   - Rules with status `needs_review`: say plainly that the tool cannot decide them from geometry. Do not present them as passed.
   - The `notVisible` list (tolerances, finish, material, drawing notes) as things a person must still check.
   - `creditsRemaining`.

5. **Should-cost (optional).** If the user wants a price, call `cost_estimate` with `process`, `quantity`, `material.type`, and geometry from the feature set: `boundingBox.dimensions` = `[bbox.x, bbox.y, bbox.z]`, `volume` and `surfaceArea` from `part`. For sheet metal, add `flatPattern` if the user knows the blank size. Say that the estimate is indicative, not a quote.

6. **Fix loop.** After the user changes the model, re-run step 2 and step 3. Compare with the previous result: which failures are gone and which remain.

## Other tools

| Tool | When |
|---|---|
| `tolerance_stackup` | The user gives a chain of dimensions with ± tolerances |
| `gdt_check` | The user asks how to tolerance or datum a feature |
| `material_select` | The user needs candidate materials for stated requirements |
| `standards_lookup` | The user asks which standards or certifications apply |
| `fmea_generate` | The user asks for a design or process FMEA draft |

## Errors

| Error | Do |
|---|---|
| `missing_api_key`, `unauthorized` | Tell the user to set `OHMFRAME_API_KEY` (Pro MCP, Team or Enterprise plan). Do not retry |
| `credits_exhausted` | Stop. Tell the user how many credits were needed and are left |
| `insufficient_scope` | The key lacks the tool's scope; the user needs a key with it |
| `egress_policy` | You sent something the workspace does not allow. Send feature JSON only |
| `invalid_input` | Fix the input (see `problems`); for feature sets, re-run the extractor rather than editing JSON by hand |
| `rate_limited` | Wait `retryAfterSeconds`, retry once |
| `tool_unavailable` | Skip the tool and say so |

See `examples/` for a full exchange.
