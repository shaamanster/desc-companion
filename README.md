# Desk Companion

**English** | [Українська](README.uk.md)

**One shared timer on every device. Turn an old Android phone into a permanent focus display.**

Desk Companion is a lightweight, self-hosted productivity dashboard for a Raspberry Pi. It shows a large clock, a visual countdown, your current task and workday progress. It is designed to make passing time easier to notice and support everyday focus, including ADHD workflows.

![Desk Companion in landscape](docs/screenshot.jpg)

Start a timer on your computer and see the same countdown on your phone. Pause it on the phone and the change appears on the computer. Phones, tablets and desktop browsers use one shared state on the Pi; there is no need to refresh after each action.

## Features

- Large 24-hour clock, date and day of the week.
- Visual countdown: a shrinking circular sector gradually changes from green through orange to red.
- **25 minutes by default.** Tap the circle to start, tap again to pause, and tap again to resume.
- Four permanent **5 / 15 / 30 / 60 min** buttons in two columns between the clock and timer. Each starts a new countdown immediately.
- Custom durations from 1 to 1440 minutes, reset and stopwatch in the Controls panel.
- An optional shared task label. A task is never required to start a timer.
- Task autosave with an inline save status, a local draft and retry after reconnection.
- Configurable workday start/end, progress bar and time remaining. Overnight shifts are supported.
- Optional break, water and movement reminders.
- One quiet tone when the timer finishes, three at the configured end of the workday, plus visual notifications.
- Dark interface, dim mode and a small display shift once a minute.
- Landscape first, with a portrait layout as well.
- English and Ukrainian interface languages, saved independently on each device.

## Requirements

**Host:** a Raspberry Pi or another Linux host running Docker Engine and Docker Compose v2. The BusyBox image supports ARM; this project has been tested on an ARM64 (`aarch64`) Raspberry Pi.

**Client:** a browser with JavaScript, localStorage and SVG. The interface uses ES5 and CSS flexbox to accommodate older Android WebViews, including Android 7. Open the same URL on your desktop, tablet or phone. The installed WebView version depends on the device.

No Node.js, Python, npm, database or separate backend daemon is required on the host. There are no external API calls, CDNs, web fonts or network dependencies during normal operation.

## Quick start on a Raspberry Pi

```sh
git clone https://github.com/shaamanster/desc-companion.git
cd desc-companion
cp .env.example .env
id -u
id -g
```

Edit `.env` for your host:

```dotenv
DESK_BIND_IP=192.168.1.5
DESK_PORT=8092
DESK_UID=1000
DESK_GID=1000
```

`DESK_BIND_IP` is your Pi's LAN IP address; `DESK_PORT` must be free. Set UID and GID to the user who creates `data/`, using the output of `id -u` and `id -g`. The address above is an installation example; replace it for your network.

```sh
mkdir -p data/public
chmod 700 data
chmod +x public/cgi-bin/state
sudo docker compose -p desk-companion config --quiet
sudo docker compose -p desk-companion up -d
```

Open **http://192.168.1.5:8092/** from any device on the same network, substituting your configured address and port. Without an `.env` file, the default binding is `127.0.0.1:8092`, accessible only on the host itself.

Desk Companion runs as its own Compose project. A separate directory and an unused port allow it to coexist with Zabbix or other containers. Installing it does not require restarting Docker or the Pi.

## Android and Webview Kiosk

1. Install [Webview Kiosk from F-Droid](https://f-droid.org/en/packages/uk.nktnet.webviewkiosk/index.html), package `uk.nktnet.webviewkiosk`. See the [kiosk documentation](https://webviewkiosk.nktnet.uk/).
2. Set its start/home URL to your Desk Companion address.
3. Enable JavaScript, DOM storage/localStorage and local HTTP if disabled. Setting names vary between kiosk versions.
4. Enable fullscreen, landscape orientation and keep-screen-on. On Huawei devices, exclude the kiosk from battery optimization if the system keeps closing it.
5. Disable periodic page reloads: synchronization does not need them.
6. Touch the screen once after loading to allow audio playback. Use **Settings → Test sound** and adjust the phone's media volume.
7. Use moderate system brightness. Dimming and shifting reduce static content but do not guarantee protection from screen burn-in.

Leave the task field empty if you prefer. It is simply an optional reminder of what you are focusing on.

## Interface language

Open **Controls → Language** and choose **English** or **Українська**. English is the default. The selection is saved on that device and survives page reloads.

Buttons, dates, settings, status messages, notifications and accessible labels are translated. Your task text is shared as entered and is not translated.

## Controls

**Circle:** start, pause or resume the active session. Tapping after a completed countdown starts the default 25 minutes.

**5 / 15 / 30 / 60 min:** immediately replace the current countdown. For another duration, open **Controls**.

**Reset:** stop the countdown and return to 25 minutes. In stopwatch mode, reset clears the elapsed time. Switching modes pauses the previous session while retaining its value.

**Task:** edits save automatically after a short typing pause. The status below the field shows whether the text has been saved. A failed connection leaves the draft in the browser and retries saving when the connection returns; it does not interrupt typing with a command popup. A newer draft is not overwritten by an older acknowledgement.

**Sound:** one short quiet tone for the timer, three for the end of the workday, and one for a reminder. The workday ends at the configured time, not necessarily midnight. Opening the page after the workday has ended does not play a late end-of-day sound.

**Reminders:** disabled by default. Set an interval of 1–1440 minutes, or 0 to disable that reminder. Returning after a long absence does not replay a queue of missed reminders.

## Shared state versus device settings

**Shared:** timer/stopwatch mode, duration, start, pause, remaining/elapsed time and the task label.

**Local to each device:** language, sound, dimming, display shifting, workday hours and reminder intervals. For example, you can keep sound enabled on the phone while muting it on the desktop.

Updates normally arrive about once per second. Hidden tabs stop polling and synchronize when brought back into view. There are no user accounts: devices that can access the LAN address control the same timer.

## Architecture and persistence

```text
Phone / tablet / desktop browser
    ├── HTML + CSS + ES5 JavaScript
    ├── GET shared/state.json — shared state once a second
    └── GET/POST cgi-bin/state — initial synchronization / commands
                         │
              BusyBox httpd, one container
                         │
              data/ — persistent state files
```

- `public/index.html`, `public/style.css`, `public/i18n.js` and `public/app.js`: a frontend with no build step.
- `public/cgi-bin/state`: a shell CGI handler that validates commands and serializes changes with `flock`.
- `data/state`: the private state file; `data/public/state.json`: its public representation.
- Writes are atomic: a temporary file replaces the previous one. Reads do not rewrite state every second.
- A running countdown uses an absolute end timestamp; the stopwatch uses a start timestamp plus accumulated active time.
- Initial synchronization accounts for the clock difference between the client and Pi. The clock and workday use the device's local time.
- localStorage holds cached state, unsaved task drafts and device preferences. The Pi remains the source of shared state.

The container runs as a non-root user, with a read-only root filesystem and no Linux capabilities. `public/` is mounted read-only; only `data/` is writable. Limits: **20 MiB RAM**, 0.25 CPU and 32 processes. `restart: unless-stopped` enables automatic startup after Docker or host restarts.

Short measurements on the original Pi with several connected clients showed roughly 0.5–1.4 MiB RAM and 1–2% CPU. These are snapshots of one installation, not a guaranteed load profile.

## Updates, backups and shutdown

```sh
git pull --ff-only
sudo docker compose -p desk-companion up -d
```

Static assets and CGI are bind-mounted: editing them requires **no image rebuild or container restart**. Refresh the page once after frontend changes. Timer actions then synchronize automatically.

Back up `.env` and `data/`. Both are excluded from Git so local configuration and task state stay out of the repository. You can briefly stop only this Compose project to take a consistent file backup.

```sh
sudo docker compose -p desk-companion stop
sudo docker compose -p desk-companion start
# Remove the container while retaining bind-mounted data:
sudo docker compose -p desk-companion down
```

## Offline behavior and limits

An already open page keeps counting during a Wi-Fi interruption. Once connected again, it loads the current Pi state. Timer commands without server confirmation show a message and are not silently replayed. Task text is different: saving a task is idempotent, so an unsaved draft is retained and retried after reconnection.

Loading the page from scratch without a network depends on WebView caching and is not guaranteed. Neither Service Workers nor deprecated AppCache are used. If Android closes or suspends the kiosk, an exact background alarm is not guaranteed; the time is recalculated when the page returns. Keep the kiosk open and the screen awake for a permanent display.

Audio may be blocked until the first touch after loading. Actual volume depends on the phone. Check the installed WebView and audio behavior on the target device.

## Development checks

Run from the repository root on a development machine:

```sh
node --check public/app.js
node --check public/i18n.js
node tests/test_client.js
python3 tests/test_shared.py
```

Node.js and Python are needed only for these checks, not at runtime. CGI tests use isolated temporary files and never change a running timer. Tests cover shared state, pause/resume, stopwatch, Unicode tasks, validation, persistence, completion, sound counts, circle interaction, autosave retries, stale acknowledgements and both languages.

## Future scope

MQTT, calendars, session statistics, project history and external integrations are not implemented. The design stays small: one display, one shared timer and one container.
