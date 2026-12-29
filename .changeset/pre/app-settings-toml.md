---
"anything2context": minor
---

Store Anything2Context configuration, registries, profile selections, and skill metadata in TOML. Existing YAML remains readable. Use `a2c migrate --toml` to review and apply an in-place conversion that preserves YAML originals. New backup ZIPs use v3, and earlier ZIPs can be restored into TOML.
