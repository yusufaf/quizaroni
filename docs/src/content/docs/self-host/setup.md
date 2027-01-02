---
title: First-run setup
description: Create the admin account and choose who can sign up.
sidebar:
  order: 5
---

A new server isn't usable until setup is done. Until then, every page redirects to `/setup`.

## The setup wizard

1. Find the **setup token**. The server prints it at startup:

   ```text
   Setup required: open http://localhost:8080/setup and enter setup token: …
   ```

   It's also in the `setup-token` file in the [data directory](/self-host/binary/#where-your-data-lives). The token changes every time the server restarts until setup is done.

2. Open `/setup` and enter it under **Setup token**.
3. Under **Instance settings**, choose:
   - **Public URL**: the address people use to reach Quizaroni. Check it if the server runs behind a proxy. If `QZ_PUBLIC_URL` is set, it takes precedence.
   - **Who can create an account?**: **Anyone**, or **Invited people only**. With invites, the admin creates an [invite link](/self-host/admin/#registration-invites) for each new account.
   - **How do people become teachers?**: **An admin approves them**, or **They choose it themselves**. This only matters when [classes are on](/self-host/configuration/#qz_classes).
4. Under **Admin account**, enter your name, email and a password of 8 to 128 characters, then select **Create admin and finish**.

![Step 2 of the setup wizard, Instance settings: the public URL, who can create an account and how people become teachers.](../../../assets/self-host/setup.png)

The page shows **Quizaroni is set up**. Select **Open Quizaroni** and sign in with the admin account.

## Setup without a browser

For automated installs, set the admin account in the environment instead. On first start, the server creates the admin and skips the wizard:

| Variable | Value |
| --- | --- |
| `QZ_ADMIN_EMAIL` | The admin's email |
| `QZ_ADMIN_PASSWORD` | Their password, 8 to 128 characters |
| `QZ_REGISTRATION_MODE` | `open` or `invite_only` (default `invite_only`) |
| `QZ_TEACHER_POLICY` | `admin_approved` or `self_declared` (default `admin_approved`) |

`QZ_ADMIN_EMAIL` and `QZ_ADMIN_PASSWORD` go together. Once setup is done, the server ignores these variables, so you can remove them; take the password out of your files after the first start.
