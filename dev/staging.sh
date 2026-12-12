#!/usr/bin/env bash
#
# Put work on the `staging` branch WITHOUT overwriting what other threads already put there.
#
#   dev/staging.sh add [BRANCH]     merge BRANCH (default: the current branch, already pushed) onto the latest staging and push. Never a force push.
#   dev/staging.sh list             what is on staging right now: each branch merged on top of main, and who added it, when
#   dev/staging.sh remove BRANCH    take a branch back off staging (rebuilds staging from main + the others, and says so; the only step that rewrites it)
#
# WHY (11 December 2026): dev/ship.sh --staging ran `git push --force origin HEAD:staging`, so whichever thread pushed last replaced staging with its own checkout. Panel notices and the
# count styling were each wiped by another thread's push and the reader saw nothing. Now staging = main + one merge commit per branch ("Staging: <branch>"):
#   * `add` fetches the newest staging, merges the branch on top, and pushes normally. If someone else pushed in between, git refuses the push, and it fetches and merges again (up to 6 tries).
#   * a conflict between two branches stops the push, names the files, and changes nothing on staging.
#   * generated files (styles.house.css, styles.senate.css, CSP hashes, ?v= stamps) are rebuilt after the merge, so they never cause a conflict by themselves.
#   * when main moves on, `add` merges main into staging too, so finished work drops out of `list` by itself.
# Set STAGING_REMOTE (default origin) and STAGING_BRANCH (default staging) to point it at a test repo.
set -euo pipefail
cmd="${1:-}"; shift || true
remote="${STAGING_REMOTE:-origin}"; sb="${STAGING_BRANCH:-staging}"; main="${STAGING_MAIN:-main}"
top="$(git rev-parse --show-toplevel)"
# a machine with no git identity (CI, a fresh sandbox) still has to be able to write merge commits
git config user.email >/dev/null 2>&1 || { export GIT_AUTHOR_NAME="${GIT_AUTHOR_NAME:-staging}" GIT_AUTHOR_EMAIL="${GIT_AUTHOR_EMAIL:-staging@localhost}" GIT_COMMITTER_NAME="${GIT_COMMITTER_NAME:-staging}" GIT_COMMITTER_EMAIL="${GIT_COMMITTER_EMAIL:-staging@localhost}"; }
say() { echo "== $*" >&2; }

regen() {  # rebuild the generated files in the current worktree; commit if they changed
  [ -f dev/csp-hashes.mjs ] && node dev/csp-hashes.mjs >/dev/null
  [ -f dev/split-css.mjs ] && node dev/split-css.mjs >/dev/null
  [ -f dev/stamp-versions.mjs ] && node dev/stamp-versions.mjs >/dev/null
  git add -A
  git diff --cached --quiet || git commit -q -m "Staging: rebuild generated files"
}

# merge $1 into the current detached HEAD; resolve conflicts that are only generated files. returns 1 on a real conflict.
merge_in() {
  local ref="$1" label="$2"
  if git merge -q --no-ff -m "Staging: $label" "$ref" >/dev/null 2>&1; then return 0; fi
  [ -n "$(git diff --name-only --diff-filter=U)" ] || { echo "merge of $label failed for a reason other than a conflict:" >&2; git merge -q --no-ff -m "x" "$ref" >&2 || true; git merge --abort 2>/dev/null; CONFLICT_FILES=" (see message above)"; return 1; }
  local gen='^(styles\.house\.css|styles\.senate\.css|[^/]*\.html|dev/[^/]*-page\.mjs)$' bad="" f
  for f in $(git diff --name-only --diff-filter=U); do
    if [[ "$f" =~ ^styles\.(house|senate)\.css$ ]]; then git checkout -q --ours -- "$f" && git add "$f"
    elif [[ "$f" =~ $gen ]] && only_stamp_conflict "$f"; then git checkout -q --ours -- "$f" && git add "$f"
    else bad="$bad $f"; fi
  done
  if [ -n "$bad" ]; then CONFLICT_FILES="$bad"; git merge --abort; return 1; fi
  git commit -q --no-edit -m "Staging: $label"
}
# a conflicted html/generator file whose two sides differ only in ?v= stamps or sha256 hashes
only_stamp_conflict() {
  node -e '
    const t=require("fs").readFileSync(process.argv[1],"utf8");
    const norm=s=>s.replace(/\?v=[0-9A-Za-z]+/g,"?v=X").replace(/sha256-[A-Za-z0-9+\/=]+/g,"sha256-X");
    const re=/<<<<<<< [^\n]*\n([\s\S]*?)=======\n([\s\S]*?)>>>>>>> [^\n]*\n/g; let m,n=0;
    while((m=re.exec(t))){n++; if(norm(m[1])!==norm(m[2])) process.exit(1);} process.exit(n?0:1)' "$1"
}

case "$cmd" in
  add)
    br="${1:-$(git rev-parse --abbrev-ref HEAD)}"
    [ "$br" != "$main" ] && [ "$br" != "$sb" ] && [ "$br" != HEAD ] || { echo "REFUSED: give a feature branch, not $main/$sb/detached HEAD." >&2; exit 2; }
    git rev-parse -q --verify "refs/heads/$br" >/dev/null && git push -q "$remote" "refs/heads/$br:refs/heads/$br" --force-with-lease 2>/dev/null || true   # the work is also saved on its own branch
    git fetch -q "$remote" "$br" 2>/dev/null || true
    wt="$(mktemp -d)"; trap 'git worktree remove --force "$wt" >/dev/null 2>&1 || true; rm -rf "$wt"' EXIT
    for try in 1 2 3 4 5 6; do
      git fetch -q "$remote" "$main" "$sb" 2>/dev/null || git fetch -q "$remote" "$main"
      if git rev-parse -q --verify "refs/remotes/$remote/$sb" >/dev/null; then base="$remote/$sb"; else base="$remote/$main"; fi
      git worktree add -q --detach "$wt" "$base"
      ( cd "$wt"
        # tip of the branch: the local one if it is ahead, else what the remote has
        tip="$(git -C "$top" rev-parse -q --verify "refs/heads/$br" || git -C "$top" rev-parse "refs/remotes/$remote/$br")"
        CONFLICT_FILES=""
        if ! git merge-base --is-ancestor "$remote/$main" HEAD; then merge_in "$remote/$main" "$main" || { echo "CONFLICT merging $main into staging:$CONFLICT_FILES" >&2; exit 3; }; fi
        if git merge-base --is-ancestor "$tip" HEAD; then say "$br is already on staging"; else
          merge_in "$tip" "$br" || { echo "CONFLICT: $br clashes with what is already on staging in:$CONFLICT_FILES" >&2; echo "nothing was pushed. Merge $remote/$sb into $br, fix those files, and add it again." >&2; exit 3; }
          regen
        fi
        git push -q "$remote" "HEAD:refs/heads/$sb" ) && { echo "staging now holds: $(git rev-parse --short "$remote/$sb" 2>/dev/null || true)" >&2; ok=1; } || rc=$?
      git worktree remove --force "$wt" >/dev/null 2>&1 || true
      if [ "${ok:-0}" = 1 ]; then break; fi
      [ "${rc:-0}" = 3 ] && exit 3
      say "staging moved while merging (try $try of 6): fetching and merging again"; sleep $((RANDOM % 3 + 1))
    done
    [ "${ok:-0}" = 1 ] || { echo "could not update staging after 6 tries; nothing was lost, run it again." >&2; exit 1; }
    git fetch -q "$remote" "$sb"; "$0" list ;;
  list)
    git fetch -q "$remote" "$main" "$sb" 2>/dev/null || { echo "no $sb branch yet"; exit 0; }
    echo "On $sb right now, on top of $main (newest first):"
    n=0
    while IFS=$'\t' read -r sha when who subj; do
      case "$subj" in "Staging: rebuild"*|"Staging: $main") continue ;; "Staging: "*) echo "  ${subj#Staging: }   ($who, $when)"; n=$((n+1)) ;; *) echo "  $subj   ($who, $when, pushed directly)"; n=$((n+1)) ;; esac
    done < <(git log --first-parent --format='%h%x09%cr%x09%an%x09%s' "$remote/$main..$remote/$sb")
    [ "$n" = 0 ] && echo "  nothing: staging matches $main"; true ;;
  remove)
    br="${1:?branch to remove}"
    git fetch -q "$remote" "$main" "$sb"
    wt="$(mktemp -d)"; trap 'git worktree remove --force "$wt" >/dev/null 2>&1 || true; rm -rf "$wt"' EXIT
    git worktree add -q --detach "$wt" "$remote/$main"
    keep="$(git log --first-parent --reverse --format=%s "$remote/$main..$remote/$sb" | sed -n 's/^Staging: //p' | grep -v -x -e "$br" -e "rebuild generated files" -e "$main" || true)"
    ( cd "$wt"; for b in $keep; do git fetch -q "$remote" "$b" 2>/dev/null || { echo "skipping $b (branch gone)" >&2; continue; }; merge_in "FETCH_HEAD" "$b" || { echo "CONFLICT rebuilding with $b:$CONFLICT_FILES" >&2; exit 3; }; done
      regen; git push -q --force-with-lease="refs/heads/$sb:$(git -C "$top" rev-parse "$remote/$sb")" "$remote" "HEAD:refs/heads/$sb" )
    git fetch -q "$remote" "$sb"; "$0" list ;;
  *) sed -n '3,8p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2 ;;
esac
