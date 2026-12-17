import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";

/**
 * Local validation of feature set v0 (R-5) before anything leaves the machine.
 * The schema file is a copy of the portal's published
 * https://ai.ohmframe.com/api/schemas/feature-set.v0.json; the portal
 * validates again on receipt.
 */
export const FEATURE_SET_SCHEMA_ID = "https://ai.ohmframe.com/api/schemas/feature-set.v0.json";
export const FEATURE_SET_MAX_BYTES = 256 * 1024;

const schema = JSON.parse(
  readFileSync(new URL("../schemas/feature-set.v0.schema.json", import.meta.url), "utf8")
) as Record<string, unknown>;

// Formats are expressed as patterns in the generated schema
const ajv = new Ajv2020({ allErrors: true, strict: false, validateFormats: false });
const validate = ajv.compile(schema);

export type FeatureSetCheck = { ok: true } | { ok: false; errors: string[] };

export function checkFeatureSet(value: unknown): FeatureSetCheck {
  const bytes = Buffer.byteLength(JSON.stringify(value ?? null), "utf8");
  if (bytes > FEATURE_SET_MAX_BYTES) {
    return { ok: false, errors: [`feature set is ${bytes} bytes; the limit is ${FEATURE_SET_MAX_BYTES}`] };
  }
  if (!validate(value)) {
    const errors = (validate.errors ?? [])
      .slice(0, 20)
      .map((e) => `${e.instancePath || "/"} ${e.message ?? "is invalid"}`);
    return { ok: false, errors };
  }
  // Uniqueness is a refinement in the portal's Zod schema, not expressible in JSON Schema
  const ids = (value as { features: { id: string }[] }).features.map((f) => f.id);
  const dup = ids.find((id, i) => ids.indexOf(id) !== i);
  if (dup) return { ok: false, errors: [`/features duplicate feature id "${dup}"`] };
  return { ok: true };
}

export const schemaId = schema.$id;
