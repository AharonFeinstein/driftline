#!/bin/sh
# Claude Code PostToolUse hook (.claude/settings.json): after a `git push` that updates main, tell
# Claude to rebuild and republish the claude.ai artifact so it matches GitHub Pages.
cmd=$(jq -r '.tool_input.command // ""')
# only a real `git push` command (at the start or after ; && ||), not the words inside a commit message
push=$(printf '%s\n' "$cmd" | grep -E -o '(^|[;&|][[:space:]]*)git push[^;&|]*' | head -1)
[ -n "$push" ] || exit 0
branch=$(git -C "${CLAUDE_PROJECT_DIR:-.}" rev-parse --abbrev-ref HEAD 2>/dev/null)
# pushes main if it names main, or names no branch (`git push`, `git push origin`) while on main
args=$(printf '%s\n' "$push" | sed -E 's/.*git push//; s/(^| )-[^ ]*//g; s/[0-9]?>.*//' | wc -w | tr -d ' ')
case "$push" in *main*) ;; *) [ "$branch" = main ] && [ "$args" -le 1 ] || exit 0 ;; esac
jq -n '{hookSpecificOutput: {hookEventName: "PostToolUse", additionalContext: "main was pushed: republish the claude.ai artifact now (CLAUDE.md, Commands: Republish). Run npm run build, then publish_files dist-single/index.html as index.html to slug a418fb71-ad09-4734-9cd0-17778ce8aaac (get_artifact for base_version and read mode first), and tell the user the build label it shows."}, systemMessage: "Pushed main: republishing the claude.ai artifact."}'
