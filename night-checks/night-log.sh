#!/bin/bash
# What a run of the day's data says that matters, without the rest: night-checks/night-log.sh RUN
# RUN is a number from `gh run list`; without one it's the newest "Daily data". The logs have no prices.
R=SayemW/stock-desk
r=${1:-$(gh run list -R $R -w "Daily data" -L 1 --json databaseId -q '.[0].databaseId')}
gh run view "$r" -R $R --json displayTitle,createdAt,status,conclusion,jobs --jq '"\(.displayTitle) \(.createdAt) \(.status) \(.conclusion)",(.jobs[]|"  \(.name) \(.status) \(.conclusion) \(.startedAt) \(.completedAt)")'
for j in $(gh run view "$r" -R $R --json jobs --jq '.jobs[]|select(.status=="completed" and .conclusion!="skipped").databaseId'); do
  echo "== job $j"
  gh api --allow-escape-sequences "repos/$R/actions/jobs/$j/logs" | cut -c12-19,29-900 |
    grep -E 'last days alone|already:|Not had|day added|fetched whole|Asked once|Opens:|Without the volume|stocks have|older prices|of those traded|larger than|table has|odd shares|nothing explains|split less|lost their|Without a ticker|Had reports|"failed"|differ|Rating:|day only|came, |Sent,|warning\]|rror:' |
    grep -v 'Node.js 20'
done
