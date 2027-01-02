---
title: Sets from textbooks
description: Study free open textbooks chapter by chapter, and see how far you've got.
sidebar:
  order: 3.5
---

:::note
Available when your server has textbooks turned on. Admins: see [`QZ_TEXTBOOKS`](/self-host/configuration/#qz_textbooks).
:::

[OpenStax](https://openstax.org/) publishes free college textbooks. Quizaroni can turn the key terms at the end of a chapter into a study set, with each term on one side and its definition on the other.

## Study a chapter

Anyone can open the textbook pages from **Explore** and read a chapter's cards. To try a chapter, select **Try 10 cards** on its page. Nothing you do there is saved. To study the whole chapter, you need an account.

1. Select **Browse textbooks** on **Explore**. If you're signed in and don't have any sets yet, it's called **Start from a textbook**. **Textbooks** on **Home** and **Browse textbooks** on the import page go to the same place.
2. Find your book. Type part of its title into **Search books**, or select a subject.
3. Select the book, then a chapter. The chapter's page lists its cards.
4. Select **Study**. If you don't have a set for the chapter yet, this makes one. It opens in [**Review Due**](/guide/study-modes/#review-due), which starts with a few new cards instead of the whole chapter.

To send someone to a chapter, select **Copy link** on its page. They can read its cards without an account. They can also try the first 10. After the last one they can select **Create a free account** or **Login**, and the chapter's set is made and opens as soon as they're signed in. The link to log in above the chapter's cards does the same.

## See how far you've got

The book's page shows each chapter's progress, such as "41 of 88 cards studied · 12 due". A check mark means you've studied every card in the chapter.

- **Continue** opens the chapter you studied last while it has new or due cards, then the next one with new cards. Before you've studied anything, it says **Start**.
- **Review … due cards** appears when another chapter has cards due. It opens the one with the most in **Review Due**.
- When nothing is new or due, the page says when your next review is.

![The page for Biology 2e. Chapter 1 has a check mark, chapter 2 says 30 of 71 cards studied, and Continue opens chapter 2.](../../../assets/guide/textbook-progress.png)

You can study the chapters in any order. When a review leaves nothing to do in a chapter, **Next: …** opens the one after it. After the last chapter, **Back to …** opens the book. A chapter's set also says which chapter it is, with a link back to the book.

A set still counts for its chapter if you rename it, change some of its cards or save it from someone else. If you have several sets for a chapter, the page shows the one you studied last. A set that combines several chapters doesn't count for any of them.

If the page says **Couldn't load your progress.**, select **Try again**.

## Add several chapters at once

1. On the book's page, select **Add several chapters**.
2. Tick the chapters you want. **Select all chapters** ticks every one. To see a chapter's cards first, select **Preview** next to it.
3. Select **Continue** and check the list under **New sets**.
4. Select **Create set**. With more than one set, the button says how many, for example **Create 3 sets**.

Each chapter becomes its own set, named after the book and the chapter, such as "Biology 2e, Ch. 4: Cell Structure". The sets also get the book's title as a label, so you can find them together on **Home**. To study several chapters at once, [combine their sets](/guide/create-a-set/#combine-sets).

They're ordinary sets after that: edit the cards, add your own and study them in any mode.

### If you already have a chapter

The chapter says **Already in your sets**, even if you've renamed its set. If you tick it anyway, it's left out unless you choose **Import as copy** in the last step.

## Language courses

Some books are language courses. Their chapters are lessons, and each lesson is a list of words with their translations.

- On **Explore**, **Learn a language** has a button for each course. Courses in French, German, Italian and Spanish show a flag.
- The lesson's page shows both languages side by side. Select the speaker button next to a word to hear it. It uses your device's voices, so you may need to [add one](/guide/add-a-voice/).
- The set you make already has its **Term language** and **Definition language**, so [Type & Write](/guide/study-modes/#sets-in-two-languages) checks your answers by language.
- Everything else works as it does for chapters. The buttons say lesson instead, such as **Add several lessons**.

![A lesson of a Spanish course. Each Spanish word has a speaker button, with its English translation beside it.](../../../assets/guide/textbook-lesson.png)

The words and translations are the book's own. Entries that don't work as cards, such as unfinished sentences, are left out, and the course's page says how many. The [AI assistant](/guide/ai-assistant/) works with these sets.

### Phrasebooks

A travel phrasebook from [Wikivoyage](https://en.wikivoyage.org/wiki/Phrasebooks) is a language course too, with a lesson for each of its sections. Its pages say **Written by Wikivoyage volunteers. Not checked by a teacher.** Check a phrase somewhere else before you rely on it.

Phrasebooks are licensed [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), which can't be combined with the license of most OpenStax books. Keep their cards in separate sets: a set with both [can't be published or shared by link](/guide/explore/#publish-a-set).

## What's missing

- **Some books.** A few OpenStax books have no glossary Quizaroni can use. When you search for one, the page says so. You can still [import](/guide/import-and-export/) or [create](/guide/create-a-set/) your own cards for it.
- **A few terms with images or special formatting.** Cards can't show these, so they're left out. The book's page says how many.
- **Terms with equations, in sets you made before.** Quizaroni used to leave these out. A set you already have doesn't gain them. To get them, tick the chapter again and choose **Import as copy** in the last step.

## The credit to the book

The books are free to reuse as long as they're credited, so a set made from one names the book and links to it. The credit stays when you edit, copy, combine or [download](/guide/import-and-export/#download-a-set) the set, and you can't remove it.

You can [publish these sets to Explore](/guide/explore/#publish-a-set). Most OpenStax books are licensed [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), which doesn't allow commercial use, and the whole set is shared under the book's license.

The [AI assistant](/guide/ai-assistant/) is off for sets from OpenStax books, because OpenStax doesn't allow its books in AI tools.

Quizaroni isn't affiliated with or endorsed by OpenStax or any other publisher of these books.
