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

## GitHub

1. In GitHub, go to **Settings**, **Developer settings**, **OAuth Apps**, and create a new OAuth App.
2. Set its callback URL to `https://quiz.example.org/api/auth/callback/github`, with your own public URL.
3. Set `QZ_GITHUB_CLIENT_ID` and `QZ_GITHUB_CLIENT_SECRET`, and restart the server.

## Who can use them

- New accounts can sign up through Google or GitHub only while registration is open to **Anyone**. On an invite-only server, they can't.
- An existing account is linked to a Google or GitHub sign-in with the same email only if its email is verified, as the admin account's is.
