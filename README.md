# Space Dodger

A fast, neon retro-space arcade dodger built with pure HTML5 Canvas, CSS, JavaScript, and procedural Web Audio — playable straight in your browser.

**[Play now](https://mekaushal05.github.io/Game/)**

---

## Features

- **Pure Zero-Dependency Tech**: Built with plain HTML, CSS, and JavaScript on a single HTML5 `<canvas>` — no frameworks, no build step, and no external images or audio files.
- **Responsive 60fps Delta-Time Gameplay**: Consistent speed across any monitor refresh rate (60Hz, 120Hz, 144Hz+), crisp `devicePixelRatio` rendering, and adaptive layout from mobile portrait phones to desktop screens.
- **Accurate Polygon Hitboxes & Near-Miss Combos**: Jagged asteroids use exact circle-vs-polygon collision with player-friendly hull forgiveness, rewarding risky near-miss dodges with floating score pop-ups and a climbing `1x`–`5x` combo multiplier.
- **Fair Asymptotic Difficulty Curve**: Asteroid speed, size mix, and spawn frequency ramp smoothly and cap safely while preserving passable horizontal corridors so survival always remains skill-based.
- **Procedural Web Audio Synthesizer**: Real-time Web Audio API sound effects for ship launch, near-miss whooshes, shield shatters, hull impacts, power-ups, and game over — unlocked cleanly on first interaction with a persistent mute toggle.
- **Arcade Juice & Resilience**: 3-layer parallax starfield, flickering engine trails, particle bursts, shockwaves, screen shake, automatic pause on tab/window focus loss, and `localStorage` high-score persistence wrapped safely in `try/catch`.

## Controls

| Input | Action |
| :--- | :--- |
| **Keyboard** | `←` / `→` or `A` / `D` to steer, `Space` or `Enter` to start / restart / resume, `P` or `Esc` to pause, `M` to mute |
| **Mouse** | Click-and-drag or move pointer across the playfield to steer; click HUD buttons to pause or mute |
| **Touch** | Drag anywhere on screen to steer directly, or hold the on-screen **◀ / ▶** steering pads |

## Power-Ups

- **Shield (Cyan)**: Wraps your starfighter in an energy barrier for up to 14 seconds and absorbs **1 asteroid hit** with a shatter shockwave while preserving your combo multiplier.
- **Slow-Mo (Violet)**: Slows falling asteroids and spawn pacing for 6 seconds so you can thread tight storms cleanly.
- **Magnet (Emerald)**: Generates a magnetic field for 8 seconds that pulls nearby Bonus Stars and power-ups toward your ship.
- **Bonus Star (Gold)**: Awards `150 × multiplier` instant points and boosts your combo streak.

## Project Structure

```text
Game/
├── index.html   # Game shell, HUD, title/pause/game-over overlays, touch pads
├── style.css    # Neon space styling, responsive layout, HUD timer animations
├── logic.js     # Pure game math: difficulty curve, polygon collision, combo & spawning
├── game.js      # Web Audio SFX, parallax/particle FX, canvas renderer, input & game loop
├── tests.html   # Self-contained browser unit test suite for logic.js
├── README.md    # Documentation and live play link
├── LICENSE      # MIT License
└── .gitignore   # OS, editor, and temporary file exclusions
```

## How to Run Locally

1. Clone or download this repository.
2. Open `index.html` directly in any modern browser (Chrome, Edge, Firefox, Safari) — no server or build step required.

Optionally, you can also serve the folder locally with any static file server and visit `http://localhost:<port>/`.

## How to Run the Tests

Open `tests.html` directly in your browser (or via your local static server) to run the built-in logic test suite covering:

- Ship-vs-asteroid polygon collision accuracy & near-miss clearance
- Invincibility, shield hit absorption, and life resolution
- Survival scoring and `1x`–`5x` combo multiplier tiers
- Asymptotic difficulty progression and extreme-time caps
- Spawn caps, horizontal corridor fairness, and responsive viewport metrics

## Future Improvements

- Additional enemy hazards such as split-apart meteoroids or diagonal comet streaks
- Daily seeded challenge mode with shareable run seeds
- Optional ship skin/color unlockables tied to milestone scores
- Local top-5 arcade leaderboard with pilot initials

## License

Released under the [MIT License](LICENSE) © Kaushal.
