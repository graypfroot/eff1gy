# Accessibility

Eff1gy should work for anyone who wants to edit a save.

## Settings

All of these are in File > Settings > Accessibility.

| Setting | What it does |
| --- | --- |
| Zoom | Makes everything bigger, up to 200%. `Ctrl` `+` and `Ctrl` `-` work too. In the browser version, use the browser's own zoom. |
| Font | Easy to read is Atkinson Hyperlegible, made for low vision. Dyslexia is OpenDyslexic. |
| High contrast | Black and white with strong edges, in the dark and the light theme. |
| No animations | Nothing moves. |
| Keep messages until I close them | Messages at the bottom stay instead of fading after a few seconds. |

High contrast and no animations turn on by themselves if your computer asks for them. Windows' own contrast themes work too.

## Keyboard

Everything works without a mouse.

| Keys | What they do |
| --- | --- |
| `F10` | Go to the menus. Arrow keys move, `Enter` opens, `Escape` goes back. |
| `F6` | Jump between the editor, the toolbar and the box |
| `Ctrl` `1` | Go to the box |
| Arrow keys | Move around the box or the party |
| `Page Up` / `Page Down` | Previous or next box |
| `Home` / `End` | First or last slot in the box |
| `Shift` `F10` | Open the menu for the selected slot |
| `Ctrl` `X`, then `Ctrl` `V` | Move a Pokémon, the same as dragging it |
| `Ctrl` `F`, then `Enter` | Find a Pokémon and go to the next match |

On a Mac it's `Cmd` instead of `Ctrl`.

## Screen readers

Every slot says who's in it: name, level, gender, shiny, held item, and if it's illegal. Fields, menus, lists and messages have names too.

This was checked through what Windows hands to a screen reader, not yet by someone who uses one every day. If that's you, please say how it goes.

## Color

Nothing is shown by color alone. Illegal Pokémon get a mark with a word on it, raised and lowered stats get arrows, and move types are written out in the move list.

## What doesn't work yet

- Pokémon, move and item names are only in English, so a screen reader in another language reads them oddly.
- The hex editor works with a screen reader, but slowly. The number boxes under it are easier.
- Eff1gy Link has a fixed text size on both consoles and can't talk.

## Something in your way?

[Open an issue](https://github.com/graypfroot/eff1gy/issues/new/choose) and say what you were trying to do and what you use (screen reader, keyboard only, magnifier and so on). It gets treated like any other bug.
