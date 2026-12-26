---
title: Privacy policy
description: What quizaroni.com stores about you, who else receives it, and how to download or delete it.
---

This policy covers the Quizaroni service at [quizaroni.com](https://quizaroni.com), run by Yusuf Afzal. It was last changed on December 26, 2026.

Quizaroni is open source, and anyone can run their own server. If you use Quizaroni at another address, the person who runs that server is responsible for your data, and this policy doesn't apply.

In short: Quizaroni stores what it needs to save your study sets and progress. It shows no ads and doesn't sell your data.

## What is stored

- **Your account:** your name, email address, username, profile picture and settings. If you use a password, only a hash of it is stored, never the password itself.
- **Your sign-ins:** for each signed-in browser, the IP address, the browser's identification text (user agent), and when the session started and ends.
- **Your content:** your study sets, with their cards, notes, labels, images and audio.
- **Your studying:** your review schedule, streaks, goals, achievements and how often you studied each set. Your individual answers stay in your browser.
- **Invites:** if someone invited you by email, the invite keeps the address it was sent to.
- **Reports:** if you report a public set, your account, the reason and anything you write.

Quizaroni also keeps a copy of your sets and progress in your browser, so you can study offline.

## What other people can see

Your study sets are private unless you publish them. Anyone can see a published set and the username on it, without signing in. Your notes and labels aren't published.

The person who runs quizaroni.com can access the stored data, and uses that access only to run the service, fix problems, act on reports and answer you.

## Signing in with Google or GitHub

If you sign in with Google or GitHub, Quizaroni receives your name, email address, profile picture and account ID from them. It uses these to create your account and sign you in. It doesn't keep the picture or the access tokens they send.

## Google Drive backup

Google Drive backup is optional and off until you connect a Google account. When you do:

- Quizaroni asks only for access to the files it creates itself (the `drive.file` permission). It can't see the rest of your Drive.
- Every week, if your sets have changed, or when you ask for one, it saves a file to a folder in your Drive. The file has your study sets, name, email address, username, settings, streaks and achievements. It keeps the 8 newest files and deletes its older ones.
- It stores the Google account's ID and email address, the IDs of its folder and files, and a token that lets it keep making backups. The token is encrypted.
- If you select **Disconnect**, Quizaroni deletes all of this from its database. The files stay in your Drive. You can also remove Quizaroni's access in your [Google account](https://myaccount.google.com/connections).

## How data from Google is used

Quizaroni uses data from Google to create your account, sign you in, make these backups and email you about your account. The person who runs quizaroni.com also sees your name and email address in the emails described [below](#services-that-handle-your-data). Quizaroni doesn't sell data from Google, use it for ads, or use it to train AI models. Its use and transfer of information received from Google APIs follows the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.

## AI assistant

The AI assistant is optional and uses your own API key from OpenAI, Anthropic or Google. When you use it, your message, the recent chat and up to 50 cards of the study set you have open go through the Quizaroni server to the provider you chose. That provider's privacy policy then applies.

Your key and your chats are saved in your browser. The Quizaroni server doesn't store them.

## Usage statistics

Quizaroni counts visits with [Umami](https://umami.is), a statistics tool that uses no cookies. It runs at `analytics.yusufaf.dev`, a separate address run by the same person. It records:

- the addresses and titles of the pages visited, and the site a visitor came from. These can include the title of a study set you open, even a private one, and what you search for in Explore
- the browser, operating system, device type, screen size, language and approximate location
- how fast pages load
- a few actions, such as signing up, creating a set, importing or starting a study mode

It isn't sent the text of your cards, your name or your email address. Secret parts of addresses, such as invite codes and password reset links, are removed first.

## Cookies

Quizaroni uses cookies only to sign you in and keep you signed in. Settings such as your theme and language are saved in your browser's storage.

## Services that handle your data

- **Amazon Web Services** hosts the server and its backups in the United States, and sends Quizaroni's emails.
- **Google and GitHub** are involved only if you sign in with them or connect Google Drive.
- **Your AI provider** is involved only if you use the AI assistant.

When you sign up, the person who runs quizaroni.com gets an email with your name, email address and how you signed up. If you send feedback from the app, they get your message with your name, email address and account ID, so they can reply. If you report a set, they get its title, your reason and anything you wrote.

Your data may also be shared if the law requires it.

## Download or delete your data

- **Download:** go to **Profile**, open the **Account** tab and select **Download Data**. Tick **Include studysets in the download** to add your sets.
- **Delete:** in the same tab, select **Delete Account**. This deletes your account, study sets, progress and any Drive backup connection. If one of your sets is assigned in another teacher's class, that set goes to the class owner, without your notes and labels, so students keep their results.

Your data is kept until you delete it. Deleted data can remain in server backups until those are replaced or removed. Copies that other people made of your published sets, emails already sent, files in your Google Drive and the address on an invite you received aren't deleted.

## Changes and questions

If this policy changes, this page and its date are updated. Earlier versions are in the [page's history](https://github.com/yusufaf/quizaroni/commits/main/docs/src/content/docs/privacy.md).

To ask something or make a request about your data, select **Feedback** in the app. If you can't sign in, [open an issue on GitHub](https://github.com/yusufaf/quizaroni/issues). Issues are public, so leave personal details out.
