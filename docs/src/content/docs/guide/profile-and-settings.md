---
title: Settings
description: Themes, language, accessibility, your username, streaks and deleting your account.
sidebar:
  order: 9
---

Select your profile picture in the top bar, then **Settings**. If you haven't set a picture, it shows your initial instead. On a phone, select **Settings** in the bottom bar. The settings are split into tabs. On a narrow screen, swipe the row of tabs sideways to see them all.

## Customization

### Theme

Under **Appearance**:

- **Theme Mode**: **System** follows your device, or pick **Light** or **Dark**.
- **Light Theme** and **Dark Theme**: the theme to use in each mode. There are Quizaroni's own themes plus Catppuccin, Nord, Dracula, Gruvbox, Tokyo Night, Rosé Pine, Solarized, and high-contrast and OLED black themes.
- **Accent Color**: for themes that offer more than one.

![Appearance: Theme Mode is set to System, and Quizaroni Light is ticked under Light Theme.](../../../assets/guide/appearance.png)

The sun and moon button in the top bar switches between your light and dark theme.

### Language

Pick a language under **Interface Language**. English and Español are complete. Deutsch, Français, Português (Brasil) and 日本語 are marked **Beta**: anything not translated yet shows in English.

### Other settings

The **Customization** tab also has date and time formats, **Confirm Destructive Actions**, the **Default Download Format**, the **Text-to-Speech Voice** and **Haptic Feedback**. **Manage Labels** and **Manage Named Colors** let you edit your labels and the saved colors you can [use on cards](/guide/create-a-set/#color-a-card).

With **Confirm Destructive Actions** on, Quizaroni asks before you delete a note, clear a saved AI chat, or remove a saved API key. With it off, those actions run immediately. Quizaroni reports whether deleting a saved API key succeeded.

### Reset your customization

To put the settings on this tab back to their defaults:

1. At the bottom of the tab, under **Reset Customization**, select **Reset to Defaults**.
2. Read what will change and select **Reset**.

This resets your theme mode, themes, accent colors, date and time formats and the settings under [Other settings](#other-settings). It can't be undone, so it always asks first, even with **Confirm Destructive Actions** off. Your labels, named colors, notifications and interface language stay as they are.

## Accessibility

Change **Font Size** to make text bigger or smaller everywhere in the app.

If you use a keyboard, press Tab on a page that has just loaded to reach **Skip to content**, then Enter to jump past the top bar. Pages such as sign-in start in their first field instead. When you open another page, keyboard and screen reader focus moves to its heading.

## Streaks and achievements

Study on consecutive days to build a streak. One finished study session a day counts; studying more that day doesn't add to it. A session where you skip every card doesn't count. Miss a day and the streak starts again.

Your streak shows as a flame in the top bar. Select it to open the **Achievements** tab, with your **Current Streak**, **Longest Streak** and badges such as **Week Warrior** for seven days in a row. Select **Create Goal** to set a goal of your own.

## Account

### Change your username

Under **Change Username**, type a new **Username**: 3 to 32 letters, numbers or underscores, not starting with a number. A few names that could pass for the people who run the server, such as `admin` and `support`, count as taken.

Your username appears on the sets you publish and is part of your [public profile](/guide/public-profile/#change-your-username)'s address.

### Change your password

Sign out, select **Forgot password?** on the sign-in page and follow the link you're sent. See [Getting started](/guide/getting-started/#forgot-your-password).

### Download your data

Select **Download Data** to get a JSON file with your profile and settings. Tick **Include studysets in the download** to add your sets. You can [restore them into another account](/guide/import-and-export/#from-a-quizaroni-account-download).

### Google Drive backup

If your server offers it, connect your Google Drive to get a weekly copy of your study sets there. See [Back up to Google Drive](/guide/import-and-export/#back-up-to-google-drive). Changing your password disconnects it, so connect it again afterwards.

### Delete your account

1. Select **Delete Account**.
2. Read what will be deleted. Your study sets go with your account, except sets assigned in another teacher's class. Those go to the class owner, unpublished and without your notes, labels and **Important** marks, so students keep their results.
3. Enter your **Password**, or sign in again with Google, GitHub, Microsoft or your organization's sign-in if that's how you sign in.
4. Tick **I understand this cannot be undone** and select **Delete Account**.

:::caution
Deleting your account can't be undone. Download your data first if you want a copy.
:::

## Profile picture

Select your picture in **Settings** to pick one of the **Preset Avatars**, or upload your own: PNG, JPEG or WebP. Quizaroni removes the location and other hidden information from a picture you upload. Your picture also shows in the top bar, or in the bottom bar and menu on a phone.

## Settings as JSON

The **JSON** tab shows your settings as text you can edit, download or import.

Select text and press **Tab** to indent each selected line by four spaces. The text stays selected so you can press **Tab** again. With no selection, **Tab** inserts four spaces at the cursor.

To leave the editor, press **Shift+Tab** to move back or **Escape** followed by **Tab** to move forward.
