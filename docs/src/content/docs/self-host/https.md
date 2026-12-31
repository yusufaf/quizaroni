---
title: HTTPS with a reverse proxy
description: Serve Quizaroni at your own domain over HTTPS with Caddy.
sidebar:
  label: HTTPS
  order: 4
---

Quizaroni doesn't serve HTTPS itself. Put a reverse proxy in front of it that does. Caddy is the shortest route: it gets and renews a Let's Encrypt certificate on its own. This is how the public instance at quizaroni.com runs.

You need:

- a domain name, such as `quiz.example.org`, with a DNS record pointing at your server;
- ports 80 and 443 open to the internet, so Caddy can get its certificate.

## Tell Quizaroni about the proxy

Set both of these on the Quizaroni server:

- **`QZ_PUBLIC_URL`**: the address people open, such as `https://quiz.example.org`. Quizaroni uses it for links in emails and to bring people back from a [sign-in provider](/self-host/sign-in-providers/).
- **`QZ_TRUST_PROXY=true`**: Quizaroni then reads each visitor's address from the proxy's `X-Forwarded-For` header. Sign-in and class-join rate limits are per address, so without it everyone behind the proxy shares one limit. Turn it on only when a proxy sits in front, or visitors could fake their address.

## Docker Compose with Caddy

`compose.yaml`:

<!-- x-release-please-start-version -->

```yaml
name: quizaroni
services:
    quizaroni:
        image: ghcr.io/yusufaf/quizaroni:0.12.0
        restart: unless-stopped
        environment:
            QZ_PUBLIC_URL: https://quiz.example.org
            QZ_TRUST_PROXY: 'true'
        volumes:
            - quizaroni-data:/data
        healthcheck:
            test: ['CMD', '/usr/local/bin/quizaroni', 'healthcheck']
            interval: 15s
            timeout: 5s
            start_period: 30s
            retries: 3
    caddy:
        image: caddy:2
        restart: unless-stopped
        depends_on:
            quizaroni:
                condition: service_healthy
        ports:
            - '80:80'
            - '443:443'
            - '443:443/udp'
        volumes:
            - ./Caddyfile:/etc/caddy/Caddyfile:ro
            - caddy-data:/data
            - caddy-config:/config
volumes:
    quizaroni-data:
    caddy-data:
    caddy-config:
```

<!-- x-release-please-end -->

`Caddyfile`, next to it:

```text
quiz.example.org {
	encode zstd gzip
	reverse_proxy quizaroni:8080
}
```

Quizaroni has no `ports:` here, so only Caddy can reach it.

1. Check that your domain's DNS record points at the server and that ports 80 and 443 are open. Caddy asks for the certificate as soon as it starts.
2. Start both:

   ```sh
   docker compose up -d
   ```

3. Read the setup token from Quizaroni's log:

   ```sh
   docker compose logs quizaroni
   ```

4. Open `https://quiz.example.org/setup` at your own domain, enter the token and finish [setup](/self-host/setup/).

If the page doesn't open, `docker compose logs caddy` shows whether Caddy got its certificate.

### IPv6

These files are for a domain with only an `A` record. If you add an `AAAA` record too, Docker hides the address of everyone on IPv6, so they all share one sign-in limit. To fix that, add this at the end of `compose.yaml`, then run `docker compose down` and `docker compose up -d`. It needs Docker 27 or later.

```yaml
networks:
    default:
        enable_ipv6: true
```

## Caddy in front of the binary

With the binary running on the same machine (for example [as a service](/self-host/binary/#run-it-as-a-service-on-linux)), install Caddy from your distribution and use this `Caddyfile`:

```text
quiz.example.org {
	encode zstd gzip
	reverse_proxy 127.0.0.1:8080
}
```

## Other proxies

Any reverse proxy works if it:

- adds `X-Forwarded-For`;
- doesn't buffer responses, so live updates in the class stream arrive at once (in nginx, `proxy_buffering off;`);
- accepts request bodies of at least 10 MB, the size of one upload part (in nginx, `client_max_body_size 10m;`).
