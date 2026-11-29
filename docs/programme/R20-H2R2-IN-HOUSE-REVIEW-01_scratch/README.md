# R20-H2R2-IN-HOUSE-REVIEW-01 — scratch instruments

Disposable review instruments. **Not** part of any gate, build, or shipped source.
They test the H2R2 crash-prefix **model**, not a production witness.

Layout expected when running (copy the packet's model and original test beside these):

```
prototype/crash_safe_witness_model.py   sha256 fbff22d4f20442a905cc7437866fecae4cc87921917959902d4ddb3112e70694
tests/test_crash_safe_witness_model.py  sha256 ab0d4147938702e382ca2760bc59d6aba6a39160ae34607421a1387484eb8f59
tests/test_adversarial_laws.py          (this folder)
mutate.py  findings.py  explore.py      (this folder)
```

Source packet: `R20_H2R2_P256_POLICYAUTHORIZE_R1_20261026` (T7 `soullab-content/Soullab-Review-Packets/`).

```bash
python3 -I tests/test_crash_safe_witness_model.py                      # packet's 23
python3 -I tests/test_adversarial_laws.py                              # 15 added laws
python3 -I mutate.py tests/test_crash_safe_witness_model.py tests/test_adversarial_laws.py
python3 -I findings.py                                                 # model-gap witnesses
python3 -I explore.py baseline 7 ; python3 -I explore.py anchored 7    # bounded exhaustive
```

`explore.py`'s `Anchored` class is a **scratch design candidate**, not an implementation or a proposal for admission.

## Added 2026-10-27
- `t2-swtpm-variants.sh` — T2 variants on a disposable software TPM (container, `--network none`; setup is lines 1–299 of the packet canary). Findings §3d.
- `tests/test_crash_prefix_laws2.py` — set 3: Part A = 12 laws (must pass on the packet model), Part B = 4 executed witnesses. `mutate2.py` — 7 structural mutants. For mutation runs, use a copy of the file with `class WitnessesB` removed so witnesses cannot inflate kill counts.
- `h1r2/scratch-h1r2-g5-g9.test.mjs`, `h1r2/g8-mutants.py` — H1R2 G5–G9 witnesses and source mutants. Findings §3f.
- `floor_model.py [depth]` — where could the trust-config floor/revocation state live, and how does a restored backup or device swap defeat each placement (D0–D3). Bounded exhaustive; model only. Findings §3h.
- `design-check-extend-chain-and-fixed-command-code.sh` — software-TPM check of two design claims used by the TPM-policy design note (extend chain semantics; command code committed in the fixed service branch). `t2-swtpm-variants.sh` was patched 2026-10-27: its index-presence test now uses `tpm2_nvreadpublic` (the first version grepped a zero-padded handle that the TPM prints without the leading zero).
