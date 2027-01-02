---
title: What's new
description: What changed in each Quizaroni release, in plain language.
tableOfContents:
  minHeadingLevel: 2
  maxHeadingLevel: 2
---

The changes you're most likely to notice in each release, newest first. For versions before 0.13.0, see the [releases on GitHub](https://github.com/yusufaf/quizaroni/releases).

## Time to read the answer in Multiple Choice (0.13.1)

January 2027

- **See what you got wrong before you move on.** In [**Multiple Choice**](/guide/study-modes/#multiple-choice), the right answer now stays on screen after a wrong one, until you press Enter or select **Next Card**. After a right answer, the next card still comes up by itself. To move on yourself every time, turn off **Auto-Advance to Next Card** in the settings.

### Fixes in 0.13.1

- In **Multiple Choice**, Enter and the number keys keep working after you click an answer.
- Opening a note and leaving it unchanged no longer replaces a newer version from another device.
- **Save note** now closes the note instead of opening it again.
- Importing cards into a new set no longer leaves an empty card at the top.
- On phones, the options for [printing a set](/guide/import-and-export/#print-a-set) no longer run off the screen.
- PDFs now use the word you chose under **Label Terminology**, such as "Item 1" instead of "Card 1".
- If a set has become too large to save, the message now says so.

[Full list of changes in 0.13.1](https://github.com/yusufaf/quizaroni/releases/tag/v0.13.1)

## Study without an account, and a new look (0.13.0)

January 2027

- **Study public sets without an account.** Open a set from **Explore** and pick a study mode. Progress isn't saved without an account. To keep it from then on, sign in and select [**Save and study**](/guide/explore/#study-a-public-set).
- **Share a set by link, without publishing it.** Select **Share** on a set, then **Create link**. Anyone with [the link](/guide/explore/#share-a-set-by-link) can study the set, even without an account, and it stays off **Explore**. You can turn the link off at any time.
- **A new look, and a simpler set page.** Quizaroni has a new logo, fonts and colors, and a new front page. On a set's page, your due cards and the study modes are at the top. Printing, downloading and the other actions from **Control Menu** are now under **More**, and the text and background color switches are in [**Study Set Settings**](/guide/create-a-set/#edit-copy-or-delete-a-set).
- **Write math on your cards.** Select **Insert equation** in the editor and type a formula in LaTeX. It shows up [as math](/guide/create-a-set/#write-math) wherever the card does. Printed sets and downloads still show the LaTeX.
- **Learn words in another language.** Set a language for each side of a set, and [**Listen**](/guide/study-modes/#listen-to-a-word) reads the word with a voice for that language. **Type & Write** has buttons for accented letters and [lets small differences pass](/guide/study-modes/#sets-in-two-languages), such as a missing accent, unless the difficulty is **Hard**. Outside class assignments, if your answer meant the same thing, select **I was right**.
- **Bring more over from Anki.** Imports can now include [images and audio](/guide/import-and-export/#images-and-audio-from-anki), and [your review schedule](/guide/import-and-export/#your-review-schedule-from-anki), so you carry on where you left off.
- **Reviews that fit in a sitting.** **Home** shows how many cards are due, with a **Review** button. A [review session](/guide/spaced-repetition/#review-whats-due) now has at most 40 cards, unless you set **New cards per session** higher.
- **Study textbooks chapter by chapter.** Each book has a page that shows [how far you've got](/guide/textbooks/#see-how-far-youve-got) and what to study next, if your server has textbooks turned on. Chapters now include terms with equations. Anyone can read a chapter's cards and try 10 of them, but studying the whole chapter needs an account.
- **Find a card in a long set.** Type in **Search cards** on the set's page. Large sets are also much faster to open and edit, and **Matching Game** deals them in rounds of up to eight pairs.
- **Put a class's QR code on the board.** Teachers can [show it full screen, print it or download it](/guide/classes-for-teachers/#show-print-or-download-the-qr-code), if your server has classes turned on.

If you typed `\(` and `\)`, or `\[` and `\]`, around text on a card, that text now shows as math. To keep it as you typed it, [add one more backslash](/guide/create-a-set/#write-math) in front.

If you study offline, card images and audio saved before this update [have to load again](/self-host/backups-and-upgrades/#upgrading). While you're online, view the images and play the audio once.

### Fixes in 0.13.0

- On phones, the **Again** and **Easy** buttons and the study settings no longer run off the screen, and a set's page no longer scrolls sideways.
- You can move past a flashcard without rating it. **Perfect Score** now needs every card answered correctly.
- **Multiple Choice** no longer puts the right answer first or last more often than it should.
- Location and camera details are removed from images you add. [Images you added earlier](/guide/create-a-set/#add-images) may still have them.
- In the set editor, **Undo** now steps back one action at a time instead of repeating the last one, and keeps an added card that you've changed since.
- If a note can't be saved, the text you typed stays.
- The [Anki download](/guide/import-and-export/#download-a-set) opens in Anki.
- Cards you skip no longer count towards your streak, achievements and statistics.
- Changing or resetting a password now always signs out every device that used the old one.
- A class of about 30 can [sign up by email together](/guide/classes-for-teachers/#invite-students) from the school's network.
- Resetting a set's progress while offline now reaches your other devices.
- You can pause GIFs on cards. Quizaroni also follows your device's reduced motion setting in more places, and more of it works with a keyboard.
- Student lists with separate first and last name columns are read correctly.

### For people running a server: 0.13.0

- People can sign in with [Microsoft](/self-host/sign-in-providers/#microsoft) or with [your organization's own provider](/self-host/sign-in-providers/#single-sign-on-openid-connect) (OpenID Connect). Both are off until you set them up.
- If you have [`QZ_TEXTBOOKS`](/self-host/configuration/#qz_textbooks) on, anyone who can reach your server can now open the textbook pages without an account, and search engines can list some of them.
- From the admin page, you can [find, ban and delete accounts](/self-host/admin/#users) and show [your organization's name and logo](/self-host/admin/#organization).
- `quizaroni clean-photos` removes hidden details from [images added before this version](/self-host/backups-and-upgrades/#clean-images-added-before-version-0130). It's optional.
- From this version on, the server won't start on a database that a newer version has upgraded. Back up before you upgrade.

[Full list of changes in 0.13.0](https://github.com/yusufaf/quizaroni/releases/tag/v0.13.0)
