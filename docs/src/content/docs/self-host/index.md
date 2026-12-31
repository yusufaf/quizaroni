---
title: Self-hosting overview
description: Run your own Quizaroni server, from a laptop to a school server.
sidebar:
  label: Overview
  order: 1
---

Quizaroni's server is a single program. It serves the web app, stores everything in one data directory, and needs no separate database. You can run it in two ways:

- **The standalone binary.** One file for Windows, macOS or Linux. Download it and run it.
- **The Docker image**, `ghcr.io/yusufaf/quizaroni`, for linux/amd64 and linux/arm64.

## Which one should I use?

| You want to… | Use |
| --- | --- |
| Try Quizaroni or study on your own computer | [The binary](/self-host/binary/). Double-click it and it opens in your browser. |
| Run it for a class or a school on a server | [Docker Compose](/self-host/docker/) behind [HTTPS](/self-host/https/). |
| Put it online with a hosting provider | A [hosting guide](/deploy/), for a Linux server or Fly.io. |
| Run it on a Linux server without Docker | [The binary](/self-host/binary/#run-it-as-a-service-on-linux) as a systemd service, behind [HTTPS](/self-host/https/). |

Anything other people reach over a network needs HTTPS: sign-in cookies only work over HTTPS (or on `localhost`). See [HTTPS with a reverse proxy](/self-host/https/).

## What happens on first start

The first time the server starts, it creates its database and prints a **setup token**. Open `/setup` in a browser, enter the token, and create the admin account. See [First-run setup](/self-host/setup/).

## Versions

These docs describe the latest release. Each release lists its changes in the [changelog](https://github.com/yusufaf/quizaroni/blob/main/CHANGELOG.md), and its binaries and image are on the [releases page](https://github.com/yusufaf/quizaroni/releases).
