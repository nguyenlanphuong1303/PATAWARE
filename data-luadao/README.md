# vi-fraud-bench-vi

Binary-labelled Vietnamese fraud text for detector evaluation — 30,674 rows plus three external eval sets.

Everything here is text only. No personal data, no credentials, no API keys.

## Files

| file | rows | fields |
|---|---|---|
| `vi_fraud_pool.jsonl` | 30,674 | `id`, `source`, `text`, `y` (1=scam), `group` (lineage) |
| `ext_anti.jsonl` | 999 | + `fraud_type` |
| `ext_thormia.jsonl` | 401 | + `fraud_type` (real tier-2 label, 3 classes) |
| `ext_phishvn.jsonl` | 300 | — |
| `test.jsonl` / `val.jsonl` | 400 / 400 | group-disjoint splits used by the report |

## Provenance

Derived from public Vietnamese scam corpora (vietantiscamcall voice transcripts, thormia scam SMS,
PhishVN SMS) plus synthetic and translated phone dialogues. Rows are filtered to sources whose label is a
genuine scam-vs-harmless annotation. Spam-only sources and unlabelled dialogue sources are **excluded on
purpose** — a spam label is not a scam label, and mixing them inflates accuracy without measuring fraud.

Source mix in the pool: `voice_text` 10,567 · `translated_tele_harmless` 8,484 · `core_harmless` 4,700 ·
`translated_tele_scam` 3,351 · `core_scam` 1,934 · `bothbosu` 1,600 · scenario_* 38.

Positive rate 38.17%. Groups 24,548 (max group size 2) — `group` is the lineage id, and any CV split must
keep a group on one side only.

## What this dataset can and cannot support

- **Can**: binary scam/benign detection, diacritic invariance, calibration, abstention, cross-corpus
  generalisation (the three `ext_*` sets), tier-2 subtype classification on `ext_thormia` only.
- **Cannot**: a full three-tier FraudRecon-style evaluation. The pool carries a binary label only, so
  phase-level (tier 2) and signal-level (tier 3) scoring is impossible on it. Do not report those numbers
  from this pool.

## Known properties a reviewer will ask about

- **196 rows (0.64%) are exact duplicates** after surface normalisation. Disclosed, not removed, because
  removal changes the class balance; the model reports both figures.
- **Shuffled-label AUC is 0.5023** — the pipeline carries no label information outside the features.
- **Group-disjoint CV is lower than stratified CV** (0.9788 vs 0.9806 acc). Quote the group-disjoint one.

## Licence

CC0-1.0 for this packaging. The underlying corpora keep their original terms; cite them if you use the data.
