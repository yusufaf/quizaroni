---
title: Sign-in providers
description: Let people sign in with Google or GitHub.
sidebar:
  order: 8
---

Besides email and password, Quizaroni can offer **Google** and **GitHub** sign-in. Each is off until you give it a client id and secret.

Both need the server on HTTPS with [`QZ_PUBLIC_URL`](/self-host/configuration/#qz_public_url) set: the providers send people back to an address built from it, and they expect HTTPS.

## Google

1. In Google Cloud Console, create an **OAuth client ID** of type **Web application**.
2. Add `https://quiz.example.org/api/auth/callback/google` as an authorized redirect URI, with your own public URL.
3. Set `QZ_GOOGLE_CLIENT_ID` and `QZ_GOOGLE_CLIENT_SECRET`, and restart the server.

### Google Drive backup

With [`QZ_DRIVE_BACKUP`](/self-host/configuration/#qz_drive_backup) on, people can connect their own Google Drive, and the server saves a copy of their study sets there every week. It uses the same Google client as sign-in. In Google Cloud Console:

1. Enable the **Google Drive API** for the project.
2. Add the scope `https://www.googleapis.com/auth/drive.file` to the consent screen. It only reaches files Quizaroni made, never the rest of someone's Drive.
3. Add `https://quiz.example.org/api/drive-backup/callback` as a second authorized redirect URI, with your own public URL.
4. Set the consent screen's publishing status to **In production**.
5. Set `QZ_DRIVE_BACKUP=true` and restart the server.

:::caution
Don't leave the publishing status at **Testing**. Google then ends each connection after 7 days, so weekly backups stop and people have to connect again.
:::

- The server stores each person's Google token, encrypted with a key made from `QZ_GOOGLE_CLIENT_SECRET`. If you change the secret, backups stop, and after two weeks without one people are asked to connect again. Putting the old secret back before then is enough to go on.
- Leave `QZ_DRIVE_BACKUP` off on a test copy of your server. A copy with the same data and secret would write to people's Drives too.

## GitHub

1. In GitHub, go to **Settings**, **Developer settings**, **OAuth Apps**, and create a new OAuth App.
2. Set its callback URL to `https://quiz.example.org/api/auth/callback/github`, with your own public URL.
3. Set `QZ_GITHUB_CLIENT_ID` and `QZ_GITHUB_CLIENT_SECRET`, and restart the server.

## Who can use them

- New accounts can sign up through Google or GitHub only while registration is open to **Anyone**. On an invite-only server, they can't.
- An existing account is linked to a Google or GitHub sign-in with the same email only if its email is verified, as the admin account's is.
