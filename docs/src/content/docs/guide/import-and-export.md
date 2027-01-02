---
title: Import and export cards
description: Bring cards in from Quizlet, Anki, CSV, Markdown or JSON, and download a set as a file, including Excel, Word and PowerPoint files.
sidebar:
  order: 3
---

## Import cards into new sets

The import page turns a file or pasted text into one or more new study sets.

1. Sign in, then select **Import** in the top bar. On phones it's in the side menu. **Import Cards** on **Home** goes to the same page.
2. Select **Drop a file here, or click to choose one** and pick a `.csv`, `.txt`, `.md`, `.json`, `.apkg` or `.colpkg` file of up to 100 MB, or drag the file there. Quizaroni works out the format and goes straight to the preview.

   To paste text instead, paste it into **Text to import** and select **Preview**. If the wrong format was picked, choose another one above the box: **JSON**, **Quizlet**, **Anki** or **Markdown**.
3. Under **Preview your cards**, untick any cards you don't want. Cards that look like copies of each other are flagged, and exact copies start unticked. Point at a flag to see which card it matches.
4. Check **Set title**. It starts as the title in the file or the file's name. An Anki file with several decks has no **Set title**: each set is named after its deck (see [From Anki](#from-anki)).
5. Select **Create set**. With more than one set, the button says how many, for example **Create 3 sets**.

![Preview your cards: four of five cards are ticked, and the fourth row is unticked and marked Duplicate of row 2. Create set is at the bottom.](../../../assets/guide/import-page.png)

A single new set opens on its own page. For several, you get a list with a link to each one, **Go to my sets** and **Import more**.

You can go to another page in Quizaroni while the sets are being created and their images and audio added, and a message tells you when they're done. Keep the tab open until then: your browser asks before you close or reload it. If a set couldn't be created, the import page says why, and offers **Try again** when that can help.

On servers with [textbooks](/guide/textbooks/) turned on, the import page also has **Start from a textbook**, which makes sets from free open textbooks.

### Large decks

A set can hold up to 400 KB of text, which is roughly 1,200 to 1,600 cards. Each image or audio file takes up a little of that too, whatever its size. A bigger deck is split into numbered sets, such as "Biology (1 of 3)". **New sets** lists them before anything is created.

### If you already have a set with that title

Quizaroni tells you, and you choose for each set:

- **Import as copy** creates it as "Biology Copy". This is the default.
- **Skip** leaves it out.

### From Quizlet

On the Quizlet website, open a set you made. Open the **More** menu (three dots), select **Export**, then copy the text. Paste it on the import page.

Quizlet separates term and definition with a tab and cards with a new line, which are the defaults. If you chose other separators in Quizlet, pick the same ones under **Between term and definition** and **Between cards**, or choose **Custom…** and type your own. Each line is split at the first separator, so a definition can contain it.

![Quizlet text pasted on the import page. Between term and definition is set to Tab, and Between cards to New line.](../../../assets/guide/import-quizlet.png)

Images, audio and study progress don't carry over. For how the two apps differ, see [Quizaroni vs Quizlet](/compare/quizlet/).

### From a CSV file

Drop the `.csv` file on the import page. To import a spreadsheet, save it as CSV first.

- If the first row has columns named **Term** and **Definition**, those columns are used. A CSV that Quizaroni exported has these columns.
- Otherwise the first column is the term and the second is the definition, and the first row counts as a card.
- Put quotes around a field that contains a comma.

### From Anki

There are three ways.

- **A deck package.** In Anki, select **File > Export**, pick **Anki Deck Package** and export. Drop the `.apkg` file on the import page.
- **A collection package.** To bring everything at once, pick **Anki Collection Package** instead and drop the `.colpkg` file. A backup that Anki made on its own works too.
- **Plain text.** In Anki, export **Notes in Plain Text**, then drop or paste the result. Tags are left out. Any other column after the first two ends up in the definition.

A package is read in your browser, not uploaded. Only its cards, the images and audio on them, and your review schedule if you choose to keep it, are sent to the server when you create the set. Each note's term is the field on the front of its card, and the definition is the first field on the back: in Anki's **Basic** note type, **Front** and **Back**. Any other field goes into the card's notes, labelled with its field name. The note's tags become categories, with a tab for each on the new set's page.

Math written with Anki’s MathJax buttons comes across as [math](/guide/create-a-set/#write-math). Formatting such as bold and color is dropped. List items and table rows go on separate lines, with `|` between the cells of a row. Code in a `<pre>` block keeps its first line’s indentation, including in cloze answers, unless the block is in a table.

A **Cloze** note becomes one card per cloze number. On each card, that number's deletions show as `[...]`, or as their hint, and the other deletions show their text. The definition is the hidden text, and **Back Extra** goes into the card's notes.

A note that Anki studies both ways, such as **Basic (and reversed card)**, becomes one card, since study can already ask either way when **Answer with** is set to **Mixed**. To also import the other cards Anki makes from each note, such as the back-to-front card, tick **Also make 2 reversed cards** in the preview (the number matches your file). Each one goes to the deck Anki keeps it in. A reversed card in the same deck as its original is flagged as a reversed duplicate.

When a package holds more than one deck, **Decks** lists each deck with its card count. Untick a deck to leave it out, and choose one under **Deck to preview** to see its cards. Each deck becomes its own set, named with its full path, such as "Spanish › Verbs". Tick **Merge into one set** to make a single set instead; it leaves out an exact copy of a card from an earlier deck. Cards with the same text but different images or audio aren't exact copies. Cards in a filtered deck go to their home deck.

**Image Occlusion** notes are skipped. Quizaroni tells you how many it skipped.

#### Your review schedule from Anki

To keep reviewing each card when Anki would have shown it, tick **Include scheduling information** when you export a deck package. A collection package always includes it. Then tick **Keep my Anki review schedule** on the import page, above the button that creates the set. The option appears only if the file has cards you've reviewed.

![An Anki package with two decks, both ticked. Keep my Anki review schedule is ticked, and 3 cards will be due today.](../../../assets/guide/import-anki.png)

Before you create the set, Quizaroni says how many of its cards will be due today. After a long break from Anki that can be a lot, but a [review session](/guide/spaced-repetition/#review-whats-due) has at most 40 cards unless you change it.

- Each card keeps its next review date, how well you know it and how often you forgot it. The log of every past review stays in Anki.
- Cards you never studied stay new.
- A schedule belongs to one Anki card. If you import a **Basic (and reversed card)** note as one card, it takes the front-to-back card's schedule. If you leave out one of two identical cards, the one you keep has only its own schedule.
- Suspended and buried cards are scheduled like any other, because Quizaroni can't suspend cards.
- **Import Cards** in the [set editor](#add-cards-to-a-set-you-already-have) doesn't keep a schedule, and neither does a plain text export.

#### Images and audio from Anki

Keep **Include media** ticked when you export the package. Images and audio on the front of a card go on the term, and all others go on the definition. The preview names each card's files and says how many will be added. They're added after the sets are created, and the page shows how far along it is.

PNG, JPEG, GIF and WebP images work, and MP3, M4A, OGG and WAV audio, up to 25 MB each. These are left out:

- Other types, such as SVG images and videos.
- Images that load from a website instead of being in the package.
- Files that are missing from the package, empty or damaged.

A card with nothing else on one of its sides is left out too. The preview lists the cards that lose a file, with the reason, and the list is there again when the set is created. If a file couldn't be added because of a passing problem, such as a lost connection, select **Try again**.

The files count towards your account's storage, if your server [limits it](/self-host/configuration/#limits).

A package can be up to 100 MB. If yours is larger, export one deck at a time. You can also untick **Include media**, but then the cards come without images and audio. Anki's own backups never have them.

Images and audio come over only from a package, and only on the import page. **Import Cards** in the [set editor](#add-cards-to-a-set-you-already-have) leaves them out and lists the cards that had them.

For how the two apps differ, see [Quizaroni vs Anki](/compare/anki/).

### From Obsidian and other Markdown

Drop a note's `.md` file, or paste lines like these:

```md
- bonjour:: hello
- merci:: thank you
```

If the note starts with a `# Heading`, it becomes the set's title. Images, other text in the note and spaced repetition dates don't carry over.

A Markdown file that Quizaroni exported also works, including its notes.

### From JSON

Drop or paste a list of cards. Each card needs a `term` and a `definition`:

```json
[
  { "term": "bonjour", "definition": "hello" },
  { "term": "merci", "definition": "thank you", "categories": ["greetings"] }
]
```

A set you downloaded as JSON also works. It brings back each card's categories, star and colors, and its notes if you ticked **Include notes?** when you downloaded it. Its title comes back if you ticked **Include metadata?**. Images aren't in the file.

### From a Quizaroni account download

Use this to move your sets to another account, or between quizaroni.com and a server you host yourself.

1. In the old account, go to **Settings**, open the **Account** tab and select **Download Data**. Tick **Include studysets in the download**, then select **Download Data**.
2. In the new account, drop the file on the import page.
3. Under **Study sets**, untick any sets you don't want. **Select all sets** ticks or unticks them all. To see a set's cards, choose it under **Set to preview**.
4. Select **Create set**, or for example **Create 12 sets**.

Each set keeps its title, description, labels, categories, favorite star and display settings, and its cards keep their notes, colors and **Important** marks. A set that is too big is [split](#large-decks), and you choose what to do about [a title you already have](#if-you-already-have-a-set-with-that-title).

Images and audio aren't in the file, so cards come back without them. The preview says how many files that is. Sets without cards are left out. Study progress, your profile and settings, and whether a set was published aren't restored either.

If the import page says the download doesn't include study sets, download it again with **Include studysets in the download** ticked.

## Add cards to a set you already have

1. Open the set's editor: select **Edit** on the set, or **Create Study Set** for a new one.
2. Above the cards, select **Import Cards**.
3. Choose the format: **JSON**, **Quizlet**, **Anki**, **Markdown** or **Anki (.apkg)**. For a CSV file, choose **Quizlet**.
4. Paste the text into **Text to import**, or upload or drag in a file. For **Anki (.apkg)**, select the drop area or drag the file onto it.
5. Select **Preview**. Untick any cards you don't want. Cards that are already in the set are flagged too.
6. Select **Import 3 cards** (the number matches what you ticked).
7. Select **Save Changes**. Imported cards are added to the editor after the cards you already have, and aren't saved until you do. In a set you haven't saved yet, cards with nothing on them are removed.

The preview warns you if the cards would give the set two licenses that can't be combined, CC BY-SA 4.0 and CC BY-NC-SA 4.0. Such a set can't be [on Explore](/guide/explore/#publish-a-set) or shared by link, and its credits can't be removed. If it's already on **Explore** or has a share link, saving takes it off and turns the link off. Import the cards into a separate set instead.

![The Import Cards dialog with three cards found, all ticked, and the Import 3 cards button.](../../../assets/guide/import.png)

## Download a set

1. On the set's page, select **More**, then **Download**.
2. Choose a format: **TXT** (plain text), **JSON**, **CSV**, **MD** (Markdown), **Anki (.txt)** (a text file for [Anki](#anki)), **Excel (.xlsx)**, **Word (.docx)** or **PowerPoint (.pptx)**.
3. Tick **Include metadata?** or **Include notes?** if you want them.
4. Select **Download**.

![The Download Study Set dialog with JSON chosen, a file name, and unticked boxes for metadata and notes.](../../../assets/guide/download.png)

The JSON, Markdown and CSV downloads can be imported into Quizaroni again. Use JSON for the most complete copy: CSV brings back only terms, definitions and any textbook credit. Images aren't in any of the files.

If the set has cards from a [free textbook](/guide/textbooks/), every download credits the book, whether or not you tick **Include metadata?**. Importing the JSON, CSV or Markdown file again keeps the credit. A set from more than four books names them all in the file, but a Word or PowerPoint file lists them at the end instead of on each page or slide.

### Anki

The file has a note for each card, for Anki on a computer.

1. In Anki, select **File > Import** and choose the file.
2. Choose the **Basic** note type and the deck you want the cards in.
3. Check what Anki will do with notes you already have. If one of the same type has the same term, Anki replaces its definition and tags with the new card's, even in another deck, unless you change that in the import window. Two cards with the same term can also overwrite each other if you import the file again.
4. Select **Import**.

Each category becomes a tag, with `_` in place of spaces. **Include notes?** adds a card's notes under its definition. Images, audio and your review schedule aren't in the file, and Anki skips a card whose term has no text.

To bring a set back into Quizaroni, use JSON instead. The Anki file loses categories, and cards with line breaks, tabs or quotes come back damaged.

### Excel

The workbook has a **Cards** sheet with a row for each card: its term, definition, categories and whether it's marked **Important**. **Include notes?** adds a column for notes, and **Include metadata?** adds a second sheet with the set's title, description and labels. Excel allows 32,767 characters in a cell, so longer text is cut short, and Quizaroni tells you when that happens.

Quizaroni can't import an Excel file directly. To bring an edited **Cards** sheet back, save it in Excel as **CSV UTF-8 (Comma delimited)** and [import that](#from-a-csv-file). Excel's plain **CSV (Comma delimited)** can lose accents and non-Latin letters. Terms, definitions and any textbook credit come back, but the other columns don't.

Making the file can need an internet connection, even in the installed app.

### Word

The document has the set's title, then a two-column table with a row for each card, ready to edit or print. The columns use the names you chose under **Terminology** in **Studyset Settings**, such as Question and Answer. **Include notes?** adds each card's notes under its definition, and **Include metadata?** adds the set's description and labels under the title. Categories and **Important** marks aren't included.

Quizaroni can't import a Word file. As with Excel, making it can need an internet connection.

### PowerPoint

The presentation has a title slide, then two slides for each card: the term, then its definition. Long text gets smaller to fit, and carries on over more slides when it would be too small to read. **Include notes?** puts each card's notes in the speaker notes of its definition slide, and **Include metadata?** adds the set's description and labels to the title slide. Categories and **Important** marks aren't included.

A PowerPoint download can have up to 500 cards. For a bigger set, choose another format or split the set. Quizaroni can't import a PowerPoint file. As with Excel, making it can need an internet connection.

## Print a set

On the set's page, select **Print**. On a narrow screen, it's under **More**. Pick a layout and what to include, then select **Download PDF**. Choose **Important Only** under **Cards to Print** to print only your starred cards.

![The print window: a preview of the cards on the left, and the layout and other choices on the right, with Download PDF under them.](../../../assets/guide/print.png)

If the set has cards from a [free textbook](/guide/textbooks/), the credit is at the bottom of every page. With more than four books, each page says how many, and the list comes after the cards.

## Download all your data

To get a copy of everything in your account, go to **Settings**, open the **Account** tab and select **Download Data**. Tick **Include studysets in the download** to add your sets. You get one JSON file. The import page can [restore the sets from it](#from-a-quizaroni-account-download).

## Back up to Google Drive

:::note
Available when your server has Google Drive backup turned on. It's off by default. Admins: see [`QZ_DRIVE_BACKUP`](/self-host/configuration/#qz_drive_backup).
:::

Quizaroni can save a copy of your study sets to your own Google Drive every week, so you still have them if you lose access to your account.

1. Go to **Settings** and open the **Account** tab.
2. Under **Google Drive backup**, select **Connect Google Drive**.
3. Choose a Google account and allow access. Quizaroni can only reach the files it saves there, not the rest of your Drive.

The first backup starts right away. After that there's one a week, if a set has changed. To make one yourself, select **Back up now**.

The files are in a folder named **Quizaroni backups** in your Drive. The 8 newest are kept, at most one a day. Each is the same file as [Download Data](#download-all-your-data) with your sets, so images, audio and study progress aren't in it.

### Restore from a backup

1. In Google Drive, open **Quizaroni backups** and download the file with the date you want.
2. [Import it](#from-a-quizaroni-account-download) like an account download.

### If backups stop

**Home** shows a message when backups have stopped, and **Google Drive backup** in the **Account** tab says why:

- **Quizaroni no longer has access.** This happens after you change or reset your Quizaroni password, or remove the access at Google. Select **Connect again**.
- **Your Google Drive is full.** Free up some space, then select **Back up now**.
- **Your study sets are over 100 MB.** The import page couldn't restore a file that large. Delete sets you no longer need, then select **Back up now**.
- **No successful backup for two weeks.** Quizaroni keeps trying. If it goes on, ask whoever runs your server.

### Disconnect

Select **Disconnect**. Quizaroni forgets its access, and the files stay in your Drive. To also remove Quizaroni from your Google account, select **Manage access at Google**. That ends Google sign-in to Quizaroni too, until you allow it again.
