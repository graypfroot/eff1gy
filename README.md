# Eff1gy

Pokemon save editor for Windows. Opens saves from every main game, Red/Blue up to Scarlet/Violet and Legends Z-A.

Grab the installer from [releases](../../releases/latest). After that it updates itself.

> Eff1gy does not approve of cheating in competitive games. Do not use genned pokemon in competitive play.

## What it does

- edit party and boxes (species, moves, stats, IVs/EVs, shiny, nature, ability, held item, met info...)
- trainer info and bag
- drag pokemon around, ctrl+drag to copy, copy/paste between different games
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

`npm run dev` serves the UI on localhost:5188 and `npm run app:dev` opens it in the desktop window. `npm test` runs the tests, `npm run dist` builds the installer into `release/`.

Pushing to main builds a new release and installed copies pick it up on next launch.

## Credits

Data from [PokeAPI](https://pokeapi.co) and [Pokemon Showdown](https://github.com/smogon/pokemon-showdown), sprites from [PokeAPI/sprites](https://github.com/PokeAPI/sprites). Save format research owes a lot to [PKHeX](https://github.com/kwsch/PKHeX).

Not affiliated with Nintendo, Game Freak or The Pokemon Company.
