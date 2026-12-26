# shellcheck shell=bash
# The ONE definition of "the reviewer asserted a clean verdict", sourced by
# scripts/qa/codex-review.sh, scripts/qa/claude-review.sh and
# scripts/qa/post-review-gate.sh. Three copies of a sentence rule is how a gate
# quietly starts accepting different things from each caller — the same reason
# post-review-gate.sh asks review-gate.ts about the evidence grammar instead of
# carrying its own regex.
#
# Only the first non-empty paragraph can certify a review (MYK9-415): a clean
# assertion after a "the review could not finish" opening is not a verdict.
#
# The sentence, not just its opening. The noun varies — "defects",
# "regressions", "correctness, security, or data-flow regressions" — so the
# earlier rule matched the prefix "No actionable" alone, and that accepted
# "No actionable verdict is available; only one file has been inspected."
# as clean (Codex review of #2115, P2). The sentence must therefore assert the
# absence of FINDINGS: some finding noun has to appear before the sentence ends.

# A finding bullet. Codex writes `- [P2] ...`; Claude's /code-review writes
# `- **[P2]** ...` with the brackets bolded, and on 2026-09-07 a ten-minute
# review of #2124 that reported two real findings was discarded as
# "unrecognized output" because only the plain form was matched. Bold is
# optional on both sides of the bracket; the priority digit is what counts.
# ...and Claude's /code-review also writes `- \`path:line\` — [P2] ...` with the
# tag AFTER the location (a ten-minute review of #2124 on 2026-09-07 was
# discarded as "unrecognized output" for this). Exactly those shapes and no
# more: a prose bullet that merely mentions "[P1]" is not a finding (Codex
# review of #2130). Shape 3 = a backticked location, then a hyphen, en dash
# or em dash (spelled out; a wildcard here matched the word "is"), then the tag.
# A P0/P1 can never be parked (MYK9-1613): `[unlikely P1]` or `[earlier-round P0]`
# is a finding for every consumer (both wrappers and the poster), whatever the
# reviewer called it. Only P2/P3 take the not-this-round tags below.
REVIEW_FINDING_BULLET='^[[:space:]]*([-*][[:space:]]*)*- ((\*\*)?\[(P[0-9]|(unlikely|earlier-round) P[01])\]|`[^`]+`[[:space:]]*(-|–|—)[[:space:]]*(\*\*)?\[(P[0-9]|(unlikely|earlier-round) P[01])\])'

# A finding the contract says is not actionable this round (MYK9-1590, 1613):
# `[unlikely P3]` (the likelihood cap) or `[earlier-round P2|P3]` (code a
# fix-range round already read). Never blocks; listed so the shipper can file
# the ones worth fixing.
REVIEW_NOT_THIS_ROUND_BULLET='^[[:space:]]*([-*][[:space:]]*)*- ((\*\*)?\[(unlikely|earlier-round) P[23]\]|`[^`]+`[[:space:]]*(-|–|—)[[:space:]]*(\*\*)?\[(unlikely|earlier-round) P[23]\])'

# Print the not-this-round bullets; silent when none.
review_note_not_this_round() {  # LABEL TEXT
  local n
  n="$(printf '%s\n' "$2" | grep -Ec "$REVIEW_NOT_THIS_ROUND_BULLET" || true)"
  [ "${n:-0}" -gt 0 ] || return 0
  echo
  echo "$1: ${n} finding(s) not actionable this round (unlikely, or earlier-round P2/P3). Not blocking; file the ones worth fixing in Linear before merge:"
  printf '%s\n' "$2" | grep -E "$REVIEW_NOT_THIS_ROUND_BULLET"
}

# A defect the reviewer found in code the branch did not touch (MYK9-1546).
# It never blocks the gate: `[pre-existing P2]` cannot match REVIEW_FINDING_BULLET,
# which needs `[` immediately before the `P`. Without this split, every round
# past the first audited whatever the change touched and the gate had no stop
# condition (docs/lessons/README.md#review-scope-boundary). The wrappers print
# these so the shipper files them; the evidence comment carries them verbatim.
# Same shapes as REVIEW_FINDING_BULLET (tag first, or after a backticked
# location), matched case-insensitively.
REVIEW_PREEXISTING_BULLET='^[[:space:]]*([-*][[:space:]]*)*- ((\*\*)?\[pre-existing P[0-9]\]|`[^`]+`[[:space:]]*(-|–|—)[[:space:]]*(\*\*)?\[pre-existing P[0-9]\])'

# Print the pre-existing bullets with a filing instruction; silent when none.
review_note_preexisting() {  # LABEL TEXT
  local n
  n="$(printf '%s\n' "$2" | grep -Eic "$REVIEW_PREEXISTING_BULLET" || true)"
  [ "${n:-0}" -gt 0 ] || return 0
  echo
  echo "$1: ${n} pre-existing defect(s), not introduced by this branch and not blocking. File each in Linear before merge (reconcile with includeArchived first):"
  printf '%s\n' "$2" | grep -Ei "$REVIEW_PREEXISTING_BULLET"
}

# Structured findings (MYK9-1209) are PARSED, not sniffed. Claude's review can
# emit its findings as a fenced JSON array of {"file", "line", "summary",
# "failure_scenario"} objects instead of bullets. On 2026-10-15 a review of
# #3003 opened with "No actionable defects found is not the verdict here,
# because I found three." and then listed three such objects; no line matched
# REVIEW_FINDING_BULLET and the prose opening read as clean, so "no findings"
# was posted over three findings. Key-sniffing regexes were tried first and
# both over- and under-matched (a quoted schema reads as findings), so a fenced
# ```json block (or an unlabelled ``` block starting with `[`) counts only when
# it PARSES to a non-empty array whose every element is an object with string
# `file`, `summary` and `failure_scenario`. Anything else is ignored.
REVIEW_FINDINGS_PARSER='
const t = require("fs").readFileSync(0, "utf8");
const re = /^[ \t]*```([A-Za-z]*)[ \t]*\n([\s\S]*?)^[ \t]*```[ \t]*$/gm;
let n = 0, m;
while ((m = re.exec(t)) !== null) {
  const lang = m[1].toLowerCase(), body = m[2];
  if (!(lang === "json" || (lang === "" && body.trimStart().startsWith("[")))) continue;
  try {
    const a = JSON.parse(body);
    if (Array.isArray(a) && a.length > 0 && a.every((o) => o && typeof o === "object" && !Array.isArray(o) &&
        ["file", "summary", "failure_scenario"].every((k) => typeof o[k] === "string"))) n += a.length;
  } catch (e) {}
}
console.log(n);
'

# SIGPIPE-safe matching. Every wrapper runs under `pipefail`, and
# `echo "$VERDICT" | grep -q` fails on a large verdict: grep exits at the
# first match, the writer takes SIGPIPE, and the pipeline reads as "no match".
# On 2026-09-07 a 184 KB Codex verdict with real findings was reported as
# "unrecognized output" this way (#2127, round 8). `grep -c` reads all input.
review_text_matches() {  # PATTERN TEXT  (case-sensitive)
  [ "$(printf '%s\n' "$2" | grep -Ec "$1")" -gt 0 ]
}
review_text_imatches() {  # PATTERN TEXT  (case-insensitive)
  [ "$(printf '%s\n' "$2" | grep -Eic "$1")" -gt 0 ]
}

# Number of findings reported as parsed JSON arrays (see REVIEW_FINDINGS_PARSER).
# Reads all of stdin, so it is SIGPIPE-safe. Text with no ``` fence never needs
# node. FAIL CLOSED: when a fence is present and the parser did not run (node
# missing or exited non-zero) this returns 1 with no count, which is different
# from "parsed, found nothing" (0 and status 0). REVIEW_NODE_BIN overrides node.
review_json_finding_count() {  # TEXT
  if ! review_text_matches '^[[:space:]]*```' "$1"; then
    echo 0
    return 0
  fi
  local n
  n="$(printf '%s\n' "$1" | "${REVIEW_NODE_BIN:-node}" -e "$REVIEW_FINDINGS_PARSER" 2>/dev/null)" || return 1
  case "$n" in '' | *[!0-9]*) return 1 ;; esac
  echo "$n"
}

# 0 when the text carries findings in ANY recognised shape: bullet or JSON array.
review_has_findings() {  # TEXT
  review_text_matches "$REVIEW_FINDING_BULLET" "$1" ||
    [ "$(review_json_finding_count "$1" || echo 0)" -gt 0 ]
}
# How many findings (bullets plus JSON array elements), for "N findings" evidence.
review_finding_count() {  # TEXT
  local b j
  b="$(printf '%s\n' "$1" | grep -Ec "$REVIEW_FINDING_BULLET" || true)"
  j="$(review_json_finding_count "$1" || echo 0)"
  echo $((${b:-0} + ${j:-0}))
}

# Codex's structured verdict (MYK9-2938). On PR 5099, round 4, Codex printed its
# native review object instead of bullets:
#   {"findings":[{"title":"[P2] ...","body":"...","confidence_score":0.8,
#     "priority":2,"code_location":{"absolute_file_path":"...",
#     "line_range":{"start":1,"end":2}}}],
#    "overall_correctness":"patch is incorrect","overall_explanation":"...",
#    "overall_confidence_score":0.8}
# and the wrapper threw the finished review away as "unrecognized output". This
# rewrites such an object into the bullet shape every consumer already parses.
# Only an object with an array `findings` and an `overall_*` string qualifies;
# anything else passes through untouched. Fail closed both ways: a finding with
# no usable priority is a P2 (blocking), and an empty findings array reads as
# clean only when `overall_correctness` says "correct" and not "incorrect".
REVIEW_CODEX_JSON_NORMALIZER='
const t = require("fs").readFileSync(0, "utf8");
// Only a block that IS the verdict object (bare, or one fence and nothing else).
// Surrounding prose, bullets or an abort note would be discarded by rewriting,
// so a block that merely quotes an object is left alone.
const cands = [t.trim()];
const only = t.trim().match(/^```(?:json)?[ \t]*\n([\s\S]*?)\n```$/);
if (only) cands.push(only[1].trim());
for (const c of cands) {
  let o;
  try { o = JSON.parse(c); } catch (e) { continue; }
  if (!o || typeof o !== "object" || Array.isArray(o) || !Array.isArray(o.findings)) continue;
  const expl = typeof o.overall_explanation === "string" ? o.overall_explanation.trim() : "";
  const corr = typeof o.overall_correctness === "string" ? o.overall_correctness : "";
  if (!expl && !corr) continue;
  const out = [];
  if (o.findings.length === 0) {
    // Clean only on the exact phrase; "not correct" and friends fail closed.
    const clean = /^(the )?(patch is )?correct$/i.test(corr.trim().replace(/[^A-Za-z ]/g, "").trim());
    // The explanation sits in a LATER paragraph when not clean: only the first
    // paragraph can certify, so an explanation that opens "No actionable
    // defects found" cannot leak a clean verdict.
    out.push(...(clean ? ["No actionable defects found. " + expl] : ["Review reported no findings but did not call the patch correct (" + (corr || "no overall_correctness").replace(/[^A-Za-z ]/g, "") + ").", "", expl]));
    process.stdout.write(out.join("\n").trim() + "\n");
    process.exit(0);
  }
  if (expl) out.push(expl, "");
  for (const f of o.findings) {
    const title = String(f && f.title || "").trim();
    const tm = title.match(/^\[P([0-9])\]\s*/);
    const pr = Number.isInteger(f && f.priority) && f.priority >= 0 && f.priority <= 9 ? f.priority : tm ? Number(tm[1]) : 2;
    const loc = f && f.code_location || {};
    const lr = loc.line_range || {};
    const where = loc.absolute_file_path ? " — " + loc.absolute_file_path + (lr.start ? ":" + lr.start + (lr.end && lr.end !== lr.start ? "-" + lr.end : "") : "") : "";
    out.push("- [P" + pr + "] " + (tm ? title.slice(tm[0].length) : title) + where);
    const body = String(f && f.body || "").trim();
    if (body) out.push("  " + body.split("\n").join("\n  "));
    out.push("");
  }
  process.stdout.write(out.join("\n").trimEnd() + "\n");
  process.exit(0);
}
process.exit(3);
'

# Normalize TEXT when it is a Codex JSON verdict; otherwise echo it unchanged
# (also when node is missing, so the old behaviour is the fallback).
review_normalize_codex_json() {  # TEXT
  local out
  if [[ "$1" != *'"findings"'* ]] || ! out="$("${REVIEW_NODE_BIN:-node}" -e "$REVIEW_CODEX_JSON_NORMALIZER" <<< "$1" 2>/dev/null)"; then
    printf '%s' "$1"
    return 0
  fi
  printf '%s' "$out"
}

# The verdict is the text after the LAST `codex` marker line; the CLI prints
# one marker per assistant message, and a review log can carry several
# (reasoning, tool output, then the verdict). Falls back to the whole file when
# there is no marker (claude -p prints none).
review_last_block() {  # FILE
  local block
  block="$(awk '/^codex$/{buf=""; f=1; next} f{buf=buf $0 "\n"} END{printf "%s", buf}' "$1")"
  review_normalize_codex_json "$block"
}

# The clean-verdict sentence, by EXACT SHAPE (MYK9-1209), never by a list of
# disqualifying words: `No actionable <qualifiers> <finding noun> [[was|were]
# <found|identified|...>] [in|on|... <short scope>]` and then a terminator
# (. ; : or end of paragraph). "No actionable defects found is not the verdict
# here, because I found three." fails because the sentence continues after
# `found`. Whatever follows the terminator is free text (caveats and history).
# Qualifiers ("correctness, security, or data-flow") are a few plain words; the
# match is checked so they hold no verb or conjunction ("No actionable verdict
# is found for defects found." is not clean).
REVIEW_CLEAN_NOUN='(defect|regression|issue|finding|problem|concern|bug|risk)s?'
# A word may hold a dot only between characters (SKILL.md), never trailing: a
# trailing dot is a sentence terminator, and letting words swallow it lets the
# longest-match engine stretch the shape across two sentences.
REVIEW_CLEAN_WORD='([A-Za-z0-9_/-]|\.[A-Za-z0-9])+'
REVIEW_CLEAN_SHAPE="No actionable +((${REVIEW_CLEAN_WORD},? +){0,6})${REVIEW_CLEAN_NOUN}(( +(was|were))? +(found|identified|detected|reported|observed))?( +(in|on|across|within|during|after|for) +(${REVIEW_CLEAN_WORD},? +){0,7}${REVIEW_CLEAN_WORD})?(([.;:]([[:space:]]|\$))|[[:space:]]*\$)"

# 0 when the first sentence-shaped match is a clean one. $1 = prefix pattern.
_review_clean_match() {  # PREFIX PARAGRAPH
  local qual
  [[ "$2" =~ $1$REVIEW_CLEAN_SHAPE ]] || return 1
  qual=" ${BASH_REMATCH[1]} "  # group 1 of the shape; the prefixes hold no groups
  [[ "$qual" =~ [[:space:]](is|are|was|were|not|but|because|for|found|however|would|could)[[:space:],] ]] && return 1
  return 0
}

# Join the wrapped lines of the first non-empty paragraph so sentence matching
# behaves the same across line wraps.
review_first_paragraph() {
  printf '%s\n' "$1" | awk '
    /^[[:space:]]*$/ { if (started) exit; next }
    { printf "%s%s", started ? " " : "", $0; started=1 }
  '
}

# 0 when the text opens with a clean-verdict sentence, 1 otherwise. Clean is a
# POSITIVE match, never the absence of findings: "Unable to complete the review"
# has no [P*] bullets either, and the first wrapper certified exactly that as
# clean (Codex review of #2063, P1).
#
# Two arms, and the second is case-SENSITIVE on purpose. Mid-string, only a
# capitalised "No" is a sentence opening; accepting lowercase after any [.!?]
# would let an ellipsis in "the run stopped... no actionable verdict" read as
# clean, which is the exact class of false pass this guards.
review_verdict_is_clean() {
  local text="$1" paragraph hit=1
  # Structured findings override whatever the prose says.
  review_has_findings "$text" && return 1
  # Fail closed: a fenced block the parser could not examine may hold findings.
  review_json_finding_count "$text" > /dev/null || return 1
  paragraph="$(review_first_paragraph "$text")"
  shopt -s nocasematch
  _review_clean_match '^[[:space:]]*' "$paragraph" && hit=0
  shopt -u nocasematch
  [ "$hit" = 0 ] && return 0
  _review_clean_match '[.!?][[:space:]]+' "$paragraph" && return 0
  return 1
}

# Local paths never reach a PR comment (MYK9-3593): the repository is public and
# a reviewer links files by the absolute path of its worktree, which carries the
# account's home folder name. Only the POSTED text is rewritten; verdict parsing
# and the log sha256 still read the log as the reviewer wrote it.
REVIEW_PATH_REDACTOR='
const fs = require("fs");
const git = (...args) => {
  try { return require("child_process").execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); }
  catch (e) { return ""; }
};
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
let text = fs.readFileSync(0, "utf8");

// 1. Every worktree of this repository: exact, so untracked paths work too.
const roots = git("worktree", "list", "--porcelain").split("\n")
  .filter((l) => l.startsWith("worktree ")).map((l) => l.slice(9));
for (const root of [...new Set(roots.flatMap((r) => [r, encodeURI(r)]))].sort((a, b) => b.length - a.length)) {
  text = text.replace(new RegExp("(?:file://)?" + esc(root) + "/", "g"), "");
  text = text.replace(new RegExp("(?:file://)?" + esc(root) + "(?![\\w-])", "g"), ".");
}

// 2. The home folder of the machine that posts, which is the machine the review
// read files on. Only "Users|home, then that known account" is rewritten: an
// unknown name has no reliable end, and the bare name outside a path is not a
// path (replacing it anywhere would rewrite commands and hashes).
const os = require("os");
let login = "";
try { login = os.userInfo().username; } catch (e) {}
const names = [...new Set([require("path").basename(process.env.HOME || os.homedir()), login])]
  .filter(Boolean).sort((a, b) => b.length - a.length);
// Also dashed (scratchpad folder) spellings. Every character of the name may
// be written as itself, backslash-escaped, percent-encoded, a \u escape or an
// HTML entity, so match it character by character rather than list whole names.
const sep = "(?:[\\\\/-]|%2F|%5C)+";
const hex = (v, width) => v.toString(16).padStart(width, "0");
const char = (c) => "(?:" + [
  "\\\\*" + esc(c),
  [...Buffer.from(c, "utf8")].map((v) => "%" + hex(v, 2)).join(""),
  c.split("").map((u) => "\\\\+u" + hex(u.charCodeAt(0), 4)).join(""),
  "&#" + c.codePointAt(0) + ";",
].concat(c === "\x27" ? ["&apos;", "\x27\\\\\x27\x27"] : []).join("|") + ")";
const gap = "(?:\\\\*[ ._-]|%20|%2E|%5F|%2D|\\+)*";
// macOS file names decompose accents; match both forms.
for (const n of names.flatMap((v) => [...new Set([v.normalize("NFC"), v.normalize("NFD")])])) {
  const name = n.split(/[\s._-]+/).map((w) => [...w].map(char).join("")).join(gap);
  const prefix = "(?:file://)?(?:(?:file:///)?[A-Za-z]:|(?:[\\\\/]+mnt)?[\\\\/]+[a-z](?=[\\\\/]))?" + sep + "(?:Users|home)" + sep;
  text = text.replace(new RegExp(prefix + name + "(?![A-Za-z0-9])", "gi"), "<home>");
}
text = text.replace(/\.(?:claude|codex)\/worktrees\/[^\/\s]+\//g, "");

text = text.replace(/file:\/\/(?=\/)/g, "");
process.stdout.write(text);
'

# Post a PR comment with local paths removed. Every review comment goes through
# here. Fails closed: when the rewrite cannot run, nothing is posted.
review_post_comment() {  # GH PR BODY
  local safe
  if ! safe="$(printf '%s' "$3" | "${REVIEW_NODE_BIN:-node}" -e "$REVIEW_PATH_REDACTOR")" || [ -z "$safe" ]; then
    echo "review_post_comment: could not remove local paths from the comment; nothing posted" >&2
    return 1
  fi
  "$1" pr comment "$2" --body "$safe"
}
