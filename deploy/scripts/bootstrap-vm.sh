#!/usr/bin/env bash
set -euo pipefail

# One-time Ubuntu 22.04 VM bootstrap for Snaptrip production.
# Run as root (via sudo) on a fresh GCP Compute Engine VM.
# Optional env: DEPLOY_SSH_PUBKEY (public key string for the `deploy` user).

if [[ "${EUID}" -ne 0 ]]; then
  echo "Run this script as root (sudo)." >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive

echo "==> 1. System update & base packages"
apt-get update -y
apt-get install -y --no-install-recommends \
  ca-certificates \
  curl \
  gnupg \
  lsb-release \
  ufw \
  fail2ban \
  jq \
  tar \
  gzip \
  unzip \
  git

echo "==> 2. Configure 2 GB swapfile (if absent)"
if ! swapon --show | grep -q '/swapfile'; then
  if [[ ! -f /swapfile ]]; then
    fallocate -l 2G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile
  fi
  swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -w vm.swappiness=10
  echo 'vm.swappiness=10' > /etc/sysctl.d/99-snaptrip-swap.conf
fi

echo "==> 3. Install Docker Engine & Compose plugin"
if ! command -v docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  chmod a+r /etc/apt/keyrings/docker.gpg
  echo \
    "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
    $(. /etc/os-release && echo "${VERSION_CODENAME}") stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker

echo "==> 4. Create non-root deploy user & directory layout"
if ! id -u deploy >/dev/null 2>&1; then
  useradd -m -s /bin/bash deploy
fi
usermod -aG docker deploy
mkdir -p /home/deploy/.ssh
chmod 0700 /home/deploy/.ssh

if [[ -n "${DEPLOY_SSH_PUBKEY:-}" ]]; then
  touch /home/deploy/.ssh/authorized_keys
  chmod 0600 /home/deploy/.ssh/authorized_keys
  if ! grep -qxF "${DEPLOY_SSH_PUBKEY}" /home/deploy/.ssh/authorized_keys; then
    echo "${DEPLOY_SSH_PUBKEY}" >> /home/deploy/.ssh/authorized_keys
  fi
fi
chown -R deploy:deploy /home/deploy/.ssh

mkdir -p /opt/snaptrip/production/{releases,shared,backups,incoming}
chown -R deploy:deploy /opt/snaptrip
chmod 0750 /opt/snaptrip/production /opt/snaptrip/production/shared /opt/snaptrip/production/backups /opt/snaptrip/production/incoming

echo "==> 5. Harden SSH (key-only, no root password login)"
cat > /etc/ssh/sshd_config.d/99-snaptrip-hardening.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
ChallengeResponseAuthentication no
PermitRootLogin prohibit-password
PubkeyAuthentication yes
X11Forwarding no
EOF
sshd -t
systemctl reload ssh || systemctl reload sshd

echo "==> 6. Configure UFW & fail2ban"
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

cat > /etc/fail2ban/jail.d/sshd.local <<'EOF'
[sshd]
enabled = true
port = ssh
maxretry = 5
bantime = 1h
findtime = 10m
EOF
systemctl enable --now fail2ban

echo "==> Bootstrap complete!"
docker --version
docker compose version
