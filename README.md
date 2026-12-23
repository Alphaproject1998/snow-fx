# snow-fx

![snow-fx](Banner.png)

Configurable snow for the web. One file, no dependencies, canvas rendered.

```html
<script src="snow.js"></script>
<script>Snow.start();</script>
```

That is the whole setup. Everything below is optional.

**[Live demo](https://alphaproject1998.github.io/snow-fx/demo.html)** - every option has a control, and it prints the `Snow.start()` call for whatever you set. It is `demo.html` from the repo, so cloning and opening it locally gets you the same page.

Made for the Christmas theme on [dbd-randomizer.com](https://dbd-randomizer.com), but built as its own library from the start, with nothing in it tied to that site, so it works on any page.

> **Early build.** The API is not stable yet, so expect some of it to change before 1.0.

## Why another snow script

The ones that exist are DOM based and from another era. This one uses a fixed particle pool in typed arrays, a pre-rendered sprite atlas, and one canvas. A thousand flakes cost about the same as a hundred divs did, it stops the animation loop outright when the tab is hidden, and it scales itself down on weak hardware instead of stuttering.

## Install

Download `snow.js` and drop it in, or pull it from npm:

```
npm install snow-fx
```

```html
<script src="https://unpkg.com/snow-fx"></script>
```

A script tag attaches `window.Snow`, and the same object comes back from `require('snow-fx')`. No build step either way.

## Usage

```js
Snow.start();                                   // viewport, defaults
Snow.start('blizzard');                         // a preset
Snow.start({bounds: '#hero', maxFlakes: 120});  // scoped to one element
```

Everything is live. Change options while it is running and the field picks them up on the next frame, no restart:

```js
Snow.set({wind: 60, intensity: 1.2});
```

Only turn it on when it is wanted:

```js
if (new Date().getMonth() === 11) Snow.start('gentle');
toggleButton.addEventListener('click', () => Snow.toggle());
```

## Browser support

Anything with `<canvas>`, `requestAnimationFrame` and `ResizeObserver`, which is every browser released since 2020. Scoped snow is the only part that needs `ResizeObserver`.

## Presets

```js
Snow.start('blizzard');
Snow.preset('gentle');
Snow.registerPreset('mine', {maxFlakes: 250, wind: 40});
```

Built in: `calm`, `gentle`, `flurry`, `blizzard`, `dots`, `crystals`.

Picking a preset swaps out the last one. Anything you set yourself stays, unless the new preset has its own value for it.

## Options

Every range accepts a single number or a `[min, max]` pair. All of them can be changed live with `Snow.set()`.

### Scene

| Option | Default | Effect |
|---|---|---|
| `bounds` | `null` | Element or selector to fill. `null` is the viewport. |
| `floor` | `null` | How far down the snow goes, in px from the top. `null` is all the way. The same flakes fall in less room, so bring `maxFlakes` down with it. |
| `zIndex` | `9000` | Stacking of the main canvas. |
| `behindContent` | `true` | Adds a second canvas beneath page content so snow falls in front of and behind the UI. |
| `behindZIndex` | `-1` | Stacking of that second canvas. |
| `behindLayers` | `1` | How many depth layers go on the behind canvas. |
| `className` | `''` | Extra class on every canvas. |

### Volume and motion

| Option | Default | Effect |
|---|---|---|
| `maxFlakes` | `250` | Pool size, allocated once. |
| `intensity` | `0.5` | Multiplier on `maxFlakes`, cheap to change live. |
| `direction` | `180` | Degrees. 0 up, 90 right, 180 down, 270 left. |
| `speed` | `[50, 200]` | Fall speed in px/sec. |
| `size` | `[5, 25]` | Flake diameter in px. |
| `sway` | `{amount: [24, 80], speed: [0.25, 1.1]}` | Side to side drift. |
| `spin` | `[-100, 100]` | Rotation in deg/sec. Dots never rotate. |
| `opacity` | `[0.2, 0.5]` | Per flake alpha. |
| `flakeFade` | `{in: 0, out: 200}` | Fades flakes in over the first px of the fall and out over the last. `0` is off, and a single number does both ends. Pairs well with `floor`. |

### Wind

| Option | Default | Effect |
|---|---|---|
| `wind` | `0` | Constant lateral push in px/sec. |
| `gusts` | `{enabled: true, strength: 50, interval: [4, 12], ramp: 2.5}` | Randomised gusts eased in over `ramp` seconds. |
| `mouseWind` | `{enabled: true, mode: 'bias', strength: 40, radius: 200, lift: 0.35}` | `push` shoves nearby flakes with the pointer's velocity. `bias` turns pointer position into a wind bias across the whole field. |

### Look

| Option | Default | Effect |
|---|---|---|
| `kinds` | `[{type: 'crystal', weight: 1}, {type: 'glyph', weight: 1}]` | Weighted mix. Types: `crystal`, `dot`, `glyph`, `image`. |
| `colour` | `'#f6f5f4'` | Flake colour, or set `colour` per kind. |
| `blur` | `true` | Pre-blurs the far layer's sprites for depth. |
| `layers` | `3` | Parallax depth bands. Fewer drops background bands, so the nearest is always kept. |
| `layerScale` | `[0.45, 0.75, 1]` | Size and speed multiplier per band, back to front. |
| `layerOpacity` | `[0.35, 0.7, 1]` | Alpha multiplier per band. |
| `layerWind` | `[0.5, 0.85, 1.25]` | Wind multiplier per band. |
| `layerSplit` | `[0.45, 0.35, 0.2]` | Share of the pool in each band. |

Any kind can override `size`, `speed`, `opacity`, `spin` and `colour` for just its own flakes, and carries a few keys of its own:

| Key | Kinds | Default | Effect |
|---|---|---|---|
| `weight` | all | `1` | Share of the field, relative to the other kinds. Rounded to a whole number of at least 1. |
| `variants` | all | `8` crystal, `2` dot, `1` glyph and image | Distinct sprites drawn for that kind. Costs atlas memory rather than frame time, and 256 sprites is the ceiling across every kind. |
| `soft` | `dot` | `0.55` | Where the dot's colour starts fading out, 0 to 0.95. Lower is a softer edge. |
| `char` | `glyph` | `'❄'` | The character to draw. |
| `font` | `glyph` | `'sans-serif'` | Font family it is drawn in. |
| `src` | `image` | `null` | Image URL. Loads cross-origin anonymous, so the host has to allow it. |

```js
Snow.set({
	kinds: [
		{type: 'crystal', weight: 1, size: [10, 22], speed: [10, 25], spin: [-25, 25]},
		{type: 'dot', weight: 9, size: [1.5, 4], colour: '#dceeff'},
		{type: 'glyph', weight: 1, char: '❅', size: [14, 24]},
	],
});
```

### Lifecycle and performance

| Option | Default | Effect |
|---|---|---|
| `fadeIn` / `fadeOut` | `800` / `600` | Canvas fade in ms. |
| `pauseWhenHidden` | `true` | Cancels the loop entirely while the tab is hidden. |
| `pauseOnBlur` | `false` | Same when the window loses focus. Also keeps a minimised window's taskbar preview still, which the browser otherwise counts as visible. |
| `respectReducedMotion` | `true` | `start()` becomes a no-op and emits `blocked` when the user asks for reduced motion. Turned on mid-visit, it stops what is running, and turning it off again does not restart it. |
| `tier` | `'auto'` | `auto`, `low`, `medium` or `high`. Caps flake count, DPR, blur and spin. |
| `maxDpr` | `2` | Upper bound on device pixel ratio. |
| `maxFps` | `0` | Frame rate cap, for saving battery without losing flakes. `0` is as fast as the screen goes. |
| `targetFps` | `50` | What the governor aims for. Under a `maxFps` cap it aims for the cap instead, if that is lower. |
| `autoDegrade` | `true` | Sheds flakes when frames run long, creeps back when they recover. |
| `debug` | `false` | On-canvas fps, flake count and wind readout, and a line where the `floor` is. |

## API

```js
Snow.start(options|presetName)   // options accumulate across runs
Snow.stop({fade: false})         // straight off, even part way through a fade out
Snow.toggle()
Snow.pause() / Snow.resume()
Snow.set({wind: 60, intensity: 1.5})    // live, any subset, nested objects merge
Snow.get() / Snow.get('wind')
Snow.reset()                     // back to defaults
Snow.preset(name, overrides)
Snow.registerPreset(name, options)
Snow.setDefaults(options)        // changes what start() and reset() build from
Snow.state()                     // running, paused, tier, fps, flakes, requested, degradeScale, wind, reducedMotion
Snow.debugInfo()                 // everything a bug report needs, see below
Snow.on(event, fn) / Snow.off(event, fn)
Snow.destroy()
Snow.running                     // boolean
Snow.presets                     // array of names
```

Everything except `get()`, `state()` and `debugInfo()` returns `Snow`, so calls chain.

`debugInfo()` returns the version, the browser, the viewport and pixel ratio, reduced motion, the state, the options actually in effect, the presets and the last few warnings. If something looks wrong, run `console.log(JSON.stringify(Snow.debugInfo(), null, 2))` on the page where it happens and put the output in the issue.

### Events

| Event | Payload | Fires |
|---|---|---|
| `start` | `{tier, flakes}` | Snow is up and the first frame is scheduled. |
| `stop` | `{}` | Once the fade out finishes and the canvases are gone. |
| `pause` / `resume` | `{}` | Manual calls. |
| `degrade` | `{fps, scale, live}` | The governor has shed or restored flakes. |
| `tick` | `{dt, fps}` | Every frame, and only measured when something is listening. |
| `blocked` | `{reason}` | `start()` was refused, or a run was stopped because the setting was turned on partway through. Currently only `'reduced-motion'`. |

## Notes

- `behindContent` only works if nothing in the page paints an opaque background over the negative z-index canvas. Give `<body>` a transparent background and put the page's own background on a wrapper, or on `<html>`.
- The defaults are tuned for a dark page: pale flakes at half opacity, big and slow. On a light background set `colour` and push `opacity` up, or start from the `dots` preset.
- Scoping to an element adds `position: relative` to it when it is currently `static`.
- Flakes wrap horizontally rather than respawning at the edge, so steeply angled snow has no bare wedge on the upwind side.

## Contributing

Issues and pull requests welcome. `npm test` has to pass: it drives real frames against a stubbed canvas, so it catches state bugs and says nothing at all about how the thing looks. Anything visual means opening `demo.html` in a real browser.

## License

MIT, see [LICENSE](LICENSE).
