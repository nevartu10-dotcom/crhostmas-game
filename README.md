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
- A run takes about 1 minute 20 seconds (less with the turbo). Fast runs earn one of five award tiers, each with its own medal and title: Tier 5 Sleigh Apprentice (1:11), Tier 4 Reindeer Whisperer (1:09), Tier 3 Head Elf (1:07), Tier 2 True Santa Claus (1:05) and Tier 1 Legendary Santa Claus (1:03 and under). Results can be shared on WhatsApp. Your best time is saved on the device.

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

## Android app

The Android app is built from the separate repo `christmas-sleigh-rally-android` (Capacitor). After changing the game here, run `npm run update-game` there to copy the new version in.

The game also supports the Android back button when it runs inside the app.
