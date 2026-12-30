---
title: What's new
description: What changed in each Quizaroni release, in plain language.
tableOfContents:
  minHeadingLevel: 2
  maxHeadingLevel: 2
---

The changes you're most likely to notice in each release, newest first. For versions before 0.13.0, see the [releases on GitHub](https://github.com/yusufaf/quizaroni/releases).

## Study without an account, and a new look (0.13.0)

December 2026

- **Study public sets without an account.** Open a set from **Explore** and pick a study mode. Progress isn't saved without an account. To keep it from then on, sign in and select [**Save and study**](/guide/explore/#study-a-public-set).
- **A new look.** Quizaroni has a new logo, fonts and colors, and a new front page.
- **Hear words in their own language.** Set a language for each side of a set, and [**Listen**](/guide/study-modes/#listen-to-a-word) reads the word with a voice for that language.
- **Bring more over from Anki.** Imports can now include [images and audio](/guide/import-and-export/#images-and-audio-from-anki), and [your review schedule](/guide/import-and-export/#your-review-schedule-from-anki), so you carry on where you left off.
- **Reviews that fit in a sitting.** **Home** shows how many cards are due, with a **Review** button. A [review session](/guide/spaced-repetition/#review-whats-due) now has at most 40 cards, unless you set **New cards per session** higher.
- **Study textbooks chapter by chapter.** Each book has a page that shows [how far you've got](/guide/textbooks/#see-how-far-youve-got) and what to study next, if your server has textbooks turned on. Anyone can read a chapter's cards, but studying them needs an account.
- **Find a card in a long set.** Type in **Search cards** on the set's page. Large sets are also much faster to open and edit, and **Matching Game** deals them in rounds of up to eight pairs.
- **Put a class's QR code on the board.** Teachers can [show it full screen, print it or download it](/guide/classes-for-teachers/#show-print-or-download-the-qr-code), if your server has classes turned on.

If you study offline, card images and audio saved before this update [have to load again](/self-host/backups-and-upgrades/#upgrading). While you're online, view the images and play the audio once.

### Fixes in 0.13.0

- On phones, the **Again** and **Easy** buttons and the study settings no longer run off the screen.
- You can move past a flashcard without rating it. **Perfect Score** now needs every card answered correctly.
- **Multiple Choice** no longer puts the right answer first or last more often than it should.
- Location and camera details are removed from images you add. [Images you added earlier](/guide/create-a-set/#add-images) may still have them.
- In the set editor, **Undo** now steps back one action at a time instead of repeating the last one.
- Resetting a set's progress while offline now reaches your other devices.
- Quizaroni follows your device's reduced motion setting in more places, and more of it works with a keyboard.
- Student lists with separate first and last name columns are read correctly.

### For people running a server: 0.13.0

- You can [find, ban and delete accounts](/self-host/admin/#users) from the admin page.
- `quizaroni clean-photos` removes hidden details from [images added before this version](/self-host/backups-and-upgrades/#clean-images-added-before-version-0130). It's optional.
- From this version on, the server won't start on a database that a newer version has upgraded. Back up before you upgrade.

[Full list of changes in 0.13.0](https://github.com/yusufaf/quizaroni/releases/tag/v0.13.0)
