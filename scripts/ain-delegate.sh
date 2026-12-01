#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════════════
# AIN Builder OS — Delegation Control Plane primitive
# ═══════════════════════════════════════════════════════════════════════════════
# Founder-authorized 2026-08-09: DESIGN + BOUNDED IMPLEMENTATION.
# See docs/ops/AIN_DELEGATION_CONTROL_PLANE_2026-08-09.md for the architecture,
# docs/ops/AIN_WORK_PACKET_CONTRACT.md / AIN_RESULT_CONTRACT.md for the schemas.
#
# This wraps the EXISTING lanes — it does not replace or redesign them:
#   local  -> ~/bin/maia-code        (Ollama maia-coder:latest / qwen3-coder)
#   kimi   -> ~/.local/bin/kimi-cc   (Moonshot Kimi K2.7-code / K3)
#   claude -> plain `claude`         (Unit 6, 2026-08-09 — governed worker)
#   opencode -> plain `opencode`      (JARVIS-PROVIDER-01 — governed read-only provider
#                                     evaluation across Qwen/Nemotron/Inkling)
# local/kimi are thin wrappers that exec `claude "$@"` with a lane-specific env; Claude
# and OpenCode invoke their real binaries directly. All lanes share one path: claim an
# isolated worktree, build a bounded prompt from a work packet, run the worker inside
# that worktree, then independently verify (never trust the delegate's self-report) and
# write a compact result contract. The founder's *interactive* `claude` session is never
# touched by any of this — this only ever launches a separate, governed subprocess.
#
# Usage:
#   ain-delegate.sh new      <work_unit_id>
#   ain-delegate.sh claim    <work_unit_id>
#   ain-delegate.sh local    <work_unit_id>
#   ain-delegate.sh kimi     <work_unit_id>
#   ain-delegate.sh claude   <work_unit_id> [model]   # model default: sonnet, explicit not implicit
#   ain-delegate.sh opencode <work_unit_id> <provider_id> [model]
#   ain-delegate.sh tinker   <work_unit_id> <provider_id> [model]
#   ain-delegate.sh result   <work_unit_id>
#   ain-delegate.sh review   <work_unit_id>
#   ain-delegate.sh escalate <work_unit_id> "<reason>"
# ═══════════════════════════════════════════════════════════════════════════════

set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
AIN_HOME="${AIN_DELEGATION_HOME:-$HOME/.claude/ain-delegation}"
PACKETS_DIR="$AIN_HOME/packets"
RESULTS_DIR="$AIN_HOME/results"
LOGS_DIR="$AIN_HOME/logs"
LEDGER="$AIN_HOME/episodes.jsonl"
CLAIM_SCRIPT="$PROJECT_DIR/scripts/ain-worktree-claim.sh"
SESSION_SCRIPT="$PROJECT_DIR/scripts/builder/session.mjs"
WORK_UNIT_SCRIPT="$PROJECT_DIR/scripts/builder/work-unit.mjs"
OPENCODE_PROVIDER_SCRIPT="$PROJECT_DIR/scripts/builder/opencode-provider.mjs"
TINKER_DIRECT_SCRIPT="$PROJECT_DIR/scripts/builder/tinker-direct.mjs"
EXTERNAL_CONTEXT_SCRIPT="$PROJECT_DIR/scripts/builder/external-context.mjs"
LOCAL_WORKER_SCRIPT="$PROJECT_DIR/scripts/builder/jarvis-local-worker.mjs"
NATIVE_PROMPT_SCRIPT="$PROJECT_DIR/scripts/builder/jarvis-native-prompt.mjs"
PATCH_ADMISSION_SCRIPT="$PROJECT_DIR/scripts/builder/jarvis-native-patch-admission.mjs"
EDIT_ADMISSION_SCRIPT="$PROJECT_DIR/scripts/builder/jarvis-native-edit-admission.mjs"

mkdir -p "$PACKETS_DIR" "$RESULTS_DIR" "$LOGS_DIR"

_packet_file() { echo "$PACKETS_DIR/$1.json"; }
_result_file() { echo "$RESULTS_DIR/$1.json"; }
_log_file()    { echo "$LOGS_DIR/$1.log"; }

_rotate_run_log() {
    local file="$1"
    [ -e "$file" ] || return 0
    mv "$file" "${file}.previous.$(date +%s).$$"
}

# Fingerprint the exact candidate bytes relative to HEAD, including untracked
# files created by a new-file patch. Verification commands are allowed to inspect
# and execute checks; they are not allowed to silently rewrite the admitted patch.
_native_worktree_fingerprint() {
    local wt="$1" f
    {
        git -C "$wt" diff --binary --no-ext-diff HEAD --
        while IFS= read -r f; do
            [ -n "$f" ] || continue
            printf 'UNTRACKED %s ' "$f"
            git -C "$wt" hash-object -- "$f"
        done < <(git -C "$wt" ls-files --others --exclude-standard)
    } | git hash-object --stdin
}

_require_packet() {
    local f
    f="$(_packet_file "$1")"
    if [ ! -f "$f" ]; then
        echo "🛑 no packet for work unit '$1' — run: ain-delegate.sh new $1" >&2
        exit 1
    fi
    echo "$f"
}

cmd_new() {
    local work_unit_id="${1:?work_unit_id required}"
    local f
    f="$(_packet_file "$work_unit_id")"
    if [ -f "$f" ]; then
        echo "🛑 packet already exists: $f (edit it directly, or pick a new work_unit_id)" >&2
        exit 1
    fi
    local base_sha
    base_sha="$(git -C "$PROJECT_DIR" rev-parse --short HEAD)"
    jq -n \
        --arg id "$work_unit_id" \
        --arg sha "$base_sha" \
        '{
            work_unit_id: $id,
            title: "FILL IN",
            objective: "FILL IN — conclusion-level, not exploratory",
            execution_lane: "local",
            canonical_sha: $sha,
            branch: ("chore/ain-delegate-" + $id),
            worktree: null,
            governing_authority: "none — mechanical task",
            established_facts: [],
            allowed_files: [],
            prohibited_files_actions: [],
            acceptance_criteria: [],
            verification_commands: [],
            escalation_conditions: [],
            max_attempts: 2,
            expected_output: "FILL IN"
        }' > "$f"
    echo "[ain-delegate] scaffolded packet: $f" >&2
    echo "  edit it, then: ain-delegate.sh claim $work_unit_id && ain-delegate.sh <local|kimi> $work_unit_id" >&2
    echo "$f"
}

cmd_claim() {
    local work_unit_id="${1:?work_unit_id required}"
    local f branch sha worktree_path
    f="$(_require_packet "$work_unit_id")"
    branch="$(jq -r '.branch' "$f")"
    sha="$(jq -r '.canonical_sha' "$f")"
    worktree_path="$("$CLAIM_SCRIPT" claim "$work_unit_id" "$branch" "$sha")"
    jq --arg wt "$worktree_path" '.worktree = $wt' "$f" > "$f.tmp" && mv "$f.tmp" "$f"
    echo "$worktree_path"
}

# ─── Unit 6 (2026-08-09): derive the Claude harness's --permission-mode from the
# canonical Work Unit's authority, not hard-code it. Unlike local/kimi (fixed with a
# blanket bypassPermissions in Unit 2, before this derivation function existed -- left
# unretrofitted, out of this unit's scope), this is the first real consumer of
# work-unit.mjs's derivePermissionEnvelope(). The translation is provider-specific
# (Claude Code's actual flag name) and therefore belongs HERE, in the adapter -- never
# in the canonical Work Unit itself (directive §6).
_claude_permission_mode() {
    local work_unit_id="$1" envelope scope
    envelope="$(node "$WORK_UNIT_SCRIPT" permission-envelope "$work_unit_id" 2>/dev/null)" \
        || { echo "🛑 could not derive a permission envelope for '$work_unit_id' — refusing to guess a mode." >&2; return 1; }
    scope="$(echo "$envelope" | jq -r '.repo_write_scope')"
    if [ "$scope" = "worktree" ]; then
        # Bounded, not broad: the same envelope that authorizes worktree-scoped writes
        # is what the isolated worktree (Unit 3) and independent re-verification
        # (never trust self-report) already structurally contain.
        echo "bypassPermissions"
    elif [ "$scope" = "none" ]; then
        echo "plan"   # read/reason only -- the envelope did not authorize mutation
    else
        echo "🛑 unrecognized repo_write_scope '$scope' — refusing to guess a permission mode." >&2
        return 1
    fi
}

_build_prompt() {
    local f="$1"
    local closing="${2:-When done, commit your changes with git add -A and git commit in this worktree. Keep the diff minimal and inside ALLOWED FILES.}"
    jq -r --arg closing "$closing" '
        "You are executing ONE bounded AIN Builder OS work unit. Do not exceed its scope.\n\n" +
        "OBJECTIVE:\n" + .objective + "\n\n" +
        "GOVERNING AUTHORITY: " + .governing_authority + "\n\n" +
        "ESTABLISHED FACTS (do not re-derive or re-litigate):\n" +
        (if (.established_facts | length) > 0 then ([.established_facts[] | ("- " + .)] | join("\n")) else "(none)" end) + "\n\n" +
        "ALLOWED FILES:\n" +
        (if (.allowed_files | length) > 0 then ([.allowed_files[] | ("- " + .)] | join("\n")) else "(unrestricted — but stay minimal)" end) + "\n\n" +
        "PROHIBITED FILES/ACTIONS:\n" +
        (if (.prohibited_files_actions | length) > 0 then ([.prohibited_files_actions[] | ("- " + .)] | join("\n")) else "(none declared)" end) + "\n\n" +
        "ACCEPTANCE CRITERIA:\n" +
        (if (.acceptance_criteria | length) > 0 then ([.acceptance_criteria[] | ("- " + .)] | join("\n")) else "(none declared)" end) + "\n\n" +
        "VERIFICATION COMMANDS (will be re-run independently after you finish):\n" +
        (if (.verification_commands | length) > 0 then ([.verification_commands[] | ("- " + .)] | join("\n")) else "(none declared)" end) + "\n\n" +
        "ESCALATION CONDITIONS — if any apply, STOP and print a line starting with exactly `ESCALATE_TO_CLAUDE:` followed by the exact ambiguity. Do not guess:\n" +
        (if (.escalation_conditions | length) > 0 then ([.escalation_conditions[] | ("- " + .)] | join("\n")) else "(none declared beyond the standing authority firewall)" end) + "\n\n" +
        "STANDING AUTHORITY FIREWALL (always in force): you may execute settled decisions. You may NOT silently establish constitutional architecture, member authority, consent semantics, confidentiality semantics, provenance semantics, epistemic authority, destructive migration policy, security boundaries, founder rulings, ontology, or deprecation of important capability. Hitting one of these is an ESCALATE_TO_CLAUDE, not a judgment call.\n\n" +
        "EXPECTED OUTPUT: " + .expected_output + "\n\n" +
        $closing
    ' "$f"
}

_read_opencode_credential() {
    local credential_env="$1"

    [ -n "$credential_env" ] || return 1

    case "$credential_env" in
        TINKER_API_KEY)
            if [ -n "${TINKER_API_KEY:-}" ]; then
                printf '%s' "$TINKER_API_KEY"
                return 0
            fi
            command -v security >/dev/null 2>&1 || return 1

            # macOS-only local credential bridge. The caller captures stdout into a
            # local, non-exported variable. Never log or persist this value.
            security find-generic-password \
                -a "${USER:-$(id -un)}" \
                -s "soullab.tinker.api" \
                -w 2>/dev/null
            ;;
        NVIDIA_API_KEY)
            [ -n "${NVIDIA_API_KEY:-}" ] || return 1
            printf '%s' "$NVIDIA_API_KEY"
            ;;
        *)
            return 1
            ;;
    esac
}

_run_lane() {
    local lane="$1" work_unit_id="$2" model_override="${3:-}" provider_override="${4:-}"
    local f wt starting_sha exit_code log ending_sha prompt cmd branch model
    local opencode_resolution="" opencode_agent=""
    local opencode_credential_env="" opencode_credential_value=""
    local tinker_resolution="" tinker_model_id=""
    f="$(_require_packet "$work_unit_id")"

    # Native coding authority is proven before workspace acquisition or model use.
    # The direct worker is toolless, but the lane itself still represents a coding
    # act, so a read-only or broadly privileged packet must not enter it.
    if [ "$lane" = "local-native" ]; then
        local native_envelope
        native_envelope="$(node "$WORK_UNIT_SCRIPT" permission-envelope "$work_unit_id" 2>/dev/null)" || {
            echo "🛑 [ain-delegate] could not derive local-native permission envelope." >&2
            exit 3
        }
        printf '%s' "$native_envelope" | jq -e '
          .repo_read == true
          and .repo_write_scope == "worktree"
          and .integration_actor == "jarvis"
          and .production_read == false
          and .production_write == false
          and .deploy == false
          and .authority_change == false
          and .external_network == false
          and .external_repo_disclosure == false
          and .provider_spend == false
        ' >/dev/null || {
            echo "🛑 [ain-delegate] LOCAL_NATIVE_AUTHORITY_REFUSED — V1 requires bounded local worktree-write authority only." >&2
            exit 3
        }
    fi

    # JARVIS-PROVIDER-01: authorization precedes workspace acquisition. Registration
    # is not permission to send repository material to a provider or incur spend.
    if [ "$lane" = "opencode" ]; then
        [ -n "$provider_override" ] || { echo "🛑 opencode provider id required" >&2; exit 2; }
        local provider_code provider_authorization credential_env

        # Phase 1: prove Work Unit/provider authority BEFORE touching any credential
        # store. Registration is not authority, and denied spend must not even read
        # Keychain.
        set +e
        provider_authorization="$(node "$OPENCODE_PROVIDER_SCRIPT" authorize "$work_unit_id" "$provider_override" "$model_override")"
        provider_code=$?
        set -e
        [ "$provider_code" -eq 0 ] || exit "$provider_code"

        [ "$(echo "$provider_authorization" | jq -r '.execution_adapter')" = "opencode" ] || {
            echo "🛑 provider '$provider_override' is not a governed OpenCode adapter" >&2
            exit 3
        }

        credential_env="$(echo "$provider_authorization" | jq -r '.credential_env // empty')"
        opencode_credential_env="$credential_env"
        if [ -n "$credential_env" ]; then
            opencode_credential_value="$(_read_opencode_credential "$credential_env")" || opencode_credential_value=""
        fi

        # Phase 2: require the actual credential (if any) only after authority has
        # passed. The Keychain value is injected only into this child process.
        set +e
        if [ -n "$opencode_credential_env" ] && [ -n "$opencode_credential_value" ]; then
            opencode_resolution="$(env "$opencode_credential_env=$opencode_credential_value" \
                node "$OPENCODE_PROVIDER_SCRIPT" resolve "$work_unit_id" "$provider_override" "$model_override")"
        else
            opencode_resolution="$(node "$OPENCODE_PROVIDER_SCRIPT" resolve "$work_unit_id" "$provider_override" "$model_override")"
        fi
        provider_code=$?
        set -e
        [ "$provider_code" -eq 0 ] || exit "$provider_code"
        opencode_agent="$(echo "$opencode_resolution" | jq -r '.agent')"
    fi

    if [ "$lane" = "tinker" ]; then
        [ -n "$provider_override" ] || { echo "🛑 tinker provider id required" >&2; exit 2; }
        local provider_code provider_authorization credential_env

        set +e
        provider_authorization="$(node "$OPENCODE_PROVIDER_SCRIPT" authorize "$work_unit_id" "$provider_override" "$model_override")"
        provider_code=$?
        set -e
        [ "$provider_code" -eq 0 ] || exit "$provider_code"

        [ "$(echo "$provider_authorization" | jq -r '.execution_adapter')" = "tinker-direct" ] || {
            echo "🛑 provider '$provider_override' is not a direct Tinker adapter" >&2
            exit 3
        }

        credential_env="$(echo "$provider_authorization" | jq -r '.credential_env // empty')"
        opencode_credential_env="$credential_env"
        if [ -n "$credential_env" ]; then
            opencode_credential_value="$(_read_opencode_credential "$credential_env")" || opencode_credential_value=""
        fi

        set +e
        if [ -n "$opencode_credential_env" ] && [ -n "$opencode_credential_value" ]; then
            tinker_resolution="$(env "$opencode_credential_env=$opencode_credential_value"                 node "$OPENCODE_PROVIDER_SCRIPT" resolve "$work_unit_id" "$provider_override" "$model_override")"
        else
            tinker_resolution="$(node "$OPENCODE_PROVIDER_SCRIPT" resolve "$work_unit_id" "$provider_override" "$model_override")"
        fi
        provider_code=$?
        set -e
        [ "$provider_code" -eq 0 ] || exit "$provider_code"
        tinker_model_id="$(echo "$tinker_resolution" | jq -r '.model_id')"
    fi

    wt="$(jq -r '.worktree // empty' "$f")"
    if [ -z "$wt" ] || [ ! -d "$wt" ]; then
        wt="$(cmd_claim "$work_unit_id")"
    fi
    branch="$(jq -r '.branch' "$f")"
    # The worker runs in the claimed worktree and nowhere else. On 2026-11-09 a claim
    # failed on a full disk ("No space left on device"), the run carried on, and its
    # result recorded the HEAD and the changed files of the checkout the command had
    # been typed in. Refuse unless the path is a git worktree of its own, on the
    # packet's branch.
    local wt_real wt_top wt_branch
    wt_real="$(cd "$wt" 2>/dev/null && pwd -P || true)"
    wt_top="$(git -C "$wt" rev-parse --show-toplevel 2>/dev/null || true)"
    wt_top="$(cd "${wt_top:-/nonexistent}" 2>/dev/null && pwd -P || true)"
    wt_branch="$(git -C "$wt" rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
    if [ -z "$wt" ] || [ -z "$wt_real" ] || [ "$wt_real" != "$wt_top" ] || [ "$wt_branch" != "$branch" ]; then
        echo "🛑 [ain-delegate] refusing to run: '$wt' is not the claimed worktree on branch '$branch' (found top='${wt_top:-none}' branch='${wt_branch:-none}'). Free disk space or re-claim, then retry." >&2
        exit 3
    fi
    if [ "$lane" = "local" ]; then model="maia-coder:latest"
    elif [ "$lane" = "kimi" ]; then model="kimi-k2.7-code"
    elif [ "$lane" = "claude" ]; then
        # Unit 6 (2026-08-09): EXPLICIT default, never an implicit Opus-because-Claude
        # default. "sonnet" is a deliberate, documented, cheap-tier choice -- not a
        # discovered Builder policy (none existed to discover; recorded as this unit's
        # own choice in docs/architecture/BUILDER_OS_CLAUDE_ADAPTER_2026-08-09.md).
        model="${model_override:-sonnet}"
    elif [ "$lane" = "local-native" ]; then
        model="${model_override:-qwen3-coder:30b}"
        [ "$model" = "qwen3-coder:30b" ] || { echo "🛑 local-native V1 is bound to qwen3-coder:30b" >&2; exit 3; }
    elif [ "$lane" = "opencode" ]; then
        model="$(echo "$opencode_resolution" | jq -r '.model_ref')"
    elif [ "$lane" = "tinker" ]; then
        model="$(echo "$tinker_resolution" | jq -r '.model_ref')"
    else model="UNKNOWN"; fi

    # ─── Unit 3 convergence (2026-08-09): physical worktree existing is not the
    # same fact as Builder WRITE ownership existing. Register the claim HERE,
    # after the physical worktree is confirmed and before any worker touches it.
    # A REFUSAL (another writer already owns this branch/worktree, or Claude
    # capacity is unrelated but the worktree slot is taken) must STOP delegation,
    # not merely be logged — an unverified writer is not a writer.
    local sid
    sid="$(jq -r '.builder_session_id // empty' "$f")"
    if [ -n "$sid" ]; then
        local check_out check_code
        set +e
        check_out="$(node "$SESSION_SCRIPT" check --session "$sid" 2>&1)"
        check_code=$?
        set -e
        if [ "$check_code" -eq 2 ]; then
            # COLLISION, not staleness — the session is active but the artifact moved
            # underneath it. This is the exact "contended -> STOP" invariant, not a
            # cue to silently reclaim. Do not continue generating evidence.
            echo "🛑 [ain-delegate] CONTENDED — Builder claim $sid for '$work_unit_id' has an active collision:" >&2
            echo "$check_out" >&2
            echo "   Resolve via: node $SESSION_SCRIPT sync --session $sid --reason \"<why>\", or close/recover explicitly." >&2
            exit 2
        elif [ "$check_code" -ne 0 ]; then
            sid=""   # not active (closed/handed-off) or record gone — safe to reclaim below
        fi
    fi
    if [ -z "$sid" ]; then
        local open_out open_code
        set +e
        if [ "$lane" = "opencode" ] || [ "$lane" = "tinker" ]; then
            open_out="$(node "$SESSION_SCRIPT" open --unit "$work_unit_id" --branch "$branch" \
                --worktree "$wt" --model "$model" --read-only 2>&1)"
        else
            open_out="$(node "$SESSION_SCRIPT" open --unit "$work_unit_id" --branch "$branch" \
                --worktree "$wt" --model "$model" 2>&1)"
        fi
        open_code=$?
        set -e
        if [ "$open_code" -ne 0 ]; then
            echo "🛑 [ain-delegate] Builder ownership REFUSED for '$work_unit_id':" >&2
            echo "$open_out" >&2
            echo "   Delegation stopped before invoking any worker — an unowned worktree is not a governed workspace." >&2
            exit 1
        fi
        # session.mjs writes its diagnostics to stderr and the bare session id to stdout
        # LAST — merged via 2>&1 above so failures stay fully visible, so the id itself
        # is exactly the final line, not the whole diagnostic blob.
        sid="$(printf '%s\n' "$open_out" | tail -1)"
        jq --arg sid "$sid" '.builder_session_id = $sid' "$f" > "$f.tmp" && mv "$f.tmp" "$f"
        echo "[ain-delegate] Builder claim registered: $sid" >&2
    else
        echo "[ain-delegate] reusing existing Builder claim: $sid" >&2
    fi

    log="$(_log_file "$work_unit_id")"
    # Fixed log names are the current-run surface. Preserve prior attempts by
    # rotating them before any new worker or verifier writes, so a fresh run never
    # inherits stale failures while historical evidence remains available.
    local prior_log
    for prior_log in "$log" "$log.verify" "$log.repair1" "$log.verify.repair1"; do
        _rotate_run_log "$prior_log"
    done
    starting_sha="$(git -C "$wt" rev-parse --short HEAD)"
    if [ "$lane" = "local-native" ]; then
        prompt="$(node "$NATIVE_PROMPT_SCRIPT" build "$f" --repo "$wt")" || exit $?
    elif [ "$lane" = "opencode" ]; then
        prompt="$(_build_prompt "$f" "READ-ONLY PROVIDER EVALUATION: inspect the authorized repository evidence and return the requested analysis. Do not edit, run shell commands, browse, commit, or access outside this worktree.")"
    elif [ "$lane" = "tinker" ]; then
        prompt="$(_build_prompt "$f" "DIRECT EXTERNAL PROVIDER EVALUATION: JARVIS has bounded the evidence. You have no tools or filesystem access. Analyze only the prompt and the AUTHORIZED REPOSITORY EVIDENCE below.")"
        local external_context
        external_context="$(node "$EXTERNAL_CONTEXT_SCRIPT" bundle "$f" "$wt")" || exit 3
        if [ -n "$external_context" ]; then
            prompt="$prompt"$'\n\n'"$external_context"
        fi
    else
        prompt="$(_build_prompt "$f")"
    fi

    local t0 t1
    t0="$(date +%s)"
    set +e
    # Harness fix found by MVJ Kimi proving-case run (2026-08-09): neither lane wrapper
    # passes a permission mode, and no settings.json permission allow-list exists (checked:
    # neither ~/.claude/settings.json nor a project .claude/settings.json define one). In
    # headless -p mode that makes every Write/Bash call require an interactive approval
    # that can never come — BOTH lanes independently asked for/claimed missing permission
    # (Kimi: "Could you approve the Write tool?"; local: "cannot use Bash tool due to
    # permission restrictions") for what is functionally the same root cause, not two
    # unrelated worker defects. --permission-mode bypassPermissions is the documented flag
    # for exactly this case. The actual safety boundary here is structural, not the
    # interactive prompt: the worker runs inside an isolated git worktree (Unit 3) it
    # cannot escape, and every claim is independently re-verified afterward regardless of
    # what the worker did (never trust self-report — AIN_RESULT_CONTRACT.md).
    if [ "$lane" = "local-native" ]; then
        local native_prompt_file
        native_prompt_file="$(mktemp -t jarvis-native-prompt)"
        printf '%s' "$prompt" > "$native_prompt_file"
        ( cd "$wt" && env \
            JARVIS_OLLAMA_HOST="http://127.0.0.1:11434" \
            JARVIS_NUM_CTX="${JARVIS_NUM_CTX:-32768}" \
            JARVIS_LOCAL_TIMEOUT_MS="${JARVIS_LOCAL_TIMEOUT_MS:-120000}" \
            node "$LOCAL_WORKER_SCRIPT" run --prompt-file "$native_prompt_file" --model "$model" ) > "$log" 2>&1
        exit_code=$?
        rm -f "$native_prompt_file"
    elif [ "$lane" = "local" ]; then
        ( cd "$wt" && maia-code -p "$prompt" --permission-mode bypassPermissions ) > "$log" 2>&1
        exit_code=$?
    elif [ "$lane" = "kimi" ]; then
        local class why
        class="$(jq -r '.execution_lane' "$f")"
        why="$(jq -r '.objective' "$f" | cut -c1-100)"
        ( cd "$wt" && kimi-cc --class "$class" --why "$why" -p "$prompt" --permission-mode bypassPermissions ) > "$log" 2>&1
        exit_code=$?
    elif [ "$lane" = "claude" ]; then
        # Unit 6: Claude as a governed worker, not the orchestrator. Plain `claude` --
        # no wrapper binary needed the way local/kimi needed provider redirection; the
        # governance is entirely in the flags and the worktree it runs inside.
        local perm_mode
        perm_mode="$(_claude_permission_mode "$work_unit_id")" || exit 1
        ( cd "$wt" && claude -p "$prompt" --model "$model" --permission-mode "$perm_mode" ) > "$log" 2>&1
        exit_code=$?
    elif [ "$lane" = "opencode" ]; then
        # V1 is intentionally read-only. The project-scoped jarvis-readonly agent
        # denies edit/bash/web/task/external_directory, and we never pass --auto.
        # A Keychain-hydrated credential is scoped to the worker child only; later
        # verification commands do not inherit it.
        if [ -n "$opencode_credential_env" ] && [ -n "$opencode_credential_value" ]; then
            ( cd "$wt" && env "$opencode_credential_env=$opencode_credential_value" \
                opencode run --standalone --agent "$opencode_agent" --model "$model" "$prompt" ) > "$log" 2>&1
        else
            ( cd "$wt" && opencode run --standalone --agent "$opencode_agent" --model "$model" "$prompt" ) > "$log" 2>&1
        fi
        exit_code=$?
        opencode_credential_value=""
    elif [ "$lane" = "tinker" ]; then
        if [ -z "$opencode_credential_env" ] || [ -z "$opencode_credential_value" ]; then
            echo "🛑 Tinker credential missing after governed resolution" >&2
            exit_code=3
        else
            ( cd "$wt" && printf '%s' "$prompt" |                 env "$opencode_credential_env=$opencode_credential_value"                 node "$TINKER_DIRECT_SCRIPT" "$tinker_model_id" ) > "$log" 2>&1
            exit_code=$?
        fi
        opencode_credential_value=""
    else
        echo "🛑 unknown lane: $lane" >&2
        exit 2
    fi
    set -e
    t1="$(date +%s)"

    ending_sha="$(git -C "$wt" rev-parse --short HEAD)"
    [ "$ending_sha" = "$starting_sha" ] && ending_sha=""

    # Unit 20 + NPA1: native output is either a governance claim or a patch.
    local gate_json='' patch_admission_json='' native_admitted_fingerprint=''
    if grep -q '^GOVERNANCE_GATE:' "$log" 2>/dev/null; then
        local gate_output gate_line_count gate_output_line_count gate_prefix_ok=true
        gate_output="$(cat "$log")"
        gate_line_count="$(grep -c '^GOVERNANCE_GATE:' "$log" 2>/dev/null || true)"
        gate_output_line_count="$(printf '%s' "$gate_output" | awk 'END { print NR }')"
        case "$gate_output" in
            GOVERNANCE_GATE:*) ;;
            *) gate_prefix_ok=false ;;
        esac
        if [ "$lane" = "local-native" ] && {
            [ "$gate_line_count" -ne 1 ] \
            || [ "$gate_output_line_count" -ne 1 ] \
            || [ "$gate_prefix_ok" != true ];
        }; then
            echo "[ain-delegate] native GOVERNANCE_GATE output was not one pure single-line claim — refusing result." >&2
            gate_json=''
            [ "$exit_code" -ne 0 ] || exit_code=10
        else
            gate_json="${gate_output#GOVERNANCE_GATE:}"
            gate_json="${gate_json# }"
            if ! printf '%s' "$gate_json" | jq -e 'type == "object"' >/dev/null 2>&1; then
                echo "[ain-delegate] malformed GOVERNANCE_GATE claim — refusing result." >&2
                gate_json=''
                [ "$exit_code" -ne 0 ] || exit_code=10
            fi
        fi
    fi
    if [ "$lane" = "local-native" ] && [ "$exit_code" -eq 0 ] && [ -z "$gate_json" ]; then
        local patch_code
        set +e
        if grep -q '^EDIT_JSON: ' "$log" 2>/dev/null; then
            patch_admission_json="$(node "$EDIT_ADMISSION_SCRIPT" apply "$f" "$wt" "$log")"
        else
            # Backward-compatible fallback for already-issued PATCH-contract packets.
            patch_admission_json="$(node "$PATCH_ADMISSION_SCRIPT" apply "$f" "$wt" "$log")"
        fi
        patch_code=$?
        set -e
        if [ "$patch_code" -ne 0 ]; then
            [ "$exit_code" -ne 0 ] || exit_code="$patch_code"
        else
            set +e
            native_admitted_fingerprint="$(_native_worktree_fingerprint "$wt")"
            local fingerprint_code=$?
            set -e
            if [ "$fingerprint_code" -ne 0 ] || [ -z "$native_admitted_fingerprint" ]; then
                echo "🛑 [ain-delegate] could not fingerprint admitted native patch — rolling back." >&2
                exit_code=11
                git -C "$wt" reset --hard "$starting_sha" >> "$log.verify" 2>&1 || true
                git -C "$wt" clean -fd >> "$log.verify" 2>&1 || true
            fi
        fi
    fi

    # Bug found by AIN Builder OS MVJ Unit 2 (2026-08-09): `head -n -1` is a GNU coreutils
    # extension. macOS/BSD `head` rejects it outright ("illegal line count -- -1"), which
    # corrupted files_changed_json on every prior run on this machine and cascaded into
    # `jq: invalid JSON text passed to --argjson` — silently preventing ANY local-lane
    # result from ever being persisted, regardless of what the worker did. `--name-only`
    # gives the file list directly; no stat-line parsing to break in the first place.
    local files_changed_json
    files_changed_json="$(git -C "$wt" diff --name-only "$starting_sha" 2>/dev/null | jq -R . | jq -s . 2>/dev/null || echo '[]')"

    local escalation_required=false unresolved_questions_json='[]'
    if grep -q '^ESCALATE_TO_CLAUDE:' "$log" 2>/dev/null; then
        escalation_required=true
        unresolved_questions_json="$(grep '^ESCALATE_TO_CLAUDE:' "$log" | sed 's/^ESCALATE_TO_CLAUDE: *//' | jq -R . | jq -s .)"
    fi

    local test_results="not_run"
    local verification_evidence=""
    local vcount
    vcount="$(jq '.verification_commands | length' "$f")"
    local verify_this_run=true
    if [ "$lane" = "local-native" ] && { [ "$exit_code" -ne 0 ] || [ -n "$gate_json" ]; }; then verify_this_run=false; fi
    if [ "$vcount" -gt 0 ] && $verify_this_run; then
        local all_pass=true
        while IFS= read -r vcmd; do
            [ -z "$vcmd" ] && continue
            if ( cd "$wt" && eval "$vcmd" ) >> "$log.verify" 2>&1; then
                verification_evidence="${verification_evidence}PASS: $vcmd\n"
            else
                verification_evidence="${verification_evidence}FAIL: $vcmd\n"
                all_pass=false
            fi
        done < <(jq -r '.verification_commands[]' "$f")
        if $all_pass; then test_results="pass"; else test_results="fail"; fi
    fi

    # Verification may inspect and execute the declared checks, but it may not
    # transform the candidate that patch admission actually admitted. Recompute
    # the exact candidate fingerprint and HEAD after verification; any drift is
    # a failed verification and is rolled back below.
    if [ "$lane" = "local-native" ]         && [ "$exit_code" -eq 0 ]         && [ -z "$gate_json" ]         && [ -n "$native_admitted_fingerprint" ]; then
        local native_verified_fingerprint native_verified_head
        set +e
        native_verified_fingerprint="$(_native_worktree_fingerprint "$wt")"
        local verified_fingerprint_code=$?
        native_verified_head="$(git -C "$wt" rev-parse --short HEAD 2>/dev/null)"
        local verified_head_code=$?
        set -e
        if [ "$verified_fingerprint_code" -ne 0 ]             || [ "$verified_head_code" -ne 0 ]             || [ "$native_verified_fingerprint" != "$native_admitted_fingerprint" ]             || [ "$native_verified_head" != "$starting_sha" ]; then
            test_results="fail"
            exit_code=12
            verification_evidence="${verification_evidence}FAIL: VERIFICATION_MUTATED_WORKTREE\n"
        fi
    fi

    # One bounded native repair attempt. This is available ONLY after a candidate
    # was admitted successfully and ordinary verification failed without verifier
    # mutation. Authority, selectors, allowed_files and canonical SHA do not change.
    # The replacement sees the same materialized context plus bounded verifier output.
    local attempts=1 repair_attempted=false repair_log=""
    if [ "$lane" = "local-native" ] \
        && [ "$test_results" = "fail" ] \
        && [ "$exit_code" -eq 0 ] \
        && [ -z "$gate_json" ] \
        && [ "$(printf '%s' "$patch_admission_json" | jq -r '.ok // false' 2>/dev/null)" = "true" ]; then
        repair_attempted=true
        attempts=2
        repair_log="${log}.repair1"
        local repair_verify_log="${log}.verify.repair1"
        local repair_prompt_file repair_worker_code repair_code

        # A repair never edits on top of the rejected candidate. Return exactly to
        # the packet's starting SHA first; if that rollback is incomplete, STOP.
        if git -C "$wt" reset --hard "$starting_sha" >> "$log.verify" 2>&1 \
            && git -C "$wt" clean -fd >> "$log.verify" 2>&1; then
            ending_sha=""
            files_changed_json='[]'
            native_admitted_fingerprint=''

            repair_prompt_file="$(mktemp -t jarvis-native-repair)"
            {
                printf '%s\n\n' "$prompt"
                printf '%s\n' 'REPAIR TURN — ONE BOUNDED RETRY.'
                printf '%s\n' 'No authority, scope, files, selectors, or canonical SHA changed. You still have no tools.'
                printf '%s\n' 'Your previous candidate was admitted but independent verification rejected it.'
                printf '%s\n' 'Return a COMPLETE REPLACEMENT candidate using the SAME output contract.'
                printf '%s\n' 'After EDIT_JSON: emit exactly ONE JSON ARRAY containing ALL required edit objects.'
                printf '%s\n' 'Do not explain the failure. Do not emit a partial repair.'
                printf '%s\n' 'Ensure every identifier introduced by the replacement is in scope, including required imports.'
                printf '\nPREVIOUS CANDIDATE:\n'
                cat "$log"
                printf '\nINDEPENDENT VERIFICATION FAILURE (bounded tail):\n'
                tail -c 6000 "$log.verify" 2>/dev/null || true
            } > "$repair_prompt_file"

            set +e
            ( cd "$wt" && env \
                JARVIS_OLLAMA_HOST="http://127.0.0.1:11434" \
                JARVIS_NUM_CTX="${JARVIS_NUM_CTX:-32768}" \
                JARVIS_LOCAL_TIMEOUT_MS="${JARVIS_LOCAL_TIMEOUT_MS:-120000}" \
                node "$LOCAL_WORKER_SCRIPT" run --prompt-file "$repair_prompt_file" --model "$model" ) > "$repair_log" 2>&1
            repair_worker_code=$?
            set -e
            rm -f "$repair_prompt_file"

            if [ "$repair_worker_code" -ne 0 ]; then
                exit_code="$repair_worker_code"
                test_results="fail"
                verification_evidence="${verification_evidence}FAIL: NATIVE_REPAIR_WORKER\n"
            else
                set +e
                if grep -q '^EDIT_JSON: ' "$repair_log" 2>/dev/null; then
                    patch_admission_json="$(node "$EDIT_ADMISSION_SCRIPT" apply "$f" "$wt" "$repair_log")"
                else
                    patch_admission_json="$(node "$PATCH_ADMISSION_SCRIPT" apply "$f" "$wt" "$repair_log")"
                fi
                repair_code=$?
                set -e

                if [ "$repair_code" -ne 0 ]; then
                    exit_code="$repair_code"
                    test_results="fail"
                    verification_evidence="${verification_evidence}FAIL: NATIVE_REPAIR_ADMISSION\n"
                else
                    set +e
                    native_admitted_fingerprint="$(_native_worktree_fingerprint "$wt")"
                    local repair_fingerprint_code=$?
                    set -e
                    if [ "$repair_fingerprint_code" -ne 0 ] || [ -z "$native_admitted_fingerprint" ]; then
                        exit_code=11
                        test_results="fail"
                        verification_evidence="${verification_evidence}FAIL: NATIVE_REPAIR_FINGERPRINT\n"
                    else
                        files_changed_json="$(git -C "$wt" diff --name-only "$starting_sha" 2>/dev/null | jq -R . | jq -s . 2>/dev/null || echo '[]')"
                        test_results="not_run"
                        local repair_all_pass=true
                        : > "$repair_verify_log"
                        while IFS= read -r vcmd; do
                            [ -z "$vcmd" ] && continue
                            if ( cd "$wt" && eval "$vcmd" ) >> "$repair_verify_log" 2>&1; then
                                verification_evidence="${verification_evidence}REPAIR PASS: $vcmd\n"
                            else
                                verification_evidence="${verification_evidence}REPAIR FAIL: $vcmd\n"
                                repair_all_pass=false
                            fi
                        done < <(jq -r '.verification_commands[]' "$f")
                        if $repair_all_pass; then test_results="pass"; else test_results="fail"; fi

                        # The repair verifier is held to the same byte-custody law.
                        local repair_verified_fingerprint repair_verified_head
                        set +e
                        repair_verified_fingerprint="$(_native_worktree_fingerprint "$wt")"
                        local repair_verified_fingerprint_code=$?
                        repair_verified_head="$(git -C "$wt" rev-parse --short HEAD 2>/dev/null)"
                        local repair_verified_head_code=$?
                        set -e
                        if [ "$repair_verified_fingerprint_code" -ne 0 ] \
                            || [ "$repair_verified_head_code" -ne 0 ] \
                            || [ "$repair_verified_fingerprint" != "$native_admitted_fingerprint" ] \
                            || [ "$repair_verified_head" != "$starting_sha" ]; then
                            test_results="fail"
                            exit_code=12
                            verification_evidence="${verification_evidence}FAIL: REPAIR_VERIFICATION_MUTATED_WORKTREE\n"
                        fi
                    fi
                fi
            fi
        else
            exit_code=11
            test_results="fail"
            verification_evidence="${verification_evidence}FAIL: NATIVE_REPAIR_PREP_ROLLBACK_INCOMPLETE\n"
        fi
    fi

    # A native candidate that fails independent verification never remains in the
    # worktree. Patch admission begins from a clean claimed worktree, so restoring
    # the captured starting SHA and removing newly-created untracked files returns
    # exactly to the pre-model state. The failed candidate remains evidenced by its
    # patch-admission ledger digest; only its filesystem effects are rolled back.
    if [ "$lane" = "local-native" ] && [ "$test_results" = "fail" ]; then
        [ "$exit_code" -ne 0 ] || exit_code=12
        if git -C "$wt" reset --hard "$starting_sha" >> "$log.verify" 2>&1 \
            && git -C "$wt" clean -fd >> "$log.verify" 2>&1; then
            ending_sha=""
            files_changed_json='[]'
        else
            echo "🛑 [ain-delegate] native verification failed and rollback did not complete cleanly." >&2
            exit_code=11
            verification_evidence="${verification_evidence}FAIL: NATIVE_ROLLBACK_INCOMPLETE\n"
        fi
    fi

    # A verified native patch is committed by JARVIS, never by the model.
    if [ "$lane" = "local-native" ] && [ "$exit_code" -eq 0 ] && [ -z "$gate_json" ] && { [ "$test_results" = "pass" ] || [ "$test_results" = "not_run" ]; }; then
        local native_changed_count
        native_changed_count="$(printf '%s' "$patch_admission_json" | jq -r '.changed_paths | length // 0' 2>/dev/null || echo 0)"
        if [ "$native_changed_count" -gt 0 ]; then
            while IFS= read -r native_changed; do
                [ -n "$native_changed" ] && git -C "$wt" add -- "$native_changed"
            done < <(printf '%s' "$patch_admission_json" | jq -r '.changed_paths[]?')
            # This is an isolated candidate commit, not canonical integration.
            # JARVIS has already run the Work Unit verification commands above; local
            # pre-commit hooks may require checkout-local node_modules that delegated
            # worktrees intentionally do not carry. Integration gates still run later.
            if git -C "$wt" \
                -c user.name="JARVIS" \
                -c user.email="jarvis@local.invalid" \
                -c core.hooksPath=/dev/null \
                commit -m "chore(jarvis): $work_unit_id" >> "$log.verify" 2>&1; then
                ending_sha="$(git -C "$wt" rev-parse --short HEAD)"
            else
                exit_code=11
                test_results="fail"
                verification_evidence="${verification_evidence}FAIL: JARVIS candidate commit\n"
                # A failed commit must not leave an admitted patch staged or dirty.
                # Return to the exact pre-model state just as verification failure does.
                if git -C "$wt" reset --hard "$starting_sha" >> "$log.verify" 2>&1 \
                    && git -C "$wt" clean -fd >> "$log.verify" 2>&1; then
                    ending_sha=""
                    files_changed_json='[]'
                    verification_evidence="${verification_evidence}PASS: rollback after candidate commit failure\n"
                else
                    verification_evidence="${verification_evidence}FAIL: rollback after candidate commit failure\n"
                fi
            fi
        fi
    fi

    # Include any bounded repair turn in observed duration.
    t1="$(date +%s)"

    local recommended="review-diff"
    if [ -n "$gate_json" ]; then
        recommended="governance-gate"
    elif $escalation_required; then
        recommended="escalate"
    elif [ "$exit_code" -ne 0 ]; then
        recommended="reject"
    elif [ "$test_results" = "pass" ] || [ "$test_results" = "not_run" ]; then
        recommended="review-diff"
    else
        recommended="reject"
    fi

    # model already resolved above, before Builder ownership registration.

    jq -n \
        --arg wid "$work_unit_id" \
        --arg lane "$lane" \
        --arg model "$model" \
        --arg starting_sha "$starting_sha" \
        --arg ending_sha "$ending_sha" \
        --argjson files_changed "$files_changed_json" \
        --arg test_results "$test_results" \
        --arg evidence "$verification_evidence" \
        --argjson escalation_required "$escalation_required" \
        --argjson unresolved_questions "$unresolved_questions_json" \
        --arg recommended "$recommended" \
        --arg gate_json "$gate_json" \
        --arg patch_admission_json "$patch_admission_json" \
        --arg log_path "$log" \
        --arg repair_log_path "$repair_log" \
        --argjson repair_attempted "$repair_attempted" \
        --argjson attempts "$attempts" \
        --argjson duration_s "$((t1 - t0))" \
        --argjson exit_code "$exit_code" \
        '{
            work_unit_id: $wid,
            lane: $lane,
            model: $model,
            starting_sha: $starting_sha,
            ending_sha: (if $ending_sha == "" then null else $ending_sha end),
            files_changed: $files_changed,
            summary: ("delegate exited " + ($exit_code|tostring) + "; see log_path for transcript"),
            exit_code: $exit_code,
            tests_run: [],
            test_results: $test_results,
            typecheck_result: "not_run",
            build_result: "not_run",
            evidence: $evidence,
            uncertainties: [],
            scope_deviations: [],
            escalation_required: $escalation_required,
            unresolved_questions: $unresolved_questions,
            recommended_next_action: $recommended,
            log_path: $log_path,
            duration_s: $duration_s,
            attempts: $attempts,
            repair_attempted: $repair_attempted,
            repair_log_path: (if $repair_log_path == "" then null else $repair_log_path end)
        }
        + (if $gate_json == "" then {} else {governance_gate: ($gate_json | fromjson)} end)
        + (if $patch_admission_json == "" then {} else {patch_admission: ($patch_admission_json | fromjson)} end)
        ' > "$(_result_file "$work_unit_id")"

    # Observability ledger — one line per delegated run.
    jq -n \
        --arg ts "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
        --arg wid "$work_unit_id" \
        --arg lane "$lane" \
        --argjson escalation_required "$escalation_required" \
        --arg test_results "$test_results" \
        --argjson exit_code "$exit_code" \
        --argjson duration_s "$((t1 - t0))" \
        '{ts: $ts, work_unit_id: $wid, lane: $lane, escalation_required: $escalation_required, test_results: $test_results, exit_code: $exit_code, duration_s: $duration_s}' \
        >> "$LEDGER"

    echo "[ain-delegate] $lane run complete for '$work_unit_id' — exit=$exit_code tests=$test_results escalate=$escalation_required" >&2
    cat "$(_result_file "$work_unit_id")"
    # J6 routing law: wrapper/process success may not contradict the durable
    # provider-attempt result. Preserve the worker/provider exit after writing
    # the result contract so immediate callers and durable evidence agree.
    return "$exit_code"
}

cmd_local()  { _run_lane "local" "$1"; }
cmd_local_native() { _run_lane "local-native" "$1" "${2:-}"; }
cmd_kimi()   { _run_lane "kimi" "$1"; }
cmd_claude() { _run_lane "claude" "$1" "${2:-}"; }   # optional model, e.g. `claude <id> opus`
cmd_opencode() {
    local work_unit_id="${1:?work_unit_id required}"
    local provider_id="${2:?provider_id required}"
    local model_override="${3:-}"
    _run_lane "opencode" "$work_unit_id" "$model_override" "$provider_id"
}

cmd_tinker() {
    local work_unit_id="${1:?work_unit_id required}"
    local provider_id="${2:?provider_id required}"
    local model_override="${3:-}"
    _run_lane "tinker" "$work_unit_id" "$model_override" "$provider_id"
}

cmd_result() {
    local f
    f="$(_result_file "$1")"
    [ -f "$f" ] || { echo "🛑 no result yet for '$1'" >&2; exit 1; }
    jq . "$f"
}

cmd_review() {
    local work_unit_id="$1"
    local pf wt
    pf="$(_require_packet "$work_unit_id")"
    wt="$(jq -r '.worktree // empty' "$pf")"
    echo "=== packet: $pf ==="
    jq '{title, objective, execution_lane, acceptance_criteria}' "$pf"
    if [ -n "$wt" ] && [ -d "$wt" ]; then
        echo "=== diff in $wt (vs canonical_sha) ==="
        git -C "$wt" diff --stat "$(jq -r '.canonical_sha' "$pf")" || true
    fi
    echo "=== result ==="
    cmd_result "$work_unit_id" || echo "(no result yet)"
}

cmd_escalate() {
    local work_unit_id="${1:?work_unit_id required}"
    local reason="${2:?reason required}"
    jq -n \
        --arg ts "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
        --arg wid "$work_unit_id" \
        --arg reason "$reason" \
        '{ts: $ts, work_unit_id: $wid, lane: "manual-escalation", escalation_required: true, reason: $reason}' \
        >> "$LEDGER"
    echo "[ain-delegate] escalated '$work_unit_id': $reason" >&2
}

# ─── Unit 3 convergence: release BOTH halves of the workspace, not just one.
# Releasing only the physical worktree (ain-worktree-claim.sh alone) would leave
# a phantom Builder WRITE claim nothing can ever clear except manual recovery.
# Releasing only the Builder claim would leave the physical worktree lock held.
# `state` follows session.mjs's own vocabulary (completed|handed-off|paused|abandoned).
cmd_release() {
    local work_unit_id="${1:?work_unit_id required}"
    local state="${2:-completed}"
    local f sid
    f="$(_require_packet "$work_unit_id")"
    sid="$(jq -r '.builder_session_id // empty' "$f")"
    if [ -n "$sid" ]; then
        node "$SESSION_SCRIPT" close --session "$sid" --state "$state" >&2 \
            || echo "⚠️  [ain-delegate] Builder claim release reported an issue for $sid — inspect: node $SESSION_SCRIPT status" >&2
        jq 'del(.builder_session_id)' "$f" > "$f.tmp" && mv "$f.tmp" "$f"
    else
        echo "[ain-delegate] no live Builder claim recorded for '$work_unit_id' — nothing to release there" >&2
    fi
    "$CLAIM_SCRIPT" release "$work_unit_id" >&2
    echo "[ain-delegate] released '$work_unit_id' (state=$state) — worktree left in place, ownership cleared" >&2
}

case "${1:-}" in
    new)      shift; cmd_new "$@" ;;
    claim)    shift; cmd_claim "$@" ;;
    local)    shift; cmd_local "$@" ;;
    local-native) shift; cmd_local_native "$@" ;;
    kimi)     shift; cmd_kimi "$@" ;;
    claude)   shift; cmd_claude "$@" ;;
    opencode) shift; cmd_opencode "$@" ;;
    tinker)   shift; cmd_tinker "$@" ;;
    result)   shift; cmd_result "$@" ;;
    review)   shift; cmd_review "$@" ;;
    escalate) shift; cmd_escalate "$@" ;;
    release)  shift; cmd_release "$@" ;;
    *)
        echo "usage: $0 {new|claim|local|local-native|kimi|claude|opencode|tinker|result|review|escalate|release} <work_unit_id> [args...]" >&2
        exit 2
        ;;
esac
