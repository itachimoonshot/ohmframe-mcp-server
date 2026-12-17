# Example: DFM review of a machined bracket

**User:** Can this bracket be machined cheaply? `bracket-revB.step`, 6061 aluminium, 50 pieces.

**Agent runs locally:**

```bash
uvx ohmframe-step-features bracket-revB.step --process cnc_machining --material "aluminium 6061-T6" -o bracket.features.json
# feature set: 7 features, 2950 bytes
```

**Agent calls** `dfm_analyze` with `{ "featureSet": <bracket.features.json>, "process": "cnc_machining" }` (see `bracket.feature-set.json`).

**Agent reports:**

> Two critical issues, one major issue and one warning (3 credits used, 494 left).
>
> 1. **Critical: pocket p1 has 0.5 mm internal corners** (CNC-001 needs ≥ 3 mm). A 1 mm cutter at 12 mm depth is slow and fragile. Fix: raise the corner radius to at least 3 mm.
> 2. **Critical: wall w1 is 1.2 mm** (CNC-003 needs ≥ 1.5 mm for metals). It will chatter and deflect. Fix: thicken it to 2 mm, or support it during machining.
> 3. **Major: p1's corner radius is 0.04 of its depth** (CNC-014 recommends ≥ 1/3, about 4 mm here). Fixing item 1 with a 4 mm radius clears this too.
> 4. Warning: **hole h3 is 8× its diameter** (recommended ≤ 5×, limit 10×). Drillable, but peck drilling adds cycle time.
>
> Not decided from geometry: surface finish, undercut access, text size, edge chamfers, T-slot access, datum surface. Tolerances, finish and material still need a person.
>
> Want a should-cost estimate for 50 pieces?
