#!/bin/bash
# Follows docs/online.md in a fresh Ubuntu with 1 GB of memory, and checks what it promises. Needs
# Docker, and stock-desk.tar.gz with its .sha256 in the current folder.
#   scripts/server-trial.sh [SECONDS]   how long to let the daily download run; 0 leaves it out
set -euo pipefail
SECONDS_OF_DOWNLOAD=${1:-0}
HERE=$(cd "$(dirname "$0")/.." && pwd)
NAME=localhost
BOX=stock-desk-trial

in_box() { docker exec -i "$BOX" "$@"; }
say() { printf '\n== %s\n' "$*"; }
fail() { echo "FAILED: $*"; in_box journalctl -u stock-desk -n 30 --no-pager || true; exit 1; }
# What the public address answers: Caddy makes a certificate of its own for localhost.
code() { in_box curl -sk -o /dev/null -w '%{http_code}' "$@" || true; }
expect() { local want=$1 got; shift; got=$(code "$@"); [ "$got" = "$want" ] && echo "ok $want ${*: -1}" || fail "$want wanted, $got came: $*"; }
wait_for() { local want=$1 got=; shift; for _ in $(seq 60); do got=$(code "$@"); [ "$got" = "$want" ] && { echo "ok $want ${*: -1}"; return; }; sleep 1; done; fail "$want wanted, $got came: $*"; }
settings() { in_box tee /etc/stock-desk.env >/dev/null; }
journal() { in_box journalctl -u stock-desk --no-pager -o cat "$@"; }

# Who may come in, and who is invited.
complete() {
  settings <<EOF
ADDRESS=https://$NAME
GOOGLE_CLIENT_ID=trial
GOOGLE_CLIENT_SECRET=trial
WHO=${1-invited}
INVITED=${2-ann@example.com}
GOOGLE_STAND_IN=http://localhost:4700
EOF
}

boot() {
  docker build -q -t "$BOX" - <<'EOF' >/dev/null
FROM ubuntu:24.04
RUN apt-get update -q && apt-get install -qy --no-install-recommends systemd systemd-sysv >/dev/null
CMD ["/sbin/init"]
EOF
  docker rm -f "$BOX" >/dev/null 2>&1 || true
  docker run -d --name "$BOX" --privileged --cgroupns=private --tmpfs /run --tmpfs /tmp --memory 1g --memory-swap 1g -v "$HERE:/repo:ro" -v "$PWD:/package:ro" "$BOX" >/dev/null
  ready
}
ready() { for _ in $(seq 60); do in_box systemctl is-system-running 2>/dev/null | grep -Eq 'running|degraded' && return; sleep 1; done; fail "the container didn't start"; }

# Signs in as one of the stand-in's people; prints what the app answers at the end.
sign_in() {
  in_box bash -euc '
    jar=/root/$1.jar; rm -f "$jar"
    to=$(curl -sk -c "$jar" -o /dev/null -w "%{redirect_url}" "https://$2/auth/start?to=/")
    back=$(curl -s -o /dev/null -w "%{redirect_url}" "${to/\/pick\?//allow?}&person=$1")
    curl -sk -b "$jar" -c "$jar" -o /dev/null -w "%{http_code}" "$back"' - "$1" "$NAME"
}
stand_in() { docker exec -d "$BOX" /opt/node/bin/node /repo/test/google.ts 4700; sleep 2; }
loaded() { in_box curl -sk -b /root/ann.jar "https://$NAME/api/status" | in_box /opt/node/bin/node -e 'let t="";process.stdin.on("data",d=>t+=d).on("end",()=>{const s=JSON.parse(t);console.log(s.prices?.loaded ?? s.loaded ?? 0)})'; }

say "Setting up"
boot
in_box env PACKAGE=/package/stock-desk.tar.gz sh /repo/deploy/server.sh setup "$NAME" >setup.log 2>&1 || { tail -30 setup.log; fail "setup"; }
tail -2 setup.log
[ "$(in_box stat -c '%a %U' /etc/stock-desk.env)" = "600 root" ] || fail "the settings can be read by others"

say "Only some of the settings: it doesn't start, and no value is said"
settings <<<$'ADDRESS=https://localhost\nGOOGLE_CLIENT_ID=told-nobody'
in_box systemctl restart stock-desk; sleep 4
expect 502 "https://$NAME/"
journal | grep -q "set GOOGLE_CLIENT_SECRET too" || fail "it doesn't say what's missing"
journal | grep -q "told-nobody" && fail "a value is in the log"
echo "ok"

say "No settings, behind the proxy: refused"
settings </dev/null
in_box systemctl restart stock-desk
wait_for 403 "https://$NAME/"
expect 403 "https://$NAME/api/watch"

say "All settings, invited only"
complete; stand_in
in_box systemctl restart stock-desk
wait_for 401 "https://$NAME/"
for path in watch status ratings symbols reports/new-highs; do expect 401 "https://$NAME/api/$path"; done
[ "$(sign_in ben)" = 403 ] && echo "ok ben isn't invited" || fail "ben came in"
[ "$(sign_in ann)" = 303 ] && echo "ok ann is in" || fail "ann didn't come in"
expect 200 -b /root/ann.jar "https://$NAME/api/watch"
address=$(in_box hostname -i | awk '{print $1}')
expect 401 http://127.0.0.1:4600/
expect 000 "http://$address:4600/"
echo "ok only this machine reaches the app itself"
in_box curl -skI "https://$NAME/" | grep -qi '^strict-transport-security' || fail "no Strict-Transport-Security"

say "A new version, one that doesn't start, and back"
rm -rf versions && mkdir -p versions && tar -xzf stock-desk.tar.gz -C versions
main=versions/stock-desk/src/server/main.js; cp "$main" whole.js
pack() { (cd versions && echo "$1" > stock-desk/VERSION && tar -czf stock-desk.tar.gz stock-desk && sha256sum stock-desk.tar.gz > "$1.tar.gz.sha256" && mv stock-desk.tar.gz "$1.tar.gz"); }
update_to() { in_box env PACKAGE="/package/versions/$1.tar.gz" stock-desk update; }
runs() { [ "$(in_box readlink /opt/stock-desk/current)" = "$1" ] && echo "ok $1 is there" || fail "$1 should be running"; }
first=$(in_box readlink /opt/stock-desk/current)
pack newer; update_to newer; runs newer
echo 'throw new Error("broken")' > "$main"; echo '# broken' >> versions/stock-desk/deploy/stock-desk.service; pack broken
update_to broken && fail "a broken version stayed"
runs newer
in_box grep -q '# broken' /etc/systemd/system/stock-desk.service && fail "the broken version's service stayed"
wait_for 200 -b /root/ann.jar "https://$NAME/api/watch"
echo "ok the sessions are still there"
in_box stock-desk back; runs "$first"
in_box stock-desk back; runs newer

say "A copy of what people keep, and back"
lists() { in_box curl -sk -b /root/ann.jar "https://$NAME/api/watch"; }
add() { code -X PUT -b /root/ann.jar -H "Origin: https://$NAME" -H "X-Person: 1" "https://$NAME/api/watch?name=$1"; }
[ "$(add Kept)" = 200 ] || fail "no new list"
in_box stock-desk save
[ "$(add Later)" = 200 ] || fail "no second list"
in_box sh -c 'cp "$(ls /var/lib/stock-desk/copies/own-*.sqlite | tail -1)" /root/copy && stock-desk restore /root/copy'
expect 401 -b /root/ann.jar "https://$NAME/api/watch"
[ "$(sign_in ann)" = 303 ] || fail "ann didn't come in after the copy was put back"
now=$(lists)
[[ "$now" == *'"Kept"'* && "$now" != *'"Later"'* ]] && echo "ok as it was when saved" || fail "not what was saved"
[ -z "$(in_box find /var/lib/stock-desk ! -user stock-desk)" ] || fail "some of the data belongs to another user"

say "A newer Node, and anyone may look"
old=$(in_box systemctl show stock-desk -p MainPID --value)
in_box rm -r /opt/node
in_box env PACKAGE=/package/versions/newer.tar.gz stock-desk setup "$NAME" >setup.log 2>&1 || { tail -30 setup.log; fail "setup again"; }
[ "$(in_box systemctl show stock-desk -p MainPID --value)" != "$old" ] && echo "ok started again" || fail "the old Node goes on"
in_box stock-desk setup other.example.com && fail "another name was taken without a word"
complete anyone ''
cp whole.js "$main"; sed -i '/^# broken$/d' versions/stock-desk/deploy/stock-desk.service; pack third; update_to third | grep "third is running"
expect 200 "https://$NAME/api/ratings"
# A session holds only under the rule it began with.
in_box curl -sk -b /root/ann.jar "https://$NAME/auth/me" | grep -q '"name":null' && echo "ok signed out by the change" || fail "still signed in under another rule"
complete; in_box systemctl restart stock-desk
wait_for 200 -b /root/ann.jar "https://$NAME/api/watch"

say "One visitor over the limit, and another beside"
start="https://$NAME/auth/start?to=/"
for _ in $(seq 40); do code "$start" >/dev/null; done
expect 429 "$start"
# Caddy writes the address over what a visitor claims.
expect 429 -H "X-Forwarded-For: 203.0.113.7" "$start"
other=$(curl -sk -o /dev/null -w '%{http_code}' --resolve "$NAME:443:$address" "$start")
[ "$other" != 429 ] && [ "$other" != 000 ] && echo "ok $other for the other" || fail "the other visitor got $other"

if [ "$SECONDS_OF_DOWNLOAD" -gt 0 ]; then
  say "The daily data, and a restart of the whole machine in the middle"
  for _ in $(seq 60); do journal | grep -q "^Published data of" && break; sleep 5; done
  journal | grep "^Published data of" || fail "no daily data"
  sleep "$((SECONDS_OF_DOWNLOAD / 2))"
  before=$(loaded); echo "$before stocks have prices"
  docker restart "$BOX" >/dev/null; ready; stand_in
  wait_for 200 -b /root/ann.jar "https://$NAME/api/watch"
  now=$(loaded); echo "$now after the restart"
  [ "$now" -ge "$before" ] && [ "$before" -gt 0 ] || fail "prices were lost"
  sleep "$((SECONDS_OF_DOWNLOAD / 2))"
  after=$(loaded); echo "$after a while later"
  [ "$after" -gt "$now" ] || fail "the download didn't carry on"
fi

say "What it took"
in_box systemctl show stock-desk -p MemoryPeak -p CPUUsageNSec -p NRestarts
in_box sh -c 'grep VmHWM /proc/$(systemctl show stock-desk -p MainPID --value)/status'
journal -n 15
docker rm -f "$BOX" >/dev/null
echo; echo "All as docs/online.md says."
