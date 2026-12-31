---
title: Hosting guides
description: Choose where to host your own Quizaroni server, with tested guides and a list of hosts to avoid.
sidebar:
  label: Choose a host
  order: 1
---

These guides put Quizaroni online at your own address, over HTTPS. We tested each one by following it on a real server.

To study on your own computer, you don't need a host: [run the binary](/self-host/binary/).

## Which one should I pick?

- **For a class, a school or a bigger group,** pick a [Linux server](/deploy/linux-server/). You look after the server yourself, but one person can't use up everyone's sign-in attempts. People on the same network, such as a school's, still share a limit of 10 a minute.
- **For yourself, your family or a small group,** [Fly.io](/deploy/fly-io/) is less work, because there's no server to keep updated.

| | Linux server | Fly.io |
| --- | --- | --- |
| Costs from about | $6 a month | $4 a month |
| You look after | The server and its updates | Quizaroni's version |
| Sign-in limit | Per network | Shared by everyone |
| Backups | Files you can download | Disk snapshots |

## What a host needs

Quizaroni keeps everything in one folder, including its database. So a host has to offer:

- **A disk that lasts.** On many app platforms, files disappear at every update.
- **One running copy.** Two copies can't share the folder, so turn off automatic scaling.
- **HTTPS.** Without it, [nobody can stay signed in](/self-host/https/).

With those, any host that runs [the Docker image](/self-host/docker/) or the binary should work, even if it has no guide here.

## Hosts we don't recommend

Quizaroni can run on Railway, and may run on Render, but backing it up and managing it there is harder than with the hosts above.

- **Railway:** we tested it, and Quizaroni ran well.
  - [Backups need the Pro plan](https://railway.com/features/volumes), from $20 a month.
  - The [admin commands](/self-host/admin/#command-line-tools) don't run in its console.
  - Everyone shares the sign-in limit, as on Fly.io.
- **Render:** we haven't tested it. These reasons come from its documentation.
  - Its [disk snapshots](https://render.com/docs/disks) aren't meant for databases, and restoring one can damage Quizaroni's data.
  - You can't [open a shell](https://render.com/docs/ssh) in Quizaroni's image, so there's no simple way to run admin commands or copy your data off the server.

## Hosts that don't work

| Host | Why |
| --- | --- |
| Google Cloud Run | Its storage [doesn't support file locks](https://docs.cloud.google.com/run/docs/configuring/services/nfs-volume-mounts), which the database needs. |
| DigitalOcean App Platform | It has [no lasting disk](https://docs.digitalocean.com/products/app-platform/how-to/store-data/). A DigitalOcean Droplet works: see [Linux server](/deploy/linux-server/). |
| AWS App Runner | It's [closed to new customers](https://docs.aws.amazon.com/apprunner/latest/dg/apprunner-availability-change.html). Lightsail works: see [Linux server](/deploy/linux-server/). |

Checked on December 31, 2026.
