---
npm/slicewright: patch
---

Make preview `--cells diagnostics` write the sheet when no finding marks a place, leaving the cell out and reporting why. Suggest the closest `--cells` name for a typo, and document that `target` needs `--target-size`. List available frame names when a preview or atlas frame is missing. Include `minSize` on inspect `size.target-mismatch` findings. Tell `kind: "sprite"` `targetSizes` mismatches that the sprite keeps its prepared size unless the piece sets width, height, or scale. Add `--help` examples for `inspect --target-size` and a build manifest with `targetSizes`, `kind: "sprite"`, and a schema pointer. Document that preview reports a target-size mismatch in JSON and exits 0, so `inspect` is the command that gates a size check.
