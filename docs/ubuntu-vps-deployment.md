# Deploy TJ on an Ubuntu VPS

This runbook uses a fresh Ubuntu Server 24.04 LTS VPS on amd64, a public DNS name, GitHub Actions, and GitHub Container Registry (GHCR). Run the workstation and VPS commands in the places indicated. The commands use Bash on the workstation and VPS.

Traffic goes through Caddy for HTTPS and WebSocket forwarding. Caddy serves the React build and load-balances requests across two Node API replicas. Both replicas use one private MongoDB and one private Redis instance. GitHub Actions builds and publishes the application images. Watchtower rolls those images on a schedule.

```mermaid
flowchart LR
    Browser -->|HTTPS and WSS| Caddy
    Caddy --> API1["api1:5000"]
    Caddy --> API2["api2:5000"]
    API1 --> MongoDB
    API2 --> MongoDB
    API1 --> Redis
    API2 --> Redis
    Actions["GitHub Actions"] --> GHCR
    GHCR --> Watchtower
    Watchtower --> API1
    Watchtower --> API2
    Watchtower --> Caddy
```

Both replicas share one VPS, so the host, Caddy, and MongoDB form one failure domain. The deployment keeps the repository's same-origin API, WebSocket, and PMTiles paths. The Compose template below adds registry images, database credentials, health checks, and private networks to the topology in the existing configuration. [Production Compose](../compose.production.yaml) [Caddy configuration](../deploy/Caddyfile) [Client API configuration](../client/.env.example)

## 1. Prepare the domain and server

Replace these examples throughout the guide.

| Example            | Use your value                                                 |
| ------------------ | -------------------------------------------------------------- |
| `203.0.113.10`     | Public IPv4 address of the VPS                                 |
| `198.51.100.27/32` | Trusted SSH source, such as your current workstation or VPN    |
| `tj.example.com`   | Public DNS name of the site                                    |
| `ops@example.com`  | Address for TLS and operating notices                          |
| `owner/tj`         | GitHub owner and repository in lower case for GHCR image paths |
| `ubuntu`           | Initial account provided by the VPS host                       |

1. Create the DNS `A` record for the site. Publish an `AAAA` record only when the VPS is reachable over that IPv6 address and the applicable firewall rules are in place. Use a direct DNS record for the initial ACME setup. [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https)
2. Confirm the provider's recovery console works and enable MFA for the provider account. Configure the provider firewall before starting containers.

| Inbound service            | Protocol and port | Source                                   |
| -------------------------- | ----------------- | ---------------------------------------- |
| SSH                        | TCP 22            | Trusted SSH source or VPN                |
| HTTP redirect and ACME     | TCP 80            | Public                                   |
| HTTPS and secure WebSocket | TCP 443           | Public                                   |
| HTTP/3                     | UDP 443           | Public when using the Compose port below |

Keep API port 5000, MongoDB 27017, Redis 6379, Docker's management socket, and monitoring private. Allow outbound DNS, time sync, and HTTPS for package updates, registries, and ACME. Check for existing services on 80 and 443 with `sudo ss -lntup`. The single-VPS Compose example assumes those public ports are available to Caddy.

## 2. Patch Ubuntu, set up SSH, and enable the firewall

On your workstation, use your existing admin key or create a separate key. Copy the public key using your provider-supplied initial SSH access. [Ubuntu OpenSSH documentation](https://documentation.ubuntu.com/server/how-to/security/openssh-server/)

```bash
ssh-keygen -t ed25519 -f "$HOME/.ssh/tj-vps" -C tj-vps-deploy
scp "$HOME/.ssh/tj-vps.pub" ubuntu@203.0.113.10:/tmp/tj-vps.pub
ssh ubuntu@203.0.113.10
```

On the VPS, install updates and create a dedicated sudo account. Give it a strong local password for sudo and install only your intended public key.

```bash
sudo apt update
sudo apt upgrade -y
sudo apt install -y ca-certificates curl dnsutils nano openssl rsync ufw unattended-upgrades

sudo adduser deploy
sudo usermod -aG sudo deploy
sudo install -d -m 0700 -o deploy -g deploy /home/deploy/.ssh
sudo install -m 0600 -o deploy -g deploy /tmp/tj-vps.pub /home/deploy/.ssh/authorized_keys
```

Open a second terminal and test `ssh -i "$HOME/.ssh/tj-vps" deploy@203.0.113.10` and `sudo -v` before changing SSH. Keep the original session open until you can reconnect after both the SSH and firewall changes.

```bash
sudo tee /etc/ssh/sshd_config.d/00-tj-hardening.conf >/dev/null <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
X11Forwarding no
AllowUsers deploy
EOF
sudo sshd -t
sudo sshd -T | grep -E 'permitrootlogin|passwordauthentication|kbdinteractiveauthentication|pubkeyauthentication|allowusers'
sudo systemctl reload ssh

ADMIN_CIDR=198.51.100.27/32
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow from "$ADMIN_CIDR" to any port 22 proto tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw enable
sudo ufw status verbose
```

Add the trusted IPv6 SSH source to UFW and the provider firewall if you administer the VPS over IPv6. Reconnect as `deploy` through the new rules. Keep the provider console available for recovery. Docker-published ports can bypass UFW filtering. The provider firewall and the Compose host-port bindings below are the controls for container traffic. [Ubuntu firewall](https://documentation.ubuntu.com/server/how-to/security/firewalls/) [Docker and UFW](https://docs.docker.com/engine/network/packet-filtering-firewalls/#docker-and-ufw)

```bash
sudo dpkg-reconfigure -plow unattended-upgrades
sudo unattended-upgrade --dry-run
systemctl list-timers 'apt-daily*'
timedatectl status
```

Enable unattended Ubuntu security updates. Schedule any required reboot so you can verify the application afterward. Plan separate maintenance for Docker packages and infrastructure images. [Ubuntu automatic updates](https://documentation.ubuntu.com/server/how-to/software/automatic-updates/)

## 3. Install Docker Engine and Compose

Run this on the VPS as `deploy`. On a host with an existing Docker installation, review the installed packages and workloads before switching repositories. Use sudo for Docker commands so access to the daemon stays limited to administrators. [Docker installation on Ubuntu](https://docs.docker.com/engine/install/ubuntu/) [Docker daemon access](https://docs.docker.com/engine/install/linux-postinstall/)

```bash
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSLo /etc/apt/keyrings/docker.asc https://download.docker.com/linux/ubuntu/gpg
sudo chmod a+r /etc/apt/keyrings/docker.asc

. /etc/os-release
sudo tee /etc/apt/sources.list.d/docker.sources >/dev/null <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: ${UBUNTU_CODENAME:-$VERSION_CODENAME}
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF

sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo docker version
sudo docker compose version
sudo docker run --rm hello-world
```

## 4. Build and publish tested application images

In the GitHub repository, add `.github/workflows/publish-production.yml`. The existing [API Dockerfile](../Dockerfile) and [web Dockerfile](../Dockerfile.web) build the app. The web build uses the default relative `/api` URL. The Compose template mounts the VPS Caddyfile so proxy settings can be managed separately from the frontend build.

```yaml
name: Publish TJ production images

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: tj-production-publish
  cancel-in-progress: false

jobs:
  test:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: '24'
          cache: npm
      - run: npm ci
      - run: npm test
  publish:
    if: github.ref == 'refs/heads/main'
    needs: test
    runs-on: ubuntu-24.04
    permissions:
      contents: read
      packages: write
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - name: Build and publish
        env:
          GHCR_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: |
          set -euo pipefail
          registry="ghcr.io/${GITHUB_REPOSITORY,,}"
          api="$registry-api"
          web="$registry-web"
          release="sha-$GITHUB_SHA"
          source="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY"
          printf '%s\n' "$GHCR_TOKEN" | docker login ghcr.io -u "$GITHUB_ACTOR" --password-stdin
          docker build --pull -f Dockerfile --label "org.opencontainers.image.source=$source" -t "$api:$release" .
          docker build --pull -f Dockerfile.web --label "org.opencontainers.image.source=$source" -t "$web:$release" .
          docker run --rm --entrypoint node "$api:$release" --input-type=module -e 'await import("sharp")'
          docker push "$api:$release"
          docker push "$web:$release"
          docker tag "$api:$release" "$api:production"
          docker tag "$web:$release" "$web:production"
          docker push "$api:production"
          docker push "$web:production"
          printf 'API: %s:%s\nWeb: %s:%s\n' "$api" "$release" "$web" "$release"
```

Commit the version you intend to release, including the workflow, to `main`. Wait for the first workflow run to publish both images. Review changes before merging to `main`, since a successful build advances the deployment tags. Keep the last working image digests or release tags from the workflow output. The two production tags are published individually, so use API changes that work with the previous web release during a rollout. Grant the workflow repository package access if a GHCR package already exists. [GHCR authentication and package access](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry) [Checkout release](https://github.com/actions/checkout/releases/tag/v7.0.1) [Setup Node release](https://github.com/actions/setup-node/releases/tag/v7.2.0)

## 5. Prepare the VPS directory and secrets

On the VPS, create the runtime directory. The VPS pulls built images, so it can operate with the deployment files and optional map files alone.

```bash
sudo install -d -m 0750 -o deploy -g deploy /opt/tj /opt/tj/deploy /opt/tj/deploy/caddy /opt/tj/maps /opt/tj/maps/data
sudo install -d -m 0700 /opt/tj/deploy/registry
cd /opt/tj
```

Create `/opt/tj/deploy/.env` once. Set the domain, matching HTTPS origin, and lower-case image names from the workflow. The generated hex credentials are safe to embed in the internal connection URIs shown below. Store a copy of the secret file in your approved secure backup location.

```bash
(
  set -euo pipefail
  set -o noclobber
  umask 077
  {
    cat <<'EOF'
SITE_ADDRESS=tj.example.com
CLIENT_ORIGIN=https://tj.example.com
ACME_EMAIL=ops@example.com
TJ_API_IMAGE=ghcr.io/owner/tj-api:production
TJ_WEB_IMAGE=ghcr.io/owner/tj-web:production
EOF
    printf 'JWT_SECRET=%s\n' "$(openssl rand -hex 48)"
    printf 'MONGO_ROOT_PASSWORD=%s\n' "$(openssl rand -hex 32)"
    printf 'MONGO_APP_PASSWORD=%s\n' "$(openssl rand -hex 32)"
    printf 'REDIS_PASSWORD=%s\n' "$(openssl rand -hex 32)"
  } > deploy/.env
)
chmod 0600 deploy/.env
nano deploy/.env
```

Reuse the same `JWT_SECRET` on both replicas and across releases. Changing it invalidates existing employee sessions and signed customer-review links. Access to Docker also permits reading container environment variables, so restrict Docker access and keep `deploy/.env` out of Git and logs. [JWT configuration](../server/src/config/env.js) [Customer-review signing](../server/src/services/customer-review.service.js#L18)

For private packages, use a GHCR personal access token **classic** with `read:packages` and an account that can read both images. Authorize organization SSO for that token if required. Enter it at the protected prompt. The VPS only needs pull access. [GHCR token scopes](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry#authenticating-to-the-container-registry)

```bash
sudo -v
read -r -p 'GitHub username: ' GHCR_USER
read -r -s -p 'GHCR read token: ' GHCR_TOKEN
printf '\n'
printf '%s\n' "$GHCR_TOKEN" | sudo docker --config /opt/tj/deploy/registry login ghcr.io --username "$GHCR_USER" --password-stdin
unset GHCR_TOKEN
sudo chmod 0600 /opt/tj/deploy/registry/config.json
```

For public packages, create the same configuration directory and use anonymous pulls.

### Optional tracking map assets

Generate the maps from this project on a workstation or build host with Node 24 and the resources in the map instructions. Copy the verified archive, sprites, glyphs, and readiness marker together. Both API containers mount that directory read-only. [Map build and verification](../maps/README.md)

```bash
npm ci
npm run maps:generate
npm run maps:verify
rsync -a -e 'ssh -i ~/.ssh/tj-vps' maps/data/ deploy@203.0.113.10:/opt/tj/maps/data/
```

## 6. Install the Compose and Caddy configuration

Put the following three files on the VPS. The Compose paths are relative to `/opt/tj/deploy/compose.vps.yaml`.

### `/opt/tj/deploy/compose.vps.yaml`

Use a fresh `tj_mongo_data` volume for this recipe. The Mongo image runs the initialization script on an empty data directory. For an existing installation, schedule a database backup and migration into the authenticated configuration with separate storage before cutover. [Mongo image initialization](https://hub.docker.com/_/mongo) [MongoDB built-in roles](https://www.mongodb.com/docs/manual/reference/built-in-roles/)

```yaml
name: tj

x-logs: &logs
  driver: local
  options:
    max-size: '10m'
    max-file: '5'

x-app-labels: &app-labels
  com.centurylinklabs.watchtower.enable: 'true'
  com.centurylinklabs.watchtower.scope: 'tj-production'

x-api: &api
  image: ${TJ_API_IMAGE:?Set TJ_API_IMAGE}
  restart: unless-stopped
  init: true
  security_opt:
    - no-new-privileges:true
  logging: *logs
  labels: *app-labels
  environment:
    NODE_ENV: production
    PORT: '5000'
    CLIENT_ORIGIN: ${CLIENT_ORIGIN:?Set CLIENT_ORIGIN}
    JWT_SECRET: ${JWT_SECRET:?Set JWT_SECRET}
    COOKIE_SECURE: 'true'
    COOKIE_SAME_SITE: lax
    MONGODB_URI: 'mongodb://tj_app:${MONGO_APP_PASSWORD:?Set MONGO_APP_PASSWORD}@mongodb:27017/tj?authSource=tj'
    REDIS_URL: 'redis://:${REDIS_PASSWORD:?Set REDIS_PASSWORD}@redis:6379'
    MAPS_DIRECTORY: /app/maps/data
  networks: [edge, data]
  volumes:
    - ../maps/data:/app/maps/data:ro
  depends_on:
    mongodb:
      condition: service_healthy
    redis:
      condition: service_healthy
  healthcheck:
    test:
      - CMD
      - node
      - -e
      - >-
        fetch('http://127.0.0.1:5000/api/health', {signal: AbortSignal.timeout(4000)})
          .then(async r => process.exit(r.ok && (await r.json()).database === 'connected' ? 0 : 1))
          .catch(() => process.exit(1))
    interval: 10s
    timeout: 5s
    retries: 3
    start_period: 20s

services:
  mongodb:
    image: mongo:8
    restart: unless-stopped
    logging: *logs
    networks: [data]
    environment:
      MONGO_INITDB_ROOT_USERNAME: tj_root
      MONGO_INITDB_ROOT_PASSWORD: ${MONGO_ROOT_PASSWORD:?Set MONGO_ROOT_PASSWORD}
      MONGO_INITDB_DATABASE: tj
      MONGO_APP_PASSWORD: ${MONGO_APP_PASSWORD:?Set MONGO_APP_PASSWORD}
    volumes:
      - mongo_data:/data/db
      - ./mongo-init.js:/docker-entrypoint-initdb.d/10-tj.js:ro
    healthcheck:
      test:
        - CMD-SHELL
        - >-
          mongosh --quiet "mongodb://tj_app:$$MONGO_APP_PASSWORD@mongodb:27017/tj?authSource=tj"
          --eval 'quit(db.runCommand({ ping: 1 }).ok ? 0 : 1)'
      interval: 10s
      timeout: 5s
      retries: 10
      start_period: 30s

  redis:
    image: redis:7-alpine
    restart: unless-stopped
    logging: *logs
    networks: [data]
    command:
      [
        'redis-server',
        '--save',
        '',
        '--appendonly',
        'no',
        '--requirepass',
        '${REDIS_PASSWORD:?Set REDIS_PASSWORD}',
      ]
    environment:
      REDISCLI_AUTH: ${REDIS_PASSWORD:?Set REDIS_PASSWORD}
    healthcheck:
      test: ['CMD-SHELL', 'redis-cli ping | grep -qx PONG']
      interval: 10s
      timeout: 3s
      retries: 5

  api1: *api
  api2: *api

  web:
    image: ${TJ_WEB_IMAGE:?Set TJ_WEB_IMAGE}
    restart: unless-stopped
    logging: *logs
    labels: *app-labels
    networks: [edge]
    environment:
      SITE_ADDRESS: ${SITE_ADDRESS:?Set SITE_ADDRESS}
      ACME_EMAIL: ${ACME_EMAIL:?Set ACME_EMAIL}
    ports:
      - '80:80/tcp'
      - '443:443/tcp'
      - '443:443/udp'
    volumes:
      - ./caddy:/etc/caddy:ro
      - caddy_data:/data
      - caddy_config:/config
    healthcheck:
      test:
        [
          'CMD',
          'wget',
          '-q',
          '-O',
          '/dev/null',
          'http://127.0.0.1:8081/healthz',
        ]
      interval: 10s
      timeout: 5s
      retries: 3
      start_period: 10s

  watchtower:
    image: docker.io/nickfedor/watchtower:1.25.0@sha256:319ead263bd498962c50c15fa7ba829cbbda002ca59a059847e72b3668c7f907
    profiles: [updates]
    restart: unless-stopped
    logging: *logs
    networks: [updates]
    labels:
      com.centurylinklabs.watchtower.enable: 'false'
      com.centurylinklabs.watchtower.scope: 'tj-production'
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - ./registry:/registry:ro
    environment:
      DOCKER_CONFIG: /registry
      TZ: Africa/Cairo
      WATCHTOWER_LABEL_ENABLE: 'true'
      WATCHTOWER_SCOPE: tj-production
      WATCHTOWER_SCHEDULE: '0 17 3 * * *'
      WATCHTOWER_ROLLING_RESTART: 'true'
      WATCHTOWER_CLEANUP: 'false'

  kuma:
    image: louislam/uptime-kuma:2
    profiles: [monitoring]
    restart: unless-stopped
    logging: *logs
    networks: [edge]
    ports:
      - '127.0.0.1:3001:3001'
    volumes:
      - kuma_data:/app/data

networks:
  edge: {}
  updates: {}
  data:
    internal: true

volumes:
  mongo_data:
  caddy_data:
  caddy_config:
  kuma_data:
```

MongoDB and Redis have internal connectivity and separate credentials. Two API containers share those services and the JWT secret. Caddy uses runtime upstream health rather than a Compose dependency between monitored containers, since such a dependency blocks Watchtower rolling mode. The Compose logging driver bounds disk use per container. [Redis security](https://redis.io/docs/latest/operate/oss_and_stack/management/security/) [Watchtower dependency rules](https://gowatchtower.org/latest/advanced-features/linked-containers/#docker-compose-dependencies) [Docker log rotation](https://docs.docker.com/engine/logging/drivers/local/)

### `/opt/tj/deploy/mongo-init.js`

```javascript
db.getSiblingDB('tj').createUser({
  user: 'tj_app',
  pwd: process.env.MONGO_APP_PASSWORD,
  roles: [{ role: 'readWrite', db: 'tj' }],
})
```

### `/opt/tj/deploy/caddy/Caddyfile`

```caddyfile
{
	email {$ACME_EMAIL}
}

{$SITE_ADDRESS} {
	@backend path /api/* /socket.io/*
	handle @backend {
		reverse_proxy api1:5000 api2:5000 {
			lb_policy round_robin
			lb_try_duration 3s
			lb_retry_match {
				method GET HEAD
			}
			health_uri /api/health
			health_interval 5s
			health_timeout 3s
			health_status 200
			health_body "\"database\":\"connected\""
			fail_duration 15s
			max_fails 1
			stream_close_delay 30s
		}
	}

	handle {
		root * /srv
		encode zstd gzip
		try_files {path} /index.html
		file_server
	}
}

http://127.0.0.1:8081 {
	bind 127.0.0.1
	respond /healthz "ok" 200
}
```

Caddy provisions and renews the public certificate and redirects HTTP to HTTPS. Keep `caddy_data` persistent and the domain and ACME ports reachable. Caddy checks for the `connected` database state because TJ's health endpoint can return HTTP 200 while MongoDB is disconnected. It proxies both WebSocket upgrades and map ranges. Compression in this example applies to the static SPA handler. The port 8081 check runs inside the web container. [Caddy HTTPS and storage](https://caddyserver.com/docs/automatic-https) [Caddy reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) [TJ health controller](../server/src/controllers/health.controller.js)

## 7. Start the stack and verify HTTPS and failover

Define `dc` in your VPS shell. Re-run this function definition in a new session. `config --quiet` checks the Compose model while keeping expanded credentials out of terminal output.

```bash
dc() {
  sudo docker --config /opt/tj/deploy/registry compose \
    --env-file /opt/tj/deploy/.env \
    -f /opt/tj/deploy/compose.vps.yaml "$@"
}

dc config --quiet
dc pull mongodb redis api1 api2 web
dc up -d --wait --wait-timeout 180 mongodb redis
dc up -d --wait --wait-timeout 120 api1 api2
dc run --rm --no-deps web caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
dc up -d --wait --wait-timeout 120 web
dc ps
dc logs --tail=80 web
```

From outside the VPS, confirm the DNS, redirect, and certificate. Allow time for first issuance, then retry HTTPS after Caddy's logs show a certificate was obtained. Use the expected domain in all three checks. [Caddy HTTPS quick start](https://caddyserver.com/docs/quick-starts/https)

```bash
DOMAIN=tj.example.com
dig +short A "$DOMAIN"
dig +short AAAA "$DOMAIN"
curl -sS -I "http://$DOMAIN/"
curl -fsS "https://$DOMAIN/api/health"
openssl s_client -connect "$DOMAIN:443" -servername "$DOMAIN" </dev/null 2>/dev/null \
  | openssl x509 -noout -issuer -subject -dates
```

Expect a redirect to HTTPS, a trusted certificate for the domain, and health JSON with `"database":"connected"`. Watch renewal through Caddy logs and a certificate-expiry alert. Keep the same named data volume when replacing the web image. For issuance failures, check the public DNS records, provider firewall, UFW, existing listeners, server clock, and any DNS CAA policy.

### Create the first Director

Run this once on a new database from the VPS. It passes credentials through the process input and keeps the password out of command history. Sign in at the public HTTPS site after `Director created.` appears. [Director bootstrap script](../server/src/scripts/create-admin.js)

```bash
sudo -v
read -r -p 'Director public name: ' TJ_DIRECTOR_NAME
read -r -p 'Director username: ' TJ_DIRECTOR_USER
read -r -s -p 'Director password: ' TJ_DIRECTOR_PASSWORD
printf '\n'
printf '%s\n' "$TJ_DIRECTOR_NAME" "$TJ_DIRECTOR_USER" "$TJ_DIRECTOR_PASSWORD" |
  dc exec -T api1 sh -c '
    set -eu
    IFS= read -r ADMIN_PUBLIC_NAME
    IFS= read -r ADMIN_USERNAME
    IFS= read -r ADMIN_PASSWORD
    export ADMIN_PUBLIC_NAME ADMIN_USERNAME ADMIN_PASSWORD
    exec npm run create:admin --workspace server
  '
unset TJ_DIRECTOR_PASSWORD
```

### Confirm replica failover

In a test or maintenance window, stop one API replica while leaving the other and Caddy running. Check the public health endpoint and an authenticated page, then restore the replica. Repeat once in the reverse direction if needed. Caddy can take one health interval to register a readiness change. A WebSocket on the stopped replica will reconnect through Caddy. Redis distributes tracking notifications to dashboards attached to either replica. [Caddy active health checks](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#active-health-checks) [TJ Socket.IO setup](../server/src/services/tracking-socket.service.js)

```bash
dc stop api1
curl -fsS https://tj.example.com/api/health
dc up -d --no-deps --wait --wait-timeout 90 api1
dc ps
```

Check the tracking page in a browser. Its Socket.IO connection should upgrade to WebSocket over HTTPS. With the map artifacts installed, check that a PMTiles request returns `206 Partial Content` for a byte range in the browser's Network panel.

## 8. Enable scheduled releases with Watchtower

The template pins a published image of the Nicholas Fedor Watchtower fork. The original Containrrr repository was archived. The deploy configuration targets only the two API replicas and the web container by label and scope. Plan separate maintenance for database, Redis, monitoring, and Watchtower image changes. Treat Docker socket access as administrative host access and use trusted release images and registry credentials. [Containrrr archive](https://github.com/containrrr/watchtower/discussions/2135) [Watchtower release](https://github.com/nicholas-fedor/watchtower/releases/tag/v1.25.0) [Watchtower image tag](https://hub.docker.com/r/nickfedor/watchtower/tags?name=1.25.0) [Container selection](https://watchtower.nickfedor.com/v1.25.0/configuration/container-selection/)

After the first successful deployment and smoke checks, start the updater.

```bash
dc --profile updates pull watchtower
dc --profile updates up -d watchtower
dc --profile updates logs --tail=80 watchtower
```

The schedule is daily at **03:17 Cairo time**. CI advances `:production` after tests and builds succeed. Watchtower detects the changed image digest and recreates the enabled containers one at a time. It waits for a replacement health check, with a timeout after which it can continue with later containers. The single Caddy container can cause a brief interruption when the web image changes. Check the logs and public monitors after each rollout. Keep versioned images for rollback. [Watchtower scheduling](https://watchtower.nickfedor.com/v1.25.0/configuration/scheduling/) [Rolling update behavior](https://gowatchtower.org/latest/configuration/update-behavior/#rolling-restart)

Rotate private registry credentials by repeating the VPS `docker login` into `deploy/registry`. Watchtower reads `config.json` through the mounted directory. Make environment, Compose, and proxy changes through the deployment files and apply them with Compose or a Caddy reload as appropriate. Watchtower uses the running containers' configuration when replacing their images. [Watchtower registry authentication](https://gowatchtower.org/latest/configuration/registry-and-authentication/#docker_config) [Watchtower private registries](https://gowatchtower.org/latest/advanced-features/private-registries/)

## 9. Set up monitoring and alerts

### Application uptime and TLS

Start Uptime Kuma from the monitoring profile. The dashboard binds to the VPS loopback address. Open it through an SSH tunnel from your workstation and create the monitoring admin account there. [Uptime Kuma installation](https://github.com/louislam/uptime-kuma#-how-to-install)

```bash
# On the VPS
dc --profile monitoring up -d kuma

# On your workstation. Keep this terminal open.
ssh -i "$HOME/.ssh/tj-vps" -N -L 3001:127.0.0.1:3001 deploy@203.0.113.10
```

Open `http://127.0.0.1:3001` in your browser and configure an email or another supported notification channel. Test delivery and attach the channel to these monitors.

| Monitor     | Type and target                                      | What to check                                      |
| ----------- | ---------------------------------------------------- | -------------------------------------------------- |
| Public site | HTTP(s), `https://tj.example.com/`                   | HTTP 200, valid TLS, and certificate-expiry alerts |
| Public API  | HTTP(s) Keyword, `https://tj.example.com/api/health` | `"database":"connected"` and a 200 response        |
| Replica 1   | HTTP(s) Keyword, `http://api1:5000/api/health`       | `"database":"connected"`                           |
| Replica 2   | HTTP(s) Keyword, `http://api2:5000/api/health`       | `"database":"connected"`                           |

Use a 60-second interval with two or three retries as a starting point. Set a TLS expiry notice at least 14 days ahead and test the notification channel. Add an HTTPS uptime and TLS check from a provider or machine **outside the VPS** so the notification path still works during a host outage. Test sign-in and Socket.IO separately after app releases.

### Host and container alerts

For a lightweight host check, add a **Push** monitor with a 90-second interval and two retries. Save the generated token URL without its query string in `/etc/tj-monitor.env`. The file should be root-owned and mode `0600`.

```bash
sudo touch /etc/tj-monitor.env
sudo chmod 0600 /etc/tj-monitor.env
sudoedit /etc/tj-monitor.env
```

```dotenv
KUMA_PUSH_URL=http://127.0.0.1:3001/api/push/REPLACE_WITH_YOUR_PUSH_TOKEN
```

Save this script as `/usr/local/sbin/tj-host-push`. The starting thresholds are 80% filesystem usage and 90% memory usage. The script also checks that the API replicas, proxy, datastores, and updater are running and reports any failing Docker health check.

```bash
#!/usr/bin/env bash
set -euo pipefail

docker_cmd=(/usr/bin/docker --config /opt/tj/deploy/registry)
compose=("${docker_cmd[@]}" compose --env-file /opt/tj/deploy/.env \
  -f /opt/tj/deploy/compose.vps.yaml --profile updates)

disk_percent() {
  df -P "$1" | awk 'NR == 2 { gsub(/%/, "", $5); print $5 }'
}

docker_root=$("${docker_cmd[@]}" info --format '{{.DockerRootDir}}')
root_pct=$(disk_percent /)
docker_pct=$(disk_percent "$docker_root")
memory_pct=$(awk '
  /^MemTotal:/ { total = $2 }
  /^MemAvailable:/ { avail = $2 }
  END { printf "%d", (total - avail) * 100 / total }
' /proc/meminfo)

issues=()
if (( root_pct >= 80 )); then issues+=("root disk ${root_pct}%"); fi
if (( docker_pct >= 80 )); then issues+=("Docker disk ${docker_pct}%"); fi
if (( memory_pct >= 90 )); then issues+=("memory ${memory_pct}%"); fi

for service in api1 api2 web mongodb redis watchtower; do
  container=$("${compose[@]}" ps -q "$service")
  if [[ -z "$container" ]]; then
    issues+=("$service down")
    continue
  fi
  state=$("${docker_cmd[@]}" inspect --format \
    '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' \
    "$container")
  case "$state" in
    "running healthy"|"running none") ;;
    *) issues+=("$service $state") ;;
  esac
done

status=up
message="root ${root_pct}%, Docker ${docker_pct}%, memory ${memory_pct}%"
if (( ${#issues[@]} )); then
  status=down
  message="${issues[*]}"
fi

curl --config - --fail --silent --show-error --max-time 10 --get \
  --data-urlencode "status=$status" --data-urlencode "msg=$message" >/dev/null <<EOF
url = "$KUMA_PUSH_URL"
EOF
```

Use the following systemd files. `curl` reads the private URL from standard input so the token stays out of the command arguments. A Push monitor also alerts when its heartbeat stops. [Uptime Kuma Push endpoint](https://github.com/louislam/uptime-kuma/wiki/Internal-API)

`/etc/systemd/system/tj-host-push.service`

```ini
[Unit]
Description=Send TJ host health to Uptime Kuma
After=docker.service

[Service]
Type=oneshot
EnvironmentFile=/etc/tj-monitor.env
ExecStart=/usr/local/sbin/tj-host-push
TimeoutStartSec=45
```

`/etc/systemd/system/tj-host-push.timer`

```ini
[Unit]
Description=Check TJ host health each minute

[Timer]
OnBootSec=2min
OnUnitActiveSec=60s
AccuracySec=5s

[Install]
WantedBy=timers.target
```

```bash
sudo chown root:root /usr/local/sbin/tj-host-push
sudo chmod 0755 /usr/local/sbin/tj-host-push
sudo systemctl daemon-reload
sudo systemctl enable --now tj-host-push.timer
sudo systemctl start tj-host-push.service
sudo journalctl -u tj-host-push.service -n 20 --no-pager
```

Check that the Push monitor receives the first heartbeat. Use `sudo docker stats --no-stream`, `sudo docker system df`, `dc ps`, and `dc logs --since 30m web api1 api2 watchtower` during operating checks. The off-host HTTPS monitor provides the alert path for a full VPS outage.

## 10. Back up MongoDB and rehearse recovery

Take a backup before schema changes and regularly for production data. The MongoDB volume contains users, jobs, reports, and tracking records. Keep encrypted copies off the VPS and retain the secret configuration separately with restricted access. The example uses the application account to dump the `tj` database.

```bash
cd /opt/tj
install -d -m 0700 backups
(
  set -euo pipefail
  umask 077
  archive="backups/tj-$(date -u +%Y%m%dT%H%M%SZ).archive.gz"
  dc exec -T mongodb sh -c '
    exec mongodump --quiet \
      --uri "mongodb://tj_app:${MONGO_APP_PASSWORD}@127.0.0.1:27017/tj?authSource=tj" \
      --archive --gzip
  ' > "$archive.partial"
  test -s "$archive.partial"
  mv "$archive.partial" "$archive"
  sha256sum "$archive"
)
```

For a consistent standalone dump across collections, pause application writes during the backup window. Test `mongorestore --archive --gzip` against a separate MongoDB instance and validate login, jobs, photos, and a tracking session from the restored data. Keep the MongoDB account bootstrap, Caddy data volume, and Uptime Kuma volume in your recovery plan. [MongoDB dump and consistency options](https://www.mongodb.com/docs/database-tools/mongodump/) [MongoDB restore](https://www.mongodb.com/docs/database-tools/mongorestore/)

## 11. Roll back a release and troubleshoot

1. Pause the scheduled updater with `dc --profile updates stop watchtower`.
2. In `deploy/.env`, set `TJ_API_IMAGE` and `TJ_WEB_IMAGE` to the last verified GHCR release tags or digests. Keep the rest of the configuration and volumes in place.
3. Pull and apply the previous images one service at a time. Verify the first API before replacing the second.

   ```bash
   dc pull api1 api2 web
   dc up -d --no-deps --wait --wait-timeout 90 api1
   dc up -d --no-deps --wait --wait-timeout 90 api2
   dc up -d --no-deps --wait --wait-timeout 90 web
   curl -fsS https://tj.example.com/api/health
   ```

4. Validate login, calendar, and tracking. Re-promote the verified images through CI before switching back to the `:production` tags and starting Watchtower. An image rollback keeps the current database data. Handle incompatible data changes with a tested migration or recovery plan.

| Symptom                                    | Checks                                                                                                                                                                                                      |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Certificate pending or browser trust error | Check the public `A` and `AAAA` answers, ports 80 and 443, ACME messages in `dc logs web`, and the public certificate dates. Use the production CA and retain `caddy_data`.                                 |
| Public API returns 502 or 503              | Check `dc ps` and `dc logs api1 api2 mongodb redis web`. Verify each API is healthy, the Mongo volume was initialized with the matching credentials, and Redis answers on the data network.                 |
| Cookie or origin errors                    | Use the exact HTTPS origin in `CLIENT_ORIGIN` with the same host as `SITE_ADDRESS`. Recreate API containers after environment changes. Both replicas need the same JWT secret.                              |
| Live tracking works intermittently         | Check `/socket.io/*` for an HTTPS WebSocket upgrade, the shared Redis connection in both replicas, and the browser's location permission.                                                                   |
| Map unavailable or tiles fail              | Confirm `maps/data/assets.ready`, `cairo.pmtiles`, glyphs, and sprites are readable by both APIs. Confirm the archive is served in ranges and the proxy leaves map range responses intact.                  |
| Watchtower cannot pull or update           | Review its log for the expected scope, registry auth, production tag, and rolling health timeout. Renew the read token in the mounted registry directory and check that GitHub Actions published both tags. |
| Disk usage rises                           | Check `df -h`, `sudo docker system df`, backup retention, and MongoDB growth. Keep the last verified images and the persistent volumes while removing only superseded artifacts under the maintenance plan. |
