---
title: Docker and Compose
description: Run Quizaroni with the official Docker image.
sidebar:
  order: 3
---

The image is `ghcr.io/yusufaf/quizaroni`, built for linux/amd64 and linux/arm64. It runs as a non-root user, keeps all data in `/data`, and listens on port 8080.

| Tag | Moves to |
| --- | --- |
| `latest` | The newest release |
| `X.Y`, such as `1.2` | The newest patch of that minor release |
| `X.Y.Z`, such as `1.2.3` | Never moves |

Pin an exact version on a server you rely on, and change it when you [upgrade](/self-host/backups-and-upgrades/).

:::caution[Use HTTPS for anything beyond localhost]
Sign-in cookies only work over HTTPS, or on `localhost`. If people will reach the server at `http://<server-ip>:8080`, sign-in will fail for them. Put the server behind [HTTPS](/self-host/https/), or, on a network you trust, set `QZ_INSECURE_COOKIES: 'true'`.
:::

## Docker Compose

1. Save this as `compose.yaml` in an empty folder. It's the repository's `docker-compose.yml`, shortened. Behind a domain or a reverse proxy, uncomment `environment:` and see [HTTPS with a reverse proxy](/self-host/https/).

   ```yaml
   name: quizaroni
   services:
       quizaroni:
           image: ghcr.io/yusufaf/quizaroni:latest
           restart: unless-stopped
           ports:
               - '8080:8080'
           volumes:
               - quizaroni-data:/data
           # environment:
           #     QZ_PUBLIC_URL: https://quiz.example.org
           #     QZ_TRUST_PROXY: 'true'
           healthcheck:
               test: ['CMD', '/usr/local/bin/quizaroni', 'healthcheck']
               interval: 15s
               timeout: 5s
               start_period: 30s
               retries: 3
   volumes:
       quizaroni-data:
   ```

2. Start it:

   ```sh
   docker compose up -d
   ```

3. Read the setup token from the log, then open `http://localhost:8080/setup`. See [First-run setup](/self-host/setup/).

   ```sh
   docker compose logs quizaroni
   ```

Add settings from the [configuration reference](/self-host/configuration/) under `environment:`. Quote values that YAML would read as something else, such as `'true'`.

## Plain Docker

```sh
docker run -d --name quizaroni --restart unless-stopped \
  -p 8080:8080 -v quizaroni-data:/data \
  ghcr.io/yusufaf/quizaroni:latest
docker logs quizaroni
```

## Podman

The image works with Podman as is. With `podman compose` or `podman-compose`, use the same `compose.yaml`.

## Running commands

The image's program is `quizaroni`, and it already knows the data directory. Run [admin commands](/self-host/admin/#command-line-tools) through Compose:

```sh
docker compose exec quizaroni quizaroni --help
```
