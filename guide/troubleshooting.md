# Troubleshooting

## Scanning and transfers

**The camera won't start.**
- The browser needs permission. Tap **Allow** when asked. If you tapped **Don't allow** earlier:
  - **iPhone/iPad:** Settings → Safari → Camera → Allow, or the **aA** menu in the address bar → Website Settings → Camera.
  - **Chrome:** tap the icon left of the address, then Permissions → Camera → Allow.
- Make sure no other app (like a video call) is using the camera.
- The camera only works on `https://` addresses. Your Cloudflare and GitHub Pages addresses are fine.

**The animated transfer is stuck at some percentage.**
- Hold the receiving device steady and fill most of its screen with the code. Not too close: the whole code must be visible.
- Turn the sending screen's **brightness up** and tilt it to cut glare.
- On the sender, try **Data per frame: 600 bytes** and a slower **Speed**. Smaller frames are easier to read.
- On the receiver, switch **QR reader** to the other option (built-in or ZXing).
- Progress is never lost while the camera is running. A slow transfer is still going.

**"Saw a QR code that isn't scouting data."**
The camera read a QR code, but not a Scout Sync or QRScout one. Check that the scout's form config matches the hub's. A code from a different form won't match the columns.

**The barcode scanner types gibberish or splits one code into several entries.**
- Scan while the app is open but **not** while typing in a text box.
- QRScout codes have **Tab** characters between fields. The scanner must pass them through. Most scanners do by default. If yours doesn't, find "Tab" or "control characters" in its setup manual (usually a barcode you scan to change a setting).
- The scanner's keyboard layout must match the computer's (usually US English).

**A device is missing entries other devices have.**
Do a QR transfer from a device that has them, choosing **Everything**, or sync with the cloud. Records already on the device are skipped, so repeating a transfer is always safe.

**"This team isn't in that match" warnings.**
The match schedule says a different team was at that driver station. It's usually a typo by the scout. Click the row in **Data → Entries** to fix it.

**A badge on the Data tab.**
Two devices fixed the same entry differently before syncing. Open **Data → Entries**, find the highlighted entry, and choose the version to keep.

## The app itself

**A device shows an old version.**
Close the app or tab completely and open it again while online. It checks for updates every time it opens online. **Setup → This device → App version** shows when the version it's running was built.

**All the data on a device disappeared.**
Browsers can clear saved website data when storage gets low or a site isn't used for weeks. iPhones and iPads are the strictest. To prevent it, **add the app to the home screen** and open it now and then. To recover, do a QR transfer from the hub or sync with the cloud.

**I want to start fresh on a device.**
**Setup → Erase this device → Erase all records.** Only that device is affected. Sync or transfer first if it has entries nobody else has.

## Cloud problems

**"Couldn't sync: Wrong team password."**
Check the spelling in **Setup → Cloud → Team password**. Capital letters don't matter, and neither do spaces at the ends. If someone changed the password, every device needs the new one. Type it in, or do a QR transfer from a device that has it.

**"Couldn't sync: that address didn't answer like a Scout Sync cloud."**
- Are you online? Try opening any website.
- If you opened the app from somewhere other than your Cloudflare address (like GitHub Pages), check **Setup → Cloud → Cloud address**. It should be `https://YOUR-ADDRESS/api/sync`.
- Open `https://YOUR-ADDRESS/api/ping` in a browser. If it doesn't show `"app":"scout-sync-cloud"`, the Worker isn't deployed correctly (see below).

**The Cloudflare build failed.**
In Cloudflare, open **Workers & Pages** → your Worker → **Deployments** (or **Builds**) and click the failed build to see its log.
- *"name … does not match"* or similar: the Worker name in Cloudflare must match `"name"` in your repository's `wrangler.jsonc`. Change one of them so they match, then retry the build. To change the file, open it on GitHub, click the pencil, edit, and commit.
- *Errors about the database:* make sure `wrangler.jsonc` still has the `d1_databases` section. Cloudflare creates the database from it.
- Anything else: retry the build once. If it fails again, the log's last red lines usually say what's wrong.

**I forgot the team password.**
Any device that still syncs has it in **Setup → Cloud**. If none do:
1. Cloudflare dashboard → **Storage & Databases** → **D1 SQL Database** → **scout-sync** → **Console**.
2. Run this, with your new password in the quotes:
   ```sql
   UPDATE settings SET v = 'your-new-password' WHERE k = 'team_key';
   ```
3. Type the new password on each device.

**Someone else set the password on our new cloud before we did.**
That's unlikely, since nobody else knows the address, but it can be fixed. Open the D1 **Console** (as above) and run:
```sql
DELETE FROM settings WHERE k = 'team_key';
```
Then open your site right away and set your password.

**Sync says "Synced" but another device doesn't see the new entries.**
That device must sync too. It does so every 2 minutes while the app is open and online, or right away with **Sync now**. Also check that both devices show the same event in **Data → Event** (or choose **All events**).

**The Google Sheet formula shows an error.**
- Copy the formula again from **Setup → Cloud** after any password change.
- The event name is part of the link. If the event was cleared from the cloud, the sheet will be empty.
- Google only refreshes `IMPORTDATA` about once an hour. Delete the cell and paste the formula back to force a refresh.

## Still stuck?

Open an issue on the GitHub repository with what you tried, what you expected, and a screenshot. Include the **App version** from **Setup → This device**.
