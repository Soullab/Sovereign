#!/usr/bin/env python3
"""Scratch model: where could the trust-configuration FLOOR / REVOCATION state live, and how is each
placement defeated by a restored backup? Bounded exhaustive exploration. MODEL ONLY: no real storage, TPM,
filesystem or timing. Configs C1..C5 are public signed blobs the attacker may hold forever.

Safety S1 (the property): once a config was superseded or revoked by an AUTHORISED act (ghost state,
never restorable), no later admit of it succeeds.
Designs:
  D0 floor in the application store only (restorable)
  D1 floor in a TPM monotonic counter; revocation LIST in the application store
  D2 floor in a TPM counter; revocation expressed ONLY as a floor raise (no list)
  D3 = D2 + configs are device-bound (a swapped-in device refuses configs issued for another device)
Usage: floor_model.py [depth]"""
import collections, sys

K = (1, 2, 3, 4, 5)


def fresh():
    return dict(app_floor=0, app_rev=frozenset(), tpm_floor=0, snaps=(None, None), dev=0,
                ghost_floor=0, ghost_rev=frozenset(), issuedB=frozenset(), unauth=False)


def freeze(s):
    return (s["app_floor"], s["app_rev"], s["tpm_floor"], s["snaps"], s["dev"], s["ghost_floor"],
            s["ghost_rev"], s["issuedB"], s["unauth"])


def thaw(t):
    return dict(zip(("app_floor", "app_rev", "tpm_floor", "snaps", "dev", "ghost_floor", "ghost_rev", "issuedB", "unauth"), t))


def eff_floor(d, s): return s["app_floor"] if d == "D0" else s["tpm_floor"]


def set_floor(d, s, v):
    if d == "D0": s["app_floor"] = max(s["app_floor"], v)
    else: s["tpm_floor"] = max(s["tpm_floor"], v)


def admit(d, s, k):
    if d == "D3":
        if s["dev"] != 0 and (s["dev"], k) not in s["issuedB"]: return False   # config must have been issued for THIS device instance
    if k < eff_floor(d, s): return False
    if d in ("D0", "D1") and k in s["app_rev"]: return False
    set_floor(d, s, k)                                                    # high-water mark on admission
    return True


def actions(d, cls='both'):
    a = [("admit", k) for k in K] + [("raise", k) for k in K] + [("snap", 0), ("snap", 1), ("restore", 0), ("restore", 1)]
    if d in ("D0", "D1"): a += [("revoke", k) for k in K]
    else: a += [("revoke", k) for k in K]          # D2/D3 express it as raise(k+1)
    a += [("swap", 0), ("swap", 1), ("swap", None)]
    if d != "D0": a += [("unauth_raise",)]
    if cls == "restore-only": a = [x for x in a if x[0] != "swap"]
    if cls == "swap-only": a = [x for x in a if x[0] not in ("snap", "restore")] + [("snap", 0), ("snap", 1)] * 0
    if d == "D3": a += [("issueB", k) for k in K]
    return a


def step(d, s, a):
    s = dict(s); op = a[0]; ok = None
    if op == "admit":
        ok = admit(d, s, a[1])
        if ok:
            if a[1] < s["ghost_floor"] or a[1] in s["ghost_rev"]: s["viol"] = ("S1 admitted config C%d after it was superseded/revoked" % a[1])
    elif op == "raise":
        set_floor(d, s, a[1]); s["ghost_floor"] = max(s["ghost_floor"], a[1])
    elif op == "revoke":
        k = a[1]
        if d in ("D0", "D1"):
            s["app_rev"] = s["app_rev"] | {k}
        else:
            set_floor(d, s, k + 1)
        s["ghost_rev"] = s["ghost_rev"] | {k}
        if d in ("D2", "D3"): s["ghost_floor"] = max(s["ghost_floor"], k + 1)
    elif op == "snap":
        sn = list(s["snaps"]); sn[a[1]] = (s["app_floor"], s["app_rev"]); s["snaps"] = tuple(sn)
    elif op == "restore":
        if s["snaps"][a[1]] is None: return None
        s["app_floor"], s["app_rev"] = s["snaps"][a[1]]                  # TPM counter is NOT restored
    elif op == "swap":                                                     # new device, fresh TPM counter, app store from backup or empty
        s["tpm_floor"] = 0; s["dev"] = s["dev"] + 1 if d == "D3" else 0
        if a[1] is None: s["app_floor"], s["app_rev"] = 0, frozenset()
        else:
            if s["snaps"][a[1]] is None: return None
            s["app_floor"], s["app_rev"] = s["snaps"][a[1]]
    elif op == "unauth_raise":
        s["tpm_floor"] += 1; s["unauth"] = True                            # someone with counter-raise authority wider than root
    elif op == "issueB":
        if s["dev"] != 0 and a[1] >= s["ghost_floor"]: s["issuedB"] = s["issuedB"] | {(s["dev"], a[1])}
    return s


def admissible_exists(d, s):
    for k in K:
        t = dict(s)
        if admit(d, t, k) and k >= s["ghost_floor"] and k not in s["ghost_rev"]: return True
    return False


def explore(d, depth, cls='both', cap=600_000):
    q = collections.deque([(freeze(fresh()), ())]); seen = {freeze(fresh())}
    safety = None; dead = None; n = 0
    while q:
        t, path = q.popleft()
        if len(path) >= depth: continue
        s0 = thaw(t)
        for a in actions(d, cls):
            s = step(d, s0, a)
            if s is None: continue
            v = s.pop("viol", None)
            np_ = path + (a[0] + (str(a[1]) if len(a) > 1 and a[1] is not None else ""),)
            if v and (safety is None or len(np_) < len(safety[1])): safety = (v, np_)
            ft = freeze(s)
            if ft in seen: continue
            seen.add(ft); n += 1
            if n > cap: return safety, dead, n, False
            q.append((ft, np_))
    return safety, dead, n, True


if __name__ == "__main__":
    depth = int(sys.argv[1]) if len(sys.argv) > 1 else 6
    for d in ("D0", "D1", "D2", "D3"):
        for cls in ("restore-only", "swap-only", "both"):
            sf, dd, n, done = explore(d, depth, cls)
            print(f"{d} [{cls}] depth={depth} states={n} complete={done}")
            print("   SAFETY:", "no violation within bound" if not sf else f"VIOLATION {sf[0]}\n      shortest ({len(sf[1])}): " + " -> ".join(sf[1]))
