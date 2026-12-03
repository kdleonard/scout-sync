# How Scout Sync works

This page explains the ideas behind the app in plain language. You don't need any of it to *use* the app, but it helps when something seems strange.

## The problem it solves

Scouting at a competition has three annoying facts:

1. **The stands have bad internet.** Venue Wi-Fi and cell service are often slow or missing where the scouts sit.
2. **Teams aren't allowed to make their own Wi-Fi.** The game manual bans team-made wireless networks and phone hotspots at events (rule E301 in the 2026 manual). So you can't just turn on a hotspot to sync a spreadsheet.
3. **Data gets fixed later.** A scout writes down 6 game pieces, and someone watching the video later changes it to 9. When two copies of the data meet, which number is right?

Scout Sync handles all three:

- Everything works **offline**. The app is a website that saves itself onto the device the first time you open it.
- Devices share data by **showing and scanning QR codes**, which use no radio at all.
- Every change is saved as a **new line in a log**, so the app always knows which version is newest, no matter what order things arrive in.

## The big picture

```mermaid
flowchart LR
  S1[Scout iPad] -- one QR code per match --> H[Hub laptop]
  S2[Scout phone running QRScout] -- one QR code per match --> H
  H -- animated QR, ~10 seconds --> P[Any phone]
  P -- when it finds internet --> C[(Your team's cloud)]
  C -- when they have internet --> O[Other devices, a Google Sheet, home]
  H -. GIF or video file .-> O
```

There's no "main" device that everything depends on. The hub laptop is just the usual place scouts' codes get scanned. Any device can carry data to any other device or to the cloud.

## Records: a notebook written in pen

Every piece of scouting data is a **record**: one scout's notes for one robot in one match.

Records are never erased or changed. It works like a notebook written in pen:

- To **fix** an entry, you write a new record that says "this replaces record X."
- To **delete** an entry, you write a new record that says "record X is deleted."

Because nothing is ever overwritten, two devices can't "fight" over a value. When a device has both the original (6 pieces) and the correction (9 pieces), it sees that the correction points back at the original, so 9 wins. It doesn't matter which one arrived first.

### What if two people fix the same entry?

Say Alex changes the 6 to 9 on one device, and Jordan changes it to 8 on another device, before the two devices have synced. Both corrections point back at the original, and neither points at the other. The app can't know who's right, so it **asks**. A badge appears on the **Data** tab, and you pick which version to keep. Picking is itself a new record, so the decision spreads to every other device too.

### Why scanning the same code twice is harmless

A QRScout code gets an ID made from its own contents (a "fingerprint"). Scan the same code twice, or on two different laptops, and it gets the same ID both times, so it's only stored once.

## Moving data between devices

### 1. Scout codes (one match at a time)

When a scout finishes a match, they press **Commit** and the app shows a QR code. It's the exact same format as QRScout, so you can mix scouts using QRScout and scouts using Scout Sync.

The hub reads it with a USB barcode scanner (which types the code like a keyboard) or with the **Receive** tab's camera.

### 2. The animated QR code (a whole event at once)

One QR code holds about 1–2 KB. A full event of data is about 70–90 KB compressed, so it needs around 60 codes. Scout Sync shows them as an **animated QR code** on the **Send** tab, about 10 frames per second.

The trick is a **fountain code**. Here's the idea:

> Imagine you need to send someone 60 secret numbers. Instead of sending number 1, then number 2, and so on, you send clues like "number 4 plus number 17 plus number 30 equals 112." With enough different clues, the other person can solve for every number, like a system of equations in algebra class. It doesn't matter *which* clues they catch, only that they catch enough of them.

That's why the receiving phone can miss frames, start in the middle, or catch them in a random order. It just keeps collecting until it has slightly more pieces than the minimum, then solves the puzzle. A full event usually takes 7–12 seconds.

![The Send tab](img/send.png)

### 3. GIF or video files

The **Send** tab can also save the animated code as a **GIF** or a **video**. You can text, email or AirDrop that file. The other device opens it on its **Receive** tab with **Open a GIF or video**, or plays it on any screen and scans it with a camera.

### 4. The cloud

Your team's cloud is a small website plus database on Cloudflare (free). Any device with internet:

1. uploads every record it has that the cloud doesn't, and
2. downloads every record the cloud has that it doesn't.

It does this when the app opens, when the device reconnects to the internet, every 2 minutes, and shortly after new entries are saved. The cloud is protected by a **team password**.

Because records never change and corrections always point back at what they fix, the cloud doesn't need to be smart. It just keeps every record. Each device works out the current version on its own.

See the [Cloudflare setup guide](cloudflare.md) to make your cloud.

### 5. Files

- **Download full backup** (Setup tab) saves every record into one file. **Import** loads it into any copy of the app.
- **CSV** downloads give you a spreadsheet of the current entries, in the same column order as a QRScout sheet.
- A Google Sheet can pull the live data with `IMPORTDATA` (the formula is shown in Setup → Cloud).

## What travels with a transfer

An animated-QR transfer or GIF/video file also carries:

- the **match schedule** (if the sender has one),
- **The Blue Alliance data**: OPRs, rankings, match results and Statbotics EPA,
- the **picklist**,
- **team colours** for charts,
- the **cloud address and team password**, if the sender has them,
- the sender's **form config** and **event name**. A brand-new device (no entries yet) takes these automatically. A device that already has entries gets a button to accept them instead, so a mid-event transfer can't switch a scout's form by surprise.

**Setup only** on the Send tab sends just these settings, with no entries. It's a tiny code (one or two frames) for getting a new device ready. When the sending device has no entries yet, that's all it can send anyway.

Your TBA API key is **not** sent. It stays on the device you typed it into.

## Where the data lives

| Place | What's there | How long |
|---|---|---|
| Each device | Every record it has seen, in the browser's storage | Until you erase it. Browsers may clear it if the site goes unused for a long time, so add the app to your home screen. |
| Your cloud | Every record any device uploaded | Until you clear that event in Setup → Cloud |
| Backup / archive files | Everything at the moment you saved it | Forever, wherever you keep the file |

## The form (config)

The questions on the scout form come from a **config file**, the same `config.json` format QRScout uses. If your team already has a QRScout config, use the same one in Scout Sync so the codes line up. Change it in **Setup → Form config → Edit config**.

Scout Sync adds one optional setting QRScout ignores: `scoutSync.phases`, which names the parts of a match (Auto, Shift 1, Endgame…) for the timeline charts.

## The Data tab

| Page | What it shows |
|---|---|
| **Entries** | Every entry as a table. Sort by any column, click a row to edit it, and see warnings like "this team isn't in that match." |
| **Teams** | One row per team with averages and rates. Sort by anything. |
| **Team** | One team in depth: every match, consistency, when in the match they score, and TBA stats. |
| **Match** | A match preview: both alliances, their averages and a predicted score. |
| **Compare** | Up to three teams side by side. |
| **Picklist** | Drag teams into tiers. The picklist travels with transfers and the cloud. |
| **Charts** | Scatter plots, box plots, a heatmap, distributions and a scouting-quality check. |

**Customize** on each page lets you hide metrics and charts you don't care about.
