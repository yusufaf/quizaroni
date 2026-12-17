---
title: Admin panel and tools
description: Invite people, read the outbox, approve teachers and moderate Explore.
sidebar:
  label: Admin panel
  order: 9
---

The instance admin is the account created during [setup](/self-host/setup/). Signed in as the admin, open the profile menu and select **Admin**.

## Registration invites

On an invite-only server, people need an invite link to create an account.

1. Under **Registration invites**, optionally enter an email. Leave it empty for a link anyone can use. With an email, the invite works once, for that email only.
2. Choose how long it lasts under **Expires in** and how many accounts can use it under **Max uses**.
3. Select **Create invite**, then copy the link. It's shown only once.

With [email](/self-host/email/) set up and an email entered, Quizaroni also sends the invite. Without email, share the link yourself.

To stop an invite from working, select **Revoke** next to it.

## Outbox

Without SMTP, password-reset and invite messages wait in the **Outbox**: copy a link and send it to the person yourself. With SMTP, the outbox keeps only messages that failed to send.

## Teacher requests

Shown when [classes are on](/self-host/configuration/#qz_classes). People who asked to be teachers are listed here. **Approve** lets them create classes; **Decline** turns the request down.

## Command-line tools

The server program has a few admin commands for moderating Explore. They're safe to run while the server is running. Pass the same data directory as the server, or run them in its container:

```sh
quizaroni feature <set>     # show a listed set at the front of Explore's Featured row
quizaroni feature --clear <set>
quizaroni unpublish <set>   # take a set off Explore; its owner can publish it again
quizaroni hide <set>        # take a set down: off Explore and its link, and its owner can't republish it
quizaroni hide --clear <set>
```

`<set>` is a study set id or its public link, `https://<host>/view/<id>`.

They change the stored state, so they work while publishing is off ([`QZ_PUBLISH`](/self-host/configuration/#qz_publish)); the change shows once it's back on.

With Docker Compose, prefix them with `docker compose exec quizaroni`, for example `docker compose exec quizaroni quizaroni hide <set>`. With the binary, use its file name, such as `./quizaroni-linux-x64 hide <set>`.

`quizaroni healthcheck` exits with 0 when the server on this machine is healthy, and 1 otherwise. The Docker image uses it as its health check.
