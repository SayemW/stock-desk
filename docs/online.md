# On a server of your own

Stock desk at an address of its own, where people sign in with Google. What's needed: a small server with Debian or Ubuntu (1 GB of memory is enough), a name that leads to it, and ports 80 and 443 open.

Whether and where it goes online is for the person who owns the server, its address and the Google account to decide: these steps are theirs to take. A published package alone puts nothing online.

## Set it up

1. **The name.** Let `desk.example.com` (yours, here and below) lead to the server's address.
2. **Google.** In the [Google Cloud console](https://console.cloud.google.com/auth/clients), make an OAuth client of the type "Web application". Its authorised redirect address is `https://desk.example.com/auth/back`. It gives you a client ID and a secret.
3. **On the server:**

   ```sh
   curl -fsSLO https://raw.githubusercontent.com/SayemW/stock-desk/main/deploy/server.sh
   sudo sh server.sh setup desk.example.com
   sudo nano /etc/stock-desk.env
   sudo systemctl restart stock-desk
   ```

   The first installs Node, [Caddy](https://caddyserver.com) for https, the app and a service that starts it after every restart. In the settings go the client ID, the secret and who is invited.

The first day's download takes a while. The page works meanwhile, and a restart carries on where it was.

## Settings

They are in `/etc/stock-desk.env`, which only root can read. If some are missing or wrong the app doesn't start, and says which in its log.

| | |
|---|---|
| `ADDRESS` | `https://desk.example.com`, without a path |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | from step 2 |
| `WHO` | `invited`: only those invited see anything. `anyone`: everybody can look, and signs in to keep something |
| `INVITED` | their e-mail addresses, with commas between them |
| `SEC_CONTACT` | optional: an address SEC can write to, which it asks of programs. Sent to SEC only |

A change of `WHO` or `INVITED` signs everybody out once. Don't set `HOST`: the app would then answer others than the proxy.

## Afterwards

| | |
|---|---|
| The newest version | `sudo stock-desk update`; if it doesn't answer, the one before comes back |
| The version before | `sudo stock-desk back` |
| Its log | `journalctl -u stock-desk` |
| Is it running? | `systemctl status stock-desk` |

- The data is in `/var/lib/stock-desk`, apart from the versions in `/opt/stock-desk`.
- With another proxy than Caddy: exactly one, on the same machine, and it must write `X-Forwarded-For` itself rather than pass on what a visitor sent.
- Node isn't updated with the system: `sudo rm -r /opt/node && sudo stock-desk setup desk.example.com` fetches the newest 22, and leaves settings and data as they are.

`scripts/server-trial.sh` goes through all this in a fresh Ubuntu container.
