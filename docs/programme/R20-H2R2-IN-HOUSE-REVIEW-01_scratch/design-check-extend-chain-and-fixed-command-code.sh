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

# ===== DESIGN CHECK (scratch, software TPM): service branch commits NV_Extend in the FIXED policy =====
INDEX=0x01534c21
ATTRS='policywrite|authread|policydelete|platformcreate|no_da|nt=extend'
# stable service branch = PolicyAuthorize result THEN PolicyCommandCode(NV_Extend): committed outside the signer's control
head -c 32 /dev/zero > "$WORK/trial-approved.policy"
tpm2_startauthsession -Q -S "$WORK/sf.trial"
tpm2_policyauthorize -Q -S "$WORK/sf.trial" -i "$WORK/trial-approved.policy" -q "$WORK/service-authorize.ref" -n "$WORK/service.name"
tpm2_policycommandcode -Q -S "$WORK/sf.trial" -L "$WORK/service-final.policy" TPM2_CC_NV_Extend
flush_session "$WORK/sf.trial"
# founder branch as in the packet
printf '\0\0\0\0' > "$WORK/zero4.bin"
openssl dgst -sha256 -sign "$WORK/founder.key.pem" -out "$WORK/founder.trial.sig" "$WORK/zero4.bin" >/dev/null 2>&1
load_external founder "$WORK/founder.trial.key.ctx" "$WORK/founder.trial.name"
tpm2_startauthsession -Q -S "$WORK/founder.trial.session"
tpm2_policysigned -Q -S "$WORK/founder.trial.session" -g sha256 -s "$WORK/founder.trial.sig" -f ecdsa -c "$WORK/founder.trial.key.ctx" -q "$WORK/founder-policy.ref"
flush_transients
tpm2_policycommandcode -Q -S "$WORK/founder.trial.session" -L "$WORK/founder-branch.policy" TPM2_CC_NV_UndefineSpaceSpecial
flush_session "$WORK/founder.trial.session"
tpm2_startauthsession -Q -S "$WORK/or.trial"
tpm2_policyor -Q -S "$WORK/or.trial" -L "$WORK/final-or.policy" sha256:"$WORK/service-final.policy","$WORK/founder-branch.policy"
flush_session "$WORK/or.trial"
tpm2_nvdefine -Q "$INDEX" -C p -s 32 -g sha256 -a "$ATTRS" -L "$WORK/final-or.policy"
tpm2_nvreadpublic "$INDEX" > "$WORK/nvpub.yaml"
awk '/^[[:space:]]*name:/{print $2; exit}' "$WORK/nvpub.yaml" | xxd -r -p > "$WORK/nv.name"

# build_ext PREFIX APPROVED_CMD|none CPHASH|none DATA_FILE : approved part chosen by the (possibly misbehaving) signer
build_ext() {
  local p=$1 acmd=$2 data=$3
  load_external service "$WORK/$p.pk.ctx" "$WORK/$p.pk.name"
  tpm2_startauthsession -Q --policy-session -S "$WORK/$p.session"
  tpm2_policysigned -Q -S "$WORK/$p.session" -g sha256 -f ecdsa -c "$WORK/$p.pk.ctx" -t 120 -x -q "$WORK/service-authorize.ref" --raw-data "$WORK/$p.raw"
  openssl dgst -sha256 -sign "$WORK/service.key.pem" -out "$WORK/$p.sig" "$WORK/$p.raw" >/dev/null 2>&1
  tpm2_policysigned -Q -S "$WORK/$p.session" -g sha256 -s "$WORK/$p.sig" -f ecdsa -c "$WORK/$p.pk.ctx" -t 120 -x -q "$WORK/service-authorize.ref"
  flush_transients
  [[ $acmd != none ]] && tpm2_policycommandcode -Q -S "$WORK/$p.session" "$acmd"
  tpm2_getpolicydigest -Q -S "$WORK/$p.session" -o "$WORK/$p.approved"
  cat "$WORK/$p.approved" "$WORK/service-authorize.ref" > "$WORK/$p.msg"
  openssl dgst -sha256 -sign "$WORK/service.key.pem" -out "$WORK/$p.asig" "$WORK/$p.msg" >/dev/null 2>&1
  load_external service "$WORK/$p.ak.ctx" "$WORK/$p.ak.name"
  tpm2_verifysignature -Q -c "$WORK/$p.ak.ctx" -g sha256 -m "$WORK/$p.msg" -s "$WORK/$p.asig" -f ecdsa -t "$WORK/$p.ticket"
  flush_transients
  tpm2_policyauthorize -Q -S "$WORK/$p.session" -i "$WORK/$p.approved" -q "$WORK/service-authorize.ref" -n "$WORK/service.name" -t "$WORK/$p.ticket"
  tpm2_policycommandcode -Q -S "$WORK/$p.session" TPM2_CC_NV_Extend 2>"$WORK/$p.cc.err" || { echo "T2D_${p}_SESSION_BUILD_REFUSED: $(head -c 120 "$WORK/$p.cc.err")"; return 1; }
  tpm2_policyor -Q -S "$WORK/$p.session" sha256:"$WORK/service-final.policy","$WORK/founder-branch.policy"
}
chain() { tpm2_nvread -C "$INDEX" -s 32 "$INDEX" 2>/dev/null | xxd -p -c64; }
echo "DC_CHAIN_START=$(chain)"
printf 'EVENT-ONE-DIGEST-0000000000000001' > "$WORK/e1.bin"; printf 'EVENT-TWO-DIGEST-0000000000000002' > "$WORK/e2.bin"
# DC1: honest service extend
build_ext x1 TPM2_CC_NV_Extend e1
tpm2_nvextend -Q -C "$INDEX" -P session:"$WORK/x1.session" -i "$WORK/e1.bin" "$INDEX"; flush_session "$WORK/x1.session"
EXPECT=$( (head -c 32 /dev/zero; cat "$WORK/e1.bin") | openssl dgst -sha256 -binary | xxd -p -c64 )
echo "DC1_EXTEND_ACCEPTED chain=$(chain) expected_H(old||e1)=$EXPECT match=$([[ $(chain) == $EXPECT ]] && echo YES || echo NO)"
# DC2: the extend value depends on the data: a second event gives a different, unique successor
PREV=$(chain)
build_ext x2 TPM2_CC_NV_Extend e2; tpm2_nvextend -Q -C "$INDEX" -P session:"$WORK/x2.session" -i "$WORK/e2.bin" "$INDEX"; flush_session "$WORK/x2.session"
EXP2=$( (xxd -r -p <<<"$PREV"; cat "$WORK/e2.bin") | openssl dgst -sha256 -binary | xxd -p -c64 )
echo "DC2_CHAIN_ADVANCED match=$([[ $(chain) == $EXP2 ]] && echo YES || echo NO)"
# DC3: the chain cannot be rewritten (plain write / set) even with a valid service approval for extend
set +e
tpm2_nvwrite -Q -C "$INDEX" -P session:"$WORK/x2.session" -i "$WORK/e1.bin" "$INDEX" 2>/dev/null; echo "DC3_NVWRITE_REWIND_REFUSED rc=$? (nonzero = refused)"
# DC4: MISBEHAVING SIGNER: approved part has NO command code; try to DELETE with the service branch
build_ext d1 none e1 && { tpm2_nvundefine -Q -C p -S "$WORK/d1.session" --with-policydelete "$INDEX" 2>"$WORK/d1.err"; echo "DC4_SERVICE_DELETE_NOCC_APPROVAL rc=$? $(head -c 100 "$WORK/d1.err")"; }
# DC5: MISBEHAVING SIGNER: approved part names the delete command code
build_ext d2 TPM2_CC_NV_UndefineSpaceSpecial e1 || echo "DC5_NOTE session build refused above"
if tpm2_nvreadpublic "$INDEX" >/dev/null 2>&1; then echo "DC_INDEX_STILL_PRESENT_AFTER_SERVICE_ATTEMPTS"; else echo "DC_INDEX_REMOVED_BY_SERVICE (design claim FALSE)"; fi
set -e
echo "DC_DONE physical_tpm=NO"
