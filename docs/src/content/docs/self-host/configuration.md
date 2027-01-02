---
title: Configuration reference
description: Every Quizaroni server flag and QZ_* environment variable.
sidebar:
  label: Configuration
  order: 6
---

Most settings can be passed as a command-line flag or as the `QZ_*` environment variable next to it. A flag wins over the variable. Some settings are environment variables only.

Booleans accept `true`, `1` or `yes`, and `false`, `0` or `no`.

Run `quizaroni --help` to print the same list for the version you have.

## Server

### `QZ_DATA_DIR`

Flag: `--data-dir <path>`. The directory for the database and all stored files.

Default: `./data` when run from source. The standalone binary uses a `quizaroni-data` folder next to it if one exists, otherwise the [OS app-data folder](/self-host/binary/#where-your-data-lives). The Docker image uses `/data`.

### `QZ_PORT`

Flag: `--port <number>`. The port to listen on, or `0` for any free port. Default `8080`.

When you don't set it, the standalone binary tries the next nine ports if 8080 is taken. When you set it, a taken port stops the server.

### `QZ_HOST`

Flag: `--host <address>`. The address to listen on. Default `127.0.0.1`, which only the same machine can reach. Use `0.0.0.0` to listen on all addresses. The Docker image sets `0.0.0.0`.

### `QZ_PUBLIC_URL`

Flag: `--public-url <url>`. The address people open, such as `https://quiz.example.org`: an `http` or `https` origin with no path. Set it behind a domain or a [reverse proxy](/self-host/https/).

When unset, Quizaroni uses the value saved during [setup](/self-host/setup/), or else `http://localhost:<port>`.

### `QZ_WEB_DIR`

Flag: `--web-dir <path>`. A directory holding a built web app to serve instead of the one inside the binary. You only need it when developing Quizaroni.

### `QZ_TRUST_PROXY`

Flag: `--trust-proxy <bool>`. Default `false`. Trust `X-Forwarded-For` from one reverse proxy in front of the server. See [HTTPS with a reverse proxy](/self-host/https/).

### `QZ_INSECURE_COOKIES`

Flag: `--insecure-cookies <bool>`. Default `false`. Allow sign-in cookies over plain HTTP, for a trusted network without HTTPS. Without HTTPS and without this, browsers drop the cookie and nobody stays signed in, except on `localhost`.

### `QZ_OPEN_BROWSER`

Flag: `--open-browser <bool>`. Open the app in a browser once the server starts. Default `true` for the standalone binary on a desktop, otherwise `false`.

## Features

### `QZ_AI_CHAT`

Flag: `--ai-chat <bool>`. Default `true`. Let signed-in users chat with an AI provider through this server, using their own API key.

### `QZ_IMAGE_SEARCH`

Flag: `--image-search <bool>`. Default `false`. Let signed-in users search Wikimedia Commons for free images and add them to cards. Still in development.

Searches go through this server, so Wikimedia sees the server's address and the search terms. Sexual images, photos of nudity, and photos of corpses or mutilation are left out, going by the labels on Wikimedia Commons, so some can still get through. You can't turn this filter off. See [Search free images](/guide/create-a-set/#search-free-images).

### `QZ_TEXTBOOKS`

Flag: `--textbooks <bool>`. Default `false`. Let users make study sets from free open textbooks, such as those of [OpenStax](https://openstax.org/). See [Sets from textbooks](/guide/textbooks/).

Anyone who can reach your server can open the textbook pages, without an account. Search engines can list the list of books and each book's page. They can also list the lessons of a language course, but are asked not to list other books' chapters. Making and studying sets needs an account.

The server gets the books' terms from `textbooks.quizaroni.com` and keeps a copy in memory. It sends nothing about your users there.

Most of the books are licensed [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), which doesn't allow commercial use. If you charge for your server or run it for a business, check that license before you turn this on.

### `QZ_DRIVE_BACKUP`

Flag: `--drive-backup <bool>`. Default `false`. Let signed-in users back up their study sets to their own Google Drive every week. Needs `QZ_GOOGLE_CLIENT_ID` and `QZ_GOOGLE_CLIENT_SECRET`, and some setup at Google: see [Google Drive backup](/self-host/sign-in-providers/#google-drive-backup).

### `QZ_PUBLISH`

Flag: `--publish <bool>`. Default `true`. Let people publish their sets to **Explore**, where anyone can find, open and save them, and share them by link.

When `false`, **Publish to Explore** is gone, sets already published drop out of **Explore** and search engines, and public links and [share links](/guide/explore/#share-a-set-by-link) say **This set isn't available**. Nobody can create a share link. Turning it off unpublishes nothing: turn it back on and the sets are listed again and their links work. A set whose owner edits it below the publishing minimum while it's off still comes off **Explore**, as it would with publishing on. The [moderation commands](/self-host/admin/#command-line-tools) work either way.

### `QZ_PROFILES`

Flag: `--profiles <who>`. Default `everyone`. Who can turn on a [public profile](/guide/public-profile/), a page that shows their username and their sets on **Explore** to anyone.

- `off`: nobody. Profiles already turned on are hidden, and come back if you change this again.
- `teachers`: only teachers. This needs `QZ_CLASSES`, and **An admin approves them** as the answer to **How do people become teachers?** during [setup](/self-host/setup/), or [`QZ_TEACHER_POLICY`](#qz_teacher_policy) left at `admin_approved`. If people choose it themselves, any student could have a profile, so this counts as `off`.
- `everyone`: anyone with an account.

A profile is off until its owner turns it on, whatever you choose here. Accounts that a teacher made for students can't have one.

This needs `QZ_PUBLISH`: with publishing off, there are no profiles either. If you choose `teachers` and another setting means nobody can have one, the server says so in its log when it starts.

`off` doesn't hide usernames: a published set still shows who made it.

### `QZ_MIN_AGE`

Flag: `--min-age <number>`. Default `0` (off). A whole number up to 99. **Create an account** first asks for birth month and year, and refuses anyone younger than this. That browser can't try again for a day.

It covers sign-up by email, by invite link, and with a [sign-in provider](/self-host/sign-in-providers/). It can't be used with `QZ_OIDC_ALLOW_SIGNUP`. It doesn't ask the first admin, imported accounts, accounts a teacher creates for students, or anyone who already has an account.

The birth month and year aren't stored or logged; the account keeps only the time the check passed. Because the day isn't asked, someone counts as old enough from the month after their birthday month. People give their own answer, and nothing verifies it.

### `QZ_CLASSES`

Flag: `--classes <bool>`. Default `false`. Turn on classes: teacher roles, teacher approval, classes and assignments. Still in development.

### `QZ_STREAM`

Flag: `--stream <bool>`. Default `false`. Turn on the class stream: posts, comments and live updates. Needs `QZ_CLASSES`. Still in development.

### `QZ_LEADERBOARDS`

Flag: `--leaderboards <bool>`. Default `false`. Turn on class leaderboards, which rank students by days studied, study time, sessions finished or cards answered. Needs `QZ_CLASSES`. Still in development.

Nobody is on a leaderboard until they join it. From then on, the server stores which of the class's sets they study, on which days, for how long and how many cards. Leaving the leaderboard or the class deletes that. A class's teachers can turn its leaderboard off.

Turning this setting off hides leaderboards but deletes nothing: turn it back on and the scores are there again. Study made while it's off isn't counted.

Scores come from each student's device. The server limits them, but can't prove them, so use leaderboards for motivation, not for grades.

## Limits

These limits apply to each account, admins included. They cap how much of the server's disk it uses and how many sets it has on **Explore**. When someone reaches a limit, the app tells them what to delete or unpublish. Lowering a limit deletes and unpublishes nothing: an account already over it keeps everything, and can't add more until it's back under.

### `QZ_STORAGE_QUOTA_MB`

Flag: `--storage-quota-mb <number>`. Default `1000`. How many MB of card images and audio each account can store. `0` means no limit.

An image or audio file counts at its full size in every set that has it, including duplicated, combined and saved sets. Removing it from a card and saving the set frees its space, and so does deleting the set. One exception: a file added to a new card and removed before the card was first saved counts until the set is deleted. Profile pictures and the text of sets don't count.

### `QZ_MAX_SETS`

Flag: `--max-sets <number>`. Default `1000`. How many study sets each account can have. `0` means no limit.

Created, duplicated and saved sets all count. The text of one set is at most 400 KB, so this also limits how much text an account can store.

### `QZ_MAX_PUBLISHED_SETS`

Flag: `--max-published-sets <number>`. Default `100`. How many study sets each account can have on **Explore** at once. `0` means no limit.

Only sets that are on **Explore** now count. Editing a published set or changing its subject is always allowed.

Each account can also publish at most 20 sets an hour. That limit is fixed, and `0` doesn't turn it off. Unpublishing a set and publishing it again counts as a new publish.

## Setup without a browser

Used only while [setup](/self-host/setup/#setup-without-a-browser) isn't done. Environment only.

### `QZ_ADMIN_EMAIL`

The email of the instance admin to create, instead of running the setup wizard. Set together with `QZ_ADMIN_PASSWORD`.

### `QZ_ADMIN_PASSWORD`

The admin's password, 8 to 128 characters.

### `QZ_REGISTRATION_MODE`

Who can create an account: `open` or `invite_only`. Default `invite_only`.

### `QZ_TEACHER_POLICY`

How people become teachers: `admin_approved` or `self_declared`. Default `admin_approved`.

## Email

Environment only, and optional. Without SMTP, password-reset and invite messages wait in the admin [outbox](/self-host/admin/#outbox). See [Email](/self-host/email/).

### `QZ_SMTP_HOST`

The SMTP server's hostname or IP address, with no URL scheme and no port.

### `QZ_SMTP_PORT`

The SMTP port. Default `465` for `tls`, `587` for `starttls`, `25` for `none`.

### `QZ_SMTP_SECURITY`

`tls`, `starttls` or `none`. Default `tls` on port 465, otherwise `starttls`.

### `QZ_SMTP_USER`

The SMTP user name. Set together with `QZ_SMTP_PASSWORD`.

### `QZ_SMTP_PASSWORD`

The SMTP password.

### `QZ_SMTP_FROM`

The sender, as `address` or `Name <address>`.

### `QZ_SIGNUP_NOTIFY_EMAIL`

An address to email whenever someone creates an account. Needs SMTP. Off when unset.

### `QZ_FEEDBACK_EMAIL`

An address that gets the feedback users send from the app's **Submit Feedback** dialog. Each message's Reply-To is the user's account email. Needs SMTP. Off when unset: the app then shows no **Feedback** menu item. See [Email](/self-host/email/#feedback-from-users).

### `QZ_REPORT_NOTIFY_EMAIL`

An address to email when someone reports a public set, a public profile or an image from image search. Needs SMTP. Off when unset: reports then show up only on the [admin page](/self-host/admin/#reports). See [Email](/self-host/email/#report-notices).

## Sign in with Google, GitHub or Microsoft

Environment only, and optional. Each provider needs both its id and its secret. See [Sign-in providers](/self-host/sign-in-providers/).

### `QZ_GOOGLE_CLIENT_ID`

The OAuth client id from Google Cloud Console.

### `QZ_GOOGLE_CLIENT_SECRET`

Its client secret. Register `<public URL>/api/auth/callback/google` as a redirect URI.

### `QZ_GITHUB_CLIENT_ID`

The client id of a GitHub OAuth App.

### `QZ_GITHUB_CLIENT_SECRET`

Its client secret. Set the app's callback URL to `<public URL>/api/auth/callback/github`.

### `QZ_MICROSOFT_CLIENT_ID`

The application (client) ID of a Microsoft Entra app registration.

### `QZ_MICROSOFT_CLIENT_SECRET`

Its client secret. Register `<public URL>/api/auth/callback/microsoft` as a redirect URI.

## Single sign-on

Environment only, and optional. Needs the issuer, the id and the secret together. See [Single sign-on](/self-host/sign-in-providers/#single-sign-on-openid-connect).

### `QZ_OIDC_ISSUER`

The issuer URL of your OpenID Connect provider, such as `https://id.example.org/realms/quiz`. It must be HTTPS, except on `localhost`.

### `QZ_OIDC_CLIENT_ID`

The client id Quizaroni has at the provider.

### `QZ_OIDC_CLIENT_SECRET`

Its client secret. Register `<public URL>/api/auth/callback/oidc` as a redirect URI.

### `QZ_OIDC_NAME`

Default `SSO`. The name on the button: `School login` gives **Continue with School login**. Up to 40 characters.

### `QZ_OIDC_TRUST_EMAIL`

Default `false`. When `true`, an email counts as verified if the provider doesn't say whether it is. If the provider says it isn't, that stands. Turn this on only if people can't choose their own email address at the provider, when registering or later: see [Verified emails](/self-host/sign-in-providers/#verified-emails).

### `QZ_OIDC_ALLOW_SIGNUP`

Default `false`. When `true`, anyone the provider lets in gets an account, even on an invite-only server. Can't be used with [`QZ_MIN_AGE`](#qz_min_age), because those accounts are created without asking for a birth date.
