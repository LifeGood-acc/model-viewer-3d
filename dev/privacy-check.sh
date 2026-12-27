#!/bin/sh
# Privacy check: nothing private may be in this repository, neither in a file nor anywhere in the Git history.
#
#   sh dev/privacy-check.sh          exit 0 = no findings, exit 1 = findings (listed)
#
# It looks in (1) every tracked and untracked-but-not-ignored file, (2) the full history of ALL refs (every diff, every
# commit message, author and committer), (3) branch and tag names, (4) image metadata of the PNG files (text, EXIF, time chunks).
# Looked for: absolute user paths, e-mail addresses (except noreply ones; vendored third-party files and licenses are exempt from this one
# rule), access tokens and private keys, names of private projects and tools, and any extra words listed one per line in
# dev/privacy-words.local (git-ignored, so that private names never get into the repository by being listed here).
# Patterns are written with a bracketed letter so that this file does not match itself.
set -u
LC_ALL=C; export LC_ALL
cd "$(dirname "$0")/.." || exit 2
found=0
tmp=$(mktemp -d) || exit 2
trap 'rm -rf "$tmp"' EXIT

pat_common='/Use[r]s/|/hom[e]/[a-z]|C:\\Use[r]s|mac[m]ap|3D-[M]ac|[~]/(Movies|Documents|Desktop|Downloads)/|/priva[t]e/(var|tmp)/|/Volume[s]/'
pat_tokens='gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|sk-[A-Za-z0-9_-]{30,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|BEGIN [A-Z ]*PRIVATE KEY|npm_[A-Za-z0-9]{30,}|GH_TOKEN=[A-Za-z0-9]'
pat_mail='[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}'
mail_ok='noreply|no-reply|@invalid\.example'
words=''
[ -f dev/privacy-words.local ] && words=$(grep -v '^[[:space:]]*\(#\|$\)' dev/privacy-words.local | paste -sd'|' -)

# the publisher account name is meant to be public, and Emscripten's virtual home is a fixed string of the converter: take both out before the search
# Public commit identities are exempt only in the Git identity metadata, not in files or commit messages.
publisher_id='L[i]feGood <278775939\+L[i]feGood-acc@users\.noreply\.github\.com>'
profile_id='L[i]feGood\.acc <278775939\+L[i]feGood-acc@users\.noreply\.github\.com>'
service_committer_id='GitHub <noreply@github\.com>'
neutral_id='[A-Za-z0-9 .-]+ contributors <[^ ]*(noreply|invalid\.example)[^ ]*>'
checkpoint_id='Orca <checkpoints@''orca.local>'
strip_public() { sed -e 's#/home/web_user#EMSCRIPTEN_HOME#g' -e 's/L[i]feGood-acc/PUBLISHER/g' -e 's/l[i]fegood-acc/PUBLISHER/g'; }
# Branch names under the publisher's name are public only in Git metadata, never in a file or a diff (review 1151 P2-1): in real ref names
# (refs/heads|tags|remotes/<remote>/<name>/…, only in the list of refs, never in a commit message) and in the merge lines of real merge
# commits (more than one parent; lines "Merge … branch '<name>/…'" or "Merge … into <name>/…"; review 1153). Every other name, address or
# use of the word still counts, also " into <name>/" in a file, in another line of a message or in a commit that is not a merge.
strip_refs() { strip_public | sed -E -e 's#^(refs/(heads|tags|remotes/[A-Za-z0-9._-]+)/)L[i]feGood/#\1PUBLISHER_BRANCH/#'; }
# stdin = messages of merge commits only (git log --merges, so no text in a message can make a commit count as a merge)
strip_merge_messages() { strip_public | sed -E -e "/^Merge /s#(branch '(origin/)?)L[i]feGood/#\\1PUBLISHER_BRANCH/#g" -e '/^Merge /s#( into )L[i]feGood/#\1PUBLISHER_BRANCH/#g'; }

report() { # $1 = label, stdin = findings
  n=$(wc -l < "$tmp/f"); if [ "$n" -gt 0 ]; then echo "FINDINGS ($1): $n"; if [ "${CI:-}" = true ] || [ "${GITHUB_ACTIONS:-}" = true ]; then echo "Finding details withheld in CI."; else head -20 "$tmp/f" | cut -c1-200; fi; found=$((found + n)); else echo "ok: $1"; fi
}

scan_stream() { # stdin = text, $1 = "refs" for the list of ref names, "merge-messages" for messages of merge commits (other messages, file contents and diffs: no argument); prints matching lines with the rule that hit (the text is buffered: every rule must see all of it; the token rule skips lines over 2000 characters, i.e. embedded base64 WebAssembly, which matches token shapes by chance)
  cat > "$tmp/scan.in"
  case "${1:-}" in refs) strip_refs;; merge-messages) strip_merge_messages;; *) strip_public;; esac < "$tmp/scan.in" > "$tmp/scan.txt"
  grep -aEn "$pat_common" "$tmp/scan.txt" | sed 's/^/path-or-private-name: /'
  if [ -n "$words" ]; then grep -aEin "$words" "$tmp/scan.txt" | sed 's/^/private-word: /'; fi
  awk 'length($0) < 2000' "$tmp/scan.txt" | grep -aEn "$pat_tokens" | sed 's/^/token: /'
}

# 1) files
files=$(git ls-files -co --exclude-standard)
: > "$tmp/f"
for f in $files; do
  case "$f" in dev/privacy-check.sh) continue;; esac
  { scan_stream < "$f"; case "$f" in editor/vendor/*|licenses/*|THIRD_PARTY_NOTICES.md|package-lock.json) ;; *) strip_public < "$f" | grep -aEon "$pat_mail" | grep -aviE "$mail_ok" | sed 's/^/e-mail: /';; esac; } | sed "s|^|$f: |" >> "$tmp/f"
done
report "files ($(echo "$files" | wc -l | tr -d ' ') files)"

history_error() {
  echo "PRIVACY CHECK FAILED: could not read Git history" >&2
  exit 2
}

# Track ref tips and all worktree HEADs while classifying the identities.
ref_state() {
  git for-each-ref --format='%(refname) %(objectname) %(symref)' &&
    git worktree list --porcelain -z &&
    git rev-parse --is-shallow-repository &&
    git rev-parse --verify HEAD
}

checkpoint_commits() {
  shallow=$(git rev-parse --is-shallow-repository) || return 1
  grafts=$(git rev-parse --git-path info/grafts) || return 1
  [ "$shallow" = false ] && [ ! -e "$grafts" ] && [ ! -L "$grafts" ] || return 1
  [ -z "${GIT_GRAFT_FILE+x}${GIT_SHALLOW_FILE+x}${GIT_REPLACE_REF_BASE+x}${GIT_NAMESPACE+x}" ] || return 1
  replacements=$(git for-each-ref --format='%(refname)' refs/replace/) || return 1
  [ -z "$replacements" ] || return 1

  # --all includes HEAD and other worktrees. Exclusion applies only to the local checkpoint refs.
  git rev-list --glob='refs/orca/checkpoints/*' > "$tmp/checkpoint-reach" &&
    git rev-list --exclude='refs/orca/checkpoints/*' --all > "$tmp/other-reach" &&
    sort -u "$tmp/checkpoint-reach" > "$tmp/checkpoint-sorted" &&
    sort -u "$tmp/other-reach" > "$tmp/other-sorted" &&
    comm -23 "$tmp/checkpoint-sorted" "$tmp/other-sorted"
}

identities() {
  # Keep the commit ID until the exact name and address have been checked for this role.
  awk -F '\t' -v identity="$checkpoint_id" '
    FILENAME == ARGV[1] { checkpoint[$0] = 1; next }
    {
      commit = $1
      sub(/^[^\t]*\t/, "")
      if (!(commit in checkpoint) || $0 != identity) print
    }
  ' "$tmp/checkpoint-only" "$1"
}

# 2) history, all refs: commit messages, identity metadata, and diffs are scanned separately.
: > "$tmp/f"
: > "$tmp/checkpoint-only" || history_error
: > "$tmp/reach-errors" || history_error
reach_read=false
if ref_state > "$tmp/refs-before" 2>> "$tmp/reach-errors" &&
    checkpoint_commits > "$tmp/eligible" 2>> "$tmp/reach-errors"; then
  reach_read=true
fi
git log --all --no-merges --no-color --format='COMMIT %H%n%B' > "$tmp/history-msg" 2>> "$tmp/reach-errors" || history_error
git log --all --merges --no-color --format='COMMIT %H%n%B' > "$tmp/history-merge" 2>> "$tmp/reach-errors" || history_error
# hunk headers without Git's function context: it repeats a line of the file that a diff of its own already shows in full, and Git cuts it
# after 80 characters, which can split the publisher's handle so that strip_public no longer sees it (item 1221: a README line with the repository URL)
git log --all -p --no-color --format='COMMIT %H' > "$tmp/history-raw" 2>> "$tmp/reach-errors" || history_error
sed -E 's/^(@@ [^@]+ @@).*/\1/' "$tmp/history-raw" > "$tmp/history" || history_error
# The approved exact identity pairs are exempt only in their approved roles. Scan the rest of the metadata for private words,
# paths, tokens and addresses (including neutral contributor identities) as before.
git log --all --format='%H%x09%an <%ae>' > "$tmp/author-rows" 2>> "$tmp/reach-errors" || history_error
git log --all --format='%H%x09%cn <%ce>' > "$tmp/committer-rows" 2>> "$tmp/reach-errors" || history_error
if "$reach_read" &&
    ref_state > "$tmp/refs-after" 2>> "$tmp/reach-errors" &&
    [ ! -s "$tmp/reach-errors" ] && cmp -s "$tmp/refs-before" "$tmp/refs-after"; then
  mv "$tmp/eligible" "$tmp/checkpoint-only" || history_error
fi
identities "$tmp/author-rows" > "$tmp/author-ids" || history_error
identities "$tmp/committer-rows" > "$tmp/committer-ids" || history_error
sort -u "$tmp/author-ids" > "$tmp/authors" || history_error
sort -u "$tmp/committer-ids" > "$tmp/committers" || history_error
{ grep -vxE "$publisher_id|$profile_id" "$tmp/authors"; grep -vxE "$publisher_id|$profile_id|$service_committer_id" "$tmp/committers"; } > "$tmp/history-ids"
# e-mail rule: not for vendored third-party files (editor/vendor, licenses, notices, lock file); the diff header tells which file a line belongs to
awk '/^diff --git /{skip = ($0 ~ / b\/(editor\/vendor\/|licenses\/|THIRD_PARTY_NOTICES\.md|package-lock\.json)/)} !skip' "$tmp/history" > "$tmp/history-own"
{ scan_stream < "$tmp/history-msg" | sed 's/^/message: /'; scan_stream merge-messages < "$tmp/history-merge" | sed 's/^/merge message: /'; scan_stream < "$tmp/history" | sed 's/^/diff: /'; scan_stream < "$tmp/history-ids" | sed 's/^/identity metadata: /'
  cat "$tmp/history-msg" "$tmp/history-merge" "$tmp/history-own" "$tmp/history-ids" | grep -aEon "$pat_mail" | grep -aviE "$mail_ok" | sed 's/^/e-mail: /'; } | sed 's/^/history: /' >> "$tmp/f"
report "history ($(git rev-list --all --count) commits, $(git for-each-ref refs/heads refs/tags | wc -l | tr -d ' ') refs)"

# 3) identities, ref names, tag messages
: > "$tmp/f"
grep -vxE "$neutral_id|$publisher_id|$profile_id" "$tmp/authors" | sed 's/^/author identity not allowed: /' >> "$tmp/f"
grep -vxE "$neutral_id|$publisher_id|$profile_id|$service_committer_id" "$tmp/committers" | sed 's/^/committer identity not allowed: /' >> "$tmp/f"
git for-each-ref --format='%(refname) %(taggername) %(taggeremail)' | scan_stream refs | sed 's/^/ref: /' >> "$tmp/f"
git config --local --get-regexp '^(user|remote)\.' 2>/dev/null | grep -aE 'remote\..*url|user\.email' | grep -aviE "$mail_ok|github\.com[/:]LifeGood-acc/" | sed 's/^/local git config: /' >> "$tmp/f"
report "identities (author and committer: neutral \"... contributors\" noreply or exact approved identity pairs for their roles) and ref names"

# 4) image metadata
: > "$tmp/f"
for f in $(echo "$files" | grep -iE '\.(png|jpe?g|webp|gif)$'); do
  python3 - "$f" <<'PY' >> "$tmp/f"
import sys, struct
p = sys.argv[1]; d = open(p, 'rb').read()
if d[:8] == b'\x89PNG\r\n\x1a\n':
    i = 8
    while i < len(d):
        n, t = struct.unpack('>I4s', d[i:i+8]); t = t.decode('latin1')
        if t in ('tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME', 'pHYs' if False else 'tIME'):
            print(f'{p}: metadata chunk {t}')
        i += 12 + n
else:
    if b'Exif' in d[:64] or b'http://ns.adobe.com' in d: print(f'{p}: EXIF/XMP present')
PY
  grep -aEq "$pat_common|$pat_tokens${words:+|$words}" "$f" && echo "$f: private string inside the image bytes" >> "$tmp/f"
done
report "image metadata"

# 5) public texts are English, except for the linked root README.de.md: README, CHANGELOG, docs, manifest and shipped code comments,
# outside that exception no German sentence (interface terms may be quoted in italics). Rules are in dev/english-check.mjs; a copy of this script
# without that file (the throw-away repositories of test/privacy-rule.test.mjs) skips this step, test/english-text.test.mjs makes sure it is here.
: > "$tmp/f"
if [ -f dev/english-check.mjs ]; then
  node dev/english-check.mjs 2>&1 | grep -v '^ENGLISH CHECK ' >> "$tmp/f"
  report "public texts in English (dev/english-check.mjs)"
fi

if [ "$found" -gt 0 ]; then echo "PRIVACY CHECK FAILED: $found finding(s)"; exit 1; fi
echo "PRIVACY CHECK PASSED: 0 findings"
