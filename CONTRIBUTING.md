# Contributing

The most useful thing you can send is a good bug report. [Open an issue](https://github.com/graypfroot/eff1gy/issues/new/choose), say which game and what you did. Attaching the save helps a ton, but it has your trainer name and ID in it, so only if you're ok with that.

Want something that's just for you? It might work as a [plugin](https://github.com/graypfroot/eff1gy/wiki/Plugins).

## Code

```
npm install
npm run dev
npm test
```

More on running it is in the [README](README.md#running-from-source).

- Small pull requests are easier to say yes to. For something big, open an issue first so you don't do it for nothing.
- `npm test` and `npm run typecheck` have to pass.
- If you change how a save gets read or written, add a test. The tests build their own saves, so no real ones go in the repo.
- Text in the app goes through `t("...")` and needs a line in every file in `src/locales`. Don't speak the language? Put the English in and say so in the pull request.

## Legality rules

- Say where the rule comes from: the game itself, your own saves, or public info about an event.
- If it flags a Pokémon someone really caught, it doesn't go in. Missing a fake is better than calling a real one fake.

## What won't get merged

- code or data copied from another save editor
- anything that talks to Nintendo's servers, or helps someone get around a ban
- ROMs, game dumps, console keys, or code that decrypts games
- ads, tracking, accounts or anything you have to pay for

## License

Eff1gy is GPLv3, and so is whatever you add to it.
