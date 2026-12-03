# Scout Sync guide

Scout Sync is a free scouting app for FRC teams. It runs in a web browser, works with no internet, and moves data between devices with QR codes. When any device gets internet, it can share everything through your team's own cloud.

You don't need to know how to code to use it or to set up your own copy.

## Pick where to start

| If you want to… | Read |
|---|---|
| Understand what the app does and why it's built this way | [How it works](how-it-works.md) |
| Set up your own copy for your team (about 20 minutes, once) | [Setting up your team's copy](setup.md) |
| Set up the cloud on Cloudflare (the trickiest part) | [Cloudflare setup guide](cloudflare.md) |
| Run it at a competition | [Using it at an event](event-day.md) |
| Fix something that isn't working | [Troubleshooting](troubleshooting.md) |

## The short version

1. **Scouts** fill in the **Scout** tab (or keep using [QRScout](https://github.com/FRC2713/QRScout)) and show a QR code.
2. **The hub laptop** scans those codes with a barcode scanner or webcam.
3. **Any device** can copy everything from the hub by pointing its camera at the hub's **Send** screen for about 10 seconds.
4. **Whenever a device has internet**, it uploads what it has to your cloud and downloads what everyone else uploaded.
5. **The Data tab** turns it all into team pages, match previews, comparisons, a picklist and charts.

![The Data tab's Team page](img/data-team.png)
