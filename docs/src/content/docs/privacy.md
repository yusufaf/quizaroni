---
title: Privacy policy
description: What quizaroni.com stores about you, who else receives it, and how to download or delete it.
---

This policy covers the Quizaroni service at [quizaroni.com](https://quizaroni.com), run by Yusuf Afzal. [Usage statistics](#usage-statistics) also covers this documentation site, docs.quizaroni.com. It was last changed on January 1, 2027.

Quizaroni is open source, and anyone can run their own server. If you use Quizaroni at another address, the person who runs that server is responsible for your data, and this policy doesn't apply.

In short: Quizaroni stores what it needs to save your study sets and progress. It shows no ads and doesn't sell your data.

## Who can use it

quizaroni.com is for people aged 13 and over. If your country requires a parent's permission at your age, ask them first.

When you create an account, you're asked for your birth month and year. They're used once, to check your age, and aren't stored. Your account keeps only the time you passed the check.

If the person who runs quizaroni.com learns that a child under 13 has an account, they'll delete it. Parents can ask for this by emailing [privacy@quizaroni.com](mailto:privacy@quizaroni.com).

## What is stored

- **Your account:** your name, email address, username, profile picture and settings. If you use a password, only a hash of it is stored, never the password itself.
- **Your public profile:** what you write under **About me**, your favorite subject and pasta, the sets in your trophy case, and when you first turned it on. If you change your username after that, up to three earlier ones, so that nobody else can take them.
- **Your sign-ins:** for each signed-in browser, the IP address, the browser's identification text (user agent), and when the session started and ends.
- **Your content:** your study sets, with their cards, notes, labels, images and audio, including recordings you make in the app. The microphone is used only while you record, and a recording is sent to the server only when you add it to a card.
- **Your studying:** your review schedule, streaks, goals, achievements and how often you studied each set. Your individual answers stay in your browser.
- **Invites:** if someone invited you by email, the invite keeps the address it was sent to.
- **Reports:** if you report a public set or a public profile, your account, the reason and anything you write. A report on a profile also keeps its username and about text as they were at that moment. It's deleted once it's handled, or when either account is deleted.
- **Image reports:** if you're the first to report an image from image search, your account, which image it was and when.
- **Bans:** if the person who runs quizaroni.com bans your account, when that happened.
- **Server logs:** a line with your account ID if the person who runs quizaroni.com bans, unbans or deletes your account. The same if they take down your public profile, allow it again or remove your username. If they hide your public sets, the IDs of those sets too. If a request can't be completed, for example while the server restarts, the error log can include your IP address, your browser's details, the address requested and the address of the page you were on. Those addresses can contain what you searched for or the code in a link you opened.

Classes are turned off on quizaroni.com, so this policy doesn't cover them.

Quizaroni also keeps a copy of your sets and progress in your browser, so you can study offline.

## What other people can see

Your study sets are private unless you publish them or create a share link. Anyone can see a published set, hear its audio and see the username on it, without signing in. If you create a share link for a set, anyone who has the link can do the same until you turn it off. Your notes and labels aren't shown either way.

If you turn on a public profile, anyone can see it without signing in: your username, your avatar if it's one of the presets, what you write under **About me**, your favorite subject and pasta, and your published sets. It's off until you turn it on, and never shows your name, email address, an uploaded photo or sets you didn't publish. Search engines are asked not to list it. See [Public profiles](/guide/public-profile/).

When you add an image, Quizaroni removes hidden information from it before storing it, such as where the photo was taken, the camera and any comments. Three things can remain:

- Images added before version 0.13.0 may still have this information. To remove it from a card, delete the image and select **Save Changes**, then select **Edit** and add the image again. Older profile pictures may have it too, but only you and the person who runs quizaroni.com can open the uploaded file.
- An image keeps its color profile, which can name the screen or device it was made for.
- Audio files keep any tags they came with, such as a title or an artist.

The person who runs quizaroni.com can access the stored data, and uses that access only to run the service, fix problems, act on reports and answer you.

## Signing in with Google, GitHub or Microsoft

If you sign in with Google, GitHub or Microsoft, Quizaroni receives your name, email address and account ID from them, and from Google and GitHub also your profile picture. It uses these to create your account and sign you in. It doesn't keep the picture or the access tokens they send.

## Google Drive backup

Google Drive backup is optional and off until you connect a Google account. When you do:

- Quizaroni asks only for access to the files it creates itself (the `drive.file` permission). It can't see the rest of your Drive.
- Every week, or when you select **Back up now**, it saves a file to a folder in your Drive if your sets have changed since the last one. The file has your study sets, name, email address, username, settings, streaks and achievements. It keeps the 8 newest files and deletes its older ones.
- It stores the Google account's ID and email address, the IDs of its folder and files, and a token that lets it keep making backups. The token is encrypted.
- If you select **Disconnect**, Quizaroni deletes all of this from its database. The files stay in your Drive. You can also remove Quizaroni's access in your [Google account](https://myaccount.google.com/connections).

## How data from Google is used

Quizaroni uses data from Google to create your account, sign you in, make these backups and email you about your account. The person who runs quizaroni.com also sees your name and email address in the emails described [below](#services-that-handle-your-data). Quizaroni doesn't sell data from Google, use it for ads, or use it to train AI models. Its use and transfer of information received from Google APIs follows the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.

## AI assistant

The AI assistant is optional and uses your own API key from OpenAI, Anthropic or Google. When you use it, your message, the recent chat, and the title, description and up to 50 cards of the study set you have open go through the Quizaroni server to the provider you chose. That provider's privacy policy then applies.

Your key and your chats are saved in your browser. The Quizaroni server doesn't store them.

## Image search

Searching for free images while you edit a card isn't turned on at quizaroni.com yet. Once it is, this applies whenever you use it:

- The words you search for go through the Quizaroni server to [Wikimedia Commons](https://commons.wikimedia.org). Wikimedia sees the server's address, not yours, and isn't told who is searching.
- Your browser loads the previews directly from Wikimedia, so Wikimedia receives your IP address and your browser's details, as it would from any site you visit. It isn't told which Quizaroni page you're on. The [Wikimedia Foundation's privacy policy](https://foundation.wikimedia.org/wiki/Policy:Privacy_policy) then applies.
- If you add an image to a card, the Quizaroni server downloads it and stores a copy with your set, along with its author and license.
- Quizaroni doesn't save your searches to your account. They're logged only if a request fails, as described under [What is stored](#what-is-stored). The server keeps recent searches and their results in memory, without your name or account, so it can answer the same search again.

## Usage statistics

Quizaroni counts visits with [Umami](https://umami.is), a statistics tool that uses no cookies. It runs at `analytics.yusufaf.dev`, a separate address run by the same person. It records:

- the addresses of the pages visited, and the page or site a visitor came from. The address of a study set has its ID, not its title
- the browser, operating system, device type, screen size, language and approximate location
- how fast pages load
- a few actions, such as signing up, creating a set, importing or starting a study mode. It also records whether a sign-up began on a public set's page, and whether someone studied without an account

It isn't sent the titles or cards of your study sets, your name or your email address. What you search for in Explore or among the textbooks, which textbook you open, the names of your labels and categories, invite codes, the codes in share links and password reset codes are removed from addresses first. Versions of the app from before December 26, 2026 did send set titles, searches, and label and category names, so older statistics can include them. A browser still running an old version sends them until it updates.

This documentation site, docs.quizaroni.com, counts visits with Umami too, separately from the app. It records the address and title of each documentation page visited, the page or site a visitor came from, and the same browser, device and location details.

## Cookies

Quizaroni uses cookies to sign you in, keep you signed in and remember the result of the age check at sign-up. The age check cookie says only whether you passed. It lasts an hour if you did and a day if you didn't. Settings such as your theme and language are saved in your browser's storage.

## Services that handle your data

- **Amazon Web Services** hosts the server and its backups in the United States, and sends Quizaroni's emails.
- **Google, GitHub and Microsoft** are involved only if you sign in with them or connect Google Drive.
- **Your AI provider** is involved only if you use the AI assistant.
- **Wikimedia** is involved only if you use image search, once it's turned on.
- **Porkbun** forwards emails sent to privacy@quizaroni.com.

When you sign up, the person who runs quizaroni.com gets an email with your name, email address and how you signed up. If you send feedback from the app, they get your message with your name, email address and account ID, so they can reply. If you report a set, they get its title, your reason and anything you wrote. If you're the first to report a profile, they get its username and about text, your reason and anything you wrote. When an image from image search is first reported, they get a link to it and the time, but not who reported it.

Your data may also be shared if the law requires it.

## Download or delete your data

- **Download:** go to **Settings**, open the **Account** tab and select **Download Data**. Tick **Include studysets in the download** to add your sets. The file has your profile, settings, streaks and achievements, but not everything listed above: images, audio, your review schedule, your sign-ins and your reports are left out. To get a copy of those, email [privacy@quizaroni.com](mailto:privacy@quizaroni.com).
- **Delete:** in the same tab, select **Delete Account**. This deletes your account, study sets, progress and any Drive backup connection.

If the person who runs quizaroni.com deletes your account, for example because you asked by email, the same data is deleted. They can't reach the copy in your browser: to remove it, clear the site data for quizaroni.com there.

If your account is banned, you can't sign in to do this yourself. Email [privacy@quizaroni.com](mailto:privacy@quizaroni.com) to get a copy of your data or have it deleted.

Your data is kept until you or the person who runs quizaroni.com deletes it. Deleted data can remain in server backups until those are replaced or removed. Server logs are kept until newer entries replace them, also after you delete your account, and can remain in backups in the same way. If you reported an image from image search, the report stays without your account on it. If the person who runs quizaroni.com took down your public profile or removed your username, the name stays blocked so that nobody else can use it, without your account on it. Copies that other people made of sets you published or shared by link, emails already sent, files in your Google Drive and the address on an invite you received aren't deleted.

## Changes and questions

If this policy changes, this page and its date are updated. Earlier versions are in the [page's history](https://github.com/yusufaf/quizaroni/commits/main/docs/src/content/docs/privacy.md).

To ask something or make a request about your data, email [privacy@quizaroni.com](mailto:privacy@quizaroni.com) or select **Feedback** in the app.
