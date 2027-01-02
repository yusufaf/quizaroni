---
title: Deploy on Fly.io
description: Run your own Quizaroni server on Fly.io with a persistent disk, HTTPS and your own domain.
sidebar:
  label: Fly.io
  order: 3
---

Fly.io runs the Quizaroni Docker image for you and handles HTTPS. You set it up from a terminal, and there's no server to keep updated.

It suits you, your family or a small group. For a class or a school, read about the [shared sign-in limit](#the-shared-sign-in-limit) first.

## What you need

- A [Fly.io account](https://fly.io/app/sign-up) with a payment card.
- Fly's command-line tool, [flyctl](https://fly.io/docs/flyctl/install/). Sign in with `fly auth login`.
- Optionally, your own domain. Without one, you get an address like `https://my-quizaroni.fly.dev`.

It costs from about $4 a month for the machine and disk below, plus any extra traffic. See [Fly.io's pricing](https://fly.io/docs/about/pricing/).

## Choose your address first

Sign-in only works at the address in `QZ_PUBLIC_URL`, so decide on it before you start: your own domain, or the free `fly.dev` one. You can [change it later](#change-the-address-later).

## Create the server

1. Pick an app name. It has to be unique across Fly.io, and it becomes part of the `fly.dev` address. The steps below use `my-quizaroni`.

   ```sh
   fly apps create my-quizaroni
   ```

2. Save this as `fly.toml` in an empty folder:

   <!-- x-release-please-start-version -->

   ```toml
   app = 'my-quizaroni'
   primary_region = 'sjc'
   kill_timeout = '10s'

   [build]
     image = 'ghcr.io/yusufaf/quizaroni:0.14.0'

   [env]
     QZ_PUBLIC_URL = 'https://my-quizaroni.fly.dev'
     QZ_TRUST_PROXY = 'true'
     QZ_STORAGE_QUOTA_MB = '300'

   [[mounts]]
     source = 'data'
     destination = '/data'
     initial_size = '1gb'
     snapshot_retention = 14

   [http_service]
     internal_port = 8080
     force_https = true
     auto_stop_machines = 'off'
     auto_start_machines = true
     min_machines_running = 1

     [[http_service.checks]]
       interval = '30s'
       timeout = '5s'
       grace_period = '15s'
       method = 'GET'
       path = '/api/health'

   [[vm]]
     cpu_kind = 'shared'
     cpus = 1
     memory_mb = 512
   ```

   <!-- x-release-please-end -->

3. Change these lines:
   - `app`: your app name.
   - `primary_region`: a [region](https://fly.io/docs/reference/regions/) near you.
   - `QZ_PUBLIC_URL`: the address you chose.

   `QZ_STORAGE_QUOTA_MB` limits each account's images and audio to 300 MB, so that one person can't fill the 1 GB disk. If you need more room, raise both before the first deploy, or [grow the disk later](#grow-the-disk).

4. From that folder, deploy it:

   ```sh
   fly deploy --ha=false
   ```

   Always include `--ha=false`. Without it, Fly.io can create a second machine, which would have its own separate data.

Run the other commands on this page from the same folder too, so that they find your app.

## Point your domain at it

Skip this if you use the `fly.dev` address.

1. Ask Fly.io for a certificate:

   ```sh
   fly certs add quiz.example.org
   ```

2. It prints an `A` and an `AAAA` record. Add both where you manage your domain's DNS. With only the `AAAA` record, people without IPv6 can't open the site.
3. Wait until this shows `Issued`:

   ```sh
   fly certs check quiz.example.org
   ```

## Finish the setup

1. Read the setup token from the log:

   ```sh
   fly logs --no-tail
   ```

2. Open `/setup` at your address, enter the token and follow [First-run setup](/self-host/setup/).

## Settings and passwords

Add settings from the [configuration reference](/self-host/configuration/) under `[env]` in `fly.toml`, then run `fly deploy --ha=false` again.

Don't put passwords in that file. Store them as secrets instead. For [email](/self-host/email/), for example:

1. Store the password. `--stage` keeps it until the next deploy, so the server doesn't restart with only half of its email settings, which would stop it from starting.

   ```sh
   fly secrets set --stage QZ_SMTP_PASSWORD='your-smtp-password'
   ```

2. Add the other `QZ_SMTP_` settings under `[env]`.
3. Run `fly deploy --ha=false`.

If the server doesn't start after a change, `fly logs --no-tail` shows the reason. Fix the setting and deploy again.

## The shared sign-in limit

Quizaroni limits sign-ins to 10 a minute for each visitor's address, to stop people guessing passwords. On Fly.io it can't tell visitors apart, so **everyone shares one limit**. If one person keeps trying to sign in, nobody else can until they stop. People who are already signed in aren't affected.

These limits are shared in the same way:

- password reset requests: 5 every 15 minutes
- new accounts: 40 every 10 minutes
- wrong class codes: 50 every 15 minutes from people who aren't signed in, and 300 from people who are

If many people need to sign in at once, use a server where Quizaroni sees each visitor's address, such as one [behind Caddy](/self-host/https/).

## Admin commands

Run the [command-line tools](/self-host/admin/#command-line-tools) like this:

```sh
fly ssh console -C "/usr/local/bin/quizaroni hide <set>"
```

If you see `unable to authenticate` just after creating the app, wait a minute and try again.

## Back up and restore

Fly.io takes a snapshot of the disk every day, and the config above keeps each one for 14 days. Fly.io [advises against](https://fly.io/docs/volumes/overview/) making snapshots your only backup.

To take one now, find the volume's id, then use it:

```sh
fly volumes list
fly volumes snapshots create <volume id>
```

To go back to a snapshot:

1. Find the snapshot's id:

   ```sh
   fly volumes snapshots list <volume id>
   ```

2. Create a new volume from it, with a new name, your region, and a size at least as big as the old one:

   ```sh
   fly volumes create data_restored --snapshot-id <snapshot id> -s 1 -r sjc --snapshot-retention 14
   ```

3. In `fly.toml`, change `source = 'data'` to `source = 'data_restored'`. If you're undoing an upgrade, also put the old version back in the `image` line. Otherwise the new version upgrades the restored data again.
4. Remove the old machine. This doesn't delete the old volume.

   ```sh
   fly machine list
   fly machine destroy <machine id> --force
   ```

5. Run `fly deploy --ha=false`, then check your sets.
6. Once you're sure, delete the old volume with `fly volumes destroy <volume id>`. You pay for it until you do.

## Upgrade

1. Take a snapshot, as above, and wait until `fly volumes snapshots list` shows it as `created`. An older version can't open a database that a newer one has upgraded.
2. Change the version at the end of the `image` line in `fly.toml`. The [releases page](https://github.com/yusufaf/quizaroni/releases) lists them.
3. Run `fly deploy --ha=false`. The server is offline for a few seconds.

## Grow the disk

Changing `initial_size` does nothing once the disk exists. To make it 5 GB, for example:

1. Find the volume's id with `fly volumes list`, then run:

   ```sh
   fly volumes extend <volume id> -s 5
   ```

   If it says the machine needs a restart, run `fly machine restart <machine id>`.

2. Raise `QZ_STORAGE_QUOTA_MB` in `fly.toml` if you want to, then run `fly deploy --ha=false`.

A disk can't be made smaller again.

## Change the address later

1. For a new domain, follow [Point your domain at it](#point-your-domain-at-it).
2. Change `QZ_PUBLIC_URL` in `fly.toml` and run `fly deploy --ha=false`.
3. If you use [sign-in providers](/self-host/sign-in-providers/), update the redirect address there too.

Everyone has to sign in again at the new address. Signing in at the old one stops working.

## Remove it all

This deletes the server and all its data for good:

```sh
fly apps destroy my-quizaroni
```

Then delete the DNS records you added.

## Sources

Checked on December 31, 2026: [pricing](https://fly.io/docs/about/pricing/), [volume snapshots](https://fly.io/docs/volumes/snapshots/), [request headers](https://fly.io/docs/networking/request-headers/), [custom domains](https://fly.io/docs/networking/custom-domain/) and [app configuration](https://fly.io/docs/reference/configuration/).
