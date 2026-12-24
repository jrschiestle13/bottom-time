# Your own Bottom Time

**One deployment is for one person.** There is no shared Bottom Time to sign up for, and there are no user
accounts inside the app: whoever gets past the login sees and edits the whole log. To use it, you put a copy
on a Cloudflare account of your own. Your dives, your login and your database are then yours, and nobody
else's copy, including the maintainer's, has anything to do with them.

It fits in Cloudflare's free plans. Cloudflare does ask for payment details when you set up the login (step 2),
even for the free plan, and says that it won't charge them. It takes about half an hour, mostly making accounts.

> **Not tried from start to finish yet.** The steps follow Cloudflare's documentation of December 2026, and
> everything up to the upload is tested, but nobody has put it online this way so far. If something is off,
> [an issue](https://github.com/jrschiestle13/bottom-time/issues) helps.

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
2. Open **Workers & Pages**. The first time, it asks you to pick a `workers.dev` name. Your log will be at
   `https://bottom-time.<that name>.workers.dev`.
3. Open **Zero Trust**, pick a team name and choose the **Free** plan. This is what asks for a login. Here you enter
   payment details.

## 3. Put a login in front, before there is anything behind it

1. Go to **Workers & Pages** and find the card **Protect all Workers**. Select **Enable Access**.
2. Choose **All traffic**, not "Previews only". This covers everything in your account. If you already have public
   Workers there, make each of those public again afterwards, under its **Access** tab.
3. As the policy, choose **Cloudflare account**. That lets in the members of your account, which is only you.
   **Whoever you add to this policy or to your account later gets your whole log.** To let someone into another Worker,
   give that one an Access application of its own.
4. Select **Enable Access**, then **Apply Access**.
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
LOGIN_TEAM=your-team-name
LOGIN_AUDIENCE=the-64-characters-of-the-aud-tag
```

`LOGIN_TEAM` is the team name from step 2, without `.cloudflareaccess.com`. None of the three is a password,
but they are nobody's business either: Git ignores this file, so they stay on your computer.

## 6. Put it online

```bash
npm run deploy
```

This builds the app, prepares the database and uploads the app, without asking anything. It refuses to start if
one of the three values is missing or looks wrong. It can't see whether the login is switched on, so do check:

Open `https://bottom-time.<that name>.workers.dev` in a private window. You should have to log in first. If the app opens
without that, go back to step 3. Even then your dives aren't shown, because the server checks the login too.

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

Nothing deploys by itself yet ([#2](https://github.com/jrschiestle13/bottom-time/issues/2)). When it does, changes to
this repository's `main` will go to the maintainer's own copy only, and never to yours. Pull requests and forks
won't reach it.

If you want the same for yours, **fork the repository** and give your fork credentials for your account. It
will need:

1. An API token from **Manage account → Account API tokens → Create Token**, with the **Edit Cloudflare Workers**
   permissions, **D1: Edit**, and only your account.
2. In your fork, **Settings → Environments**, a new environment `production`, limited to the branch `main`.
3. In that environment, five secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and the three values from
   step 5. Not "variables": those show up in the logs, which anyone can read in a public fork.

The token can change everything the app has at Cloudflare. Never put it in a file in the repository, an issue
or a chat.

## If something goes wrong

- **"Can't reach the log."** If your connection is fine, the login has run out: reload the page.
- **"Not logged in."** The login in front is switched off (step 3), or `LOGIN_TEAM` or `LOGIN_AUDIENCE` belongs to
  another login. The AUD tag changes when the login is made anew. Correct
  `.env.local` and run `npm run deploy` again.
- **The page can't be found.** The address may take a few minutes to work the first time.
- **Something was deleted.** Restore a backup on the **Backup** page. Cloudflare can also turn the
  database back to any time in the last 7 days: `npx cf d1 time-travel --help`.

To take it all down, save a backup, then delete the Worker and the database in the Cloudflare dashboard.
