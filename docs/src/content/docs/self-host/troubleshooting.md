---
title: Troubleshooting
description: Fixes for the problems self-hosters run into most.
sidebar:
  order: 11
---

The server explains most problems in its output when it starts. Read it first: the console window, `docker compose logs quizaroni`, or `journalctl -u quizaroni`.

## Nobody can stay signed in

The server warns about this at startup:

```text
Public URL http://… is plain HTTP, but session cookies are Secure: browsers keep them only over HTTPS (and on localhost in Chrome and Firefox).
```

Sign-in cookies only work over HTTPS. Serve Quizaroni over [HTTPS](/self-host/https/) and set [`QZ_PUBLIC_URL`](/self-host/configuration/#qz_public_url) to the `https://` address. On a network you trust, you can set `QZ_INSECURE_COOKIES=true` instead.

## The port is in use

With no port set, the standalone binary tries the next ports and prints `Port 8080 is in use, so Quizaroni is using port … instead.` Open the port it names.

With `--port` or `QZ_PORT` set, a taken port stops the server. Stop whatever holds the port, or pick another.

## The Windows window closes or shows an error

If the server can't start, it prints the reason and waits with **Press Enter to close this window.** Read the message above that line.

## Another server holds the data directory

Only one server can use a data directory at a time. If one is already running, a second one stops at startup. Close the other one: an older window, a service, or a container.

## The database was upgraded by a newer Quizaroni

An older release can't open a database a newer one has upgraded. Run the newer release, or restore the backup you made before upgrading.

## Signing in with a provider fails

Check that:

- the server is on HTTPS, and `QZ_PUBLIC_URL` matches the address in the browser;
- the redirect URI registered with the provider is exactly `<public URL>/api/auth/callback/google`, or the same with `github`, `microsoft` or `oidc` at the end;
- the client secret hasn't expired, as Microsoft's do;
- registration is open to **Anyone** if new people should sign up this way.

For [single sign-on](/self-host/sign-in-providers/#single-sign-on-openid-connect), also check that:

- the Quizaroni server itself can open the issuer URL with `/.well-known/openid-configuration` added;
- the provider sends an email address and says it's verified: see [Verified emails](/self-host/sign-in-providers/#verified-emails).

## I lost the setup token

Restart the server: until setup is done, it prints a new token every start. It's also in the `setup-token` file in the data directory.

## Still stuck

Search the [issues](https://github.com/yusufaf/quizaroni/issues) or open a new one, with the server's startup output and your version.
