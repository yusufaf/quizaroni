---
title: Email (SMTP)
description: Send password resets, invites, sign-up notices, user feedback and report notices over SMTP.
sidebar:
  label: Email
  order: 7
---

Quizaroni sends email for password resets, registration invites and, if you ask for them, new sign-up notices, feedback from users and notices about reported sets, profiles and images. Email is optional.

## Without email

If SMTP isn't set up, nothing is sent. Password-reset and invite messages wait in the admin [outbox](/self-host/admin/#outbox) instead. The admin copies the link and sends it to the person some other way.

## Set up SMTP

Set these environment variables, then restart the server. All of them are described in the [configuration reference](/self-host/configuration/#email).

```sh
QZ_SMTP_HOST=smtp.example.org
QZ_SMTP_PORT=587
QZ_SMTP_SECURITY=starttls
QZ_SMTP_USER=quizaroni@example.org
QZ_SMTP_PASSWORD=your-smtp-password
QZ_SMTP_FROM='Quizaroni <quizaroni@example.org>'
```

- `QZ_SMTP_HOST` is a hostname or IP address only: no `smtp://`, no port.
- `QZ_SMTP_SECURITY` is `tls` (usually port 465), `starttls` (usually 587) or `none` (port 25, unencrypted). Leave it out and Quizaroni picks `tls` on port 465 and `starttls` on any other port.
- In a Compose `.env` file, wrap any value containing `$` in single quotes, or Compose will try to expand it.

When the server starts, it prints where it sends mail, then checks the connection:

```text
Email: sending through SMTP at smtp.example.org:587 (starttls).
SMTP connection verified.
```

If the check fails, the server keeps running and prints the error. Messages that fail to send also go to the outbox.

## New sign-up notices

Set `QZ_SIGNUP_NOTIFY_EMAIL` to an address that should get an email whenever someone creates an account. It needs SMTP. At most 30 of these emails are sent an hour, so a class signing up together can go over that. The accounts are still created.

## Feedback from users

Set `QZ_FEEDBACK_EMAIL` to the address that should get feedback from your users. It needs SMTP.

When it's set, signed-in users get a **Feedback** item in the profile menu (the side menu on phones). It opens the **Submit Feedback** dialog, and what they write there is emailed to you. Without the setting, the item is hidden.

To answer someone, reply to the email: its Reply-To is the user's account email. The email says "not verified" next to an address the user never confirmed. Accounts a teacher created have no email of their own, so their feedback has no Reply-To.

Each user can send 5 messages an hour, and the whole server 30 an hour. A message can be up to 5000 characters. A message that couldn't be sent doesn't count, unless sending timed out: it might still arrive.

When the server starts, it prints:

```text
Feedback from users is on (QZ_FEEDBACK_EMAIL).
```

## Report notices

Set `QZ_REPORT_NOTIFY_EMAIL` to an address that should get an email when someone [reports a public set](/guide/explore/#report-a-set), a public profile or an image from image search. It needs SMTP.

The email has the set's title, link and id, the reason and what the person wrote, but not who reported it. You get one email per set: more reports on the same set send nothing until you hide it, unpublish it or dismiss its reports on the [admin page](/self-host/admin/#reports).

For a [reported profile](/self-host/admin/#reported-profiles), the email has the username, link and about text, the reason and what the person wrote. You get one per profile, until you take it down, remove the username or dismiss its reports.

The server sends at most 30 of these an hour, for sets and profiles together. What's reported beyond that shows up only on the admin page.

The same address gets an email the first time someone [reports an image from image search](/self-host/admin/#reported-images). It has a link to the image, which can be explicit, but no preview and not who reported it. These emails have their own limit of 30 an hour.
