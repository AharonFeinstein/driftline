#!/bin/sh
# One-time droplet setup (already run on the current droplet; kept to rebuild it): Node 22, certbot (IP
# certificate, renewed by its timer; the hook hands it to the server), service user, systemd unit, deploy script.
# Run as root: IP=<reserved ip> sh setup.sh   (with driftline.service and deploy.sh next to it)
# Then CI's deploy key: append to /root/.ssh/authorized_keys
#   command="/opt/driftline/deploy.sh",restrict ssh-ed25519 <public key> driftline-ci
# put the private key in the repo secret DRIFTLINE_DEPLOY_KEY, and the new host key in pages.yml.
set -eu
: "${IP:?set IP}"
export DEBIAN_FRONTEND=noninteractive
[ -f /swapfile ] || { fallocate -l 1G /swapfile; chmod 600 /swapfile; mkswap /swapfile; swapon /swapfile; echo "/swapfile none swap sw 0 0" >> /etc/fstab; }
apt-get update -qq && apt-get install -y -qq ca-certificates curl unattended-upgrades
curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y -qq nodejs
snap install --classic certbot && ln -sf /snap/bin/certbot /usr/bin/certbot
id driftline >/dev/null 2>&1 || useradd --system --home /opt/driftline --shell /usr/sbin/nologin driftline
mkdir -p /opt/driftline/app /opt/driftline/tls
mkdir -p /etc/letsencrypt/renewal-hooks/deploy
cat > /etc/letsencrypt/renewal-hooks/deploy/driftline.sh <<'HOOK'
#!/bin/sh
set -e
src=/etc/letsencrypt/live/driftline
install -o driftline -g driftline -m 600 "$src/fullchain.pem" /opt/driftline/tls/cert.pem
install -o driftline -g driftline -m 600 "$src/privkey.pem" /opt/driftline/tls/key.pem
systemctl kill -s HUP driftline.service 2>/dev/null || true
HOOK
chmod 755 /etc/letsencrypt/renewal-hooks/deploy/driftline.sh
[ -d /etc/letsencrypt/live/driftline ] || certbot certonly --standalone --non-interactive --agree-tos --register-unsafely-without-email --preferred-profile shortlived --ip-address "$IP" --cert-name driftline
/etc/letsencrypt/renewal-hooks/deploy/driftline.sh
install -m 755 deploy.sh /opt/driftline/deploy.sh
install -m 644 driftline.service /etc/systemd/system/driftline.service
systemctl daemon-reload && systemctl enable driftline
