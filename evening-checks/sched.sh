#!/bin/bash
# Looks at the app at home at fixed times (UTC); each under a minute.
D=$(cd "$(dirname "$0")" && pwd); export NODE_NO_WARNINGS=1 BROWSER=$(which chromium)
while read -r when tag page; do s=$(( $(date -d "$when" +%s) - $(date +%s) )); [ $s -lt -60 ] && continue; [ $s -gt 0 ] && sleep $s
 if [ "$page" = 1 ]; then TAG=$tag PAGE=1 node $D/look.ts; else TAG=$tag node $D/look.ts; fi > $E/out-$tag.txt 2>&1; done <<'T'
2026-12-30T20:58:00Z before-bell 1
2026-12-30T21:05:00Z bell5 1
2026-12-30T21:16:00Z bell16 0
2026-12-30T21:20:40Z bell20 0
2026-12-30T21:21:30Z cut 1
2026-12-30T21:26:00Z cut-over 0
2026-12-30T21:38:00Z round1 1
2026-12-30T22:12:00Z before-final 0
2026-12-30T22:18:00Z round2 1
2026-12-30T22:40:00Z round2b 0
2026-12-31T01:30:00Z night 1
2026-12-31T07:55:00Z before-volumes 0
2026-12-31T08:12:00Z volumes 1
T
