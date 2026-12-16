---
title: Backups and upgrades
description: Back up the data directory and move to a new release.
sidebar:
  order: 10
---

## What to back up

Everything lives in the [data directory](/self-host/binary/#where-your-data-lives):

- `quizaroni.db`, the SQLite database, with `quizaroni.db-wal` and `quizaroni.db-shm` next to it while the server runs;
- `files/`, uploaded images and other files.

Back up the whole directory. The database writes through the `-wal` file, so a copy taken while the server runs can be incomplete: stop the server first, copy, then start it again.

### Binary

Stop the server (close its window, or `sudo systemctl stop quizaroni`), copy the data directory somewhere safe, then start it again.

### Docker Compose

The data is in the `quizaroni-data` volume. From the folder with `compose.yaml`:

```sh
docker compose stop quizaroni
docker run --rm -v quizaroni_quizaroni-data:/data:ro -v "$PWD":/backup busybox \
  tar czf /backup/quizaroni-backup.tar.gz -C /data .
docker compose start quizaroni
```

Compose names the volume `<project>_quizaroni-data`; the project is `quizaroni` in the example files. `docker volume ls` shows the exact name.

To restore, stop the server, empty the data directory or volume, unpack the backup into it, and start the server.

## Upgrading

Back up first. A new release upgrades the database the first time it starts, and an older release can't open a database a newer one has upgraded.

### Binary

1. Stop the server.
2. Download the new binary from the [latest release](https://github.com/yusufaf/quizaroni/releases/latest) and replace the old file. On macOS, clear the quarantine again, as in [Install the binary](/self-host/binary/#macos).
3. Start it. The data directory stays where it was.

### Docker Compose

With an exact version pinned, change the tag in `compose.yaml` first. Then:

```sh
docker compose pull
docker compose up -d
```

The server prints its version when it starts: `Quizaroni server v… listening on …`.

Each release's changes are in the [changelog](https://github.com/yusufaf/quizaroni/blob/main/CHANGELOG.md). Read it before upgrading across several releases.
