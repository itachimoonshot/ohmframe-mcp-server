import { z } from "zod";
import { checkFeatureSet } from "./feature-set.js";

/**
 * Release Brain tools (plan M-1). Each maps one-to-one to a portal route that
 * runs through withEngineeringRoute (auth, scope, egress, credits, receipt).
 * Credit weights mirror TOOL_CREDITS in the portal (src/types/index.ts) and
 * are stated in every description so agents can budget.
 */
export interface ToolDef {
  name: string;
  title: string;
  /** Portal route */
  path: string;
  /** Credits per call (Pro MCP / Team). Unchanged re-checks within 30 days are free. */
  credits: number;
  /** ohm_ key scope the portal requires */
  scope: string;
  description: string;
  inputSchema: z.ZodRawShape;
  /** Local checks before any network call; returns errors or null */
  preflight?: (args: Record<string, unknown>) => string[] | null;
  /** Registered only when the matching config flag is on */
  gated?: "patent";
  /** Long model-backed tool: runs as a portal job (A-7) and reports progress */
  async?: boolean;
}

const PROCESSES = [
  "sheet_metal",
  "cnc_machining",
  "injection_molding",
  "die_casting",
  "3d_printing_fdm",
  "3d_printing_sla",
  "weldment",
  "pcba",
] as const;

const text = (max: number) => z.string().trim().min(1).max(max);

function billing(credits: number, scope: string) {
  return `Cost: ${credits} credit${credits === 1 ? "" : "s"} per call (re-checking unchanged input within 30 days is free). Needs key scope ${scope}.`;
}

export const TOOLS: ToolDef[] = [
  {
    name: "dfm_analyze",
    title: "DFM analysis from feature JSON",
    path: "/api/dfm",
    credits: 3,
    scope: "brain:dfm",
    description:
      "Design-for-manufacturing review of a part described by an Ohmframe feature set v0 " +
      "(extract it locally with `uvx ohmframe-step-features part.step`). Returns rule results " +
      "with severity, the feature ids involved and fix suggestions. Never send raw STEP, meshes " +
      `or images: only the feature JSON leaves the machine. ${billing(3, "brain:dfm")}`,
    inputSchema: {
      featureSet: z
        .record(z.string(), z.unknown())
        .describe("Feature set v0 object (schema https://ai.ohmframe.com/api/schemas/feature-set.v0.json), at most 256 KB"),
      process: z
        .enum(PROCESSES)
        .optional()
        .describe("Manufacturing process to check against; defaults to the feature set's part.processHint"),
    },
    preflight: (args) => {
      const r = checkFeatureSet(args.featureSet);
      return r.ok ? null : r.errors;
    },
  },
  {
    name: "cost_estimate",
    title: "Should-cost estimate",
    path: "/api/cost/estimate",
    credits: 2,
    scope: "brain:cost",
    description:
      "Should-cost estimate for a part: material (live commodity pricing where available), " +
      "process and setup cost per unit at a quantity, with a breakdown and cheaper alternatives. " +
      `Estimates are indicative, not quotes. ${billing(2, "brain:cost")}`,
    inputSchema: {
      process: z.enum(PROCESSES),
      quantity: z.number().int().min(1).max(10_000_000),
      material: z
        .object({ type: text(64).describe("e.g. aluminum, steel, stainless_steel, abs_plastic"), grade: text(64).optional() })
        .optional(),
      geometry: z
        .object({
          boundingBox: z.object({ dimensions: z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]) }).optional(),
          volume: z.number().positive().optional().describe("mm^3"),
          surfaceArea: z.number().positive().optional().describe("mm^2"),
        })
        .passthrough()
        .optional()
        .describe("Dimensions in mm. Fields from a feature set's part summary fit here."),
      flatPattern: z
        .object({
          thickness: z.number().positive(),
          length: z.number().positive(),
          width: z.number().positive(),
          bends: z.number().int().min(0).optional(),
          holes: z.number().int().min(0).optional(),
        })
        .optional()
        .describe("Sheet metal only: flat blank in mm"),
      includeAlternatives: z.boolean().optional(),
    },
  },
  {
    name: "tolerance_stackup",
    title: "Tolerance stack-up",
    path: "/api/tolerance",
    credits: 2,
    scope: "brain:tolerance",
    description:
      "1-D tolerance stack-up by worst case, RSS or Monte Carlo, with each dimension's percent " +
      `contribution. Up to 20 dimensions. ${billing(2, "brain:tolerance")}`,
    inputSchema: {
      dimensions: z
        .array(
          z.object({
            name: text(100),
            nominal: z.number(),
            tolerance: z.number().min(0).describe("Symmetric ± tolerance"),
            direction: z.enum(["positive", "negative"]),
          })
        )
        .min(1)
        .max(20),
      method: z.enum(["worst_case", "rss", "monte_carlo"]),
      gapAnalysis: z.boolean().optional(),
    },
  },
  {
    name: "gdt_check",
    async: true,
    title: "GD&T recommendations",
    path: "/api/gdt",
    credits: 2,
    scope: "brain:gdt",
    description:
      "Recommends GD&T controls (ASME Y14.5) and datum scheme for a described feature, with " +
      `rationale and typical tolerance values. ${billing(2, "brain:gdt")}`,
    inputSchema: {
      featureDescription: text(5000),
      partContext: text(5000).optional(),
      function: text(2000).optional().describe("What the feature does in the assembly"),
      matingParts: text(2000).optional(),
      manufacturingProcess: text(200).optional(),
      industry: text(200).optional(),
    },
  },
  {
    name: "standards_lookup",
    async: true,
    title: "Applicable standards",
    path: "/api/standards",
    credits: 1,
    scope: "brain:reference",
    description:
      "Lists standards and certifications that likely apply to an application (IEC, UL, ISO, " +
      `EN, SAE...), by region and industry. Reference tool; sends no design data. ${billing(1, "brain:reference")}`,
    inputSchema: {
      applicationDescription: text(10_000),
      industry: text(200).optional(),
      region: text(200).optional(),
      specificAspects: z.array(text(200)).max(20).optional(),
      existingCertifications: z.array(text(200)).max(20).optional(),
    },
  },
  {
    name: "material_select",
    async: true,
    title: "Material selection",
    path: "/api/material",
    credits: 2,
    scope: "brain:reference",
    description:
      "Ranks candidate materials for stated mechanical, thermal, environmental, manufacturing " +
      `and cost requirements, with properties and trade-offs. ${billing(2, "brain:reference")}`,
    inputSchema: {
      applicationDescription: text(10_000),
      applicationName: text(200).optional(),
      industry: text(200).optional(),
      tensileStrengthMin: z.number().min(0).optional().describe("MPa"),
      tensileStrengthMax: z.number().min(0).optional().describe("MPa"),
      densityPreference: text(100).optional(),
      stiffnessRequirement: text(100).optional(),
      maxTemperature: z.number().optional().describe("°C"),
      thermalConductivity: text(100).optional(),
      corrosionResistance: text(100).optional(),
      chemicalExposure: text(500).optional(),
      machinability: text(100).optional(),
      weldability: text(100).optional(),
      costSensitivity: text(100).optional(),
      additionalRequirements: text(2000).optional(),
    },
  },
  {
    name: "fmea_generate",
    async: true,
    title: "FMEA draft",
    path: "/api/fmea",
    credits: 3,
    scope: "brain:fmea",
    description:
      "Drafts a design or process FMEA (failure modes, effects, causes, controls, S/O/D and RPN) " +
      `for review by an engineer. ${billing(3, "brain:fmea")}`,
    inputSchema: {
      productName: text(200),
      productDescription: text(10_000),
      industry: text(200).optional(),
      analysisType: z.enum(["Design FMEA (DFMEA)", "Process FMEA (PFMEA)"]).optional(),
      additionalContext: text(5000).optional(),
    },
  },
  {
    name: "patent_prior_art",
    async: true,
    title: "Patent prior-art scan",
    path: "/api/patent",
    credits: 3,
    scope: "brain:patent",
    description:
      "Prior-art search terms, classifications and claim-element mapping for an invention " +
      "description. Not legal advice and no claim drafting. Off by default: the description " +
      `leaves the machine, so it needs OHMFRAME_ENABLE_PATENT=1. ${billing(3, "brain:patent")}`,
    inputSchema: {
      inventionDescription: text(10_000),
      technicalField: text(500).optional(),
      noveltyAssessment: text(5000).optional(),
      existingPatents: text(5000).optional(),
      targetMarkets: z.array(text(100)).max(20).optional(),
    },
    gated: "patent",
  },
];
