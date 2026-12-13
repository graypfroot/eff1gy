# Eff1gy

Pokemon save editor for Windows, Mac and Linux. Opens saves from every main game, Red/Blue up to Scarlet/Violet and Legends Z-A.

> Eff1gy does not approve of cheating in competitive games. Do not use genned pokemon in competitive play.

## Download

Get it from [releases](../../releases/latest):

| | |
|-|-|
| Windows | `Eff1gy-Setup-<version>.exe` |
| Mac (Intel or Apple Silicon) | `Eff1gy-<version>-mac.dmg` |
| Ubuntu, Debian, Mint, Pop!_OS | `Eff1gy-<version>-ubuntu.deb` |
| Any other Linux | `Eff1gy-<version>-linux.AppImage` |

Windows and Linux update themselves. On Mac it tells you when a new version is out and you grab the new dmg.

**Mac:** the app isn't signed with an Apple developer account so the first time you open it macOS will block it. Go to System Settings > Privacy & Security, scroll down and hit Open Anyway. Or run `xattr -cr /Applications/Eff1gy.app` in Terminal.

**Linux:** `sudo apt install ./Eff1gy-*-ubuntu.deb` for the deb. For the AppImage, `chmod +x` it and run it. On Ubuntu use the deb, the AppImage won't start there without extra setup.

## What it does

- edit party and boxes (species, moves, stats, IVs/EVs, shiny, nature, ability, held item, met info...)
- trainer info and bag
- drag pokemon around, ctrl+drag (option+drag on mac) to copy, copy/paste between different games
- undo/redo
- batch edit a box or everything at once
- basic legality check (impossible moves, bad stats, wrong ability/gender). it does not check encounters yet
- import/export single pokemon files (.pk1 to .pk9, .pb7, .pb8, .pa8, .pa9)
- keeps a backup every time it overwrites a save

Always keep your own backup too. Most formats have only been tested against generated saves so far, not real cartridges.

## Running from source

```
npm install
npm run dev
npm run app:dev
```

`npm run dev` serves the UI on localhost:5188 and `npm run app:dev` opens it in the desktop window. `npm test` runs the tests, `npm run dist` builds the installer for whatever OS you're on into `release/`.

Pushing to main builds Windows, Mac and Linux on GitHub Actions and puts them all in one release. Installed copies pick it up on next launch.

## Credits

Data from [PokeAPI](https://pokeapi.co) and [Pokemon Showdown](https://github.com/smogon/pokemon-showdown), sprites from [PokeAPI/sprites](https://github.com/PokeAPI/sprites). Save format research owes a lot to [PKHeX](https://github.com/kwsch/PKHeX).

Not affiliated with Nintendo, Game Freak or The Pokemon Company.
