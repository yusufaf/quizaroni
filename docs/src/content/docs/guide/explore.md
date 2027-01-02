---
title: Explore and save sets
description: Find public study sets, save copies to your own library, and share your own sets on Explore or by link.
sidebar:
  order: 6
---

:::note
Community sets in **Explore**, publishing and share links are available when your server has publishing turned on, which is the default. Admins: see [`QZ_PUBLISH`](/self-host/configuration/#qz_publish).
:::

**Explore** lists study sets that people have [made public](#publish-a-set). You can browse it, and [study the sets](#study-a-public-set), without an account.

## Find sets

1. Select **Explore** in the top bar.
2. Type in **Search public sets**, or pick a subject under **Community**, such as **Languages** or **Science**.
3. Select a set to open it.

**Featured** shows sets the server's admin picked.

When you're signed in, **For you** at the top picks up where you left off: sets you studied recently, your favorites, cards **Due for review**, and your streak.

If your server has [language courses](/guide/textbooks/#language-courses), **Learn a language** links to them.

While you search, **For you**, **Learn a language** and **Featured** are hidden, so the results sit right under the search field.

![Explore, with For you at the top, the search field at the right, and public sets under Community with a button for each subject.](../../../assets/guide/explore.png)

## Study a public set

Without an account, open the set and pick a mode under **Study this set**: **Flashcards**, **Multiple Choice**, **Matching Game** or **Type & Write**. Your progress isn't saved: it's gone once you finish, or close or reload the page. **Review Due** needs an account, because it works from your saved progress.

When you're signed in, select **Save and study** on the set. You get your own copy, which opens with every [study mode](/guide/study-modes/).

![The page of a public set, with its author, Save, Report, and Save and study.](../../../assets/guide/public-set.png)

If the author has a [public profile](/guide/public-profile/), their name on the set is a link to it. There you'll find all their public sets.

To keep your progress on a set you studied without an account, [create an account](/guide/getting-started/#create-an-account) or sign in from the set's page. You come back to the set, where you can select **Save and study**. Your progress counts from then on.

## Save a set

Select **Save** on a public set, or on its card in **Explore**. You get your own copy in your library, which you can edit and study with your own progress. You'll see **Saved to your library**.

The copy is separate from the original. Later changes the author makes don't reach it, and labels and notes aren't copied.

If you're not signed in, **Save** takes you to sign in first. You then come back to the set, and it's saved for you. **Open in your library** opens your copy.

## Report a set

If a public set is spam, offensive or otherwise shouldn't be there, tell the people who run the server.

1. Open the set and select **Report**, or select the flag on its card in **Explore**.
2. Under **What's wrong?**, choose a reason.
3. Add anything that helps under **Details (optional)**.
4. Select **Send report**. You'll see **Report sent**, and the button changes to **Reported**.

The set's owner isn't told who reported it. You can't report your own sets, and reporting a set again before the admin has looked at it changes nothing.

If you're not signed in, **Report** takes you to sign in first. Come back to the set and select **Report** again afterwards.

A public set that one of your classes also shares with you opens as a class set, without the **Report** button. Report it from its card in **Explore** instead.

## Publish a set

Publishing puts one of your sets in **Explore** and gives it a public link.

1. Open the set and select **More**, then **Publish to Explore**.
2. Under **Subject**, choose the subject that fits it best.
3. Check **Shown as**. That's your username, or **Anonymous** if you don't have one.
4. Select **Publish**. You'll see that the set is on **Explore**.

If you never had a [public profile](/guide/public-profile/), the dialog then offers **Set up public profile**. Select **Close** to skip it.

A set needs a **Subject** and at least 4 cards with both a term and a definition before you can publish it. Anyone can find a published set in **Explore** and search engines. Your notes and labels stay private.

To share the public link, select **Share** on the set, then **Copy link** next to **Public link**.

If you save the set with fewer than 4 cards that have both a term and a definition, it comes off **Explore** and you'll see a message that starts **Removed from Explore**. Add cards and publish it again.

A set can't be on **Explore** if it has cards under both CC BY-SA 4.0 and CC BY-NC-SA 4.0, because the two licenses can't be combined. Quizaroni won't publish it, and takes it off **Explore** if you add such cards later. Credits can't be removed, so keep cards under these two licenses in separate sets.

To change the subject or take the set off **Explore**, select **More**, then **Manage publishing**. Choose a new **Subject** and select **Save subject**, or select **Unpublish**. If the set also has a [share link](#share-a-set-by-link), that keeps working, and a message says so.

There's a limit to how many sets you can have on **Explore** at once, set by the server's admin, and you can publish at most 20 sets an hour. If you reach either limit, the set stays private and a message tells you what to do. Editing a published set or changing its **Subject** doesn't count toward either limit. A set that came off **Explore** for any reason counts as new when you publish it again.

If the server's admin took a set down, it can't be published or shared by link again.

## Share a set by link

A share link opens a set for anyone who has it, without putting the set on **Explore** or in search engines. The set doesn't need a **Subject** or a minimum number of cards.

1. Open the set and select **Share**.
2. Select **Create link**.
3. Select **Copy link** next to **Share link**, and send it to the people you choose.

![The Share dialog with a share link, the Copy link button beside it, and Turn off link at the bottom.](../../../assets/guide/share.png)

Anyone with the link can see the cards, their images and your username, [study the set](#study-a-public-set) and save a copy, even if someone else passed the link on to them. Your notes and labels stay private.

To stop sharing, select **Share**, then **Turn off link**. That link never works again, and neither do the images it showed. If you create a link again, it's a different one, so this is also how you replace a link that reached too many people. Copies that people already saved stay theirs.

A share link and **Explore** are separate. You can create a link for a set that's on **Explore**, and it keeps working if the set comes off **Explore**, whether you unpublish it or it has too few complete cards. To make such a set private, unpublish it and turn off its link.

As with publishing, a set with cards under both CC BY-SA 4.0 and CC BY-NC-SA 4.0 can't be shared by link. If you add such cards to a set that has a link, the link is turned off and you'll see a message that starts **Link turned off**.

## Open a shared link

A public link or share link has the form `/view/...`. Anyone with the link can see the set's cards and [study it](#study-a-public-set), even without an account. If the set isn't public any more, or its owner turned the link off, the page says **This set isn't available**.
