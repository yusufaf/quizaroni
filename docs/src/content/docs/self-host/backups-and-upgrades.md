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

### Hosting providers

The [Fly.io guide](/deploy/fly-io/) has its own backup steps. On a [Linux server](/deploy/linux-server/), use the Docker Compose steps above.

## Restoring a backup

Restoring replaces everything on the server with what's in the backup: accounts, sets and files added since then are gone. Use the version that made the backup, or a newer one.

### Binary

1. Stop the server.
2. Move the current data directory somewhere else, so you can go back to it.
3. Copy the backup to where the data directory was. If you run Quizaroni as a [Linux service](/self-host/binary/#run-it-as-a-service-on-linux), give the files back to its user: `sudo chown -R quizaroni:quizaroni /var/lib/quizaroni`.
4. Start the server.

### Docker Compose

:::caution
Step 4 deletes the server's current data. If you might want it back, make a backup of it under another file name first.
:::

1. Put `quizaroni-backup.tar.gz` in the folder with `compose.yaml`. On a new server, run `docker compose up -d quizaroni` once, so that Compose creates the volume.
2. If you're going back to an older version, set its tag in `compose.yaml` now. Otherwise the newer version upgrades the restored data again.
3. Run `docker volume ls` and check that the volume is called `quizaroni_quizaroni-data`. If it isn't, use its name in the next step, or the backup goes into a new, unused volume.
4. From the folder with `compose.yaml`, run:

   ```sh
   docker compose stop quizaroni
   docker run --rm -v quizaroni_quizaroni-data:/data -v "$PWD":/backup:ro busybox sh -c '
     tar tzf /backup/quizaroni-backup.tar.gz > /tmp/list &&
     grep -x ./quizaroni.db /tmp/list &&
     find /data -mindepth 1 -delete &&
     tar xzf /backup/quizaroni-backup.tar.gz -C /data'
   ```

   It prints `./quizaroni.db` once it has found the database in the backup. If it doesn't, the backup is damaged or has no database at its top level, and your current data is still there.

5. Start the server:

   ```sh
   docker compose up -d
   ```

The files keep their owner, which the server needs to be able to write to them.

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

After the upgrade to version 0.13.0, card images and audio saved for offline use have to load again. While online, an image is saved again once you've seen it, and audio once you've played it.

## Clean images added before version 0.13.0

Since version 0.13.0, Quizaroni removes the location, camera details and other hidden information from an image when someone adds it. Card images and profile pictures added before that may still have them. `quizaroni clean-photos` removes them from every stored image. It's optional, and you only need it once. The images look the same afterwards.

1. [Upgrade](#upgrading) to version 0.13.0 or later and start the server once.
2. Stop the server and [back up](#what-to-back-up) the data directory. The command changes the stored images for good, so the backup is the only way back.
3. Do a dry run. It checks every image and prints the totals, and changes nothing.
4. Run the command.
5. Start the server and open a few sets to check their images.

The command needs up to about 400 MB of free memory. You can do the dry run while the server runs, but it needs that memory on top of the server's.

### Binary

Use the binary's file name, and the same data directory as the server:

```sh
./quizaroni-linux-x64 clean-photos --dry-run
./quizaroni-linux-x64 clean-photos --i-have-a-backup
```

If you installed it as a [Linux service](/self-host/binary/#run-it-as-a-service-on-linux), run it as the service's user:

```sh
sudo systemctl stop quizaroni
sudo -u quizaroni env QZ_DATA_DIR=/var/lib/quizaroni quizaroni clean-photos --dry-run
sudo -u quizaroni env QZ_DATA_DIR=/var/lib/quizaroni quizaroni clean-photos --i-have-a-backup
sudo systemctl start quizaroni
```

### Docker Compose

```sh
docker compose stop quizaroni
docker compose run --rm --no-deps quizaroni clean-photos --dry-run
docker compose run --rm --no-deps quizaroni clean-photos --i-have-a-backup
docker compose start quizaroni
```

### Good to know

- You can stop the command at any time and run it again. It carries on with the images that are left.
- It checks every cleaned image against the original before it replaces it. If it can't, it leaves the image alone and lists it at the end as `<set id>/<file id>`. Open `https://<host>/view/<set id>` to find the set. Its owner can delete the image from the card and add it again. A profile picture is listed as `avatars/<user id>/<file id>`, and its owner can upload it again.
- GIFs, other animated images and images over 16 million pixels aren't opened for this check. Instead, it compares their stored picture data, which has to be exactly the same.
- Your old backups still have the original images. Delete them once you're happy with the result. If you ever restore one, run the command again.
- It can't change copies that people already downloaded.
- An app that's still open in a browser can show the old image until it updates.
