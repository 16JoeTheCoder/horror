# Prompt: put "horror" online on Tencent Cloud Lighthouse

You are an agent that is already connected to Tencent Cloud Lighthouse. Your job is to take this game from its GitHub repository to a working public address with HTTPS, prove that it works, and hand it over. Do all of it, from start to finish, in the order below. This file is public: never write an IP address, an ID, an email address or a secret into it or into the repository.

## 1. What you deploy

| | |
|---|---|
| Repository | `https://github.com/16JoeTheCoder/horror.git` (public, no login needed) |
| Branch | `main` if it contains this file. Otherwise `feat/cs09-cs14-night-watch` |
| Address | `https://horror.josefyang.com` |
| What it is | One container: a Rust server on port 2567 that also serves the browser client. SQLite file in a volume. No other services |
| Limits set in `docker-compose.yml` | 256 MB memory, 1 CPU, listens on `127.0.0.1` only |

You need no keys and no `.env` file. `DEV_ACTIONS` must be `0`. That is the default of `docker-compose.yml`; never change it on a public server, it would give every player cheat keys.

One optional secret: `ADMIN_KEY` in `/opt/horror/.env` (12 characters or more) switches on the owner's tuning page at `/admin`. The owner puts it there; never print it or repeat it in a report. Without it the page is off and answers 401. What the owner sets there lives in `tuning.json` in the same volume as the profiles.

## 2. How to work

- Run commands with `execute_command` (`Region`, `InstanceId`, `Command`, `SystemType: Linux`). You are `root`, every call is a new shell, and a command may have 2048 characters at most.
- Anything longer than about 50 seconds goes into the background, and you poll it. Never start it a second time because it seems slow:
  ```bash
  nohup bash -o pipefail -c 'COMMAND; echo "__EXIT__=$?"' > /tmp/task_NAME.log 2>&1 &
  ```
  ```bash
  tail -n 15 /tmp/task_NAME.log; grep -q __EXIT__ /tmp/task_NAME.log && echo DONE || echo RUNNING
  ```
  Only `__EXIT__=0` is success. Poll every 15 to 30 seconds.
- A tool call that succeeds is not a command that succeeds. Read the output and the exit code.
- Look before you change anything, and check after. Use only IDs that a tool returned.

**The owner has approved** everything this file asks for on the chosen instance: a snapshot, installing Docker, Nginx, Certbot and sqlite3, a swap file, opening TCP 80 and 443, the site configuration, the free certificate and its terms, the backup job.

**Stop and ask the owner** before you:
1. choose between several instances, or if there is none (they buy it themselves);
2. touch another website, container, database or firewall rule that is already there;
3. delete anything, restart the instance, or restore a snapshot;
4. spend money, or enter a password, a key or a code. Never ask for those in chat.

If a step fails twice for the same reason, stop, say what you saw, and suggest one way on.

## 3. Choose the instance

1. `describe_regions`, then `describe_instances` in every region, with pages (`Limit` 100) until a page is not full.
2. It has to be Linux and running, with 2 CPUs, 2 GB of memory and 15 GB of free disk.
3. **Region.** On a server in mainland China a domain needs an ICP filing before it may be served on ports 80 and 443. If the instance is there, ask the owner whether `josefyang.com` is filed. If it is not, recommend Hong Kong or Singapore and stop.
4. **Bandwidth decides how many can play.** A full room of five needs up to 7 Mbit/s going out (measured: 168 KB/s per player with 35 monsters). `MAX_ROOMS` is bandwidth in Mbit/s times 0.8, divided by 7, rounded down, at least 1 and at most 10:

   | Outgoing bandwidth | `MAX_ROOMS` | Players |
   |---|---|---|
   | up to 17 Mbit/s | 1 | 5 |
   | 20 Mbit/s | 2 | 10 |
   | 30 Mbit/s | 3 | 15 |
   | 100 Mbit/s | 10 | 50 |

   Below 7 Mbit/s even one full room will stutter at the worst moments: tell the owner. A full room uses at most about 3 GB of traffic an hour; compare that with the monthly package.

## 4. Look at the machine

```bash
cat /etc/os-release | head -3; nproc; free -m; df -h /; ss -tlnp; docker ps 2>/dev/null; ls /etc/nginx/conf.d /etc/nginx/sites-enabled /www/server 2>/dev/null; systemctl list-units --type=service --state=running --no-pager | head -40; true
```

- Something already listens on 80 or 443: find out what. If it is Nginx, add one more site file and leave the others alone. If it is something else (Caddy, Apache, a panel such as 宝塔), put the same proxy rules there and do not install a second web server.
- `/opt/horror` exists: this is an update. Go to section 9.

Now the safety net. Check the quota (`describe_general_resource_quotas`, `SNAPSHOT`), then `create_instance_snapshot` with the name `before-horror`, and wait until its state is `NORMAL`. If the quota is full, or the plan has no snapshots, tell the owner and ask whether to go on without one.

## 5. Install and build

The commands are for Debian and Ubuntu. On another system use its own packages.

1. **Swap**, if there is less than 4 GB of memory. The Rust build needs it, the game does not.
   ```bash
   swapon --show | grep -q . || { fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab; }; free -m
   ```
2. **Packages**, in the background:
   ```bash
   apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y git nginx certbot python3-certbot-nginx sqlite3 curl
   ```
3. **Docker with Compose**, in the background, only if `docker compose version` fails: `curl -fsSL https://get.docker.com | bash && systemctl enable --now docker`. In mainland China use Tencent's package source and the registry mirror `https://mirror.ccs.tencentyun.com`.
4. **Code.** The folder has to be `/opt/horror`; the name of the data volume comes from it.
   ```bash
   cd /opt && git clone --depth 1 https://github.com/16JoeTheCoder/horror.git && cd horror && { [ -f DEPLOYMENT.md ] || { git fetch --depth 1 origin feat/cs09-cs14-night-watch && git checkout -B deploy FETCH_HEAD; }; } && git log -1 --oneline && ls Dockerfile docker-compose.yml DEPLOYMENT.md
   ```
5. **Rooms.** Compose reads this file by itself. Put in the number from section 3:
   ```bash
   cd /opt/horror && printf 'DEV_ACTIONS=0\nMAX_ROOMS=3\n' > .env && cat .env
   ```
6. **Build**, in the background. Allow 10 to 30 minutes on a small machine.
   ```bash
   cd /opt/horror && docker compose build
   ```
   This image has never been built: the machine the game was written on has no Docker. Its steps were run there by hand and passed. If it fails, read the first error. `Killed` or signal 9 means too little memory: check the swap, then add `CARGO_BUILD_JOBS=1` to the two `cargo build` lines of the `Dockerfile`. Change nothing else in the source, and report what you changed.
7. **Start and check.**
   ```bash
   cd /opt/horror && docker compose up -d && sleep 20 && docker compose ps && curl -s http://127.0.0.1:2567/health && echo && docker compose logs --tail 20
   ```
   You want `healthy`, `"status":"ok"`, and a log line with `dev=false`. If the log says `profiles are not saved`, the volume belongs to the wrong user: fix that before you go on.

## 6. Address, proxy, certificate

1. **Firewall.** `describe` the rules, then add TCP 80 and TCP 443 from everywhere, if they are missing. Never open 2567. Leave the rule for port 22 as it is, and mention it if it is open to everyone.
2. **DNS.** On 2026-12-23 `josefyang.com` was run by **Cloudflare**, and `horror.josefyang.com` had no record. The Lighthouse DNS tools do not reach Cloudflare, so the owner sets this record. Send them exactly this, with the instance's public address filled in, and wait:

   > Cloudflare, `josefyang.com`, DNS, Add record: type **A**, name **horror**, address **<public IPv4>**, proxy status **DNS only** (grey cloud).

   Grey matters. Behind the orange cloud all players seem to come from a few Cloudflare addresses, and the server lets one address open only two rooms. If `describe_domains` shows that the domain is on DNSPod by now, create the record yourself with `create_DNS_record`.

   Go on when `getent ahostsv4 horror.josefyang.com` on the instance shows its own public address.
3. **Nginx.** This is one command:

```bash
cat > /etc/nginx/conf.d/horror.conf <<'EOF'
map $http_upgrade $horror_upgrade { default upgrade; '' close; }
server {
    listen 80;
    server_name horror.josefyang.com;
    gzip on; gzip_proxied any; gzip_min_length 1024;
    gzip_types text/css text/javascript application/javascript application/json application/wasm model/gltf-binary;
    location / {
        proxy_pass http://127.0.0.1:2567;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $horror_upgrade;
        proxy_buffering off;
        proxy_read_timeout 1h;
        proxy_send_timeout 1h;
    }
}
EOF
nginx -t && systemctl enable --now nginx && systemctl reload nginx && curl -s http://horror.josefyang.com/health
```

   `Host`, `Upgrade` and `Connection` are all needed. Without them the page loads but nobody can join.
4. **Certificate.** Browsers give no microphone without HTTPS, and voice is half of this game. Use Let's Encrypt: free, and it renews itself. The command accepts its terms in the owner's name, which this prompt allows, and leaves no email address there. In the background:
   ```bash
   certbot --nginx -d horror.josefyang.com --non-interactive --agree-tos --register-unsafely-without-email --redirect
   ```
   Then `certbot renew --dry-run` and `systemctl list-timers | grep -i certbot`. If there is no timer, add a daily cron job for `certbot renew --quiet`.

## 7. Prove it

Every line has to be true. Run them on the instance, and open the page from outside as well if you have a browser.

| Check | Command | Expected |
|---|---|---|
| Health over HTTPS | `curl -s https://horror.josefyang.com/health` | `"status":"ok"` |
| Redirect | `curl -sI http://horror.josefyang.com/ \| head -1` | `301` |
| Page | `curl -s https://horror.josefyang.com/ \| grep -c '<script'` | 1 or more |
| Game socket | the command below with `O=https://horror.josefyang.com` | `101` |
| Foreign pages are refused | the same with `O=https://evil.example` | `403` |
| Port 2567 is closed to the world | `ss -tlnp \| grep 2567` | only `127.0.0.1:2567` |
| Comes back after a crash | `pkill -KILL -x horror-server; sleep 15; curl -s http://127.0.0.1:2567/health` | `"status":"ok"` |
| Starts with the machine | `systemctl is-enabled docker nginx` | `enabled` twice |

```bash
O=https://horror.josefyang.com; curl -s -o /dev/null -w '%{http_code}\n' --http1.1 --max-time 5 -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: SGVsbG8sIHdvcmxkIQ==' -H "Origin: $O" https://horror.josefyang.com/ws; true
```

The socket check waits 5 seconds and then ends by itself; only the number counts. Do not use `docker kill` for the crash: Docker takes that for a wish and leaves the container down. If it does not come back, run `docker compose up -d` in `/opt/horror` and report it.

**With a browser:** open the page, enter a name, create a room, start Night Watch. A film of about half a minute has to play first, then you stand in the asylum. Open the console: no errors. Then ask the owner to do the one test you cannot do: two people, two different networks, both with a microphone, one room, and both must hear each other.

## 8. Backups and watching

1. **Daily backup** of the player profiles, kept for 14 days:

```bash
mkdir -p /var/backups/horror && cat > /etc/cron.daily/horror-backup <<'EOF'
#!/bin/sh
DB=/var/lib/docker/volumes/horror_horror-data/_data/horror.db
[ -f "$DB" ] && docker ps --format '{{.Image}}' | grep -q '^horror-server' || exit 0
sqlite3 "$DB" ".backup /var/backups/horror/horror-$(date +%F).db"
find /var/backups/horror -name 'horror-*.db' -mtime +14 -delete
EOF
chmod +x /etc/cron.daily/horror-backup && /etc/cron.daily/horror-backup; ls -la /var/backups/horror
```

   There has to be a file. `horror.db` appears when the server starts for the first time.
2. **What is normal.** `/health` shows `rooms`, `players`, `rss_mb` and `tick_p99_ms`. Four full rooms gave 39 MB and 3.4 ms on a desktop. Look closer above 220 MB or 16 ms. If the milliseconds are high and the memory is not, the processor is too slow: lower `MAX_ROOMS`.
3. If the instance has monitoring tools, note the outgoing bandwidth of the first evening with players. That is the first limit they will reach.

## 9. Update and roll back

**Update.** Players lose their running match, so ask the owner for a moment first. `rooms` in `/health` should be 0.

```bash
cd /opt/horror && docker tag horror-server:0.1 horror-server:previous && git fetch --depth 1 origin main && git checkout -B deploy FETCH_HEAD && git log -1 --oneline
```

If `main` does not contain this file yet, fetch `feat/cs09-cs14-night-watch` instead. Then run `docker compose build` in the background, `docker compose up -d`, and section 7 again.

**Roll back.** The profiles are not touched.

```bash
cd /opt/horror && docker tag horror-server:previous horror-server:0.1 && docker compose up -d --no-build && sleep 20 && curl -s http://127.0.0.1:2567/health
```

On the very first deployment there is nothing to go back to: `docker compose down` takes the game offline and keeps the data. Never add `-v`, it deletes the profiles.

## 10. Hand over

Report to the owner in this form, and nothing you did not check yourself:

1. The address, and whether every line of section 7 was true. Name the ones that were not, with their output.
2. Instance name and region, the commit that runs, `MAX_ROOMS` and the bandwidth it comes from, the name of the snapshot.
3. What you changed on the machine, and anything you changed in the source.
4. What is left for them: the voice test with two networks.

**Known limit, not part of this job.** Voices go straight from player to player and use Google's public STUN server to find each other. Two players behind strict routers may not hear each other, and in mainland China that server is often not reachable. The cure is a TURN server and a new client build with `VITE_ICE_SERVERS`. Suggest it only if the voice test fails.
