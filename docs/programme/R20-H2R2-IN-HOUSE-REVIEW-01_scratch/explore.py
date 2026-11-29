#!/usr/bin/env python3
"""Bounded exhaustive exploration of crash / replay / snapshot / restore sequences (scratch).
Invariants:
  I2 ledger.generation <= tpm_counter
  I3 recover()=="CURRENT" implies ledger.generation == tpm_counter and no pending
  I4 no two verified receipts for the same generation carry different heads (no equivocation)
Usage: explore.py [baseline|anchored] [depth]"""
import collections, copy, importlib.util, pathlib, sys

P = pathlib.Path(__file__).resolve().parent / "prototype" / "crash_safe_witness_model.py"
spec = importlib.util.spec_from_file_location("m", P)
m = importlib.util.module_from_spec(spec); sys.modules["m"] = m; spec.loader.exec_module(m)


class Anchored(m.CrashSafeWitnessModel):
    """CANDIDATE (scratch only): TPM-side state also records WHICH event advanced it (as an NV
    hash/extend would). Every finalize path (advance resume AND recover) must match that anchor."""
    @property
    def tpm_counter(self): return self._tpm
    @tpm_counter.setter
    def tpm_counter(self, v):
        if hasattr(self, "_tpm") and v == self._tpm + 1:
            self.tpm_event_digest = getattr(self, "_cur", None)
        self._tpm = v
    def __init__(self):
        self._cur = None; self.tpm_event_digest = None
        super().__init__()
    def advance(self, event, credential, **kw):
        p = self.ledger.pending
        self._cur = p.event_digest if p is not None else event.digest
        return super().advance(event, credential, **kw)
    def _finalize_pending(self):
        p = self.ledger.pending
        if p is not None and self.tpm_event_digest != p.event_digest:
            self.hold_reason = "TPM_ADVANCED_BY_DIFFERENT_EVENT"
            raise m.Refusal("TPM_ADVANCED_BY_DIFFERENT_EVENT")
        return super()._finalize_pending()


def build(kind):
    return Anchored() if kind == "anchored" else m.CrashSafeWitnessModel()


def key(w, slots, used):
    L = w.ledger
    pend = None if L.pending is None else (L.pending.event_digest, L.pending.phase)
    lk = (L.generation, L.head_sha256, L.committed_event_digest, pend)
    sk = tuple(None if s is None else (s.generation, s.head_sha256, s.committed_event_digest,
               None if s.pending is None else (s.pending.event_digest, s.pending.phase)) for s in slots)
    return (w.tpm_counter, lk, sk, w.hold_reason, tuple(sorted(w._ack_cache)),
            getattr(w, "tpm_event_digest", None), tuple(e.digest for e in used))


def record(issued, w):
    for r in list(w._ack_cache.values()) + ([w.ledger.signed_receipt] if w.ledger.signed_receipt else []):
        if w.verify_receipt(r):
            issued.setdefault(r["body"]["generation"], set()).add(r["body"]["headSha256"])


def check(w, issued, recovered=None):
    if w.ledger.generation > w.tpm_counter: return "I2 ledger ahead of TPM"
    if recovered == "CURRENT" and (w.ledger.generation != w.tpm_counter or w.ledger.pending): return "I3 CURRENT while diverged"
    for g, heads in issued.items():
        if len(heads) > 1: return f"I4 equivocation at generation {g}"
    return None


def explore(kind, depth, cap=400_000):
    c = build(kind).credential()
    start = (build(kind), (None, None), (), {})
    q = collections.deque([(start, ())]); seen = set(); nodes = 0; found = {}
    while q:
        (w, slots, used, issued), path = q.popleft()
        if len(path) >= depth: continue
        events = {e.digest: e for e in [w.event(n) for n in ("a", "b")]}
        for e in used: events[e.digest] = e
        acts = [("advance", e, cr) for e in events.values()
                for cr in ("none", "after_prepare", "after_tpm_increment", "after_ledger_commit")]
        acts += [("recover",), ("snap", 0), ("snap", 1), ("restore", 0), ("restore", 1)]
        for a in acts:
            w2, sl2, us2, is2 = copy.deepcopy(w), list(slots), list(used), copy.deepcopy(issued)
            rec = None
            try:
                if a[0] == "advance":
                    w2.advance(a[1], c, crash_at=a[2])
                    if all(a[1].digest != u.digest for u in us2): us2.append(a[1])
                elif a[0] == "recover": rec = w2.recover()
                elif a[0] == "snap": sl2[a[1]] = w2.snapshot_ledger()
                elif a[0] == "restore":
                    if sl2[a[1]] is None: continue
                    w2.restore_ledger(sl2[a[1]])
            except m.Refusal:
                pass
            record(is2, w2)
            nm = tuple(sorted((k, tuple(sorted(v))) for k, v in is2.items()))
            label = a[0] + (":" + a[2] if a[0] == "advance" else "") + (str(a[1]) if a[0] in ("snap", "restore") else "") \
                + ("(" + a[1].event_id + "@g" + str(a[1].from_generation) + ")" if a[0] == "advance" else "")
            npath = path + (label,)
            v = check(w2, is2, rec)
            if v and v not in found: found[v] = npath
            k = (key(w2, sl2, us2), nm)
            if k in seen: continue
            seen.add(k); nodes += 1
            if nodes > cap: return found, nodes, False
            q.append(((w2, tuple(sl2), tuple(us2), is2), npath))
    return found, nodes, True


if __name__ == "__main__":
    kind = sys.argv[1] if len(sys.argv) > 1 else "baseline"
    depth = int(sys.argv[2]) if len(sys.argv) > 2 else 6
    found, nodes, complete = explore(kind, depth)
    print(f"model={kind} depth={depth} states={nodes} complete={complete}")
    if not found: print("NO INVARIANT VIOLATION FOUND within bound")
    for v, path in found.items():
        print(f"VIOLATION {v}\n   shortest path ({len(path)}): " + " -> ".join(path))
