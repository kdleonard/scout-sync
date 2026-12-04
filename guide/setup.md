# Setting up your team's copy

Plan on about 20 minutes, done once per season. After that, setting up for each event takes a few minutes (see [Using it at an event](event-day.md)).

## What you'll need

- **Scouting devices**: iPads, phones, Chromebooks or laptops. Anything with a modern browser works: Safari on iPhone/iPad, or Chrome/Edge on Android, Windows, Mac and ChromeOS.
- **A hub laptop** (recommended): usually a Windows laptop in the stands that collects everyone's codes.
- **A USB barcode scanner** for the hub (optional but much faster than a webcam). It must be able to read QR codes; many cheap "2D" scanners can. It works like a keyboard: it "types" whatever it scans.
- **A GitHub account and a Cloudflare account** for the cloud (both free).

## Step 1: Set up the cloud

Follow the [Cloudflare setup guide](cloudflare.md). When you're done you'll have:

- your team's address, like `https://scout-sync.your-name.workers.dev`, and
- a team password.

> **Skipping the cloud?** You can use the original copy at **https://kdleonard.github.io/scout-sync/** with no setup at all. Everything works except automatic cloud syncing, so devices share data only by QR code, GIF/video files and backup files.

## Step 2: Open the app on the hub laptop

Open your address in Chrome or Edge on the hub laptop and go to the **Setup** tab.

![The Setup tab's Cloud section](img/setup-cloud.png)

### Name the device

Under **This device**, give it a name like `Hub laptop`. Other devices show this name when they receive data from it.

### Set up the form

The scout form's questions come from a **config file**. It's the same `config.json` format [QRScout](https://github.com/FRC2713/QRScout) uses.

- **Already use QRScout?** Use the same config so the codes match. Under **Form config**, click **Edit config**, then **Load from URL** and paste the link to your config file. Or click **Load config.json** to pick the file from the computer.
- **Starting fresh?** The built-in config is a full 2026 *Rebuilt* form. Edit it to fit next year's game: **Edit config** shows the file with line numbers and checks it for mistakes as you type. **Save** stays greyed out until there are no errors.

When you change the form, every device needs the new version. A QR transfer from the hub offers it to the other device, which taps **Use their form**.

> **Tip:** **Copy column names** puts the column headers on the clipboard, ready to paste as the first row of a Google Sheet.

### Connect The Blue Alliance (optional, recommended)

With this set up, the app downloads OPRs, rankings, match results, the match schedule and Statbotics EPA whenever the device is online.

1. Get a **read API key**: sign in at [thebluealliance.com/account](https://www.thebluealliance.com/account), scroll to **Read API Keys**, type a description like "Scout Sync" and click **Add New Key**. Copy the long key.
2. In **Setup → Match schedule**, fill in:
   - **TBA event key**: the year plus the event code, like `2027miket`. It's the end of the event's TBA web address.
   - **TBA read API key**: paste the key.
3. Click **Download schedule and event data now**.

You only need to do this on one device, like the hub. The schedule and TBA data travel to other devices with every transfer. The key itself never leaves the device.

## Step 3: Try it with practice data

Under **Import and backup**, click **Load real 2026 Hopper data**. It's a real event's worth of scouting (comments removed, scouters anonymised). Explore the **Data** tab to see what the app can do.

To remove it afterwards, the safest way is **Erase this device → Erase all records**. If this device is already synced to the cloud, practice data would have been uploaded, so try it *before* entering the cloud password, or clear the practice event from **Setup → Cloud** afterwards.

## Step 4: Set up the scouting devices

On each scout iPad or phone:

1. Open your team's address while on Wi-Fi.
2. **Install it**: tap **Install** on the banner at the top, or **Setup → This device → Install app**. On Android, Windows and ChromeOS this opens the install dialog straight away. On iPhone and iPad, Apple doesn't let websites do that, so the app shows exactly where to tap (Share → Add to Home Screen) with an arrow pointing at the Share button. Installing keeps the app and its data saved on the device.

   **Amazon Fire tablets:** if Chrome is installed on them, use Chrome. Its **Install app** button gives the usual steps, though Fire OS may block adding it to the home screen. If it does, bookmark the page and open it from the bookmark. Silk (the built-in browser) can't install web apps at all, but the app still works fully in a Silk tab, offline included. Either way, sync or send to the hub regularly, and test the camera on one Fire before relying on them, because Fire tablet cameras are often weak.
3. Give the device a name in **Setup → This device** (like `iPad 3`).
4. Do one QR transfer from the hub. On the hub's **Send** tab, choose **Setup only** and press **Start sending**. On the iPad, go to **Receive → Start camera** and point it at the hub's screen. It's only a couple of frames, so it takes about a second. The iPad gets the form, the event name, the match schedule, the team password, the picklist and team colours, and it's ready to scout.

   A brand-new device (one with no entries yet) switches to the hub's form and event name automatically. A device that already has entries asks first.

![The scout form on a phone](img/scout-phone.png)

## Step 5: Test the whole loop

1. On a scout device, fill in a fake match on the **Scout** tab and press **Commit**. A QR code pops up.
2. Scan it with the hub's barcode scanner (just scan while the app is open, not while typing in a box), or use the hub's **Receive → Start camera**.
3. Check the hub's **Data → Entries**: the fake match is there.
4. If the hub has internet, wait a moment or press **Setup → Cloud → Sync now**. Open the app on another device with internet and sync: the fake entry appears there too.
5. Delete the fake entry: click its row in **Entries**, then **Delete entry**.

You're set up. Read [Using it at an event](event-day.md) next.

## Optional: your own GitHub Pages copy

The Cloudflare site already serves the app, so most teams don't need this. If you want a second, cloud-free address (for example, to hand to another team), turn on GitHub Pages in your fork: **Settings → Pages → Branch: `main`, folder `/docs` → Save**. A Pages copy can still sync with your cloud if you type your Cloudflare address into **Setup → Cloud → Cloud address** (`https://YOUR-ADDRESS/api/sync`).
