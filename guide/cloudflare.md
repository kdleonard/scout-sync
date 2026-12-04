# Cloudflare setup guide

This guide sets up your team's **cloud**: a website on Cloudflare that runs the app and stores your team's scouting data. Any device with internet uses it to share data with the others.

It takes about 15 minutes, you only do it once, and it's free.

> **Do you need this?** The app works without a cloud. Devices can share everything by animated QR code or GIF/video files. The cloud adds automatic syncing whenever a device has internet, a live spreadsheet link, and a safe place to keep each event's data.

## What you're making

| Piece | What it is | Do you set it up? |
|---|---|---|
| **GitHub repository** | Your copy of the app's code | Yes, with one click |
| **Cloudflare Worker** | A small program that serves the app and answers sync requests | Yes, Cloudflare builds it from GitHub |
| **D1 database** | Where the records are stored | No, Cloudflare creates it for you |
| **Tables in the database** | The "sheets" inside the database | No, the app creates them the first time it runs |
| **Team password** | Keeps strangers out of your data | Yes, the first time you open the site |

When you're done, your team will have one address, something like `https://scout-sync.your-name.workers.dev`. Opening it gives you the app with the cloud already connected. Scouts only need to type the team password, or receive it in a QR transfer.

## Before you start

You need:

- A **GitHub account** ([sign up](https://github.com/signup)). A personal account works. A team or organization account is nicer, because the setup doesn't disappear when a student graduates.
- A **Cloudflare account** ([sign up](https://dash.cloudflare.com/sign-up)). The free plan is enough. Use an email address the team will still have next year, like a team mentor's or the team's shared email.
- A computer with a normal web browser. A phone works but is fiddly.

Sign in to both GitHub and Cloudflare in the same browser before starting.

## Choose a path

There are two ways to do this. Both end up in the same place.

| | **Path A: Fork** (recommended) | **Path B: Deploy button** |
|---|---|---|
| Steps | A few more clicks | Fewest clicks |
| Getting app updates later | Click **Sync fork** on GitHub and Cloudflare updates automatically | You have to copy updates by hand |
| Good for | Teams that want new features and fixes | A quick test, or a one-time event |

---

## Path A: Fork the repository and connect it

### A1. Fork the repository on GitHub

1. Go to **https://github.com/kdleonard/scout-sync**.
2. Click **Fork** near the top right.
3. Leave the repository name as **`scout-sync`**. Leave "Copy the main branch only" checked.
4. Click **Create fork**.

You now have your own copy at `https://github.com/YOUR-NAME/scout-sync`.

> **Want a different name for the website?** The Worker name has to match the `"name"` line in the file `wrangler.jsonc`. To change it, open `wrangler.jsonc` in your fork, click the pencil icon, change `"name": "scout-sync"` to something like `"name": "team1234-scouting"` (lowercase letters, numbers and dashes only), and click **Commit changes**. Use that same name in step A2.

### A2. Create the Worker on Cloudflare

1. Go to the [Cloudflare dashboard](https://dash.cloudflare.com).
2. In the left sidebar, click **Workers & Pages** (sometimes under **Compute**).
3. Click **Create application** (or **Create**).
4. Choose to import a repository: click **GitHub** or **Import a repository**. The wording changes now and then.
5. If Cloudflare asks to connect to GitHub, click through and **authorize** the Cloudflare app. When GitHub asks which repositories it can see, choose **All repositories** or pick your `scout-sync` fork.
6. Pick your **scout-sync** repository from the list.
7. On the settings screen:
   - **Project name / Worker name:** `scout-sync`, or the name you put in `wrangler.jsonc`. **It must match exactly**, or the build fails.
   - **Build command:** leave it **empty**. The app is already built and saved in the `docs` folder.
   - **Deploy command:** `npx wrangler deploy` (usually already filled in).
   - **Branch:** `main`.
   - Leave anything else as it is.
8. Click **Save and Deploy** (or **Deploy**).

Cloudflare now copies your code, creates a database called `scout-sync`, connects it, and puts the site online. This takes 1–3 minutes. You'll see a build log scroll by. That's normal.

Now go to [Step 3: Open your site and set the password](#step-3-open-your-site-and-set-the-password).

---

## Path B: The Deploy to Cloudflare button

1. Click this button:

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/kdleonard/scout-sync)

2. Sign in to Cloudflare if asked.
3. Connect your GitHub account when asked, and allow Cloudflare to create a repository.
4. On the setup page:
   - **Repository name:** anything, like `scout-sync`.
   - **Worker name:** this becomes the first part of your web address, like `team1234-scouting`.
   - **Database (D1) name:** leave it as `scout-sync`, or name it after your team.
   - **Build command:** whatever is filled in is fine.
   - **Deploy command:** `npx wrangler deploy`.
5. Click **Create and deploy**.

Cloudflare copies the code into a new repository on your GitHub account, creates the database, and puts the site online. This takes 1–3 minutes.

---

## Step 3: Open your site and set the password

1. In Cloudflare, go to **Workers & Pages** and click your Worker (`scout-sync` or the name you chose).
2. Find the address that ends in **`.workers.dev`**. It's near the top of the page, or under **Settings → Domains & Routes**. Click it, or click **Visit**.
   - If Cloudflare asks you to choose a **workers.dev subdomain** first, pick something short like your team name. This happens once per Cloudflare account. Your address becomes `https://scout-sync.YOUR-SUBDOMAIN.workers.dev`.
3. The app opens on the **Setup** tab with a box that says **New cloud: choose a team password**.

   ![The new-cloud password box](img/setup-first-password.png)

4. Type a password (at least 6 characters) and click **Set password**.

That's it. The cloud is running. The status next to **Sync now** should say **Synced**.

> **Pick a password you're OK sharing with every scout.** It isn't a bank password: anyone who has it can read and add your team's scouting data. Something like `orange-gear-1234` is fine. You can change it later in **Setup → Cloud → Change the team password**.

> **Do step 3 right after deploying.** The first person to open a brand-new site gets to choose the password. Nobody else knows your address yet, so this is very safe. Still, don't post the address anywhere before you've set the password.

## Step 4: Put the app on each device

On every scouting device, laptop and phone:

1. Open your `.workers.dev` address in the browser (Safari on iPhone/iPad, Chrome on Android/Windows).
2. Go to **Setup → Cloud** and type the team password. Or skip typing: do one QR transfer from a device that already has it (see [Using it at an event](event-day.md)), and the password comes along.
3. **Install it.** Tap **Install** on the banner at the top of the app, or **Setup → This device → Install app**. On Android and computers that opens the install dialog. On iPhone and iPad it shows where to tap. If you'd rather do it by hand:
   - **iPhone / iPad (Safari):** tap the Share button, then **Add to Home Screen**.
   - **Android (Chrome):** tap the ⋮ menu, then **Add to Home screen** or **Install app**.
   - **Windows (Chrome or Edge):** click the install icon in the address bar, or ⋮ → **Install Scout Sync**.

Opening it once while online saves the whole app on the device, so it works with no internet after that. Adding it to the home screen also makes the browser much less likely to clear its saved data.

## Optional: use your own domain

If your team already has a domain on Cloudflare (like `team1234.org`), you can give the app a nicer address like `scout.team1234.org`:

1. **Workers & Pages** → your Worker → **Settings** → **Domains & Routes** → **Add** → **Custom domain**.
2. Type `scout.team1234.org` and confirm.

Cloudflare sets up the address and the security certificate. Give it a few minutes. The `.workers.dev` address keeps working too.

## Optional: look inside the database

**Storage & Databases** → **D1 SQL Database** → **scout-sync** shows the database. Under **Tables** you'll see:

- `records`: every record from every device, one row each,
- `settings`: the team password, the form's column names, and the picklists.

You won't normally need to touch these. The app's **Setup → Cloud** section handles archiving and clearing.

## Getting updates (Path A only)

When the original app gets new features or fixes:

1. Go to your fork on GitHub.
2. Click **Sync fork**, then **Update branch**.

Cloudflare notices the change and redeploys in a minute or two. Your data isn't touched. Devices pick up the new version the next time they open the app online. **Setup → This device → App version** shows when the version a device is running was built.

## How much does it hold? Will it cost money?

The Cloudflare free plan includes:

| Limit | Free plan | What a team uses |
|---|---|---|
| Database size | 500 MB per database | About 2–5 MB per event |
| Rows written | 100,000 per day | About 1,500–3,000 per event day |
| Rows read | 5 million per day | Well under that |
| Requests | 100,000 per day | About 700 per device per day (one sync every 2 minutes while the app is open) |

A whole season fits easily. If a limit is ever hit, Cloudflare stops the requests until the next day. It doesn't bill you unless you upgrade to a paid plan yourself.

## Check that it worked

- Open `https://YOUR-ADDRESS/api/ping`. You should see something like `{"ok":true,"app":"scout-sync-cloud",...}`.
- In the app, **Setup → Cloud → Sync now** should say **Synced at …**.
- Scout one fake entry on a phone, sync, then sync a laptop. The entry should show up on the laptop's **Data** tab. Delete it afterwards.

If something's off, see [Troubleshooting](troubleshooting.md#cloud-problems).
