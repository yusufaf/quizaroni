---
title: Install the binary
description: Download the standalone Quizaroni server for Windows, macOS or Linux and run it.
sidebar:
  order: 2
---

Each release has five standalone binaries. Pick the one for your system from the [latest release](https://github.com/yusufaf/quizaroni/releases/latest):

| System | File |
| --- | --- |
| Windows (64-bit) | `quizaroni-windows-x64.exe` |
| macOS, Apple silicon (M1 and later) | `quizaroni-darwin-arm64` |
| macOS, Intel | `quizaroni-darwin-x64` |
| Linux, x86-64 | `quizaroni-linux-x64` |
| Linux, ARM64 | `quizaroni-linux-arm64` |

## Check the download

Each release also has a `SHA256SUMS` file. Compare your file's hash with the line for it in `SHA256SUMS`:

- **Windows** (PowerShell): `Get-FileHash .\quizaroni-windows-x64.exe`
- **macOS**: `shasum -a 256 quizaroni-darwin-arm64`
- **Linux**: `sha256sum --check --ignore-missing SHA256SUMS`, run in the folder that holds both files.

## Windows

1. Double-click `quizaroni-windows-x64.exe`.
2. Windows may show **Windows protected your PC**, because the file isn't signed. Select **More info**, then **Run anyway**.
3. A console window opens and shows the server's output, and your browser opens Quizaroni.
4. Follow [First-run setup](/self-host/setup/). The setup token is in the console window.

Keep the console window open while you use Quizaroni. Closing it stops the server.

## macOS

The macOS binaries are signed ad hoc but not notarized, so macOS blocks a copy downloaded in a browser. In Terminal, in the folder you downloaded to:

```sh
xattr -d com.apple.quarantine quizaroni-darwin-arm64
chmod +x quizaroni-darwin-arm64
./quizaroni-darwin-arm64
```

Use `quizaroni-darwin-x64` instead on an Intel Mac. Your browser opens Quizaroni, and the setup token is in the Terminal output.

## Linux

```sh
curl -LO https://github.com/yusufaf/quizaroni/releases/latest/download/quizaroni-linux-x64
chmod +x quizaroni-linux-x64
./quizaroni-linux-x64
```

On a desktop, your browser opens Quizaroni. On a server, open the URL the server prints.

## Where your data lives

The binary keeps its database and uploaded files in one data directory:

| System | Data directory |
| --- | --- |
| Windows | `%LOCALAPPDATA%\Quizaroni` |
| macOS | `~/Library/Application Support/Quizaroni` |
| Linux | `$XDG_DATA_HOME/quizaroni`, or `~/.local/share/quizaroni` |

To keep the data next to the binary instead (for example on a USB stick), create a folder named `quizaroni-data` beside it. The binary uses that folder whenever it exists. You can also choose any folder with `--data-dir` or `QZ_DATA_DIR`.

The server prints the data directory it uses when it starts.

## Who can reach it

By default the binary listens on `127.0.0.1:8080`, so only the computer it runs on can open it. If port 8080 is taken, it tries the next nine ports and prints the one it picked. Setting `--port` or `QZ_PORT` turns that off: the server then stops if the port is taken.

To let other devices reach it, listen on all addresses with `--host 0.0.0.0` and put it behind [HTTPS](/self-host/https/). Over plain HTTP, browsers won't keep the sign-in cookie, so nobody can stay signed in. On a home or school network you trust, you can allow plain HTTP with `QZ_INSECURE_COOKIES=true` instead.

## Run it as a service on Linux

On a Linux server, run the binary with systemd so it starts on boot and restarts if it stops.

1. Install the binary and create a system user for it:

   ```sh
   sudo install -m 755 quizaroni-linux-x64 /usr/local/bin/quizaroni
   sudo useradd --system --home-dir /var/lib/quizaroni --shell /usr/sbin/nologin quizaroni
   ```

2. Create `/etc/systemd/system/quizaroni.service`:

   ```ini
   [Unit]
   Description=Quizaroni
   After=network-online.target
   Wants=network-online.target

   [Service]
   User=quizaroni
   Group=quizaroni
   ExecStart=/usr/local/bin/quizaroni
   Environment=QZ_DATA_DIR=/var/lib/quizaroni
   Environment=QZ_PORT=8080
   Environment=QZ_OPEN_BROWSER=false
   Environment=QZ_PUBLIC_URL=https://quiz.example.org
   Environment=QZ_TRUST_PROXY=true
   StateDirectory=quizaroni
   Restart=on-failure

   [Install]
   WantedBy=multi-user.target
   ```

   Replace `https://quiz.example.org` with your address, and set up the reverse proxy from [HTTPS with a reverse proxy](/self-host/https/). The server keeps listening on `127.0.0.1`, so only the proxy reaches it.

3. Start it and read the setup token from its log:

   ```sh
   sudo systemctl daemon-reload
   sudo systemctl enable --now quizaroni
   sudo journalctl -u quizaroni
   ```

Put other settings from the [configuration reference](/self-host/configuration/) in more `Environment=` lines. For secrets such as `QZ_SMTP_PASSWORD`, use an `EnvironmentFile=` readable only by root.
