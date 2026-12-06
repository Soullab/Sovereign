# Local Image Generation — Storage Placement Plan

**Status**: VERIFIED 2026-12-06. First generation succeeded; numbers below are
measured, not estimated. Written after the Mac Studio storage lane.
**Companion**: `docs/ops/STORAGE_CLASSIFICATION_POLICY.md` (classify by custody,
regenerability, ownership, access latency — not by pathname size).
**Purpose**: a private, local image capability for Soullab's Elemental
Renaissance art direction, with no monthly subscription and no member data
leaving the machine.

## Measured facts this plan is built on

All measured on the Mac Studio (M4 Max, 48 GB unified memory) on 2026-12-06.

| Volume | Filesystem | Free | Suitable for |
| --- | --- | --- | --- |
| Internal (`/System/Volumes/Data`) | APFS | 28 GiB | app bundle, caches |
| T7 Shield | APFS | ~203 GiB | anything needing symlinks, exec bits, a venv |
| Lexar | **ExFAT** | 1.6 TiB | plain files only — model weights, output |

Four checkout roots were relocated onto T7 on 2026-12-06 (`~/worktrees`,
`~/.jarvis-worktrees`, `~/.review-worktrees`,
`~/MAIA-SOVEREIGN/.claude/worktrees`), which is why internal free space is
no longer consumed by lane growth.

## The target in the original brief was wrong

The brief asked for **200 GB free internal**. That is not achievable here and
the architecture does not need it.

The internal volume is 460 GB with roughly 400 GB of content that is wanted:
repositories, Voice Memos (~20 GB), Downloads (~13 GB), `~/Library`. Six weeks
of reclamation moved it from 460 MB free to the high 30s GiB, and the remaining
mass is not caches. Reaching 200 GB would mean deleting material someone wants.

Since the plan stores models externally, the internal requirement is only the
application, its caches and working space: **40–60 GB is sufficient, and ~10 GB
is the realistic install cost.** Do not plan against a 200 GB internal figure.

## First run — measured 2026-12-06

The brief assumed this capability needed installing. It was already present:
`mflux` 0.24.0 (MLX-native, ~50 generators), `~/ComfyUI`, `comfy-mcp`, and
`HF_HOME` already pointing at `/Volumes/T7 Shield/huggingface`.

**Draw Things was not needed and was not installed.** mflux is the better fit
for Soullab: it is scriptable, so JARVIS can drive generation, cataloguing and
refinement directly, which a GUI application cannot.

| Measure | Result |
| --- | --- |
| Command | `mflux-generate-flux2 --model flux2-klein-4b --quantize 8 --low-ram --steps 4` |
| Resolution | 768 x 768 |
| Model download | 13.9 GB (16.0 GB reconstructed) at 141 MB/s, to T7 |
| Generation | **20 s** (4 steps @ 5.1 s/it) |
| **Peak MLX memory** | **8.89 GB** |
| Total wall clock | 1:20 including the one-time download |
| Internal disk consumed | **none** — model and output both on T7 |
| Authentication | **not required** — FLUX.2 Klein 4B is ungated |

Two corrections to the earlier guidance in this document:

- The memory concern was overstated for this size. 8.89 GB peak on a 48 GB
  machine leaves real headroom even with lanes running. The paging risk applies
  to 20-35 GB models, not to a quantised 4B.
- `mflux-generate` refuses the Klein models. They need `mflux-generate-flux2`.
  The error names the right entry point.

Still true: the first download is 14 GB, so `HF_HOME` must point off the
internal volume **before** the first run, not after.

## Placement

| Component | Location | Why |
| --- | --- | --- |
| Draw Things app | `/Applications` (internal) | signed app bundle; ExFAT cannot carry exec bits or code signatures |
| Model weights | `/Volumes/Lexar/soullab-image-models/` | plain `.safetensors`; ExFAT is fine and 1.6 TB is the room |
| Generated output, references | `/Volumes/Lexar/soullab-image-output/` | bulk, no special filesystem needs |
| ComfyUI, if adopted later | T7 (APFS) | Python venv, symlinks, exec bits — **cannot** live on ExFAT |
| Scratch/caches | internal | small and latency-sensitive |

## ExFAT constraints — the three that bite

1. **Not journaled.** An unclean unmount mid-write can corrupt a 30 GB file
   with no recovery. **Download to internal or T7 first, verify the checksum,
   then move to Lexar.** Never download a large model directly onto it.
2. **Cannot be FileVault-encrypted.** The brief asked to verify encryption;
   on ExFAT it is structurally unavailable. Model weights are public and do not
   need it. Finished artwork or anything private belongs in an encrypted
   sparsebundle on Lexar — the pattern already in use there
   (`Soullab-Private-Archive-R2.dmg.sparsebundle`).
3. **No symlinks, no exec bits, case-insensitive.** This is why the application
   layer cannot live there. It is the same constraint that ruled Lexar out as a
   relocation target for checkouts earlier in this lane.

## Memory is the real limit, not disk

48 GB is **unified** — shared between the image model, macOS, the browser and
every Claude Code lane. Measured on this machine during the storage lane:

- Safari alone has held 7–16 GB across its tab processes
- swap has written 10+ GB/day onto the internal volume under normal load
- a 30B Ollama model (32–40 GiB floor) is viable only as the sole workload

So a 20–35 GB full-precision image model will page heavily and push swap back
onto the disk this lane spent six weeks clearing.

**Start with one quantised 4–8 GB model.** Run generation when the lanes are
idle. Treat "free space right now" as unreliable for planning — internal free
drifted 38 → 28 GiB in under an hour of ordinary lane activity on 2026-12-06.

## Model selection — verify, do not assume

The brief named FLUX.2 Klein 4B as commercially usable. **Check the model card
before downloading.** Licensing in that family has changed more than once, and
"commercially usable" is the load-bearing claim for Soullab's use. This document
deliberately does not assert a license.

Selection criteria, in order:

1. License permits the intended commercial use — confirmed on the card, dated
2. Apple Silicon / MLX optimised, or well-supported by Draw Things
3. Quantised build available at 4–8 GB
4. Only then: output quality

## Install sequence

Nothing below is done yet. Each step is checkable.

1. Confirm free space with lanes idle, not mid-session.
2. Create the external directories:
   `mkdir -p /Volumes/Lexar/soullab-image-models /Volumes/Lexar/soullab-image-output`
3. Install Draw Things to `/Applications`.
4. Point its model directory at `/Volumes/Lexar/soullab-image-models`.
5. Download the chosen model **to internal or T7**, verify its checksum against
   the publisher's, then move it to Lexar.
6. Generate one test image with the lanes idle. Record wall-clock time and peak
   memory (`ps -Amo rss,comm | head -5` during the run).
7. Only after that measurement, decide whether a second or larger model fits.

## What this plan protects

Per the brief and `STORAGE_CLASSIFICATION_POLICY.md`, nothing below is touched
by any step above: repositories and worktrees, backups and sparsebundles,
original artwork, manuscripts, private creative material, existing Ollama
models (~158 GB, already on Lexar at
`/Volumes/Lexar/Soullab-Intelligence-Reserve/R2-20261129/ollama-store`),
`~/Downloads`, and Voice Memos.

## Open questions

- Lexar's SMART health was not reported by `diskutil info`; worth a separate
  check before it holds the only copy of generated work.
- Lexar already carries `AI_PROVIDER_BOUNDARY_CANONICAL_20261025` with 12,590
  uncommitted files — the largest body of unprotected work on any drive here.
  Resolve that before adding more weight to the same volume.
- Whether generated artwork needs encryption at rest is a founder decision, not
  a technical one. It determines whether output goes to a plain directory or a
  sparsebundle.
