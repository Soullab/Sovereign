#!/bin/bash
set -euo pipefail
umask 077

OUT=${1:-/tmp/h2r2-out}
WORK=$(mktemp -d /tmp/r20-h2r2.XXXXXX)
INDEX=0x01534c20
ATTRS='policywrite|authread|policydelete|platformcreate|no_da|nt=counter'
EXPIRATION=120
SERVICE_AUTHORIZE_REF='SOULLAB-R20-INCREMENT-AUTH-R3'
FOUNDER_POLICY_REF='SOULLAB-R20-DELETE-R3'
EVENT_REF_PREFIX='SOULLAB-R20-EVENT-R3-'
SOURCE_COMMIT='6032ef43edc3fd4b11923e5f6dbb7a72364895bc'
SOURCE_TREE='a4cf1a0d0fb5af3fdfc42588d41f3e162710fe27'

cleanup() {
  if [[ -f "$WORK/swtpm.pid" ]]; then
    kill "$(cat "$WORK/swtpm.pid")" 2>/dev/null || true
  fi
  rm -rf "$WORK"
}
trap cleanup EXIT INT TERM

rm -rf "$OUT"
mkdir -p "$OUT" "$WORK/state"

swtpm socket --tpm2 \
  --tpmstate dir="$WORK/state" \
  --ctrl type=tcp,port=2822 \
  --server type=tcp,port=2821 \
  --flags not-need-init \
  --log file="$WORK/swtpm.log",level=20 \
  --pid file="$WORK/swtpm.pid" \
  --daemon
export TPM2TOOLS_TCTI='swtpm:host=127.0.0.1,port=2821'
tpm2_startup -c

flush_transients() {
  local handle
  while read -r handle; do
    [[ -n "$handle" ]] && tpm2_flushcontext "$handle"
  done < <(tpm2_getcap handles-transient | awk '/^- /{print $2}')
}

flush_session() {
  [[ -f "$1" ]] && tpm2_flushcontext "$1" 2>/dev/null || true
}

expect_refusal() {
  local name=$1
  shift
  set +e
  "$@" >"$WORK/${name}.stdout" 2>"$WORK/${name}.stderr"
  local rc=$?
  set -e
  if [[ $rc -eq 0 ]]; then
    echo "REFUSED: expected failure succeeded: $name" >&2
    exit 80
  fi
  if grep -q 'No such file or directory' "$WORK/${name}.stderr"; then
    echo "REFUSED: harness failure in $name" >&2
    exit 81
  fi
  if ! grep -Eq 'ERROR:|WARNING:esys|tpm:error|tpm:warn' "$WORK/${name}.stderr"; then
    echo "REFUSED: no TPM/tool refusal evidence for $name" >&2
    exit 82
  fi
  cp "$WORK/${name}.stdout" "$OUT/${name}.stdout"
  cp "$WORK/${name}.stderr" "$OUT/${name}.stderr"
  printf '%s' "$rc"
}

make_p256() {
  local name=$1
  openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 \
    -out "$WORK/$name.key.pem" >/dev/null 2>&1
  openssl pkey -in "$WORK/$name.key.pem" -pubout \
    -out "$WORK/$name.pub.pem" >/dev/null 2>&1
  openssl pkey -in "$WORK/$name.key.pem" -check -noout >/dev/null 2>&1
}

load_external() {
  local name=$1 context=$2 nameout=$3
  tpm2_loadexternal -Q -C o -G ecc \
    -u "$WORK/$name.pub.pem" -c "$context" -n "$nameout"
}

make_p256 service
make_p256 founder
make_p256 wrong

for key in service founder wrong; do
  load_external "$key" "$WORK/$key.identity.ctx" "$WORK/$key.name"
  flush_transients
done

printf '%s' "$SERVICE_AUTHORIZE_REF" > "$WORK/service-authorize.ref"
printf '%s' "$FOUNDER_POLICY_REF" > "$WORK/founder-policy.ref"

# Stable service branch: PolicyAuthorize accepts event-specific approvedPolicy
# and resets it to a fixed digest bound to the service key and fixed ref.
head -c 32 /dev/zero > "$WORK/trial-approved.policy"
tpm2_startauthsession -Q -S "$WORK/service-final.trial"
tpm2_policyauthorize -Q \
  -S "$WORK/service-final.trial" \
  -i "$WORK/trial-approved.policy" \
  -q "$WORK/service-authorize.ref" \
  -n "$WORK/service.name" \
  -L "$WORK/service-final.policy"
flush_session "$WORK/service-final.trial"

# Stable founder branch: founder PolicySigned plus delete-only command code.
printf '\0\0\0\0' > "$WORK/zero4.bin"
openssl dgst -sha256 -sign "$WORK/founder.key.pem" \
  -out "$WORK/founder.trial.sig" "$WORK/zero4.bin" >/dev/null 2>&1
load_external founder "$WORK/founder.trial.key.ctx" "$WORK/founder.trial.name"
cmp "$WORK/founder.name" "$WORK/founder.trial.name"
tpm2_startauthsession -Q -S "$WORK/founder.trial.session"
tpm2_policysigned -Q \
  -S "$WORK/founder.trial.session" -g sha256 \
  -s "$WORK/founder.trial.sig" -f ecdsa \
  -c "$WORK/founder.trial.key.ctx" \
  -q "$WORK/founder-policy.ref"
flush_transients
tpm2_policycommandcode -Q \
  -S "$WORK/founder.trial.session" \
  -L "$WORK/founder-branch.policy" \
  TPM2_CC_NV_UndefineSpaceSpecial
flush_session "$WORK/founder.trial.session"

# Final fixed NV policy joins the non-overlapping branches.
tpm2_startauthsession -Q -S "$WORK/final-or.trial"
tpm2_policyor -Q \
  -S "$WORK/final-or.trial" \
  -L "$WORK/final-or.policy" \
  sha256:"$WORK/service-final.policy","$WORK/founder-branch.policy"
flush_session "$WORK/final-or.trial"

# Define only a disposable software-TPM counter.
tpm2_nvdefine -Q "$INDEX" -C p -s 8 -g sha256 \
  -a "$ATTRS" -L "$WORK/final-or.policy"
tpm2_nvreadpublic "$INDEX" > "$OUT/NV_PUBLIC_AFTER_DEFINE.yaml"
awk '/^[[:space:]]*name:/{print $2; exit}' \
  "$OUT/NV_PUBLIC_AFTER_DEFINE.yaml" | xxd -r -p > "$WORK/nv.name"
[[ "$(wc -c < "$WORK/nv.name" | tr -d ' ')" == '34' ]]

# Exact cpHash values are derived from TPM command code + handle Names.
# The initial delete hash is deliberately retained as a stale negative: after
# the first increment TPM sets TPMA_NV_WRITTEN, changing the NV public Name.
python3 - "$WORK/nv.name" "$WORK/increment.cphash" "$WORK/delete-prewrite.cphash" <<'PY'
import hashlib,struct,sys
from pathlib import Path
name=Path(sys.argv[1]).read_bytes()
assert len(name)==34
# NV_Increment has authorization and NV-index handles; both Names are this NV Name.
inc=hashlib.sha256(struct.pack('>I',0x00000134)+name+name).digest()
# NV_UndefineSpaceSpecial handle order: NV Name, then permanent platform handle.
delete=hashlib.sha256(
    struct.pack('>I',0x0000011F)+name+struct.pack('>I',0x4000000C)
).digest()
Path(sys.argv[2]).write_bytes(inc)
Path(sys.argv[3]).write_bytes(delete)
Path(sys.argv[2]+'.tpm2b').write_bytes(struct.pack('>H',len(inc))+inc)
Path(sys.argv[3]+'.tpm2b').write_bytes(struct.pack('>H',len(delete))+delete)
print('H2R2_CPHASH_FORMULAS=PASS')
print('INCREMENT_CPHASH='+inc.hex())
print('PREWRITE_DELETE_CPHASH='+delete.hex())
PY
tpm2_nvreadpublic "$INDEX" >/dev/null

# Canonical content-minimal event and event-specific PolicySigned policyRef.
python3 - "$WORK" "$INDEX" "$SOURCE_COMMIT" "$SOURCE_TREE" "$EVENT_REF_PREFIX" <<'PY'
import hashlib,json,pathlib,sys
work=pathlib.Path(sys.argv[1]); index=sys.argv[2]; commit=sys.argv[3]; tree=sys.argv[4]; prefix=sys.argv[5].encode()
def sha(b): return hashlib.sha256(b).hexdigest()
event={
 'protocol':'soullab.r20.h2r2.increment-event.v1',
 'domain':'cabin.offline.v1',
 'eventKind':'advance-currentness',
 'scopeRefDigest':sha(b'H2R2_FICTIONAL_SCOPE'),
 'fromGeneration':0,
 'toGeneration':1,
 'nvIndex':index,
 'nvNameHex':(work/'nv.name').read_bytes().hex(),
 'incrementCpHashHex':(work/'increment.cphash').read_bytes().hex(),
 'ledgerPredecessorSha256':'0'*64,
 'proposedLedgerHeadSha256':sha(b'H2R2_FICTIONAL_LEDGER_HEAD_1'),
 'sourceCommit':commit,
 'sourceTree':tree,
}
canonical=json.dumps(event,sort_keys=True,separators=(',',':')).encode()
digest=hashlib.sha256(canonical).digest()
(work/'event.json').write_bytes(canonical+b'\n')
(work/'event.digest').write_bytes(digest)
(work/'event.ref').write_bytes(prefix+digest)
event2={**event,'toGeneration':2,'proposedLedgerHeadSha256':sha(b'H2R2_FICTIONAL_LEDGER_HEAD_2')}
canonical2=json.dumps(event2,sort_keys=True,separators=(',',':')).encode()
(work/'event2.digest').write_bytes(hashlib.sha256(canonical2).digest())
(work/'event2.ref').write_bytes(prefix+hashlib.sha256(canonical2).digest())
print('H2R2_EVENT_DIGEST='+digest.hex())
PY

build_service_session() {
  local prefix=$1 cphash=$2 event_ref=$3 command_code=$4 auth_key=${5:-service}
  load_external service "$WORK/$prefix.policy-key.ctx" "$WORK/$prefix.policy-key.name"
  tpm2_startauthsession -Q --policy-session -S "$WORK/$prefix.session"
  tpm2_policysigned -Q \
    -S "$WORK/$prefix.session" -g sha256 -f ecdsa \
    -c "$WORK/$prefix.policy-key.ctx" -t "$EXPIRATION" -x \
    --cphash-input "$cphash.tpm2b" -q "$event_ref" \
    --raw-data "$WORK/$prefix.policy-signed.raw"
  openssl dgst -sha256 -sign "$WORK/$auth_key.key.pem" \
    -out "$WORK/$prefix.policy-signed.sig" \
    "$WORK/$prefix.policy-signed.raw" >/dev/null 2>&1
  tpm2_policysigned -Q \
    -S "$WORK/$prefix.session" -g sha256 \
    -s "$WORK/$prefix.policy-signed.sig" -f ecdsa \
    -c "$WORK/$prefix.policy-key.ctx" -t "$EXPIRATION" -x \
    --cphash-input "$cphash.tpm2b" -q "$event_ref"
  flush_transients
  tpm2_policycommandcode -Q -S "$WORK/$prefix.session" "$command_code"
  tpm2_getpolicydigest -Q -S "$WORK/$prefix.session" \
    -o "$WORK/$prefix.approved.policy"
  cat "$WORK/$prefix.approved.policy" "$WORK/service-authorize.ref" \
    > "$WORK/$prefix.authorize.message"
  openssl dgst -sha256 -sign "$WORK/$auth_key.key.pem" \
    -out "$WORK/$prefix.authorize.sig" \
    "$WORK/$prefix.authorize.message" >/dev/null 2>&1
  load_external "$auth_key" "$WORK/$prefix.authorize-key.ctx" \
    "$WORK/$prefix.authorize-key.name"
  tpm2_verifysignature -Q \
    -c "$WORK/$prefix.authorize-key.ctx" -g sha256 \
    -m "$WORK/$prefix.authorize.message" \
    -s "$WORK/$prefix.authorize.sig" -f ecdsa \
    -t "$WORK/$prefix.authorize.ticket"
  flush_transients
  tpm2_policyauthorize -Q \
    -S "$WORK/$prefix.session" \
    -i "$WORK/$prefix.approved.policy" \
    -q "$WORK/service-authorize.ref" \
    -n "$WORK/service.name" \
    -t "$WORK/$prefix.authorize.ticket"
  tpm2_getpolicydigest -Q -S "$WORK/$prefix.session" \
    -o "$WORK/$prefix.authorized.policy"
  cmp "$WORK/$prefix.authorized.policy" "$WORK/service-final.policy"
  tpm2_policyor -Q -S "$WORK/$prefix.session" \
    sha256:"$WORK/service-final.policy","$WORK/founder-branch.policy"
}

# Positive: one exact event authorizes one exact increment.
build_service_session service-positive \
  "$WORK/increment.cphash" "$WORK/event.ref" TPM2_CC_NV_Increment
tpm2_nvincrement -Q -C "$INDEX" \
  -P session:"$WORK/service-positive.session" "$INDEX"
flush_session "$WORK/service-positive.session"
tpm2_nvread -Q -C "$INDEX" -s 8 \
  -o "$WORK/counter-after-increment.bin" "$INDEX"
[[ "$(xxd -p -c 8 "$WORK/counter-after-increment.bin")" == '0000000000000001' ]]

# TPM sets TPMA_NV_WRITTEN after the first increment. Read and verify the new
# public Name, then derive the only deletion cpHash that is current now.
tpm2_nvreadpublic "$INDEX" > "$OUT/NV_PUBLIC_AFTER_INCREMENT.yaml"
awk '/^[[:space:]]*name:/{print $2; exit}' \
  "$OUT/NV_PUBLIC_AFTER_INCREMENT.yaml" | xxd -r -p \
  > "$WORK/nv-after-increment.name"
[[ "$(wc -c < "$WORK/nv-after-increment.name" | tr -d ' ')" == '34' ]]
python3 - \
  "$OUT/NV_PUBLIC_AFTER_DEFINE.yaml" \
  "$OUT/NV_PUBLIC_AFTER_INCREMENT.yaml" \
  "$WORK/nv.name" \
  "$WORK/nv-after-increment.name" \
  "$WORK/delete-current.cphash" <<'PY'
import hashlib,re,struct,sys
from pathlib import Path
before_text=Path(sys.argv[1]).read_text()
after_text=Path(sys.argv[2]).read_text()
before_name=Path(sys.argv[3]).read_bytes()
after_name=Path(sys.argv[4]).read_bytes()

def attribute_value(text):
    match=re.search(r'attributes:\s*\n(?:.*\n)*?\s*value:\s*(0x[0-9A-Fa-f]+)',text)
    assert match, text
    return int(match.group(1),16)

before_attrs=attribute_value(before_text)
after_attrs=attribute_value(after_text)
TPMA_NV_WRITTEN=0x20000000
assert after_attrs == (before_attrs | TPMA_NV_WRITTEN), (hex(before_attrs),hex(after_attrs))
assert before_name != after_name
current_delete=hashlib.sha256(
    struct.pack('>I',0x0000011F)+after_name+struct.pack('>I',0x4000000C)
).digest()
Path(sys.argv[5]).write_bytes(current_delete)
Path(sys.argv[5]+'.tpm2b').write_bytes(struct.pack('>H',32)+current_delete)
print('H2R2_NV_WRITTEN_TRANSITION=PASS')
print('PREWRITE_NV_NAME='+before_name.hex())
print('CURRENT_NV_NAME='+after_name.hex())
print('CURRENT_DELETE_CPHASH='+current_delete.hex())
PY

# ===================== T2 SCRATCH VARIANTS (software TPM only) =====================
python3 - "$WORK/nv-after-increment.name" "$WORK/increment2.cphash" <<'PY'
import hashlib,struct,sys
from pathlib import Path
n=Path(sys.argv[1]).read_bytes()
inc=hashlib.sha256(struct.pack('>I',0x134)+n+n).digest()
Path(sys.argv[2]).write_bytes(inc)
Path(sys.argv[2]+'.tpm2b').write_bytes(struct.pack('>H',32)+inc)
PY
counter() { tpm2_nvread -C "$INDEX" -s 8 "$INDEX" 2>/dev/null | xxd -p -c8; }
echo "T2_COUNTER_START=$(counter)"

# build_variant PREFIX CPHASH|none EVENT_REF CMD NONCE(0|1) SIGFILE(reuse if exists)
build_variant() {
  local p=$1 cph=$2 ref=$3 cmd=$4 nonce=$5 sig=$6
  local xa=() ca=()
  [[ $nonce == 1 ]] && xa=(-t "$EXPIRATION" -x)
  [[ $cph != none ]] && ca=(--cphash-input "$cph.tpm2b")
  load_external service "$WORK/$p.pk.ctx" "$WORK/$p.pk.name"
  tpm2_startauthsession -Q --policy-session -S "$WORK/$p.session"
  if [[ ! -f "$sig" ]]; then
    tpm2_policysigned -Q -S "$WORK/$p.session" -g sha256 -f ecdsa -c "$WORK/$p.pk.ctx" \
      "${xa[@]}" "${ca[@]}" -q "$ref" --raw-data "$WORK/$p.raw"
    openssl dgst -sha256 -sign "$WORK/service.key.pem" -out "$sig" "$WORK/$p.raw" >/dev/null 2>&1
  fi
  tpm2_policysigned -Q -S "$WORK/$p.session" -g sha256 -s "$sig" -f ecdsa -c "$WORK/$p.pk.ctx" \
    "${xa[@]}" "${ca[@]}" -q "$ref"
  flush_transients
  tpm2_policycommandcode -Q -S "$WORK/$p.session" "$cmd"
  tpm2_getpolicydigest -Q -S "$WORK/$p.session" -o "$WORK/$p.approved"
  cat "$WORK/$p.approved" "$WORK/service-authorize.ref" > "$WORK/$p.msg"
  openssl dgst -sha256 -sign "$WORK/service.key.pem" -out "$WORK/$p.asig" "$WORK/$p.msg" >/dev/null 2>&1
  load_external service "$WORK/$p.ak.ctx" "$WORK/$p.ak.name"
  tpm2_verifysignature -Q -c "$WORK/$p.ak.ctx" -g sha256 -m "$WORK/$p.msg" -s "$WORK/$p.asig" -f ecdsa -t "$WORK/$p.ticket"
  flush_transients
  tpm2_policyauthorize -Q -S "$WORK/$p.session" -i "$WORK/$p.approved" -q "$WORK/service-authorize.ref" \
    -n "$WORK/service.name" -t "$WORK/$p.ticket"
  tpm2_policyor -Q -S "$WORK/$p.session" sha256:"$WORK/service-final.policy","$WORK/founder-branch.policy"
}
inc() { tpm2_nvincrement -Q -C "$INDEX" -P session:"$WORK/$1.session" "$INDEX"; flush_session "$WORK/$1.session"; }

# V0 CONTROL: full nonce+cphash+expiry increment is accepted
build_variant v0 "$WORK/increment2.cphash" "$WORK/event2.ref" TPM2_CC_NV_Increment 1 "$WORK/v0.sig"
inc v0; echo "T2_V0_FULL_BINDING_ACCEPTED counter=$(counter)"

# V1: signature WITHOUT nonce/expiry (cpHash kept). Same signature used in two sessions.
rm -f "$WORK/v1.sig"
build_variant v1a "$WORK/increment2.cphash" "$WORK/event2.ref" TPM2_CC_NV_Increment 0 "$WORK/v1.sig"
inc v1a; echo "T2_V1_NONONCE_FIRST_USE counter=$(counter)"
build_variant v1b "$WORK/increment2.cphash" "$WORK/event2.ref" TPM2_CC_NV_Increment 0 "$WORK/v1.sig"
inc v1b; echo "T2_V1_NONONCE_SAME_SIG_REPLAYED_ACCEPTED counter=$(counter)"

# V2: signature WITHOUT cpHash binding (nonce kept), used against the real increment
rm -f "$WORK/v2.sig"
build_variant v2 none "$WORK/event2.ref" TPM2_CC_NV_Increment 1 "$WORK/v2.sig"
inc v2; echo "T2_V2_NOCPHASH_ACCEPTED counter=$(counter)"

# V3 CONTROL: the *committed* standard replay (nonce bound) is still refused for the V0 signature
load_external service "$WORK/c3.key.ctx" "$WORK/c3.key.name"
tpm2_startauthsession -Q --policy-session -S "$WORK/c3.session"
rc=$(expect_refusal V3CTRL_REPLAY tpm2_policysigned -Q -S "$WORK/c3.session" -g sha256 \
  -s "$WORK/v0.sig" -f ecdsa -c "$WORK/c3.key.ctx" -t "$EXPIRATION" -x \
  --cphash-input "$WORK/increment2.cphash.tpm2b" -q "$WORK/event2.ref")
echo "T2_V3_CONTROL_NONCE_REPLAY_REFUSED rc=$rc"
flush_session "$WORK/c3.session"; flush_transients

# V4: service key itself signs an approved policy for UndefineSpaceSpecial (delete) with current delete cphash
rm -f "$WORK/v4.sig"
python3 - "$WORK" <<'PY'
import hashlib,struct,sys
from pathlib import Path
w=Path(sys.argv[1]); n=(w/'nv-after-increment.name').read_bytes()
d=hashlib.sha256(struct.pack('>I',0x11F)+n+struct.pack('>I',0x4000000C)).digest()
(w/'d2.cphash').write_bytes(d); (w/'d2.cphash.tpm2b').write_bytes(struct.pack('>H',32)+d)
PY
build_variant v4 "$WORK/d2.cphash" "$WORK/event2.ref" TPM2_CC_NV_UndefineSpaceSpecial 1 "$WORK/v4.sig"
set +e
tpm2_nvundefine -Q -C p -S "$WORK/v4.session" --with-policydelete "$INDEX" 2>"$WORK/v4.err"; v4rc=$?
set -e
echo "T2_V4_SERVICE_KEY_SIGNED_DELETE rc=$v4rc"; head -c 300 "$WORK/v4.err"
if tpm2_nvreadpublic "$INDEX" >/dev/null 2>&1; then echo "T2_V4_INDEX_STILL_PRESENT"; else echo "T2_V4_INDEX_REMOVED_BY_SERVICE_KEY"; fi
echo "T2_DONE physical_tpm=NO"
