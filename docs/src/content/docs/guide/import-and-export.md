---
title: Import and export cards
description: Bring cards in from Quizlet, Anki, CSV, Markdown or JSON, and download a set in five formats.
sidebar:
  order: 3
---

## Import cards

You import cards into a set you're creating or editing.

1. Open the set's editor: select **Create Study Set**, or **Edit Study Set** on an existing set.
2. Above the cards, select **Import Cards**.
3. Choose the format: **JSON**, **Quizlet**, **Anki**, **Markdown** or **Anki (.apkg)**.
4. Paste the text into **Text to import**, or upload or drag in a file. For **Anki (.apkg)**, select the drop area or drag the file onto it.
5. Select **Preview**. Untick any cards you don't want.
6. Select **Import 3 cards** (the number matches what you ticked).
7. Select **Save Changes**. Imported cards are added to the editor, and aren't saved until you do.

![The Import Cards dialog showing the "Preview your cards" step and "Found 3 cards", with a Term and Definition column, every row ticked, and the Import 3 cards button.](../../../assets/guide/import.png)

The preview flags cards that look like copies of each other or of cards already in the set. Exact copies start unticked. Point at a flag to see which card it matches.

### From Quizlet

In Quizlet, open the set's export and copy the text. In Quizaroni, choose **Quizlet** and paste it.

Quizlet separates term and definition with a tab and cards with a new line, which are the defaults. If you chose other separators in Quizlet, pick the same ones under **Between term and definition** and **Between cards**, or choose **Custom…** and type your own. Each line is split at the first separator, so a definition can contain it.

### From a CSV file

Choose **Quizlet**, then upload a `.csv` file. Quizaroni switches to **CSV (quoted fields)** for you.

- If the first row has columns named **Term** and **Definition**, those columns are used. A CSV that Quizaroni exported works this way.
- Otherwise the first column is the term and the second is the definition, and the first row counts as a card.
- Put quotes around a field that contains a comma.

### From Anki

There are two ways.

- **A deck package.** In Anki, export the deck as an `.apkg` file. In Quizaroni, choose **Anki (.apkg)** and drop the file in. The file is read in your browser, not uploaded, and can be up to 100 MB. The first two fields of each note become the term and the definition, and the note's tags become categories. Images and audio aren't imported; Quizaroni tells you how many cards had them.
- **Plain text.** In Anki, export **Notes in Plain Text**. In Quizaroni, choose **Anki** and paste the text.

### From Markdown

Choose **Markdown** and paste lines like these:

```md
- bonjour:: hello
- merci:: thank you
```

A Markdown file that Quizaroni exported also works, including its notes.

### From JSON

Choose **JSON** and paste or upload a list of cards. Each card needs a `term` and a `definition`:

```json
[
  { "term": "bonjour", "definition": "hello" },
  { "term": "merci", "definition": "thank you", "categories": ["greetings"] }
]
```

A set you downloaded as JSON also works. It brings back each card's categories, star and colors, and its notes if you ticked **Include notes?** when you downloaded it. Images aren't in the file.

## Download a set

1. On the set's page, select **Download**.
2. Choose a format: **Text File**, **JavaScript Object Notation** (JSON), **Comma Separated Values** (CSV), **Markdown File**, or **Anki Flashcard Format (CSV)**.
3. Tick **Include metadata?** or **Include notes?** if you want them.
4. Select **Download**.

The JSON, CSV and Markdown downloads can be imported again, into Quizaroni or elsewhere.

## Print a set

On the set's page, select **Print**. Pick a layout and what to include, then select **Download PDF**. Choose **Important Only** under **Cards to Print** to print only your starred cards.

## Download all your data

To get a copy of everything in your account, go to **Profile**, open the **Account** tab and select **Download Data**. Tick **Include studysets in the download** to add your sets. You get one JSON file.
