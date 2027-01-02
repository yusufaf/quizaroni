---
title: Create a study set
description: Make a set of cards, add images, audio and labels, and edit, copy or combine sets.
sidebar:
  order: 2
---

A study set is a list of cards. Each card has a **Term** and a **Definition**.

## Make a set

1. Select **Create Study Set** in the top bar.
2. Enter a **Title**. It's the only required field. Add a **Description** if you like.
3. Fill in the first card's **Term** and **Definition**. Select **Add Card** at the bottom of the list for more, or **Add card below** on a card to insert one after it.
4. Select **Save Changes**.

Quizaroni doesn't save as you type: changes are kept only when you select **Save Changes**. After saving, the set's page opens.

![The set editor: title, description, labels and languages at the top, then Card 1 with its term and definition. Save Changes is at the top right.](../../../assets/guide/editor.png)

Saving needs a connection. If a save doesn't go through, Quizaroni says so and keeps your changes in the editor: keep the page open and select **Save Changes** again once you're back online. If Quizaroni can't load the latest version of a set, a notice above the editor says the cards may be out of date. Select **Retry** to load it again. If you've already made changes, the editor keeps showing your version, and saving combines it with the latest one.

Select **Back to Home** to leave a new set or **Back to Viewing Study Set** to return to an existing one. If you have unsaved changes, Quizaroni asks first. Select **Keep editing** to go back to your changes, or **Discard changes** to leave without them. Reloading or closing the tab shows your browser's own warning instead, in browsers that show one.

If the set was changed in another window or on another device while you were editing, saving keeps the changes from both. If the same card, the title, the description or the order of the cards was changed in both places, Quizaroni shows both versions and asks which to keep: select **Keep my version** or **Keep the other version**. Your choice applies to everything listed. Select **Cancel** to go back to editing without saving.

Have the cards somewhere else already? [Import them](/guide/import-and-export/) instead of typing.

## Work with cards

Each card has buttons for:

- **Drag to reorder**: drag the handle to move the card.
- **Change card text color** and **Change card background color**: see [Color a card](#color-a-card).
- **Swap term and definition**.
- **Duplicate**, and **Delete this card**.

![Card 1 in the editor. The drag handle is at the left, and the color, swap, duplicate and delete buttons are at the right.](../../../assets/guide/card-buttons.png)

Above the list, **Swap All** swaps the term and definition of every card, and **Reverse Cards** reverses their order. Images and audio move with their side of the card. To undo either one, select it again.

Quizaroni marks cards that look like copies of another card, such as **Duplicate of card 3**.

Under **Advanced** you can add several blank cards at once, clear all empty cards, or reverse the cards. A card with an image or audio isn't empty, even without text.

### Undo adding or deleting a card

Press **Ctrl+Alt+Z** to undo one addition or deletion at a time, most recent first. An added card stays if you've changed it, for example by typing a definition or adding an image.

Undo also keeps a card while an image or audio file is uploading to it. If the upload fails and the card is still blank, press **Ctrl+Alt+Z** again to remove it.

Dragging a card or choosing **Reverse Cards** in the toolbar keeps the new order. Undo restores a deleted card after its previous neighbor, or before the next one if it was first.

Duplicating a card, swapping sides (including **Reverse all cards** under **Advanced**), importing cards, adding several blank cards at once, or clearing empty cards starts a new undo history. The shortcut won't reach back past those changes.

## Color a card

Select **Change card text color** or **Change card background color** on the card. Then either:

- Choose one of your **Named colors**. The ones you used last on this device come first, and a check mark shows the card's current color.
- Mix a color in the picker, or type its hex code.

The picker stays open so you can compare colors. Press Escape or select outside it to close it.

![The color picker on a card. Two named colors, Transport and Organelles, are above the color field and the hex code.](../../../assets/guide/card-color.png)

To use a color again on other cards, select **Save as a named color**, give it a name and select **Create Named Color**. Close the dialog, and the new color is at the top of the list. **Manage** lets you rename, change or delete your named colors. Cards you already colored keep their color.

**Remove color** takes the color off the card. **Show color in the editor** shows or hides it while you edit, and doesn't change what is saved.

On the set's page, colors are hidden until you turn them on: select **More**, then **Study Set Settings**, and under **Cards** set **Text Color** and **Background Color** to **Enabled**.

## Write math

Put a formula between `\(` and `\)`, written in LaTeX, and Quizaroni shows it as math wherever the card appears. Put it between `\[` and `\]` to give it a line of its own.

| You type | You get |
| --- | --- |
| `\(x^2 + y_1\)` | x² + y₁ |
| `\(\frac{a}{b}\)` | a fraction |
| `\(\sqrt{x + 1}\)` | a square root |
| `\[\sum_{k=1}^{n} k\]` | a sum, on its own line |

Select **Insert equation** next to **Term** or **Definition** to add the `\(` and `\)` for you, with the cursor between them. If you select text first, it goes inside. A **Preview** under the box shows how the card will look.

<figure>
  <video controls muted loop playsinline preload="none" width="1440" height="1102" poster="/clips/equation.webp" src="/clips/equation.mp4" aria-label="Insert equation adds the two markers, a fraction is typed between them, and the Preview shows it as math."></video>
  <figcaption>Clip, no sound: inserting an equation and typing a fraction.</figcaption>
</figure>

[KaTeX's list of functions](https://katex.org/docs/supported.html) shows what else you can write. If a card shows your LaTeX instead of math, there's a mistake in it, such as a missing `}`.

- A formula on its own line that is too wide for the card scrolls sideways.
- Dollar signs don't start math, so a card can say "costs $5, sells for $10".
- To show a formula's LaTeX instead of math, type one more backslash in front, as in `\\(x^2\)`.
- Lists, previews and text read aloud use a one-line version, such as a/b for a fraction.
- Printed sets, PDFs and downloads keep the LaTeX as you typed it.

## Add images

Select the image button next to a card's **Term** or **Definition** and pick a picture, or drag an image onto the box. If the button opens a menu, select **Upload image** first. PNG, JPEG, GIF and WebP work, up to 25 MB each.

A card with a GIF has a **Pause animations** button, which stops every GIF until you select **Play animations** or reload the page. If your device is set to reduce motion, GIFs start paused.

Quizaroni removes the location, camera details and other hidden information from an image when you add it. Images added before version 0.13.0 may still have them, unless the person who runs your server has [cleaned them](/self-host/backups-and-upgrades/#clean-images-added-before-version-0130). To remove them yourself, delete the image and select **Save Changes**, then select **Edit** and add the image again. HDR JPEG photos are stored as standard photos, so they can look less bright on an HDR screen.

:::note
Save a new set once before adding images or audio. Select **Save Changes**, then **Edit**, then add them.
:::

Your server may limit how much storage for images and audio, and how many sets, each account has. If the app says there isn't enough storage left, remove an image or audio clip from a card and select **Save Changes**, or delete a set. Admins: see [Limits](/self-host/configuration/#limits).

### Search free images

:::note
Available when your server has image search turned on. It's off by default. Admins: see [`QZ_IMAGE_SEARCH`](/self-host/configuration/#qz_image_search).
:::

1. Select the image button next to **Term** or **Definition**, then **Search free images**.
2. Check the words in **Search for**, which starts with the card's term, and select **Search**. To find only moving images (GIFs), turn on **Animated only**. It works best for science, math and computing.
3. Select an image to add it to the card. **Load more** shows more results, and **Source** opens an image's page on Wikimedia Commons.

The images come from Wikimedia Commons, and their licenses let you use them for free. Many ask you to name the author, so Quizaroni shows the license and author under the image, and the full credit when you open it. Printed sets list the credits too.

Quizaroni leaves out images that Wikimedia Commons labels as sexual or as photos of nudity, and photos labelled as showing corpses or mutilation. Paintings, sculptures, diagrams, and pictures of wounds and diseases still show up. The filter goes by an image's title, description and categories, not by looking at the image, so a badly labelled one can get through, and a harmless one is sometimes left out. An image without any useful labels is left out too. Searches for adult images only aren't sent at all.

When images were left out, the search says **Some images were hidden because they may not suit everyone.** When nothing is left to show and there are no more results to load, it says **No images to show for this search. Try other words.**

To report an image that shouldn't be there, select **Report** under it, then **Report** again to confirm. It disappears from image search for everyone on your server until an admin has looked at it. Cards that already use the image keep it.

The **Source** link opens Wikimedia Commons, which isn't filtered. Your search words go to Wikimedia through your Quizaroni server, and your browser loads the previews from Wikimedia.

## Add audio

Add a recording of a word or phrase, and Quizaroni can play it while you study. Save a new set once first, as for images.

To add a file, select the audio button next to a card's **Term** or **Definition**, then **Upload audio**. You can also drag the file onto the box. MP3, M4A, OGG and WAV work, up to 25 MB each. If Quizaroni says a file can't be used, save it as an MP3 or WAV file and try again.

To record with your microphone:

1. Select the audio button, then **Record**.
2. Select **Start recording**. If your browser asks, allow it to use the microphone.
3. Say the word or phrase, then select **Stop recording**. A recording can be up to one minute long.
4. Listen to it. Select **Record again** to replace it, or **Add to card** to keep it.

If the button uploads a file without offering **Record**, your browser can't use the microphone here. Browsers allow it only on `https://` addresses and on the computer that runs the server. Admins: see [HTTPS](/self-host/https/).

Recording hasn't been tested on an iPhone or iPad yet. If it doesn't work on yours, upload a file instead.

:::caution
Anyone who can open the set can hear its audio. Copies that people save keep it, even if you delete it from your set.
:::

[Publishing a set](/guide/explore/#publish-a-set) still needs text on both sides of at least four cards. Audio doesn't count as text.

## Labels and categories

- **Labels** tag whole sets, so you can group them on your home page. Type a label in **Labels** and press Enter.
- **Categories** tag single cards inside a set. On the set's page, the tabs above the cards filter by category, and study modes then use only those cards.

<figure>
  <video controls muted loop playsinline preload="none" width="1440" height="1102" poster="/clips/category-tabs.webp" src="/clips/category-tabs.mp4" aria-label="Selecting the Transport tab, then Organelles, changes the cards listed and the number on the Review button."></video>
  <figcaption>Clip, no sound: choosing a category tab, which also changes what you study.</figcaption>
</figure>

### Browse sets by label

1. On your home page, select **Folder View**, the last of the view buttons above your sets. Each label has a folder, and sets without a label are in **Unlabeled**.
2. Select a folder to see its sets. A set with several labels is in each of those folders.
3. Select **All folders** to go back.

### Label several sets at once

1. On your home page, select **Table View** and tick the sets.
2. Select **Assign Labels**.
3. Under **Select Labels**, pick the labels, then select **Assign Labels**. The sets keep the labels they already have.

To take a label off one set, select **Edit** on its page and remove it from **Labels**.

## Set the languages

If a set is for learning a language, say which language each side is in. Quizaroni then reads each side aloud with a voice for that language.

1. Open the set and select **More**, then **Study Set Settings**. You can also select **Edit** and look under **Labels**.
2. Under **Term language** and **Definition language**, pick the languages. Choose **Not set** to clear one.

In the editor, select **Save Changes** to keep them. In **Study Set Settings** they're saved right away.

![Studyset Settings with Term language set to Spanish and Definition language set to English.](../../../assets/guide/set-languages.png)

Your own [**Text-to-Speech Voice**](/guide/profile-and-settings/) is used when it speaks the language. Otherwise Quizaroni picks one of your device's voices that does. If there's none, it uses your usual voice. Text in parentheses, such as "dormir (o-ue)", isn't read aloud on a side that has a language.

If the two languages are different, the study modes also get a [**Listen**](/guide/study-modes/#listen-to-a-word) button. It never uses a voice for another language. [Type & Write](/guide/study-modes/#sets-in-two-languages) also checks typed answers by language, with accents and articles in mind.

**Swap All** in the editor swaps the languages too. People who save a copy of your set get its languages.

## Search within a set

Open a set and type in **Search cards** to find a word in a term or definition. The search ignores capitalization and works in both the list and the grid. If you select a tab, only matching cards in that tab appear. Select **Clear search** to see all the cards in the current tab again.

## Mark cards as important

On the set's page, select the star on a card (**Mark as important**). The **Important** tab then shows only those cards, and study modes opened from that tab use only them.

## Edit, copy or delete a set

On the set's page, select **Edit** to change the title, cards and labels. Select **More** for:

- **Duplicate Study Set**: make a copy.
- **Delete Study Set**: delete the set. This can't be undone. A set that's assigned in a class can't be deleted; see [Delete an assigned set](/guide/classes-for-teachers/#delete-an-assigned-set).
- **Study Set Settings**: rename **Term** and **Definition** for this set, for example to **Question** and **Answer**, set the languages, and choose how the set's page shows card numbers, colors and notes. **Content Only** shows just the text of each card, without its number, labels and buttons. Select the help icon next to a setting to see what it does.

![The More menu on a set's page, from Download and Duplicate Study Set down to Delete Study Set.](../../../assets/guide/set-menu.png)

To share a set with everyone, [publish it to Explore](/guide/explore/#publish-a-set). To share it only with people you choose, [create a share link](/guide/explore/#share-a-set-by-link).

## Combine sets

To merge sets into a new one:

1. On a set's page, select **More**, then **Combine Study Sets**.
2. Under **Your Sets**, pick the other sets to add.
3. Set the **Combined Set Title**, and choose whether to **Shuffle cards**, **Keep card categories** and **Keep important stars**.
4. Select **Combine & Go**.

Quizaroni makes a new set. The original sets don't change.

If the sets have cards under both CC BY-SA 4.0 and CC BY-NC-SA 4.0, such as a phrasebook and most OpenStax books, a warning appears above the lists. You can still combine them, but you can't [publish the new set](/guide/explore/#publish-a-set) or share it by link, and its credits can't be removed.
