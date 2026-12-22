#!/bin/sh
# Puts Stock desk on a server of your own, and keeps it up to date. For Debian and Ubuntu; run as root.
#   server.sh setup desk.example.com   everything needed: Node, Caddy for https, a service. Then the settings.
#   server.sh update                   the newest version. If it doesn't answer, the one before comes back.
#   server.sh back                     the version before.
#   server.sh save                     a copy of what people keep: accounts, lists, notes and so on. Also before each update.
#   server.sh restore FILE             puts such a copy in place of what is there; everyone signs in again.
#   server.sh adopt FILE               gives the lists of a copy saved at home to the only account.
# For a trial, PACKAGE=/path/stock-desk.tar.gz takes that file (with its .sha256 beside it) instead of the newest.
set -eu
umask 022
REPO=SayemW/stock-desk
APP=/opt/stock-desk
SETTINGS=/etc/stock-desk.env
DATA=/var/lib/stock-desk
COPIES=$DATA/copies
PORT=4600

fail() { echo "$*" >&2; exit 1; }

install_node() {
  if [ -x /opt/node/bin/node ] && /opt/node/bin/node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a===22&&b>=18?0:1)'; then return; fi
  case "$(uname -m)" in x86_64) arch=x64 ;; aarch64) arch=arm64 ;; *) fail "No Node for this kind of processor: $(uname -m)" ;; esac
  dir=$(mktemp -d)
  site=https://nodejs.org/dist/latest-v22.x
  curl -fsSL "$site/SHASUMS256.txt" | grep "linux-$arch.tar.xz\$" > "$dir/sums"
  file=$(awk '{print $2}' "$dir/sums")
  curl -fsSL -o "$dir/$file" "$site/$file"
  (cd "$dir" && sha256sum -c --quiet sums)
  rm -rf /opt/node.new && mkdir /opt/node.new
  tar -xJf "$dir/$file" -C /opt/node.new --strip-components=1
  rm -rf /opt/node && mv /opt/node.new /opt/node
  rm -rf "$dir"
}

# The newest release tagged app-…; "latest" is always the daily data.
newest() {
  curl -fsSL "https://api.github.com/repos/$REPO/releases?per_page=100" | /opt/node/bin/node -e '
    let text = ""; process.stdin.on("data", (d) => (text += d)).on("end", () => {
      const app = JSON.parse(text).filter((r) => !r.draft && r.tag_name.startsWith("app-")).sort((a, b) => b.published_at.localeCompare(a.published_at))[0];
      if (!app) { console.error("There is no package yet."); process.exit(1); }
      console.log(app.tag_name);
    });'
}

# Puts the package into a folder of its own and says which.
unpack() {
  dir=$(mktemp -d)
  if [ -n "${PACKAGE:-}" ]; then
    cp "$PACKAGE" "$dir/stock-desk.tar.gz" && cp "$PACKAGE.sha256" "$dir/stock-desk.tar.gz.sha256"
  else
    tag=$(newest)
    for file in stock-desk.tar.gz stock-desk.tar.gz.sha256; do curl -fsSL -o "$dir/$file" "https://github.com/$REPO/releases/download/$tag/$file"; done
  fi
  (cd "$dir" && sha256sum -c --quiet stock-desk.tar.gz.sha256) >&2
  tar -xzf "$dir/stock-desk.tar.gz" -C "$dir" --no-same-owner
  version=$(cut -c1-12 "$dir/stock-desk/VERSION")
  mkdir -p "$APP"
  [ -d "$APP/$version" ] || mv "$dir/stock-desk" "$APP/$version"
  rm -rf "$dir"
  echo "$version"
}

point() { ln -sfn "$2" "$APP/$1.new" && mv -T "$APP/$1.new" "$APP/$1"; }

# Any answer but "Sign-in isn't set up" will do: without a session it's the sign-in page.
answers() {
  for _ in $(seq 60); do
    code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/") || true
    case "$code" in 200|401) return 0 ;; esac
    sleep 1
  done
  return 1
}

# As the service's own user, or the files would belong to root.
own() { runuser -u stock-desk -- env -i DATA_DIR="$DATA" /opt/node/bin/node --disable-warning=ExperimentalWarning "$APP/current/scripts/own.js" "$@"; }

save() {
  install -d -o stock-desk -g stock-desk -m 700 "$COPIES"
  own save "$COPIES/own-$(date -u +%Y%m%d-%H%M%S).sqlite"
  # Only the newest five are kept: whoever deletes their account is still in them.
  find "$COPIES" -name 'own-????????-??????.sqlite' | sort -r | tail -n +6 | while read -r old; do rm -f "$old"; done
}

# `restore` or `adopt`, from a file that the service's user needn't be able to read where it is.
take() {
  [ -f "${2:-}" ] || fail "There is no such file. The copies are in $COPIES"
  install -d -o stock-desk -g stock-desk -m 700 "$COPIES"
  from="$COPIES/taken-$(date -u +%Y%m%d-%H%M%S).sqlite"
  install -o stock-desk -g stock-desk -m 600 "$2" "$from"
  own "$1" "$from" || { rm -f "$from"; exit 1; }
  rm -f "$from"
}

needs_settings() {
  grep -Eq '^GOOGLE_CLIENT_(ID|SECRET)=[[:space:]]*$' "$SETTINGS" && return 0
  grep -Eq '^WHO=[[:space:]]*anyone[[:space:]]*$' "$SETTINGS" && return 1
  grep -Eq '^INVITED=[[:space:]]*$' "$SETTINGS"
}

# Runs that version, with the service and the script that came with it.
run() {
  point current "$1"
  install -m 755 "$APP/$1/deploy/server.sh" /usr/local/sbin/stock-desk
  install -m 644 "$APP/$1/deploy/stock-desk.service" /etc/systemd/system/stock-desk.service
  systemctl daemon-reload
  systemctl restart stock-desk
  needs_settings || answers
}

update() {
  [ -f "$SETTINGS" ] || fail "Not set up yet: server.sh setup desk.example.com"
  version=$(unpack)
  now=$(readlink "$APP/current" 2>/dev/null || true)
  if needs_settings; then
    run "$version"
    echo "$version is there, and starts once $SETTINGS is filled in. Then: systemctl restart stock-desk"
    return
  fi
  if [ "$version" = "$now" ]; then
    # Started again all the same, as Node or the settings may be new.
    run "$version" || fail "$version is the newest, but doesn't answer. See: journalctl -u stock-desk -n 20"
    echo "$version is the newest, and is running."
    return
  fi
  # A copy that fails stops the update.
  [ -z "$now" ] || [ ! -f "$DATA/stock-desk.sqlite" ] || save
  if ! run "$version"; then
    [ -n "$now" ] || fail "It doesn't answer. See: journalctl -u stock-desk -n 20"
    run "$now" || fail "Neither $version nor $now answers. See: journalctl -u stock-desk"
    fail "$version doesn't answer, so $now runs again. See: journalctl -u stock-desk"
  fi
  [ -z "$now" ] || point before "$now"
  echo "$version is running."
  # Only the one that runs and the one before are kept.
  for old in "$APP"/*/; do
    name=$(basename "$old")
    case "$name" in current|before|"$version"|"$now") ;; *) rm -rf "${APP:?}/$name" ;; esac
  done
}

back() {
  now=$(readlink "$APP/current") && before=$(readlink "$APP/before") || fail "There is no version before."
  point before "$now"
  run "$before" || fail "$before doesn't answer. See: journalctl -u stock-desk -n 20"
  echo "$before is running."
}

setup() {
  name=${1:-}
  case "$name" in *.*|localhost) ;; *) fail "Say at which name: server.sh setup desk.example.com" ;; esac
  if [ -f "$SETTINGS" ] && ! grep -Fxq "ADDRESS=https://$name" "$SETTINGS"; then
    fail "It's set up for another name. Change ADDRESS in $SETTINGS and the name in /etc/caddy/Caddyfile, then restart stock-desk and caddy."
  fi
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -q && apt-get install -qy --no-install-recommends ca-certificates curl xz-utils caddy
  install_node
  id stock-desk >/dev/null 2>&1 || useradd --system --home-dir /var/lib/stock-desk --shell /usr/sbin/nologin stock-desk
  if [ ! -f "$SETTINGS" ]; then
    (umask 077 && cat > "$SETTINGS" <<EOF
# Read by the service only. After a change: systemctl restart stock-desk
ADDRESS=https://$name
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
# invited, or anyone
WHO=invited
# E-mail addresses, with commas between them
INVITED=
EOF
    )
  fi
  if ! grep -q "127.0.0.1:$PORT" /etc/caddy/Caddyfile 2>/dev/null; then
    [ ! -f /etc/caddy/Caddyfile ] || cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.before
    # Caddy gets the certificate by itself, and writes the visitor's address over whatever a visitor claims.
    printf '%s {\n\theader Strict-Transport-Security max-age=31536000\n\treverse_proxy 127.0.0.1:%s\n}\n' "$name" "$PORT" > /etc/caddy/Caddyfile
  fi
  update
  systemctl enable -q stock-desk caddy
  systemctl restart caddy
}

[ "$(id -u)" = 0 ] || fail "Run it as root."
case "${1:-}" in
  setup) setup "${2:-}" ;;
  update) update ;;
  back) back ;;
  save) save ;;
  restore|adopt) take "$1" "${2:-}" ;;
  *) sed -n '2,9s/^# \{0,1\}//p' "$0"; exit 1 ;;
esac
