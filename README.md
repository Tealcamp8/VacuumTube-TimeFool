# VacuumTube
<p>
    <a href="https://github.com/shy1132/VacuumTube/stargazers">
      <img alt="Stars" title="Stars" src="https://img.shields.io/github/stars/shy1132/VacuumTube?style=shield&label=%E2%AD%90%20Stars&branch=main&kill_cache=1%22" />
    </a>
    <a href="https://github.com/shy1132/VacuumTube/releases/latest">
      <img alt="Latest Release" title="Latest Release" src="https://img.shields.io/github/v/release/shy1132/VacuumTube?style=shield&label=%F0%9F%9A%80%20Release">
    </a>
    <a href="https://klausenbusk.github.io/flathub-stats/#ref=rocks.shy.VacuumTube&interval=infinity&downloadType=installs%2Bupdates">
      <img alt="Flathub Downloads" title="Flathub Downloads" src="https://img.shields.io/badge/dynamic/json?color=informational&label=Downloads&logo=flathub&logoColor=white&query=%24.installs_total&url=https%3A%2F%2Fflathub.org%2Fapi%2Fv2%2Fstats%2Frocks.shy.VacuumTube">
    </a>
    <a href="https://github.com/shy1132/VacuumTube/blob/main/LICENSE">
      <img alt="License" title="License" src="https://img.shields.io/github/license/shy1132/VacuumTube?label=%F0%9F%93%9C%20License" />
    </a>
</p>

> **This is a personal fork of [shy1132/VacuumTube](https://github.com/shy1132/VacuumTube).** It adds one optional watch-time-limit feature, and two disclosures apply to it:
>
> **Inspiration:** the time-limit idea comes entirely from [ClockwiseTV](https://www.clockwisetv.com/), the ad-free, human-curated kids' video app that Hank Green founded with Leslie Morgan. This fork is unaffiliated with it, uses none of its code, content or branding, and is not endorsed by it.
>
> **AI-built:** the time-limit feature was written with an AI coding assistant (Buffy, in Freebuff/Codebuff). [AI-DISCLOSURE.md](AI-DISCLOSURE.md) records what that covers, what was human-directed, and what has not been verified.

VacuumTube is an unofficial wrapper of YouTube Leanback (the console and Smart TV version of YouTube) for the desktop, with a built-in adblocker and minor enhancements.

## What exactly is this?

It is **not** a custom client, YouTube Leanback is an official interface. This project simply encompasses it and makes it usable as a standalone desktop application.

YouTube Leanback is just an HTML5 app, and so you *can* just use it in your browser by going to https://www.youtube.com/tv, but they intentionally block browsers unless it's one of their console or TV apps.

You can technically bypass this by spoofing your user agent, but it isn't the same experience you'd get on a console or TV as it doesn't support controllers outside of the official app, and it's just a much more involved process to get it working.

VacuumTube solves all of this by wrapping it with Electron, pretending to be the YouTube app, implementing controller *and* touch support, and overall making it a much better experience than just spoofing your user agent.

If there's anything that you think makes it look lazy or half-baked, open an issue! The goal is to make it feel as official as possible, while also providing niceties like ad blocking, DeArrow and userstyles.

## Installing

### Windows

If you don't know the difference, pick the Installer.

- [Installer](https://github.com/Tealcamp8/VacuumTube-TimeFool/releases/latest/download/VacuumTube-Setup.exe)
- Portable ZIP:
  - [x64 / amd64](https://github.com/Tealcamp8/VacuumTube-TimeFool/releases/latest/download/VacuumTube-x64-Portable.zip)
  - [Arm® 64](https://github.com/Tealcamp8/VacuumTube-TimeFool/releases/latest/download/VacuumTube-arm64-Portable.zip)

### macOS

Note that macOS builds are not yet signed.

- [Apple Silicon / M-series](https://github.com/Tealcamp8/VacuumTube-TimeFool/releases/latest/download/VacuumTube-arm64.dmg)
- [Intel](https://github.com/Tealcamp8/VacuumTube-TimeFool/releases/latest/download/VacuumTube-x64.dmg)
- [Universal](https://github.com/Tealcamp8/VacuumTube-TimeFool/releases/latest/download/VacuumTube-universal.dmg)

### Linux

In most cases, you very likely want to use the [Flatpak](https://flathub.org/apps/rocks.shy.VacuumTube), which works across all distributions and common architectures.

Otherwise, you can use a distribution package or a portable one. If you don't know the difference, you likely want amd64.

- amd64 / x86_64
  - [AppImage](https://github.com/Tealcamp8/VacuumTube-TimeFool/releases/latest/download/VacuumTube-x86_64.AppImage)
  - [Ubuntu/Debian/Mint (.deb)](https://github.com/Tealcamp8/VacuumTube-TimeFool/releases/latest/download/VacuumTube-amd64.deb)
  - [tarball](https://github.com/Tealcamp8/VacuumTube-TimeFool/releases/latest/download/VacuumTube-x64.tar.gz)
- Arm® 64 / aarch64
  - [AppImage](https://github.com/Tealcamp8/VacuumTube-TimeFool/releases/latest/download/VacuumTube-arm64.AppImage)
  - [Ubuntu/Debian/Mint (.deb)](https://github.com/Tealcamp8/VacuumTube-TimeFool/releases/latest/download/VacuumTube-arm64.deb)
  - [tarball](https://github.com/Tealcamp8/VacuumTube-TimeFool/releases/latest/download/VacuumTube-arm64.tar.gz)

### Samsung TV (Tizen 6+, 2021 and newer)

Samsung TVs run Tizen, not Electron, so the TV version is a small Tizen app that runs YouTube TV through Samsung's Cobalt engine, loads VacuumTube's own preload features through a small compatibility layer, and adds the timeFool time limit. It comes in two packages:

- [VacuumTube-TV-Starter.wgt](https://github.com/Tealcamp8/VacuumTube-TimeFool/releases/latest/download/VacuumTube-TV-Starter.wgt): the app to open from the home row. It starts the proxy, then opens the player.
- [VacuumTube-TV.wgt](https://github.com/Tealcamp8/VacuumTube-TimeFool/releases/latest/download/VacuumTube-TV.wgt): the Cobalt player. Keep it installed, but open **VacuumTube** (the Starter app), not **VacuumTube TV**.

Install both with [Apps2Samsung](https://github.com/reisxd/Apps2Samsung):

1. Put the TV in Developer Mode and connect Apps2Samsung to it.
2. In Apps2Samsung settings, enable **Force Samsung Certificate** and **Partner Signing**.
3. If an older VacuumTube TV package is installed, uninstall it first.
4. Open the TV page, choose **Custom WGT File** in the Release dropdown, select `VacuumTube-TV.wgt` and install it.
5. Repeat for `VacuumTube-TV-Starter.wgt`.
6. Put **VacuumTube** (Starter) on the home row and open it. It starts its own proxy copy and then opens the player. After a full restart, always open the Starter app, because the TV does not reliably start background services at boot.

The installed shell loads the VacuumTube TV userscript from the latest GitHub release at launch, so feature changes ship with regular releases without reinstalling the `.wgt`. Changes to the shell itself need a new `.wgt` install. Open **Settings → VacuumTube → VacuumTube Settings** in YouTube TV to change the VacuumTube options. The TV settings screen has General, Playback, Appearance, Controls & Devices and Advanced categories and covers:

- Block Ads, SponsorBlock (with segment categories), DeArrow, Return Dislikes
- Block Continue Watching, Remove Super Resolution, Time Limit (with prompt times and position)
- Hide Shorts, Guide Tabs, Unlock Resolution, Filter Video Codecs (h264ify)
- Pause on Blur, Default Guest Mode, Screensaver Dimmer, Low Memory Mode
- Optional features: Music Mode, Show Remaining Time, Ultrawide Support
- Touch Overlay, Controller Support, Custom CSS (Userstyles)
- The desktop input helpers also come along: keyboard volume, playback speed, captions, long-press Enter, right-click back and controller mapping

Custom CSS files go in `/home/owner/share/vacuumtube-tv-userstyles` on the TV. The folder is created by the updated `.wgt` service; install the updated `VacuumTube-TV.wgt` and `VacuumTube-TV-Starter.wgt` to use Custom CSS. All other features load from the userscript fetched from the latest release, so reopening the Starter app after a release update is enough for them.

Desktop-only settings are not in the TV menu: Fullscreen, No Window Decorations, Keep on Top, Hardware Decoding, Wayland HDR and Automatic Updates (the TV shell always loads the latest release userscript). Device Discoverability (DIAL) uses the TV's own casting support and is not reimplemented by the TV userscript.

If something fails, open `http://<TV-IP>:8101/__vtlog` on a computer or phone on the same network to see the proxy log. The log reports how many VacuumTube modules loaded and any module error.

## Settings

VacuumTube has some settings that you can change, which are located in the YouTube settings. They can also be opened by pressing `Ctrl+O` on your keyboard.

- Ad Block
  - Seamlessly blocks video and feed ads, not subject to YouTube's methods of preventing blockers
- SponsorBlock
  - Automatically skips sponsored (and/or other) segments in videos based on a [community-contributed database](https://sponsor.ajay.app/)
- DeArrow
  - Replaces titles and thumbnails with more accurate, less sensationalized versions from a public crowdsourced database
- Return Dislikes
  - Uses community data from the [Return YouTube Dislike API](https://returnyoutubedislike.com) to show rough dislike counts
- Block Continue Watching
  - Blocks the "Video paused. Continue watching?" prompt that appears after being idle for a while
- Remove Super Resolution
  - Removes \"Super resolution\" (AI upscaled) qualities from low quality videos
- Hide Shorts
  - Hides YouTube Shorts from the homepage
- Guide Tabs
  - Allows you to choose which guide tabs are shown on the sidebar
- Unlock Resolution
  - Removes monitor resolution cap and allows you to watch videos at any resolution
- Filter Video Codecs
  - Allows you to block specific video codecs, forcing YouTube to pick an alternative. Similiar to [h264ify](https://github.com/erkserkserks/h264ify), but more powerful
- Hardware Decoding
  - Uses your GPU to decode videos when possible
- Wayland HDR (Linux)
  - Enables HDR on Wayland (Linux) platforms, but can cause desaturated colors on unsupported platforms. Requires up to date drivers and a compatible Wayland compositor. See [HDR - Arch Wiki](https://wiki.archlinux.org/title/HDR)
- Low Memory Mode
  - Tells YouTube to enable it's low memory mode
- Fullscreen
  - Enables fullscreen, and makes VacuumTube always launch in fullscreen
- No Window Decorations
  - Disables window decorations, including the title bar and window border
- Keep on Top
  - Enables Keep on Top, and makes VacuumTube launch with the window pinned on top of every other window
- Pause on Blur
  - Pause current video when VacuumTube loses focus (e.g. tabbing out or minimizing the window)
- Time Limit
  - After choosing your profile, asks how long you want to watch for (with custom times, or no timer for live streams, podcasts and music) and only shows videos that fit. When a video ends it shows the time left and asks whether to leave or keep watching. If the time runs out during a video, the video finishes first and VacuumTube then says the timer is up and closes
- Default Guest Mode
  - Automatically enter guest mode on launch
- Screensaver Dimmer
  - Dims the screen after a period of inactivity when menus are idle or video is paused
- Features
  - Contains extra experimental features that add extra functionality: **Music Mode**, **Show Remaining Time**, **Ultrawide Support**
- Custom CSS (Userstyles)
  - Enables injection of custom CSS styles. See the section below for more information
- Touch Overlay
  - Enables on-screen touch controls for easier navigation when touch input is detected
- Controller Support
  - Enables support for game controllers, including navigation and video playback controls. Requires an external controller, such as an Xbox controller. Can be turned off to avoid conflicting with apps like JoyToKey
- Device Discoverability
  - Allows VacuumTube to be discovered by the YouTube mobile app on devices within the same local network (DIAL)

## Extra Input Mappings

VacuumTube exposes a few extra input mappings for actions that may be desired on a desktop:

- `Ctrl+O`
  - Open VacuumTube Settings
- `Ctrl+Shift+C`
  - Copy current video URL to clipboard
- `Shift+Enter`
  - Simulate long-press of the Enter key
- `Right Click`
  - Go back
- `+` or `Start`
  - Increase volume
- `-` or `Select`
  - Decrease volume
- `M` or `L3`
  - Toggle mute
- `P`
  - Toggle playback speed modification
- `D`
  - Increase playback speed
- `A`
  - Decrease playback speed
- `C`
  - Toggle captions

## Custom CSS (Userstyles)

You can apply custom styles to VacuumTube by first enabling it in the settings, and then creating `.css` files in the userstyles folder. They can then be managed in VacuumTube settings. You can access the developer tools by pressing **Ctrl+Shift+I**, which are extremely helpful when writing custom CSS.

The userstyles folder is located in the config folder mentioned below.

## VacuumTube Flags

- `--version`/`-v`
  - Prints current version and exits
- `--portable`/`-p`
  - Operates VacuumTube in portable mode, setting data directory to the one you specify, or defaulting to `data` in the executable directory (you can also create `portable.txt` in the executable directory, which works in the same way)
- `--fullscreen`
  - Forces VacuumTube to open in fullscreen
- `--no-window-decorations`
  - Opens VacuumTube with hidden window decorations
- `--enable-devtools`
  - Opens VacuumTube with the Chromium developer tools open
- `--debug-gpu`
  - Opens chrome://gpu in VacuumTube, helpful for debugging issues
- `[url]` or `--deeplink [url]`
  - Opens a specific YouTube URL within Leanback. You'll be prompted to choose an account before the URL is opened.
  - If VacuumTube is already open, the URL is opened in the existing instance instead
  - The `https://` part is optional
  - The `youtube.com/` also is optional
  - `youtu.be` links work too
  - The smallest form is pure query parameters, like `v=Something` 
  - `vacuumtube 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' --fullscreen`
  - `vacuumtube --fullscreen 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'`
  - `vacuumtube --fullscreen 'youtube.com/watch?v=dQw4w9WgXcQ'`
  - `vacuumtube --fullscreen 'watch?v=dQw4w9WgXcQ'`
  - `vacuumtube --fullscreen 'v=dQw4w9WgXcQ'`
  - `vacuumtube --deeplink 'https://youtu.be/dQw4w9WgXcQ'`
  - If using the Flatpak, you should swap `vacuumtube (args)` for `flatpak run rocks.shy.VacuumTube -- (args)`.
  - Flags VacuumTube doesn't know about (like Chromium flags) take the argument right after them as their value. To make sure a URL is always picked up, use `--deeplink`, put it after `--` (e.g. `vacuumtube --fullscreen -- 'v=dQw4w9WgXcQ'`), or give other flags their value with `=` (e.g. `--ozone-platform=wayland`)

## Chromium Flags

You can provide extra command line flags to Chromium via the `flags.txt` file located in the config folder.

For example, putting `--disable-gpu` into the `flags.txt` file will cause VacuumTube to run with the GPU disabled. You can find more flags by searching for Chromium command line flags, but you likely won't need to mess with this.

Flags that take a value can be written as either `--name=value` or `--name value` (e.g. `--ozone-platform=wayland` or `--ozone-platform wayland`).

## Config Folder

Your config folder is located at:

- **Windows**: `%APPDATA%\VacuumTube\`
- **macOS**: `~/Library/Application Support/VacuumTube/`
- **Linux**: `~/.config/VacuumTube/`
- **Linux (Flatpak)**: `~/.var/app/rocks.shy.VacuumTube/config/VacuumTube/`
- **Portable (Default)**: `(executable directory)\data\`

## Building from Source

You should always clone from a release tag of this fork, since the latest commit may contain incomplete features and bugs. Tags here match the fork's own releases, so check out the tag you downloaded from rather than upstream's.

Builds will be created in the dist/ folder.

```sh
git clone https://github.com/Tealcamp8/VacuumTube-TimeFool
cd VacuumTube-TimeFool

# Build a published release instead of the tip of main
git checkout <tag>

# Install Dependencies
npm i

# Run without packaging
npm run start

# Run the automated tests
npm test

# Or package builds for your operating system
npm run windows:build
npm run mac:build
npm run linux:build(-unpacked,-appimage)
```
