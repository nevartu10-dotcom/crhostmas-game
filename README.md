# 🎅 Santa's Sleigh Rush

A Christmas mobile game, built as an installable Progressive Web App (PWA).

Steer Santa's sleigh, pulled by his reindeer (with Rudolph in the lead), down an icy, twisty, hilly road to the Christmas village. If the sleigh slides off the road, the presents fall out and **Christmas is cancelled!** Reach the village and **Christmas is saved!**

## How to play

- **Hold the left or right half of the screen** to steer. On a keyboard, use ← → or A / D.
- The speed is automatic: uphills slow you down and downhills speed you up.
- The road is ice, so the sleigh keeps sliding after you let go. Steer early, especially in curves.
- Tap **TURBO** (or ↑ / W / Space on a keyboard) at any time for 5 seconds of extra speed. Tapping again restarts the 5 seconds. If the turbo is still on in a steep downhill curve, the runners lose their grip and the sleigh flies off the road.
- Red ⟫ signs warn about sharp curves.
- Beware: just before the village a bear may charge out of the forest and shove the sleigh off the road. It always happens the first time you get that far, and on about half of the runs after that.
- A run takes about 1 minute 20 seconds (less with the turbo). Finish in 66 seconds or less to earn the Christmas medal and be named a true Santa Claus. Your best time is saved on the device.

## Features

- Pseudo-3D road seen from behind the sleigh, with curves, hills, fog and depth sorting
- All graphics drawn in code: moonlit sky with northern lights, snowy mountains, pine trees, candy canes, snowmen, lamp posts and gingerbread houses
- Falling snow, a crash animation with flying presents, and fireworks when you finish
- Synthesized sound: "Jingle Bells" (public domain), sleigh bells and sound effects, with a mute button
- Works offline, can be installed to the home screen, and plays in portrait or landscape

## Files

| File | Purpose |
|---|---|
| `index.html` | Page shell, menus and HUD |
| `style.css` | UI styling |
| `game.js` | Game engine, graphics, physics, audio |
| `manifest.webmanifest` | PWA manifest |
| `sw.js` | Service worker (offline cache) |
| `icons/` | App icons |

## Running locally

Service workers need a web server, not `file://`:

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

## Publishing (GitHub Pages)

Go to **Settings → Pages**, set the source to **Deploy from a branch**, then pick `main` and `/ (root)`. The game will then be at `https://<user>.github.io/crhostmas-game/`. Open that address on your phone and choose **Add to Home Screen** to install it.

When you change the game files, bump `CACHE` in `sw.js` (for example to `sleigh-rush-v2`) so installed copies pick up the update.
