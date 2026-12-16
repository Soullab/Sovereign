set -o pipefail
DEV="${K00_DEVICE:-A0736AC8-793B-516F-AC72-C076DB6CEE38}"
BID=life.soullab.voicekernel.vpio02sid
BID_HIST=life.soullab.voicekernel.vpio02
SID_CONTAINER=85948DBD-BA8F-4679-950D-31767B1C24E5
TEAM=ZVK2X646Z2
CAL03=$HOME/voice-2026-witness/source-level-calibration-03
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
ROOT=$HOME/voice-2026-witness/sid-launch-viability-read-01
case "$ROOT" in /tmp/*|/private/tmp/*|/var/folders/*|/private/var/folders/*|/Volumes/*) echo "evidence root must be durable" >&2; exit 2;; esac
mkdir -p "$ROOT"
git -C "$HOME/MAIA-SOVEREIGN" fetch origin feature/voice-2026-record-of-record-20260916 || exit 2
WT=$ROOT/worktree-$STAMP
test ! -e "$WT" || exit 2
git -C "$HOME/MAIA-SOVEREIGN" worktree add --detach "$WT" origin/feature/voice-2026-record-of-record-20260916 || exit 2
cd "$WT" || exit 2
ln -s "$HOME/MAIA-SOVEREIGN/node_modules" node_modules
git checkout -b feature/sid-launch-viability-read-01-$STAMP || exit 2
DEST=docs/programme/VOICE-2026/driver-ledger/SID-LAUNCH-VIABILITY-READ-01-$STAMP
mkdir -p "$DEST"
git rev-parse HEAD > "$DEST/head.txt"
echo "read 1: signing identity and provisioning validity on this Mac (read-only; nothing is signed, built, installed or launched)"
date -u +%Y-%m-%dT%H:%M:%SZ > "$DEST/read1-taken-at-utc.txt"
security find-identity -v -p codesigning > "$DEST/read1-codesigning-identities.txt" 2>&1 || true
grep -c "$TEAM\|Kelly Nezat" "$DEST/read1-codesigning-identities.txt" > "$DEST/read1-identity-match-count.txt" 2>&1 || true
ls -la "$HOME/Library/MobileDevice/Provisioning Profiles/" > "$DEST/read1-profiles-listing.txt" 2>&1 || true
for p in "$HOME/Library/MobileDevice/Provisioning Profiles/"*.mobileprovision; do [ -e "$p" ] || continue; n=$(basename "$p" .mobileprovision); security cms -D -i "$p" > "$ROOT/profile-$n.plist" 2>/dev/null || continue; { printf '%s\t' "$n"; plutil -extract Name raw -o - "$ROOT/profile-$n.plist" 2>/dev/null | tr '\n' '\t'; plutil -extract TeamIdentifier.0 raw -o - "$ROOT/profile-$n.plist" 2>/dev/null | tr '\n' '\t'; plutil -extract ExpirationDate raw -o - "$ROOT/profile-$n.plist" 2>/dev/null | tr '\n' '\t'; plutil -extract Entitlements.application-identifier raw -o - "$ROOT/profile-$n.plist" 2>/dev/null; echo; } >> "$DEST/read1-profiles.tsv"; rm -f "$ROOT/profile-$n.plist"; done
grep -i "voicekernel\|$TEAM" "$DEST/read1-profiles.tsv" > "$DEST/read1-profiles-voicekernel.tsv" 2>&1 || true
echo "read 2: default output and Bluetooth on this Mac, sampled twelve times at five-second spacing (read-only; nothing is set)"
system_profiler SPBluetoothDataType -json > "$DEST/read2-bluetooth.json" 2>/dev/null || true
grep -o '"controller_state" *: *"[^"]*"' "$DEST/read2-bluetooth.json" | head -1 > "$DEST/read2-bluetooth-state.txt" 2>&1 || true
cat > "$ROOT/default-output.py" <<'PY'
import json,sys
raw=open(sys.argv[1],encoding='utf-8').read(); raw=raw[raw.find('{'):raw.rfind('}')+1]
items=[]
for g in json.loads(raw).get('SPAudioDataType',[]): items.extend(g.get('_items',[]))
ds=[x for x in items if x.get('coreaudio_default_audio_output_device')=='spaudio_yes']
print(' | '.join(f"{x.get('_name')} {x.get('coreaudio_device_transport')}" for x in ds) or 'NO-DEFAULT')
PY
for i in 1 2 3 4 5 6 7 8 9 10 11 12; do t=$(date -u +%H:%M:%SZ); system_profiler SPAudioDataType -json > "$ROOT/audio-$i.json" 2>/dev/null; d=$(python3 "$ROOT/default-output.py" "$ROOT/audio-$i.json" 2>/dev/null || echo "READ-FAILED"); v=$(osascript -e 'get volume settings' 2>/dev/null || echo "READ-FAILED"); printf '%s\t%s\t%s\t%s\n' "$i" "$t" "$d" "$v" >> "$DEST/read2-output-watch.tsv"; rm -f "$ROOT/audio-$i.json"; [ "$i" -lt 12 ] && sleep 5; done
rm -f "$ROOT/default-output.py"
cut -f3,4 "$DEST/read2-output-watch.tsv" | sort | uniq -c > "$DEST/read2-output-watch-distinct.txt"
echo "read 3: device state (observation only)"
date -u +%Y-%m-%dT%H:%M:%SZ > "$DEST/read3-taken-at-utc.txt"
xcrun devicectl device info lockState --device "$DEV" --json-output "$DEST/read3-lockState.json" > "$DEST/read3-lockState.stdout" 2>&1 || true
xcrun devicectl device info displays --device "$DEV" --json-output "$DEST/read3-displays.json" > "$DEST/read3-displays.stdout" 2>&1 || true
xcrun devicectl device info apps --device "$DEV" --bundle-id "$BID" --json-output "$DEST/read3-apps-vpio02sid.json" > "$DEST/read3-apps-vpio02sid.stdout" 2>&1 || true
xcrun devicectl device info apps --device "$DEV" --bundle-id "$BID_HIST" --json-output "$DEST/read3-apps-vpio02.json" > "$DEST/read3-apps-vpio02.stdout" 2>&1 || true
xcrun devicectl device info processes --device "$DEV" --json-output "$DEST/read3-processes.json" > "$DEST/read3-processes.stdout" 2>&1 || true
echo "vpio02sid installed entries: $(grep -c "\"bundleIdentifier\" : \"$BID\"" "$DEST/read3-apps-vpio02sid.json" 2>/dev/null) · sid container lines: $(grep -c "$SID_CONTAINER" "$DEST/read3-apps-vpio02sid.json" 2>/dev/null) · vpio02 installed entries: $(grep -c "\"bundleIdentifier\" : \"$BID_HIST\"" "$DEST/read3-apps-vpio02.json" 2>/dev/null) · harness lines now: $(grep -ci VoiceKernelHarness "$DEST/read3-processes.json" 2>/dev/null)" | tee "$DEST/read3-state.txt"
echo "read 4: the two uncarried CALIBRATION-03 preflight refusals, copied verbatim"
for d in "$CAL03"/worktree-*/docs/programme/VOICE-2026/driver-ledger/SOURCE-LEVEL-CALIBRATION-03-preflight-*; do [ -d "$d" ] || continue; n=$(basename "$d"); mkdir -p "$DEST/read4-$n"; cp "$d"/audio-output-check.txt "$d"/head.txt "$d"/app-check.txt "$d"/installed-identity-check.txt "$DEST/read4-$n/" 2>/dev/null || true; ls "$d" > "$DEST/read4-$n/listing.txt"; done
cp "$CAL03/preflight-current.txt" "$DEST/read4-preflight-current.txt" 2>/dev/null || true
( cd "$DEST" && find . -type f ! -name SHA256SUMS.run | LC_ALL=C sort | xargs shasum -a 256 ) > "$ROOT/$STAMP.SHA256SUMS.run"
mv "$ROOT/$STAMP.SHA256SUMS.run" "$DEST/SHA256SUMS.run"
git add "$DEST"
git commit -m "witness(voice-2026): SID launch-viability read (signing/provisioning validity · default-output watch · device state · uncarried CALIBRATION-03 preflight refusals; $STAMP)" || exit 2
git push -u origin feature/sid-launch-viability-read-01-$STAMP || exit 2
git log -1 --format=%H
echo "SID-LAUNCH-VIABILITY-READ-01 $STAMP PUSHED $(cat "$DEST/read3-state.txt") · distinct-output-states $(wc -l < "$DEST/read2-output-watch-distinct.txt" | tr -d ' ')"
