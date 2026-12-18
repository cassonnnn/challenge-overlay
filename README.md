# Challenge Overlay

A Windows app for streamers that tracks a challenge run across maps and shows it live in OBS: the map you are on, the ghost on each map, your progress and your best run. It comes with a control panel, run history, profiles, and an optional Stream Deck plugin.

## Download

**[Download the latest version](https://github.com/cassonnnn/challenge-overlay/releases/latest)**

On that page, under **Assets**:

- `Challenge-Overlay-Setup-x.y.z.exe` is the app.
- `com.challenge-overlay.controls.streamDeckPlugin` is the Stream Deck plugin (optional).

Windows 10 or 11, 64-bit.

## Install

1. Run `Challenge-Overlay-Setup-x.y.z.exe`.
2. Windows may show a blue "Windows protected your PC" box, because the installer is not code-signed. Click **More info**, then **Run anyway**.
3. The app opens its control panel and stays in the system tray while you stream.

## Add the overlay to OBS

1. In OBS, add a **Browser Source**.
2. Set the URL to `http://127.0.0.1:8767/megapoc-overlay.html`.
3. Set the width and height to the size shown at the bottom of the control panel (800 x 1600 by default).

The tray icon's menu has **Copy OBS overlay URL** if you would rather paste it.

## Stream Deck plugin

Double-click `com.challenge-overlay.controls.streamDeckPlugin` and Stream Deck installs it. It needs Stream Deck 7.1 or newer and the app running.

Actions: set the ghost for the current map (keys or a dial), Blood Moon, undo, randomise maps, end run, and a status key.

## Updates

The app updates itself. It checks for a new version when it starts and every few hours, downloads it in the background, and installs it the next time you quit, so it never interrupts a stream. When a new version is ready, a banner appears at the top of the control panel with a **Restart and update** button if you want it straight away. The same option is in the tray icon's menu.

The Stream Deck plugin does not update itself. If a release includes a new plugin file, download it and double-click it.

## Your data

Settings, profiles, run history and automatic backups are stored on your own PC. Right-click the tray icon and choose **Open settings folder** to see them. Nothing is sent anywhere; the only thing the app contacts is GitHub, to check for updates.

## Found a glitch?

[Open an issue](https://github.com/cassonnnn/challenge-overlay/issues) and say what you did, what you expected and what happened. The version number is at the bottom of the tray menu.

## Credits

The bundled fonts are used under their own open licences, included with the app in `licences/fonts`.

This is a fan-made tool and is not affiliated with or endorsed by any game developer or publisher.
