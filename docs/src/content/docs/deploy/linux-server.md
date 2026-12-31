---
title: Deploy on a Linux server
description: Put Quizaroni on a small Ubuntu server from AWS Lightsail, DigitalOcean or Hetzner, with Docker, HTTPS and your own domain.
sidebar:
  label: Linux server
  order: 2
---

This guide sets up a small Ubuntu server with Docker. Only creating the server and backing it up differ between providers. The public instance at quizaroni.com runs this way, on AWS Lightsail.

## What you need

- An account with a hosting provider. This guide covers AWS Lightsail, DigitalOcean and Hetzner, and any provider with Ubuntu 24.04 servers should work.
- A domain name, such as `quiz.example.org`.

Pick a server with at least 1 GB of memory. That costs from about [$6 a month at DigitalOcean](https://www.digitalocean.com/pricing/droplets) or [$7 at Lightsail](https://aws.amazon.com/lightsail/pricing/) and [Hetzner](https://www.hetzner.com/cloud) (before VAT).

## Create the server

Follow the section for your provider. You need the server's IPv4 address at the end.

### AWS Lightsail

1. In the [Lightsail console](https://lightsail.aws.amazon.com/), create an instance: **Linux/Unix**, then **OS Only**, then **Ubuntu 24.04 LTS**. Choose a plan with 1 GB of memory and a public IPv4 address.
2. Under **Networking**, create a static IP and attach it to the instance. Without one, the address changes when you stop and start the server.
3. On the instance's **Networking** tab, add a rule for **HTTPS** under **IPv4 Firewall**. Only ports 22 and 80 are open to begin with.
4. Connect with the browser terminal on the instance's page.

### DigitalOcean

1. [Create a Droplet](https://cloud.digitalocean.com/droplets/new) with these choices:
   - Under **Choose an image**, **Ubuntu**, version **24.04 (LTS) x64**.
   - Under **Choose configuration type**, **Bundled**. The other type, **v5**, starts with a much bigger server selected, at about $38 a month.
   - The **Basic** plan with a **Regular** CPU and 1 GB of memory.
   - Under **Add an SSH Key for authentication**, your public key.
   - Under **Networking**, only **IPv4 Public Address**.
2. Check that **Summary** shows about $6 a month, then select **Create Droplet**.
3. When it's ready, copy its IPv4 address and connect as `root`: `ssh root@<server address>`.

All ports are open to begin with. If you add a Cloud Firewall, allow ports 22, 80 and 443.

### Hetzner

1. In the [Hetzner Console](https://console.hetzner.com/), open a project, go to **Servers** and select **Create Server**. Make these choices:
   - Under **Type**, **Regular Performance**, then the smallest server with 1 GB of memory, such as **CPX02**. A bigger one, at about $20 a month, is selected to begin with.
   - Under **Location**, one near you. Some cost more.
   - Under **Image**, **Ubuntu**, with the version changed to **24.04**.
   - Under **Networking**, keep **Public IPv4** selected.
   - Under **SSH keys**, your public key.
2. Check that **Total** shows about $7 a month, then select **Create & Buy now**.
3. When it's ready, copy its IPv4 address and connect as `root`: `ssh root@<server address>`.

All ports are open to begin with. If you add a firewall, allow ports 22, 80 and 443.

## Point your domain at the server

Where you manage your domain's DNS, add an `A` record for `quiz.example.org` with the server's IPv4 address.

Don't add an `AAAA` record. With Docker's default network, everyone on IPv6 would [share one sign-in limit](/self-host/https/#ipv6).

## Install Docker

On the server, run:

```sh
sudo apt update
sudo apt install -y docker.io docker-compose-v2
sudo usermod -aG docker $USER
```

The last line lets you use Docker without `sudo`. Disconnect and connect again for it to take effect.

## Start Quizaroni

1. Make a folder for it:

   ```sh
   mkdir ~/quizaroni && cd ~/quizaroni
   ```

2. In that folder, create `compose.yaml` and `Caddyfile` from [Docker Compose with Caddy](/self-host/https/#docker-compose-with-caddy). `nano compose.yaml` opens an editor: paste the text, then press Ctrl+O, Enter and Ctrl+X.
3. In both files, replace `quiz.example.org` with your domain.
4. Follow the steps below those files to start it and open the setup page.

Anyone with an account can store 1000 MB of images and audio. If many people will use a small disk, lower [`QZ_STORAGE_QUOTA_MB`](/self-host/configuration/#qz_storage_quota_mb).

## Back up, restore and upgrade

- [Back up](/self-host/backups-and-upgrades/#what-to-back-up) and [restore](/self-host/backups-and-upgrades/#restoring-a-backup) with the Docker Compose steps. Then copy the backup off the server by running `scp` on your own computer. On DigitalOcean and Hetzner:

  ```sh
  scp root@<server address>:quizaroni/quizaroni-backup.tar.gz .
  ```

  On Lightsail, first [download the server's private key](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-ssh-using-terminal.html), then:

  ```sh
  scp -i <private key file> ubuntu@<server address>:quizaroni/quizaroni-backup.tar.gz .
  ```

- [Upgrade](/self-host/backups-and-upgrades/#upgrading) by changing the version in `compose.yaml`.

Your provider can also copy the whole server every day: [automatic snapshots](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-configuring-automatic-snapshots.html) on Lightsail, [backups](https://docs.digitalocean.com/products/backups/) on DigitalOcean, [backups](https://docs.hetzner.com/cloud/servers/backups-snapshots/overview/) on Hetzner. They all cost extra.

## Keep the server updated

Every month or so, install Ubuntu's updates and restart. Quizaroni starts again by itself.

```sh
sudo apt update && sudo apt upgrade -y
sudo reboot
```

## Admin commands

From `~/quizaroni`, run the [command-line tools](/self-host/admin/#command-line-tools) like this:

```sh
docker compose exec quizaroni quizaroni hide <set>
```

## Change the address later

1. Add an `A` record for the new domain.
2. Change the domain in `compose.yaml` and `Caddyfile`.
3. Run `docker compose up -d`, then `docker compose restart caddy`.
4. If you use [sign-in providers](/self-host/sign-in-providers/), update the redirect address there too.

Everyone has to sign in again at the new address.

## Remove it all

Turning a server off doesn't stop the charges. Download a backup first if you want to keep anything, then:

- **Lightsail:** delete the instance, its static IP and any snapshots. A static IP costs money when it isn't attached to a server.
- **DigitalOcean:** [destroy the Droplet](https://docs.digitalocean.com/products/droplets/how-to/destroy/), and any backups and snapshots, which are kept otherwise.
- **Hetzner:** delete the server, and leave **Delete** selected for its IP addresses. An IPv4 address you keep still costs money. Then delete any snapshots.

Then delete the DNS record.

## Sources

Checked on December 31, 2026. Lightsail: [plans](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-bundles.html), [firewall](https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-firewall-and-port-mappings-in-amazon-lightsail.html). DigitalOcean: [Droplet pricing](https://www.digitalocean.com/pricing/droplets), [billing](https://docs.digitalocean.com/products/droplets/details/pricing/). Hetzner: [prices](https://www.hetzner.com/cloud), [billing](https://docs.hetzner.com/cloud/billing/faq/).
