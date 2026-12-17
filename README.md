# Eff1gy

[![downloads](https://img.shields.io/github/downloads/graypfroot/eff1gy/total?label=downloads)](https://github.com/graypfroot/eff1gy/releases) [![latest downloads](https://img.shields.io/github/downloads/graypfroot/eff1gy/latest/total?label=latest%20release%20downloads)](https://github.com/graypfroot/eff1gy/releases/latest) [![release](https://img.shields.io/github/v/release/graypfroot/eff1gy?label=version)](https://github.com/graypfroot/eff1gy/releases/latest) [![release date](https://img.shields.io/github/release-date/graypfroot/eff1gy?label=released)](https://github.com/graypfroot/eff1gy/releases/latest) [![stars](https://img.shields.io/github/stars/graypfroot/eff1gy?style=flat)](https://github.com/graypfroot/eff1gy/stargazers) [![forks](https://img.shields.io/github/forks/graypfroot/eff1gy?style=flat)](https://github.com/graypfroot/eff1gy/forks) [![watchers](https://img.shields.io/github/watchers/graypfroot/eff1gy?style=flat)](https://github.com/graypfroot/eff1gy/watchers) [![issues](https://img.shields.io/github/issues/graypfroot/eff1gy)](https://github.com/graypfroot/eff1gy/issues) [![closed issues](https://img.shields.io/github/issues-closed/graypfroot/eff1gy)](https://github.com/graypfroot/eff1gy/issues?q=is%3Aclosed) [![last commit](https://img.shields.io/github/last-commit/graypfroot/eff1gy)](https://github.com/graypfroot/eff1gy/commits/main) [![commits](https://img.shields.io/github/commit-activity/m/graypfroot/eff1gy)](https://github.com/graypfroot/eff1gy/commits/main) [![license](https://img.shields.io/github/license/graypfroot/eff1gy)](https://github.com/graypfroot/eff1gy/blob/main/LICENSE) [![language](https://img.shields.io/github/languages/top/graypfroot/eff1gy)](https://github.com/graypfroot/eff1gy) [![repo size](https://img.shields.io/github/repo-size/graypfroot/eff1gy)](https://github.com/graypfroot/eff1gy)

*like effigy. or eff 1 guy. the guy is me.*

Pokemon save editor for Windows, Mac, Linux and your phone. Opens saves from every main game, Red/Blue up to Scarlet/Violet and Legends Z-A.

> **Not for competitive play.** Eff1gy does not approve of cheating in competitive games. Do not use genned pokemon in competitive play.

> **Eff1gy will always be free. That's a promise.** No ads, no paywall, no premium version, not now and not ever. It's made by one person, for everybody who loves these games. If someone sold you Eff1gy, you got scammed. The only real download is this repo.

## Download

| | |
|-|-|
| Windows | [Eff1gy-Setup.exe](https://github.com/graypfroot/eff1gy/releases/latest/download/Eff1gy-Setup.exe) |
| Mac (Intel and Apple Silicon) | [Eff1gy-mac.dmg](https://github.com/graypfroot/eff1gy/releases/latest/download/Eff1gy-mac.dmg) |
| Ubuntu, Debian, Mint, Pop!_OS | [Eff1gy-ubuntu.deb](https://github.com/graypfroot/eff1gy/releases/latest/download/Eff1gy-ubuntu.deb) |
| Any other Linux | [Eff1gy-linux.AppImage](https://github.com/graypfroot/eff1gy/releases/latest/download/Eff1gy-linux.AppImage) |
| Phone or any browser | [graypfroot.github.io/eff1gy](https://graypfroot.github.io/eff1gy/) |
| 3DS (homebrew, see [Eff1gy Link](../../wiki/Eff1gy-Link)) | scan the QR below with FBI, or [Eff1gy-Link.cia](https://github.com/graypfroot/eff1gy/releases/latest/download/Eff1gy-Link.cia) / [Eff1gy-Link.3dsx](https://github.com/graypfroot/eff1gy/releases/latest/download/Eff1gy-Link.3dsx) |
| Switch (homebrew, see [Eff1gy Link](../../wiki/Eff1gy-Link)) | [Eff1gy-Link.nro](https://github.com/graypfroot/eff1gy/releases/latest/download/Eff1gy-Link.nro) |

<img src="public/link-qr.png" width="140" alt="QR code for Eff1gy Link"> On a 3DS with custom firmware: open FBI, Remote Install, Scan QR Code.

On a Switch with custom firmware: open the Homebrew Menu and press Y, then in Eff1gy on your PC click Get Link, Install on Switch. After that it updates itself.

The links always grab the newest version. Older ones are on the [releases](../../releases) page.

Windows and Linux update themselves after you install. Mac tells you when there's a new version (see below).

### Mac

Needs macOS 12 or newer.

1. Download [Eff1gy-mac.dmg](https://github.com/graypfroot/eff1gy/releases/latest/download/Eff1gy-mac.dmg) and open it.
2. Drag Eff1gy into the Applications folder.
3. Open Eff1gy from Applications. macOS will say it can't verify the app. Click Done.
4. Go to System Settings > Privacy & Security and scroll to the bottom. You'll see a line saying Eff1gy was blocked. Click Open Anyway and enter your password.
5. Click Open on the popup. From now on it opens like any other app.

On macOS 12 step 4 is System Preferences > Security & Privacy > General instead.

If it says the app is damaged, or there's no Open Anyway button, open Terminal and run this, then open Eff1gy again:

```
xattr -cr /Applications/Eff1gy.app
```

This is just because Eff1gy isn't signed with a paid Apple developer account, nothing is wrong with the app.

Updating on Mac: when a new version is out there's a Download button in the bottom right (or Help > Check for Updates). That downloads the new dmg. Quit Eff1gy, open the dmg and drag Eff1gy into Applications again, replacing the old one. You'll probably need to do the Open Anyway step (or the Terminal command) again after each update.

### Linux

Ubuntu, Debian and anything based on them (Mint, Pop!_OS, Zorin...): download [Eff1gy-ubuntu.deb](https://github.com/graypfroot/eff1gy/releases/latest/download/Eff1gy-ubuntu.deb), then in the folder you saved it to run

```
sudo apt install ./Eff1gy-ubuntu.deb
```

When it updates it'll ask for your password, that's apt installing the new version.

Other distros: download [Eff1gy-linux.AppImage](https://github.com/graypfroot/eff1gy/releases/latest/download/Eff1gy-linux.AppImage), then

```
chmod +x Eff1gy-linux.AppImage
./Eff1gy-linux.AppImage
```

Don't use the AppImage on Ubuntu 24.04 or newer, it won't start there. Use the deb.

### Phone

Open [graypfroot.github.io/eff1gy](https://graypfroot.github.io/eff1gy/) in Chrome or Safari, open your save from your emulator's save folder, edit, then hit Export. The edited save goes to your Downloads, copy it over the old one (keep a copy of the old one first).

You can add it to your home screen and it works offline after the first time.

## Is my copy real?

Eff1gy only comes from this repo. Official builds get signed when they're built here, and the app checks that signature every time it opens. If someone changed or rebuilt your copy, a red bar at the top tells you. On Windows and Mac a changed copy usually won't open at all.

Every release also comes with a `SHA256SUMS.txt` and a signed record of the build. With the [GitHub CLI](https://cli.github.com) you can check a download yourself:

```
gh attestation verify Eff1gy-Setup.exe --repo graypfroot/eff1gy
```

## What it does

- edit party and boxes (species, moves, stats, IVs/EVs, shiny, nature, ability, held item, met info...)
- trainer info and bag. add all fills a whole pouch at once, as many of each as you want
- unlock clothing (tools menu) in x/y, sun/moon if you play as the boy, scarlet/violet and legends z-a
- drag pokemon around, ctrl+drag (option+drag on mac) to copy, copy/paste between different games
- undo/redo
- batch edit a box or everything at once
- legality check and make legal (moves, stats, encounters, balls, shiny locks, events, pid/iv rng, ribbons, pokerus and more)
- import/export single pokemon files (.pk1 to .pk9, .pb7, .pb8, .pa8, .pa9)
- paste showdown sets and they come in legal, caught or hatched somewhere that makes sense, as close to the set as the game allows
- keeps a backup every time it overwrites a save
- eff1gy link, a small homebrew app for 3ds and switch, sends your save to eff1gy over wifi and takes your edits back (3ds: x/y to ultra moon plus diamond/pearl/platinum carts, switch: every pokemon game). it also works over the internet: press Y, scan the qr code with your phone, edit right there. needs custom firmware on the console
- desktop app finds your emulator saves (mGBA, melonDS, DeSmuME, RetroArch, Azahar/Citra, Ryujinx, yuzu forks) and reloads when the game saves
- holding an eff1gy (file menu): throw a busted save at it and it gets back what it can. bad checksums, a wrecked slot, the backup copy, cut off or padded files, pokemon that won't read. tells you what it fixed and what was gone
- plugins: drop in a .js file and it gets its own menu commands. they run locked down, no internet, no files, only the open save. see the wiki
- the app speaks english, norsk, dansk, íslenska, svenska, suomi, español, 简体中文, 日本語, 한국어 and português (file > settings). pokemon, move and item names stay in english for now

## Screenshots

<img src="screenshots/scarlet-violet.webp" width="100%" alt="scarlet violet">

<img src="screenshots/start.webp" width="49%" alt="start"> <img src="screenshots/stats.webp" width="49%" alt="stats">

<img src="screenshots/moves.webp" width="49%" alt="moves"> <img src="screenshots/origin.webp" width="49%" alt="origin">

<img src="screenshots/trainer.webp" width="49%" alt="trainer"> <img src="screenshots/bag.webp" width="49%" alt="bag">

<img src="screenshots/events.webp" width="49%" alt="events"> <img src="screenshots/blocks.webp" width="49%" alt="blocks">

<img src="screenshots/find.webp" width="49%" alt="find"> <img src="screenshots/right-click.webp" width="49%" alt="right click">

<img src="screenshots/tools.webp" width="49%" alt="tools"> <img src="screenshots/batch-edit.webp" width="49%" alt="batch edit">

<img src="screenshots/legality.webp" width="49%" alt="legality"> <img src="screenshots/make-legal.webp" width="49%" alt="make legal">

<img src="screenshots/living-dex.webp" width="49%" alt="living dex"> <img src="screenshots/mystery-gifts.webp" width="49%" alt="mystery gifts">

<img src="screenshots/showdown.webp" width="49%" alt="showdown"> <img src="screenshots/rescue.webp" width="49%" alt="rescue">

<img src="screenshots/plugins.webp" width="49%" alt="plugins"> <img src="screenshots/settings.webp" width="49%" alt="settings">

<img src="screenshots/consoles.webp" width="49%" alt="consoles"> <img src="screenshots/red-blue.webp" width="49%" alt="red blue">

<img src="screenshots/crystal.webp" width="49%" alt="crystal"> <img src="screenshots/platinum.webp" width="49%" alt="platinum">

<img src="screenshots/lets-go.webp" width="49%" alt="lets go"> <img src="screenshots/sword-shield.webp" width="49%" alt="sword shield">

<img src="screenshots/legends-arceus.webp" width="49%" alt="legends arceus"> <img src="screenshots/legends-z-a.webp" width="49%" alt="legends z a">

<img src="screenshots/light.webp" width="49%" alt="light"> <img src="screenshots/japanese.webp" width="49%" alt="japanese">

<img src="screenshots/supported-games.webp" width="49%" alt="supported games"> <img src="screenshots/about.webp" width="49%" alt="about">

<img src="screenshots/phone-start.webp" width="24%" alt="phone start"> <img src="screenshots/phone-boxes.webp" width="24%" alt="phone boxes"> <img src="screenshots/phone-edit.webp" width="24%" alt="phone edit"> <img src="screenshots/phone-bag.webp" width="24%" alt="phone bag">

## The other apps

Three more apps are built on Eff1gy's save code, so they read every game the same way it does.

- **[Eff1gy Arca](https://github.com/graypfroot/eff1gy-arca)** is a free bank. Park Pokémon from any game and take them out in any other, with an optional cloud backup and no account.
- **[Eff1gy Bytte](https://github.com/graypfroot/eff1gy-bytte)** is for trading. Trade between two saves, with your Arca bank, or with a friend over the internet using a short code. Trade evolutions happen like a real trade.
- **[Eff1gy Samle](https://github.com/graypfroot/eff1gy-samle)** is for collecting. Point it at all your saves and it shows your whole living dex in one place, and how to get what's missing.

## Running from source

```
npm install
npm run dev
npm run app:dev
```

`npm run dev` serves the UI on localhost:5188 and `npm run app:dev` opens it in the desktop window. `npm test` runs the tests, `npm run dist` builds the installer for whatever OS you're on into `release/`.

Every push to main makes a new release (windows, mac, linux) and the app updates itself next time you open it.

## License

GPLv3, see [LICENSE](LICENSE).

## Credits

Data from [PokeAPI](https://pokeapi.co) and [Pokemon Showdown](https://github.com/smogon/pokemon-showdown), sprites from [PokeAPI/sprites](https://github.com/PokeAPI/sprites). Brilliant Diamond/Shining Pearl location names from [Team Luminescent](https://github.com/TeamLumi/LumiPlat_NuzlockeTracker) (BSD-3-Clause, notice in `scripts/data`). Fonts are Nunito, Atkinson Hyperlegible Next and OpenDyslexic (SIL OFL 1.1, see `public/font-licenses.txt`).

Not affiliated with Nintendo, Game Freak or The Pokemon Company.
