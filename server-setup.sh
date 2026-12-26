#!/bin/bash
# Turns a new Ubuntu 24.04 server into the live site, without anyone logging in. See docs/GO_LIVE.md.
# Put your own address in the next line, then paste this whole file where your host asks for "user data" or "cloud config".
DOMAIN=example.com

set -euo pipefail
[ "$DOMAIN" != example.com ] || { echo "Put your own address in the DOMAIN line first."; exit 1; }
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y git curl cron
curl -fsSL https://get.docker.com | sh
git clone --branch claude/hopeful-goldberg-am9szp https://github.com/Redwan20617/PDF-Making.git /srv/site
cd /srv/site
printf '%s\n' COMPOSE_PROFILES=live "DOMAIN=$DOMAIN" "NEXT_PUBLIC_SITE_URL=https://$DOMAIN" > .env

# Once a month: the same version of the site, with the latest security fixes for the programs that open visitors' files.
cat > /etc/cron.monthly/site <<'END'
#!/bin/sh
cd /srv/site && docker compose build --pull --no-cache && docker compose pull web && docker compose up -d && docker system prune -af
END
chmod +x /etc/cron.monthly/site

docker compose up -d --build
