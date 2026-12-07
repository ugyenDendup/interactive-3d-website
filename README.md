# Oni-Ronin

![Oni-Ronin website preview](King%20of%203D%20Websites_%20Oni%20Ronin.png)

Build an interactive 3D gaming website with Claude Code and Opus 5.5! In this step-by-step tutorial.

## Run it

Double-click `index.html`. It works straight from disk; no server is needed.
(Optional: `Start Website.bat` serves it on http://127.0.0.1:5173 instead.)

Click **Enter with sound**, scroll, press **Space** to enrage the oni, and hover the glass cards to clear the frost.

## What's inside

- `index.html`: the page (Bootstrap 5 for reboot, grid and utilities)
- `assets/css/style.css`: the site's styles
- `assets/js/`: the source, written as ES modules with three.js, GSAP + ScrollTrigger and Lenis
  - `hero.js` and `walk.js`: the walking oni, aura, glossy floor and scroll-driven camera
  - `services.js`: the 3D spiral of 14 glass contract cards around the katana
  - `sections.js`: the world, arsenal, editions, footer, menu and image viewer
- `assets/js/oni.bundle.js`: all of the source bundled into one script (this is what the page loads)
- `assets/embed/oni-assets.js`: the 3D model, card media and music packed for pages opened from disk
- `media/`: web-ready images, H.264 videos and the soundtrack
- `oni-samurai.glb`: the character

## Editing the code

After changing anything in `assets/js/`, rebuild the bundle:

```
cd tools
npm install
npm run build
```

Changes to the HTML and CSS don't need a rebuild.
