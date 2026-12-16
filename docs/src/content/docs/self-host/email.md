---
title: Email (SMTP)
description: Send password resets, invites and sign-up notices over SMTP.
sidebar:
  label: Email
  order: 7
---

Quizaroni sends email for password resets, registration invites and, if you ask for them, new sign-up notices. Email is optional.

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

Set `QZ_SIGNUP_NOTIFY_EMAIL` to an address that should get an email whenever someone creates an account. It needs SMTP.
