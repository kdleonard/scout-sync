# Using it at an event

## The night before (or at the hotel)

Do this while you still have good Wi-Fi.

1. **Open the app on every device** while online, so each one has the latest version saved.
2. **Set the event name on the hub**: **Setup → This device → Current event**, like `2027 Week 1 Kettering`. New entries are filed under this name, which keeps events separate in the Data tab and the cloud.
3. **Set the TBA event key on the hub** (**Setup → Match schedule**), like `2027miket`, and click **Download schedule and event data now**. The schedule usually appears on TBA the evening before qualifications. If it isn't out yet, do this in the morning or paste the schedule in yourself.
4. **Do one QR transfer from the hub to each scout device.** On the hub's **Send** tab, choose **Setup only** and press **Start sending**. On the scout device, go to **Receive → Start camera**. It takes about a second and copies the event name, form, schedule and team password. A device with no entries switches to the new event by itself. A device that still has last event's entries asks first: tap **Use "2027 Week 1 Kettering" here too**.
5. **Charge everything.**

## During qualifications

### Scouts

1. Open the **Scout** tab. With a schedule loaded, picking the **match number** and **driver station** fills in the team automatically.
2. Fill in the form during the match.
3. Press **Commit**. A QR code appears.
4. Show it to the hub. Once it's scanned, tap **Next match**. The form clears for the next match. If you spot a mistake first, tap **Back to the form**, fix it and commit again; the new code replaces the old one.

Every entry also stays on the scout's own device, so nothing is lost if a scan gets missed. The hub can catch up later with a QR transfer from that device.

### The hub

- Scan each scout's code with the barcode scanner. You'll hear a beep and see a message: new entry, already scanned, or a warning.
- Keep an eye on **Data → Entries**. Warnings flag things like "this team isn't in that match" (usually a typo in the team number). Click a row to fix it.
- If a **badge** appears on the **Data** tab, two devices made different fixes to the same entry. Open it and pick the right one.

![The Entries table](img/data-entries.png)

### Getting data to the cloud (without breaking the wireless rule)

The rule bans **making** your own wireless network or hotspot at the event. Scout Sync never needs one. Instead:

1. Every so often (say, every 10 matches), someone points their **phone** at the hub's **Send** screen and receives everything (about 10 seconds).
2. They walk somewhere with internet: the concourse, outside, or the venue's own public Wi-Fi.
3. They open the app. It **syncs with the cloud by itself** within a few seconds. The status in **Setup → Cloud** says **Synced at …**.

Anyone else with internet, like a mentor at home or the drive team in the pits, then gets the latest data automatically.

> **Faster transfers:** after the first transfer, the receiving device remembers how much of the hub's log it has. The **Receive** tab says something like "next time ask for since #812". On the hub's **Send** tab, choose **Since #** and type that number to send only the new entries.

### No internet at all? Use a file

On the **Send** tab, open **Save as a GIF or video**, then send the file by AirDrop, text or USB stick. The other device opens it with **Receive → Open a GIF or video**.

The file includes the team password if the sending device has one. If you're giving data to another team, make the file on a device that doesn't have your cloud set up.

## Strategy and alliance selection

- **Match** page: preview your next match, with both alliances' averages and a predicted score.
- **Team** page: everything about one team, including every match, consistency and when they score.
- **Compare**: up to three teams side by side.
- **Picklist**: drag teams into tiers. Tap **picked** as teams get chosen during alliance selection. The picklist travels with transfers and the cloud, so the person at the selection table can have the latest version.
- **Customize** (on every Data page) hides stats and charts your team doesn't use.

![The Charts page](img/data-charts.png)

## After the event: archive and clear

The cloud can be reused event after event. When an event is over:

1. On a device with internet, go to **Setup → Cloud**. Under **In the cloud**, find the event.
2. Click **Archive**. It downloads a backup file of everything from that event, including every correction and the form config. Save it somewhere permanent, like the team's Google Drive.
3. Click **CSV** if you also want a plain spreadsheet.
4. Click **Clear…** and type the event name to confirm. This removes the event from the cloud only. Every device keeps its own copy.

**To look at an old event again**, open the app on any device (even a brand-new one) and go to **Setup → Import and backup → Import CSV/TSV or backup**, then pick the archive file.

**Before the next event**, devices can be wiped with **Setup → Erase this device → Erase all records** once you're sure the data is archived.

## Live Google Sheet (optional)

If your team likes doing analysis in Google Sheets, **Setup → Cloud → Pull entries into a Google Sheet** shows a formula like:

```
=IMPORTDATA("https://YOUR-ADDRESS/api/export.csv?key=YOUR-PASSWORD&event=...")
```

Paste it into cell A1 of an empty sheet. Google refreshes it about once an hour. The password is in the formula, so only share that sheet with people who should have the password.
