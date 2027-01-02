---
title: Admin panel and tools
description: Invite people, show your organization's name and logo, read the outbox, approve teachers, handle reports, manage users and moderate Explore and public profiles.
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

## Reports

Signed-in users can [report a public set](/guide/explore/#report-a-set). Reported sets are listed under **Reports**, with the owner, the reasons people chose and what they wrote. The page doesn't show who reported a set.

For each set, select one of these:

- **Hide** takes the set off **Explore**, stops its public link, turns off its [share link](/guide/explore/#share-a-set-by-link) and keeps its owner from publishing or sharing it again. You're asked to confirm, because only `quizaroni hide --clear` on the server undoes it.
- **Unpublish** takes the set off **Explore**, stops its public link and turns off its share link. The owner can publish it again or create a new link.
- **Dismiss** leaves the set as it is.

![A reported set with its owner, the reason “Spam or advertising”, one comment, and the Hide, Unpublish and Dismiss buttons.](../../../assets/self-host/report.png)

Each of them deletes all of the set's reports, and no history is kept. If the set is still public, or becomes public again, the same people can report it again.

**Hide all by owner** appears when the set's owner has other public sets, on **Explore** or shared by link. It takes down all the sets they have public now, in one step, and deletes the reports on those sets. Classes that use them lose access too. If the owner already took the reported set off **Explore**, or it came off because it has too few complete cards, and it has no share link, it isn't hidden and stays in the list: select **Hide** on it too. The owner can still publish other sets, within the [limits](/self-host/configuration/#qz_max_published_sets).

To undo it, run `quizaroni hide --clear <set>` for each set. The server log lists their ids: read it with `docker compose logs quizaroni`, `journalctl -u quizaroni`, or in the window the server runs in. If you might want to undo it, copy the ids right away: updating the Docker container clears its log.

If nobody has reported an account's sets, use `quizaroni hide <set> --owner` with a link to any of them. See [Command-line tools](#command-line-tools).

**Not public** next to a title means nobody can open the set's public page right now: it's off **Explore** and has no share link, or publishing is off.

To get an email when a set is reported, set [`QZ_REPORT_NOTIFY_EMAIL`](/self-host/email/#report-notices).

## Reported profiles

Shown once someone has reported a [public profile](/self-host/configuration/#qz_profiles). Each profile is listed with its reasons, what people wrote, and its username and about text, both as they were when it was reported and as they are now. A profile stays in the list after its owner turns it off or changes it. The page doesn't show who reported it.

For each profile, select one of these:

- **Take down** hides the profile. The person keeps their username, and it stays on their sets. To undo it, find the person under [**Users**](#users) and select **Allow profile again**. **Remove username** is there too, in case the name also has to go.
- **Remove username** is for an offensive name. The person's sets go back to **Anonymous** and their profile turns off. You're asked to confirm, because nothing on this page undoes it. They can't sign in with the name anymore, so tell them to use their email address. It isn't offered for admin accounts, or for accounts without an email address of their own, whose username is the only way to sign in.
- **Dismiss** leaves the profile as it is.

Each of them deletes all of the profile's reports, and no history is kept.

**Take down** and **Remove username** also block the name: once the person no longer has it, nobody can choose it, including them, even after the account is deleted. If they changed their username before you acted, an earlier name from the reports is blocked too, unless it's no longer kept for them. **Allow profile again** lifts the blocks from **Take down**, but a removed username stays blocked.

If the username changed after you opened the page, nothing happens and the page shows the new one. Check the profile again, then choose.

To get an email when a profile is reported, set [`QZ_REPORT_NOTIFY_EMAIL`](/self-host/email/#report-notices).

## Reported images

When [image search](/self-host/configuration/#qz_image_search) is on, signed-in users can [report an image](/guide/create-a-set/#search-free-images) it finds. A report hides the image from image search on your server at once, and nobody can add it to a card. Images waiting for a decision come first under **Reported images**, oldest first. The page shows no preview and doesn't say who reported an image. The link opens the image's page on Wikimedia Commons, which can be explicit.

For each image, select one of these:

- **Keep hidden** confirms the report.
- **Show again** brings the image back, unless the [image filter](/guide/create-a-set/#search-free-images) hides it anyway. New reports on it change nothing: people are told an admin has already checked it.

Images you've decided on stay in the list, so you can change your mind with **Show again** or **Hide**. The list shows up to 200 images that are waiting and the 200 you decided on last. Cards that already use a reported image keep it.

To get an email when an image is reported, set [`QZ_REPORT_NOTIFY_EMAIL`](/self-host/email/#report-notices).

## Organization

Show whose server this is, such as a school or district. The name and logo appear beside the Quizaroni logo when the window is wide enough, in the menu on phones, and on the login, sign-up, password and class join pages. Anyone who can open the site can see them, signed in or not.

1. Under **Organization**, enter an **Organization name** of up to 60 characters.
2. Optionally, select **Choose logo** and pick a PNG, JPEG or WebP image. SVG files don't work. Large images are shrunk for you.
3. Check the preview for the light and dark themes, then select **Save**.

![The Organization section with a school’s name and logo filled in, and a preview of both in the light and dark themes.](../../../assets/self-host/organization.png)

Use the version of the logo made for light backgrounds, because dark themes put it on a white background. A square or wide logo with little empty space around it is easiest to read.

A logo needs a name. To go back to showing only Quizaroni, select **Remove logo** if there is one, clear the name and select **Save**.

## Users

**Users**, at the bottom of the page, lists everyone with an account, newest first: their name, username, email, when they joined, how they sign in, and how many study sets they have. It doesn't show what's in their sets. To find someone, type part of a name, email or username in **Search name, email or username**.

Student accounts that a teacher created have no email of their own, so none is shown.

### Ban an account

1. Select **Ban** next to the person. Admin accounts don't have this button.
2. **Also hide their public sets** is ticked. These are the sets on **Explore** and the ones shared by link. Clear it to leave them as they are.
3. Select **Ban**.

They're signed out everywhere at once and can't sign in, with a password or with a [sign-in provider](/self-host/sign-in-providers/). After entering the right password, they see a message that the account is banned and to contact you. Their account, study sets and classes are kept, and their Google Drive backups pause.

To let them back in, select **Unban**. Sets you hid stay hidden: bring each one back with `quizaroni hide --clear`, using the ids in the server log.

A ban applies to the account, not the person. If registration is open or they have an invite, they can sign up with another email address. The same goes for another account at a [single sign-on](/self-host/sign-in-providers/#who-gets-an-account) provider that's allowed to create accounts.

### Delete an account

1. Select **Delete** next to the person. Admin accounts don't have this button.
2. Read what will be deleted. If they own classes, those classes are deleted too, with every student's results.
3. Enter **Your admin password**, then select **Delete**. If your own account has no password, you need to have signed in within the last 10 minutes instead.

This deletes the account, its study sets with their images and audio, and its progress. It can't be undone. Study sets assigned in another teacher's class go to that class's owner, so students keep their results.

Some things stay:

- A copy of the person's sets can remain in their own browser until they clear the site's data there.
- Copies that other people saved of their public sets.
- Your backups, until you replace them.

The person can create a new account if registration is open or they have an invite, even if they were banned. To keep an account out, ban it instead.

The server log keeps a line for each ban, unban and deletion, and for each profile you take down, allow again or remove the username of, with your account id and theirs.

## Command-line tools

The server program has a few admin commands for moderating Explore. They're safe to run while the server is running. Pass the same data directory as the server, or run them in its container:

```sh
quizaroni feature <set>     # show a listed set at the front of Explore's Featured row
quizaroni feature --clear <set>
quizaroni unpublish <set>   # make a set private: off Explore, and its share link turned off
quizaroni hide <set>        # take a set down: as unpublish, and its owner can't publish or share it again
quizaroni hide --clear <set>
quizaroni hide <set> --owner  # take down every public set of that set's owner, and print their ids
```

`<set>` is a study set id, its public link or its share link. Both links look like `https://<host>/view/...`.

`unpublish` and `hide` also delete the set's [reports](#reports), as the buttons on the admin page do.

They change the stored state, so they work while publishing is off ([`QZ_PUBLISH`](/self-host/configuration/#qz_publish)); the change shows once it's back on.

With Docker Compose, prefix them with `docker compose exec quizaroni`, for example `docker compose exec quizaroni quizaroni hide <set>`. With the binary, use its file name, such as `./quizaroni-linux-x64 hide <set>`.

`quizaroni clean-photos` removes the location and other hidden information from images added before version 0.13.0. Unlike the commands above, it needs the server stopped and a backup: see [Clean images added before version 0.13.0](/self-host/backups-and-upgrades/#clean-images-added-before-version-0130).

`quizaroni healthcheck` exits with 0 when the server on this machine is healthy, and 1 otherwise. The Docker image uses it as its health check.
