# Your own Bottom Time

**One deployment is for one person.** There is no shared Bottom Time to sign up for, and there are no user
accounts inside the app: whoever gets past the login sees and edits the whole log. To use it, you put a copy
on a Cloudflare account of your own. Your dives, your login and your database are then yours, and nobody
else's copy, including the maintainer's, has anything to do with them.

It fits in Cloudflare's free plans. Cloudflare does ask for payment details when you set up the login (step 2),
even for the free plan, and says that it won't charge them. It takes about half an hour, mostly making accounts.

Two things are optional, and can be added at any time: [storage for photos](#storage-for-photos), also at Cloudflare, and choosing photos from
[Google Photos](#google-photos), which needs that storage.

> **What has been tried:** steps 2 and 3, [deploying automatically](#deploying-automatically), [storage for photos](#storage-for-photos) and
> [Google Photos](#google-photos), on one account, in December 2026 and January 2027.
> Deploying from your own computer follows Cloudflare's documentation and is tested up to the upload, but nobody has put the app
> online that way yet. If something is off, [an issue](https://github.com/jrschiestle13/bottom-time/issues) helps.

Only want a look? `npm run dev` runs everything on your own computer without any account: see the
[README](../README.md#development).

## What you need

- A computer with [Node](https://nodejs.org) 22.22.2 or later, and [Git](https://git-scm.com)
- An email address

## 1. Get the code

```bash
git clone https://github.com/jrschiestle13/bottom-time
```

```bash
cd bottom-time
```

```bash
npm ci
```

## 2. Make a Cloudflare account

1. [Sign up](https://dash.cloudflare.com/sign-up), and turn on two-factor login under your profile. This
   account holds your dives.
2. Open **Workers & Pages**. On the right, under **Account Details**, is your
   `workers.dev` name, which you can change. Your log will be at
   `https://bottom-time.<that name>.workers.dev`.
3. Open **Zero Trust**, pick a team name and choose the **Free** plan. This is what asks for a login. Here you enter
   payment details. Then look up your **team domain** in its settings: `something.cloudflareaccess.com`. The first part
   can differ from the team name, and is what you need in step 5.

## 3. Put a login in front, before there is anything behind it

1. Go to **Workers & Pages** and find the card **Cloudflare Access** on the right, under **Account Details**. Turn on its
   switch. (Cloudflare's own instructions call it "Protect all Workers", with a button **Enable Access**.)
2. Choose **All traffic**, not "Previews only". This covers everything in your account. If you already have public
   Workers there, make each of those public again afterwards, under its **Access** tab.
3. As the policy, choose **Cloudflare account**. That lets in the members of your account, which is only you.
   If there is an **Email domain** policy too, remove it: it lets in everyone with an address there.
   **Whoever you add to this policy or to your account later gets your whole log.** To let someone into another Worker,
   give that one an Access application of its own.
4. Save it, or choose **Apply Access**. The card no longer says "Not enabled".
5. Go to **Zero Trust → Access controls → Applications**, edit the application this made, and copy the
   **Application Audience (AUD) Tag** under **Additional settings**. You need it in step 5.

## 4. Make the database

Log in from your computer. A browser page opens that asks you to agree:

```bash
npx cf auth login
```

Then make the database:

```bash
npx cf d1 create --name bottom-time
```

It prints an `id` or `uuid`, which you need next. `npx cf d1 list` shows it again.

## 5. Write down which deployment is yours

Make a file called `.env.local` in the `bottom-time` folder, with your own three values:

```ini
BOTTOM_TIME_DATABASE_ID=01234567-89ab-4cde-8f01-23456789abcd
LOGIN_TEAM=first-part-of-your-team-domain
LOGIN_AUDIENCE=the-64-characters-of-the-aud-tag
```

`LOGIN_TEAM` is the first part of the team domain from step 2, without `.cloudflareaccess.com`. None of the three is a password,
but they are nobody's business either: Git ignores this file, so they stay on your computer.

## 6. Put it online

```bash
npm run deploy
```

This looks for [storage for photos](#storage-for-photos), builds the app, prepares the database and uploads the app, without
asking anything. It refuses to start if
one of the three values is missing or looks wrong. It can't see whether the login is switched on, so do check:

Open `https://bottom-time.<that name>.workers.dev` in a private window. You should have to log in first. If the app opens
without that, go back to step 3. Even then your dives aren't shown, because the server checks the login too.

## Storage for photos

Optional. Photos on dives go in R2, Cloudflare's storage for files, which is
[free up to 10 GB](https://developers.cloudflare.com/r2/pricing/) and costs money beyond that. Everything else works without.

1. In the dashboard, open **Storage & databases → R2 → Overview** and complete the checkout.
2. Set a budget alert of $1 under **Manage Account → Billing → Billable Usage**. It sends an email, and doesn't stop anything.
3. Run `npm run deploy` again. It makes a private bucket called `bottom-time-photos`, and says so.

If it says "Without photos" instead, R2 is off or your token isn't allowed to use it.

If your copy [deploys automatically](#deploying-automatically), give its token the permission **Workers R2 Storage: Edit** first, and choose
**CI → Run workflow** on `main` for step 3.

The app itself stops taking photos at 9 GB, below the free 10 GB. That counts only its own: other files in R2 on the same account use the
same free amount, and can make it cost money sooner.

## Google Photos

Optional, and it needs the storage for photos above. It puts **Choose from Google Photos** next to the buttons that add photos. Google
wants to know which app asks, so you register your copy there once. It is free, and Google's
[Personal mode](https://support.google.com/cloud/answer/15544987#personal-mode-onboarding) is made for this: only you can use it, and it needs no review.

> These steps follow Google's documentation of December 2026. They worked in January 2027, but Google may have changed its pages since.

1. Open Google's [page for personal use](https://console.cloud.google.com/auth/overview/personal) with the Google account that has your photos. No other
   account will work.
2. As the application type, choose **Web application**. As the authorized redirect URI, enter the address of your log with `/google-photos` at the end:
   `https://bottom-time.<that name>.workers.dev/google-photos`.
3. Agree to the terms and choose **Continue**. Copy the **Client ID** and the **Client secret**. Google shows the whole secret only this once.
4. Open the [Google Photos Picker API](https://console.cloud.google.com/apis/library/photospicker.googleapis.com), check that the project at the top is the one you just made, and choose
   **Enable**. The "Google Picker API" is something else.
5. Add both to `.env.local`, and run `npm run deploy` again:

```ini
GOOGLE_CLIENT_ID=123456789012-something.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=the-client-secret
```

If your copy [deploys automatically](#deploying-automatically), add the two as secrets of the environment `production` instead, with these names, and choose
**CI → Run workflow** on `main`.

The secret goes to your Worker, where only it can read it. It gives nobody your photos without your login at Google, but keep it to yourself.
To undo all this, delete the project at Google, take both lines out of `.env.local` or both secrets out of GitHub, and delete the two secrets under the
Worker's **Settings** at Cloudflare.

## Updating

```bash
git pull
```

```bash
npm ci
```

```bash
npm run deploy
```

Save a backup from the app's **Backup** page first. If it stops, it says whether the version that was online still is.

## Deploying automatically

Changes to this repository's `main` go to the maintainer's own copy only, and never to yours. If you want the same
for yours, **fork the repository** and give your fork credentials for your account:

1. Do steps 2 to 4 above. Without a computer at hand, you can make the database in the dashboard too: **D1 SQL
   database → Create Database**, with the name `bottom-time`. Its page shows the ID.
2. At Cloudflare, make an API token under **Manage account → Account API tokens → Create Token**, for only your account.
   Give it the role **Admin** for **Workers**, across all Workers, and **D1: Edit**. For [photos](#storage-for-photos), add **Workers R2
   Storage: Edit**. Nothing else.
   According to Cloudflare, only Admin can make a Worker that isn't there yet. Once the app is online, change it to
   **Editor** for the Worker `bottom-time` alone, which should be enough from then on.
3. In your fork, under **Settings → Environments**, make an environment `production`, or open it if it is there already.
   Under **Deployment branches**, limit it to `main`, before you add anything to it. Otherwise any branch could read the
   secrets.
4. In that environment, add five secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and the three values from step 5.
   For [Google Photos](#google-photos) there are two more.
   The account ID is on **Workers & Pages**, under **Account Details**.
   Not "variables": those show up in the logs, which anyone can read in a public fork.
5. Under **Actions**, allow workflows to run. Then choose **CI → Run workflow** on `main`.

From then on, every change to your `main` goes online once the checks pass. To get changes from here, press **Sync fork**.
Whoever can push to your fork can also change what runs with your token, so give nobody else that right. Pull requests are
never deployed, and without the secrets nothing is.

If a run fails before its **Deploy** step, the version that was online still is. If it fails there, the log of that step says how
things stand. To try again, choose **Run workflow** on `main`. Running an old run again would put its old version online.

The token can change every Worker and database in your Cloudflare account, your dives included. With the permission for R2, it can also
read, delete and add files in all storage there, which can cost money. Never put it in a file in the repository, an issue or a chat.

## If something goes wrong

- **"Can't reach the log."** There is no connection, or Cloudflare has a problem.
- **"Your login has run out."** Choose **Log in again**.
- **It says so again right after logging in.** The login in front is switched off (step 3), or `LOGIN_TEAM` or `LOGIN_AUDIENCE` belongs to
  another login. The AUD tag changes when the login is made anew. Correct
  `.env.local` and run `npm run deploy` again, or correct the secrets and run the workflow again.
- **"No access to the specified resource"** while deploying: the API token lacks a permission. For the first deploy it needs
  **Admin** for all Workers.
- **Google says `redirect_uri_mismatch`.** The address in step 2 of [Google Photos](#google-photos) isn't exactly that of your log with `/google-photos`.
- **Google says `client_user_mismatch`.** You chose another Google account than the one that made the project.
- **"Google Photos refused."** The Google Photos Picker API isn't switched on in that project: step 4 there.
- **"Google Photos gave no access."** The client secret may be wrong or replaced. Make a new one at Google and deploy again.
- **The page can't be found.** The address may take a few minutes to work the first time.
- **Something was deleted.** Restore a backup on the **Backup** page. Cloudflare can also turn the
  database back to any time in the last 7 days: `npx cf d1 time-travel --help`. Not the pictures of photos: those that were
  deleted since are listed again but don't show. Delete them, and add them again or restore them from your backup.
  Those that were added since are no longer listed, but stay in the bucket without being counted towards the limit.

To take it all down, save a backup of your dives and one of your photos, then delete the Worker, the database and, if there is one, the bucket
`bottom-time-photos` in the Cloudflare dashboard. A bucket has to be emptied first, under its **Settings → Empty Bucket**. If you made them, also delete the API token there and the project at Google. Switch the login off
last, and only if nothing else in your account needs it.
