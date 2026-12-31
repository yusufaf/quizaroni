---
title: Sign-in providers
description: Let people sign in with Google, GitHub, Microsoft or your own identity provider (single sign-on with OpenID Connect).
sidebar:
  order: 8
---

Besides email and password, Quizaroni can offer **Google**, **GitHub** and **Microsoft** sign-in, and [single sign-on](#single-sign-on-openid-connect) with an identity provider you run or use, such as Authentik, Keycloak, Okta or Microsoft Entra ID. Each is off until you give it a client id and secret.

They need the server on HTTPS with [`QZ_PUBLIC_URL`](/self-host/configuration/#qz_public_url) set: the providers send people back to an address built from it, and they expect HTTPS.

## Google

1. In Google Cloud Console, create an **OAuth client ID** of type **Web application**.
2. Add `https://quiz.example.org/api/auth/callback/google` as an authorized redirect URI, with your own public URL.
3. Set `QZ_GOOGLE_CLIENT_ID` and `QZ_GOOGLE_CLIENT_SECRET`, and restart the server.

### Google Drive backup

With [`QZ_DRIVE_BACKUP`](/self-host/configuration/#qz_drive_backup) on, people can connect their own Google Drive, and the server saves a copy of their study sets there every week. It uses the same Google client as sign-in. In Google Cloud Console:

1. Enable the **Google Drive API** for the project.
2. Add the scope `https://www.googleapis.com/auth/drive.file` to the consent screen. It only reaches files Quizaroni made, never the rest of someone's Drive.
3. Add `https://quiz.example.org/api/drive-backup/callback` as a second authorized redirect URI, with your own public URL.
4. Set the consent screen's publishing status to **In production**.
5. Set `QZ_DRIVE_BACKUP=true` and restart the server.

:::caution
Don't leave the publishing status at **Testing**. Google then ends each connection after 7 days, so weekly backups stop and people have to connect again.
:::

- The server stores each person's Google token, encrypted with a key made from `QZ_GOOGLE_CLIENT_SECRET`. If you change the secret, backups stop, and after two weeks without one people are asked to connect again. Putting the old secret back before then is enough to go on.
- Leave `QZ_DRIVE_BACKUP` off on a test copy of your server. A copy with the same data and secret would write to people's Drives too.

## GitHub

1. In GitHub, go to **Settings**, **Developer settings**, **OAuth Apps**, and create a new OAuth App.
2. Set its callback URL to `https://quiz.example.org/api/auth/callback/github`, with your own public URL.
3. Set `QZ_GITHUB_CLIENT_ID` and `QZ_GITHUB_CLIENT_SECRET`, and restart the server.

## Microsoft

This lets anyone with a personal, work or school Microsoft account sign in. To let in only your own organization, use [single sign-on with Microsoft Entra ID](#microsoft-entra-id) instead.

1. In the Microsoft Entra admin center, go to **App registrations** and create a registration. For the supported account types, choose any organization plus personal Microsoft accounts.
2. Add `https://quiz.example.org/api/auth/callback/microsoft` as a redirect URI of type **Web**, with your own public URL.
3. Under **Certificates & secrets**, create a client secret. It expires, so note the date and replace it before then.
4. Set `QZ_MICROSOFT_CLIENT_ID` to the application (client) ID and `QZ_MICROSOFT_CLIENT_SECRET` to the secret's value, and restart the server.

- Microsoft doesn't guarantee that an email address belongs to the person signing in, so Quizaroni never uses it to link an existing account. Someone who already has an account keeps signing in the way they did.
- If someone who signed up with Microsoft resets their password, they sign in with that password from then on, not with Microsoft. This protects people whose address someone else signed up with.
- A Microsoft account without an email address can't be used.
- On an invite-only server, anyone whose Microsoft account isn't already connected sees that no account is linked to it, even if their email address has an account. This keeps strangers from finding out who has one.
- Some schools and companies block apps their admins haven't approved. Their people then see a message from Microsoft.

## Single sign-on (OpenID Connect)

Quizaroni works with one provider that supports OpenID Connect.

1. In your provider, create a web application (sometimes called a client) that uses the authorization code flow and has a client secret.
2. Add `https://quiz.example.org/api/auth/callback/oidc` as its redirect URI, with your own public URL.
3. Allow it the `openid`, `profile` and `email` scopes. If it asks how the client sends its secret, choose `client_secret_post`.
4. Set `QZ_OIDC_ISSUER` to the provider's issuer URL. Opening that address with `/.well-known/openid-configuration` added must show a page of settings, and every address on it must start with `https://`. If some start with `http://`, the provider doesn't know it's behind HTTPS: fix that first, or secrets travel unprotected.
5. Set `QZ_OIDC_CLIENT_ID` and `QZ_OIDC_CLIENT_SECRET`.
6. Optionally, set `QZ_OIDC_NAME` to the name people know it by. The button says **Continue with SSO** otherwise.
7. Restart the server.

If the provider can't be reached, signing in with a password and everything else still works.

### Who gets an account

By default, new people can sign up with single sign-on only while registration is open to **Anyone**. On an invite-only server, set [`QZ_OIDC_ALLOW_SIGNUP`](/self-host/configuration/#qz_oidc_allow_signup) to `true` to give an account to anyone your provider lets in. They get it the first time they select the button on the login page. Limit who can use the application in your provider.

Removing someone from your provider stops them signing in that way, but doesn't sign them out of Quizaroni. [Ban or delete them](/self-host/admin/) as well.

### Verified emails

Quizaroni creates accounts only for email addresses the provider says are verified, with the `email_verified` claim. It reads the claim from the ID token, or from the userinfo endpoint if the token has no email address.

- **The provider leaves the claim out**, as Microsoft Entra ID does: set [`QZ_OIDC_TRUST_EMAIL`](/self-host/configuration/#qz_oidc_trust_email) to `true`.
- **The provider sends `false`**, as Authentik does by default since 2025.10: change it in the provider. In Authentik, [replace the `email` scope mapping](https://docs.goauthentik.io/add-secure-apps/providers/oauth2/verify-email-address/) with one that returns `True`. Quizaroni never overrides a `false`.

:::danger
Do either only if people can't choose their own email address at the provider, neither when they register nor by editing it later. Someone who can may enter another person's address and get into that person's Quizaroni account, **including the admin's**.
:::

### Microsoft Entra ID

Use your own tenant's issuer, `https://login.microsoftonline.com/<tenant ID>/v2.0`, and set `QZ_OIDC_TRUST_EMAIL` to `true`. The warning above applies: Microsoft doesn't guarantee that a guest's address is their own. In the enterprise application's properties, turn on **Assignment required?**, and assign only members of your organization, not guests.

The shared addresses with `common` or `organizations` in place of the tenant ID don't work.

### Shared computers

Logging out of Quizaroni doesn't sign people out of your provider. On a shared computer, the next person to select the button may get into the last person's account without being asked anything. Tell people to sign out of the provider too.

### Changing provider

Accounts are tied to the issuer URL. If you change `QZ_OIDC_ISSUER`, people signing in are new to Quizaroni, and are matched to their old account only by a verified email.

## Who can use them

- New accounts can sign up through Google, GitHub or Microsoft only while registration is open to **Anyone**. On an invite-only server, they can't. Single sign-on works the same way unless you [allow sign-up](#who-gets-an-account).
- An existing account is linked to a sign-in with the same email only if its email is verified, and never to Microsoft. The admin's, imported ones and those created with a provider other than Microsoft are. Accounts created with an email and password, including by invite link, aren't, so those people keep signing in with their password.
