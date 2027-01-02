---
title: Spaced repetition
description: How Quizaroni decides which cards are due, and how to review them each day.
sidebar:
  order: 5
---

Spaced repetition shows you a card again just before you'd forget it. Cards you know well come back after longer and longer gaps. Cards you miss come back soon.

Quizaroni schedules cards with FSRS, a method Anki also offers.

## How cards get scheduled

Every time you answer a card in any study mode, Quizaroni works out when to show it next.

- In **Flashcards** you grade yourself: **Again**, **Hard**, **Good** or **Easy**. Each button shows the gap it would give, such as 3d for three days.
- In **Multiple Choice** and **Type & Write**, a right answer counts as remembered and a wrong one as forgotten. In **Type & Write**, using hints counts as remembering it less well. An answer that's right with a note, or that you mark as right yourself, counts as **Good** at best.
- In **Matching Game**, each pair you match counts as remembered.

Gaps are always whole days. A card you get wrong comes back tomorrow, not later in the same session.

## Review what's due

1. Open a set. **Study this set** at the top shows how many cards are due and how many are new.
2. Select **Review … cards** (the number is how many this session has). You get due cards first, the most overdue ones at the front, then new cards.
3. When the session is done, you'll see how many cards are still to do. Select **Study 40 more** (or however many come next) to keep going, or **Back to Set** to stop.
4. When nothing is left, you'll see **All caught up!**. The set's page then says when the next cards are due.

![Study this set at the top of a set's page: 3 cards due, 2 new cards, the Review 5 cards button, and Card mastery.](../../../assets/guide/study-panel.png)

A session has at most 40 cards, so coming back after a break doesn't mean hundreds in one go. The rest stay due for the next session.

The number of new cards per session is 20. Change it with **New cards per session** in the [study settings](/guide/study-modes/#study-settings). If you set it above 40, a session can hold that many cards.

**Home** shows how many cards are due in each of your sets, and the total above the list. **Review** next to the total opens the set with the most cards due. **Explore** has the same button, under **Due for review**.

![The top of Home: 5 cards due across 2 sets, the set with the most due, and the Review button.](../../../assets/guide/home-due.png)

Sets shared with you in a class aren't counted there. Open the class set to see its due cards on the **Review Due** tile.

## Bring your schedule from Anki

If you've been reviewing cards in Anki, you can carry on where you left off instead of starting every card as new.

1. In Anki, tick **Include scheduling information** when you export an **Anki Deck Package**. An **Anki Collection Package** always includes it.
2. In Quizaroni, select **Import** and drop the file there.
3. Tick **Keep my Anki review schedule**. Quizaroni says how many cards will be due today.
4. Select **Create set**, or **Create 2 sets** (the number matches your file).

Each card keeps its next review date. Cards you never studied in Anki stay new. The [import guide](/guide/import-and-export/#your-review-schedule-from-anki) has the details.

## Card mastery

On a set's page, **Card mastery** shows how many of the set's cards are new, learning and mastered. A card counts as mastered once Quizaroni expects you to remember it for three weeks or more.

## Start over

To forget all progress on a set, open its page, select **More**, then **Reset study progress**. Every card counts as new again. This can't be undone, and other sets aren't affected.

## Progress on several devices

Your progress is saved on the device you study on, and synced to your account when you're online. If you studied the same card on two devices, the most recent answer wins.

If Quizaroni is already open on one device, it picks up what you studied on another when you come back to it, and about once a minute while you keep it open. You don't need to reload the page.
