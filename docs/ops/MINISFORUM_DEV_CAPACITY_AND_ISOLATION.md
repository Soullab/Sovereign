# Minisforum as Development Infrastructure — Capacity Budget and Isolation Spec

**Status:** proposal · **Measured:** 2026-12-14 · **Refs:** #1913, #1938

Minisforum (UM790, LAN `192.168.0.104`) runs MAIA production. This document
records what was measured when a development build was first run on it, what
capacity that leaves, and what isolation does **not** yet exist. It authorizes
nothing. The capacity numbers are observations from one build, not a model.

---

## 1 · Why this exists

On 2026-12-14 the Mac Studio sat at 8.0 GiB free on a 460 GiB volume (99%
capacity), with ~15 GB of that disk consumed by swapfiles and 55.5 GB held in
130 checkout trees carrying uncommitted or unpushed work. Cleanup recovered
~6 GiB and then hit its floor: what remained was swap (needs a restart) and
held work (must not be deleted).

The structural answer was to stop building on the machine that was already
15 GB into swap. Minisforum had 477 GB free and 16 cores at 0.07 load.

A development build now runs there. This document is the capacity and safety
accounting that should have preceded it.

---

## 2 · Measured host state (2026-12-14, 19:45 UTC)

```
nproc                16
Mem    total 29Gi · used 9.6Gi · free 1.4Gi · buff/cache 19Gi · available 19Gi
Swap   total 8.0Gi · used 8.0Gi · free 304Ki
Disk   /dev/nvme0n1p2  937G · used 413G · avail 477G · 47%
Uptime 200 days · load average 0.07 0.07 0.08
Node   host v18.19.1 · npm 9.2.0
```

Two readings matter more than the rest:

- **Swap is 100% full.** 8.0 GiB of 8.0 GiB, 304 KiB free, after 200 days
  uptime. The 19 GiB "available" is real, but there is **no elastic buffer
  underneath it**. A spike has nowhere to go except the OOM killer.
- **The host Node is v18.19.1**, too old for this repo (Next.js 16 requires
  Node 20+). Production is unaffected because it builds inside Docker with its
  own Node. Development must stay containerized or provision its own Node.

### Production processes observed on the host

```
npm exec tsx scripts/run-session-summary-worker.ts
npm exec tsx scripts/run-media-worker.ts
npm exec tsx scripts/run-comms-analysis-worker.ts
```

plus the `maia-*` containers (`maia-sovereign`, `maia-postgres`, `maia-caddy`,
`maia-comms-worker`, `maia-whisper`, `maia-rlm`, `maia-api`).

**Production runs npm.** This is recorded explicitly because it was assumed
otherwise — see §5.

---

## 3 · Measured build cost

Checkout `~/dev-builds/sovereign`, cloned from `~/MAIA-SOVEREIGN`, built in
`node:22` under Docker.

| Measurement | Value |
|---|---|
| `node_modules` on disk | 2.4 GB |
| Install wall time | ~4 min (detached container) |
| Build at `--memory=10g` | **OOM-killed** during page-data collection |
| — peak before kill | 9.962 GiB / 10 GiB (99.6%), CPU 97% (GC thrash) |
| Build at `--memory=14g` | **completed, `exit=0`, `oom=false`** (twice) |
| — peak observed | ~9.3 GiB, CPU ~340% |
| Static page generation | 1,004 pages · 15 workers · **5.1 s** |
| Next.js | 16.4.6, webpack, `tsconfig.core.json` |

### Where the memory goes

Peak is not compilation — it is **page-data collection and static generation**,
where Next.js forks up to 15 workers and each loads MAIA's full runtime
(Elder Council, consciousness engines, SQLite). That phase killed the 10 GiB
run. The 5.1 s figure for 1,004 pages is what 16 idle cores buy; it is also
why the memory peak is sharp rather than gradual.

### A knob that does not work

`package.json`'s build script begins:

```
export NODE_OPTIONS=--max-old-space-size=8192
```

This **overrides** any `NODE_OPTIONS` passed on the command line. A heap
ceiling cannot be set per-invocation; only a container or cgroup limit is
enforceable from outside. An 8 GiB heap plus webpack's native allocations is
why a 10 GiB container was never going to be enough.

---

## 4 · Capacity budget

| Claim | GiB |
|---|---|
| Host total | 29.0 |
| Production steady state | 9.6 |
| One development build (ceiling) | 14.0 |
| **Sum** | **23.6** |
| Remaining margin | 5.4 |
| Swap available as overflow | **0** |

**Therefore: one concurrent development build.** Not "multiple development
sessions". A second concurrent build at the same ceiling would commit 37.6 GiB
against 29 GiB of RAM and no swap, and the OOM killer would choose among
candidates that include `maia-postgres`.

Disk is not the constraint: 477 GB free against ~3 GB per dev tree, and the
pre-deploy gate's 60 GB floor is untouched.

Raising the build ceiling above 14 GiB is **not** the way to absorb a larger
build. The lever is fewer parallel workers (`experimental.cpus` in
`next.config.js`), which reduces the peak rather than making room for it.

---

## 5 · Isolation: what does not exist

The plan to use this box for development names isolation from "live services,
databases and credentials" as a constraint. **That isolation is currently
absent.** What exists is a memory cap on one container.

| Boundary | State |
|---|---|
| Memory | Per-container `--memory` flag only. No cgroup slice. |
| User | Dev container runs as uid 1000 = `soullab` — the same user that owns the production checkout, `.deploy.lock` and env files. |
| Credentials | Nothing prevents a dev process reading production env files or reaching `maia-postgres`. A build does not need them; nothing stops it. |
| Process table | Shared. A host-level signal can reach production workers. |
| Docker daemon | Shared. A dev invocation can address production containers. |

It works today because a build happens not to touch any of it — which is not
isolation, it is coincidence.

### The near-miss that proves it

While debugging a stuck install, a `pkill -u soullab -f "npm-cli.js"` was
proposed, on the stated reasoning that "production containers run
`node server.js`, not npm." That reasoning was false. The three worker
processes in §2 run under npm, and the command would likely have killed all
three. It was not run only because the read-only `pgrep` was executed first
and showed what was there.

**Discipline this establishes:** on a host that runs production, no signal-
sending command is issued before the process list it would match has been
printed and read.

---

## 6 · Proposed isolation spec

Not implemented. Each item is a precondition for treating this box as
development infrastructure rather than a convenience.

1. **Separate unix user** (e.g. `maiadev`) owning `/srv/dev-builds`, with no
   read access to `~soullab/MAIA-SOVEREIGN`, its env files, or `.deploy.lock`.
   Docker access via rootless Docker or a `systemd-run` wrapper — **not** by
   adding the user to the `docker` group, which is equivalent to root.
2. **cgroup v2 slice** with a hard memory limit for all development work
   collectively, so the budget in §4 is enforced by the kernel rather than by
   remembering to pass a flag.
3. **Credential boundary**: no `DATABASE_URL` in the dev environment; no
   network path from dev containers to `maia-postgres`.
4. **Checkout outside `soullab`'s home**, so a path mistake cannot land in the
   production tree.
5. **Named, detached containers** for every long job, as now — the fixed
   `--name` makes a duplicate collide rather than race, which is the only
   reason the current setup is survivable.
6. **Swap headroom**, or an explicit decision to run without it. 8.0/8.0 after
   200 days is a standing condition, not a transient.

---

## 7 · Milestone 2 — "does not affect production", made measurable

Qualitative non-interference is not checkable. Proposed criteria, sampled
during a full build:

- `maia-sovereign` response latency unchanged against a pre-build baseline.
- Worker queue depth for the three §2 workers does not grow.
- No OOM events in `dmesg` for the duration.
- `maia-postgres` uptime unbroken.
- Swap usage does not increase.

A build that completes while any of these moves has not demonstrated
isolation — it has demonstrated luck.

---

## 8 · What is true today

- A development build completes on minisforum: `exit=0`, `oom=false`,
  1,004 pages, under a 14 GiB ceiling. Verified twice -- first on a commit
  ~900 behind (see below), then on `bcbb0c8fc`, the GitHub tip, writing
  `.next/BUILD_ID` = `HYOankVdjzCRlhLZg38Bl`.
- The lane is GitHub-direct: the dev clone fetches
  `git@github.com:SoullabTech/Sovereign.git` rather than the production
  checkout, after an earlier build silently compiled a commit ~900 behind
  because fetching a local clone returns its branches, not its
  remote-tracking refs.
- Next.js telemetry is disabled in this checkout.
- Capacity supports **one** build at a time.
- Isolation from production is **not** in place.
- JARVIS coordinates nothing yet: the storage panel is proposal-only step 4
  (`JARVIS_RESOURCE_CUSTODIAN_SPEC.md` §9) and its work is blocked.

---

## 9 · Open risk, recorded not actioned

- **Minisforum is production.** Using it as development infrastructure
  concentrates risk on one machine rather than distributing it; a hardware
  failure now takes both.
- **~29 GB of images** pinned by five idle qualification containers
  (`candidate-ca9ae2a21`, `pre-baseline-reconcile-69bfb428d7ee749`, two
  `writer-full-recovery-*`, `staging`) — gate 5 owner decision, #1913 / #1800.
- **55.5 GB of uncommitted work** across 130 trees on the Mac Studio, on a
  disk at 97%. Single-copy. Larger risk than the space shortage.
- `~/dev-builds/stale-*` directories from interrupted installs, sweepable once
  nothing is writing.
