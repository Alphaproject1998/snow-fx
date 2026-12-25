/*
 * Stubs just enough DOM and canvas to drive real frames,
 * because the parts worth checking (pool, governor, lifecycle) only misbehave while the loop is running.
 * Run with: node test.js
 */
const assert = require('assert');

let drawCalls = 0;
let now = 0;
let rafQueue = [];
let rafId = 0;
let gradient = [];
const byId = {};
const bodyChildren = [];

function makeContext() {
	const ctx = {
		save() {}, restore() {}, translate() {}, setTransform() {},
		clearRect() {}, fillRect() {}, fillText() {},
		beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {},
		createRadialGradient: () => ({addColorStop: (at, colour) => gradient.push(colour)}),
		drawImage(...args) {
			drawCalls++;
			if (args.length !== 9) return;
			drawXs.push(args[5]);
			drawYs.push(args[6]);
			drawAlphas.push(ctx.globalAlpha);
		},
	};
	return ctx;
}

function makeElement(tag) {
	const classes = new Set();
	const el = {
		tagName: tag,
		style: {},
		width: 0,
		height: 0,
		children: [],
		classList: {
			add: (...names) => names.forEach(n => classes.add(n)),
			remove: (...names) => names.forEach(n => classes.delete(n)),
			contains: n => classes.has(n),
		},
		set className(value) {
			classes.clear();
			value.split(/\s+/).filter(Boolean).forEach(n => classes.add(n));
		},
		get className() {
			return [...classes].join(' ');
		},
		set id(value) {
			el._id = value;
			byId[value] = el;
		},
		get id() {
			return el._id;
		},
		getContext: () => el._ctx ??= makeContext(),
		getBoundingClientRect: () => ({left: 0, top: 0, width: 1200, height: 800}),
		appendChild(child) {
			el.children.push(child);
			child._parent = el;
			return child;
		},
		remove() {
			if (!el._parent) return;
			const list = el._parent.children;
			const index = list.indexOf(el);
			if (index > -1) list.splice(index, 1);
			if (el._id) delete byId[el._id];
			el._parent = null;
		},
	};
	return el;
}

const head = makeElement('head');
const body = makeElement('body');
const html = makeElement('html');
body.children = bodyChildren;

let reducedMotion = false;
let motionEvents = true;
const listeners = {};

global.document = {
	head,
	body,
	documentElement: html,
	hidden: false,
	createElement: makeElement,
	getElementById: id => byId[id] ?? null,
	querySelector: selector => byId[selector.replace('#', '')] ?? bodyChildren.find(el => el.classList.contains(selector.replace('.', ''))) ?? null,
	addEventListener: (name, fn) => (listeners[name] ??= []).push(fn),
	removeEventListener: (name, fn) => {
		const list = listeners[name] ?? [];
		const index = list.indexOf(fn);
		if (index > -1) list.splice(index, 1);
	},
};

html.addEventListener = (name, fn) => global.document.addEventListener(name, fn);
html.removeEventListener = (name, fn) => global.document.removeEventListener(name, fn);

global.window = {
	innerWidth: 1200,
	innerHeight: 800,
	devicePixelRatio: 2,
	matchMedia: query => ({
		matches: query.includes('reduced-motion') ? reducedMotion : false,
		addEventListener: motionEvents ? global.document.addEventListener : undefined,
		removeEventListener: motionEvents ? global.document.removeEventListener : undefined,
	}),
	addEventListener: global.document.addEventListener,
	removeEventListener: global.document.removeEventListener,
};

global.navigator = {deviceMemory: 8, hardwareConcurrency: 12};
global.performance = {now: () => now};
global.getComputedStyle = () => ({position: 'static', backgroundColor: 'rgba(0, 0, 0, 0)'});
global.ResizeObserver = class {
	observe() {}
	disconnect() {}
};
global.Image = class {
	set src(value) {
		this._src = value;
	}
};
global.requestAnimationFrame = fn => {
	rafQueue.push({id: ++rafId, fn});
	return rafId;
};
global.cancelAnimationFrame = id => {
	rafQueue = rafQueue.filter(entry => entry.id !== id);
};

function fire(name) {
	for (const fn of (listeners[name] ?? []).slice()) fn({});
}

// The pool is private, so positions are read back off the draw calls the stub sees.
// A spinning flake is placed by setTransform instead, so its x never shows up here: turn spin off before reading these
let drawXs = [];
let drawYs = [];
let drawAlphas = [];

function drawState() {
	return drawXs;
}

function resetDrawXs() {
	drawXs = [];
	drawYs = [];
	drawAlphas = [];
}

function frames(count, dtMs = 16) {
	for (let i = 0; i < count; i++) {
		if (!rafQueue.length) return i;
		const batch = rafQueue;
		rafQueue = [];
		now += dtMs;
		for (const entry of batch) entry.fn(now);
	}
	return count;
}

const Snow = require('./snow.js');

const source = require('fs').readFileSync(require('path').join(__dirname, 'snow.js'), 'utf8');
// A page with no charset reads the file as windows-1252, and a snowflake typed straight in falls as three junk characters
assert.ok(!/[^\x00-\x7f]/.test(source), 'snow.js should stay plain ASCII');
const banner = source.match(/snow-fx v(\S+)/)[1];
assert.strictEqual(Snow.debugInfo().version, banner, 'debugInfo should report the version in the banner');
assert.ok(!/\?\?=|\|\|=|&&=/.test(source), 'logical assignment is newer than the browsers in the README and the node in package.json');

const looped = {nodeType: 1, nodeName: 'DIV', id: 'Hero'};
looped.self = looped;
Snow.set({bounds: looped});
assert.strictEqual(JSON.parse(JSON.stringify(Snow.debugInfo())).options.bounds, '<div id="Hero">', 'debugInfo should name an element rather than hand it over');
assert.strictEqual(Snow.get('bounds'), looped, 'debugInfo should leave the options alone');
Snow.reset();

assert.deepStrictEqual(Snow.get('flakeFade'), {in: 0, out: 200}, 'flakes should only fade on the way out by default');

// Without the fade, so every flake is drawn on every frame and can be counted
Snow.start({maxFlakes: 100, intensity: 1, spin: 0, tier: 'high', fadeIn: 0, fadeOut: 0, flakeFade: 0, autoDegrade: false, debug: false});
assert.strictEqual(Snow.running, true, 'start should mark the library running');
assert.strictEqual(Snow.state().flakes, 100, 'pool should match maxFlakes');

drawCalls = 0;
frames(10);
assert.strictEqual(drawCalls, 1000, `expected 1000 draws over 10 frames, got ${drawCalls}`);

Snow.set({intensity: 0.5});
assert.strictEqual(Snow.state().flakes, 50, 'intensity should halve the live count');
drawCalls = 0;
frames(4);
assert.strictEqual(drawCalls, 200, 'draws should follow the new live count');

Snow.set({intensity: 0.1});
assert.strictEqual(Snow.state().flakes, 10, 'a big drop should shrink the pool, not just the live count');
drawCalls = 0;
frames(4);
assert.strictEqual(drawCalls, 40, 'draws should follow a shrunk pool');

Snow.set({intensity: 0.5});
assert.strictEqual(Snow.state().flakes, 50, 'the pool should grow back');

Snow.set({direction: 0, wind: 400, spin: [0, 0]});
drawCalls = 0;
frames(60);
assert.strictEqual(drawCalls, 3000, 'inverted direction should keep every flake recycling');

// Growing the box has to stretch the live field:
// flakes wrap rather than respawning sideways,
// so without it they stay in a column the width of the old box until each one recycles
global.window.innerWidth = 600;
global.window.innerHeight = 400;
fire('resize');
frames(2);
global.window.innerWidth = 1200;
global.window.innerHeight = 800;
fire('resize');
frames(1);
drawCalls = 0;
resetDrawXs();
frames(1);
assert.strictEqual(drawCalls, Snow.state().flakes, 'every flake should still draw after a resize');
// Device pixels: the old column is 600 css at dpr 2 plus the 20px wrap margin, so 1240 at the most
assert.ok(drawState().filter(x => x > 1280).length > 5, 'the field should spread into the wider viewport, not sit in the old column');

global.document.hidden = true;
fire('visibilitychange');
assert.strictEqual(rafQueue.length, 0, 'hidden document should cancel the frame request');
global.document.hidden = false;
fire('visibilitychange');
assert.ok(rafQueue.length, 'returning to the tab should restart the loop');

Snow.set({pauseOnBlur: true});
global.document.hasFocus = () => false;
global.document.hidden = true;
fire('visibilitychange');
global.document.hidden = false;
fire('visibilitychange');
assert.strictEqual(rafQueue.length, 0, 'visible but unfocused should stay paused under pauseOnBlur');
global.document.hasFocus = () => true;
fire('focus');
assert.ok(rafQueue.length, 'focus should restart the loop');
Snow.set({pauseOnBlur: false});

Snow.set({autoDegrade: true, targetFps: 50, intensity: 1});
frames(30, 100);
const degraded = Snow.state();
assert.ok(degraded.degradeScale < 1, `governor should shed flakes at 10fps, scale was ${degraded.degradeScale}`);
assert.ok(degraded.flakes < degraded.requested, 'live count should drop below requested');
frames(400, 8);
assert.ok(Snow.state().degradeScale > degraded.degradeScale, 'governor should recover once frames are cheap');

Snow.set({direction: 180, wind: 0, floor: 200});
frames(2);
for (const canvas of body.children) assert.strictEqual(canvas.height, 400, 'the canvas should end at the floor, 200 css at dpr 2');
resetDrawXs();
frames(300);
// Device pixels, with room for the largest flake plus its recycle margin past the line
assert.ok(Math.max(...drawYs) < 400 + 70, 'flakes should recycle at the floor');
assert.ok(drawYs.filter(y => y < 100).length > 5, 'and come back in at the top');
Snow.set({direction: 0});
resetDrawXs();
frames(300);
assert.ok(Math.max(...drawYs) < 400 + 70, 'snow going up should start from the floor');
Snow.set({floor: 5000});
frames(2);
assert.strictEqual(body.children[0].height, 1600, 'a floor below the window should change nothing');
Snow.set({floor: 'low'});
assert.strictEqual(Snow.get('floor'), 5000, 'a wrong floor should be ignored');
Snow.set({floor: null});
frames(2);
assert.strictEqual(body.children[0].height, 1600, 'null should give the full height back');

Snow.set({autoDegrade: false, direction: 180, size: 10, opacity: 1, layerScale: [1, 1, 1], layerOpacity: [1, 1, 1]});
// Opacity is only rolled on a respawn, and the slowest flake takes 40 seconds to come round
frames(900, 50);
resetDrawXs();
frames(200);
assert.ok(drawAlphas.every(alpha => alpha === 1), 'flakes should not fade with it off');
// [options, fade at the top, fade at the bottom, height]
for (const [options, top, bottom, height] of [
	[{flakeFade: 100}, 100, 100, 800],
	[{flakeFade: {in: 0, out: 200}}, 0, 200, 800],
	[{flakeFade: {in: 60}}, 60, 200, 800],
	[{direction: 0}, 200, 60, 800],
	[{direction: 180, flakeFade: {in: 0, out: 500}, floor: 150}, 0, 150, 150],
]) {
	Snow.set(options);
	frames(900, 50);
	resetDrawXs();
	frames(200);
	drawYs.forEach((y, i) => {
		const middle = y / 2 + 5;
		const expected = Math.min(1, top ? (middle + 5) / top : 1, bottom ? (height - middle + 5) / bottom : 1);
		assert.ok(Math.abs(drawAlphas[i] - expected) < 0.001, `${JSON.stringify(options)}: a flake at ${middle.toFixed(1)} should draw at ${expected.toFixed(2)}, drew at ${drawAlphas[i].toFixed(2)}`);
	});
	assert.ok(drawAlphas.some(alpha => alpha < 0.5) && drawAlphas.some(alpha => alpha === 1), 'flakes should fade at the ends and be solid between');
}
Snow.set({flakeFade: 'slow'});
Snow.set({flakeFade: {out: 'far'}});
assert.deepStrictEqual(Snow.get('flakeFade'), {in: 0, out: 500}, 'a wrong fade should be ignored');
Snow.set({direction: 0, floor: null, flakeFade: 0, size: [5, 25], opacity: [0.2, 0.5], layerScale: [0.45, 0.75, 1], layerOpacity: [0.35, 0.7, 1]});

// [refresh rate, cap, frames expected in ten seconds]
for (const [hz, maxFps, expected] of [[60, 0, 600], [60, 30, 300], [60, 40, 400], [60, 20, 200], [60, 10, 100], [144, 60, 600], [30, 60, 300]]) {
	Snow.set({maxFps, autoDegrade: true, targetFps: 50, spin: 0});
	frames(hz * 2, 1000 / hz);
	Snow.stop({fade: false});
	Snow.start({fadeIn: 0, fadeOut: 0});
	let ticks = 0;
	let travelled = 0;
	const count = ({dt}) => {
		ticks++;
		travelled += dt;
	};
	Snow.on('tick', count);
	frames(hz * 10, 1000 / hz);
	Snow.off('tick', count);
	assert.ok(Math.abs(ticks - expected) <= 3, `maxFps ${maxFps} at ${hz}Hz should draw about ${expected} frames, drew ${ticks}`);
	assert.ok(Math.abs(travelled - 10) < 0.2, `maxFps ${maxFps} at ${hz}Hz should not slow the snow down, ten seconds moved it ${travelled.toFixed(2)}`);
	assert.strictEqual(Snow.state().degradeScale, 1, `maxFps ${maxFps} at ${hz}Hz is a choice, not load`);
}
Snow.set({maxFps: 40});
frames(60, 100);
assert.ok(Snow.state().degradeScale < 1, 'real load should still shed flakes under a cap');
Snow.set({maxFps: 0});

Snow.pause();
assert.strictEqual(rafQueue.length, 0, 'pause should cancel the frame request');
Snow.resume();
assert.ok(rafQueue.length, 'resume should restart the loop');

Snow.stop({fade: false});
assert.strictEqual(Snow.running, false, 'stop should clear running');
assert.strictEqual(body.children.length, 0, 'stop should remove every canvas');
assert.strictEqual(rafQueue.length, 0, 'stop should cancel the frame request');

delete require.cache[require.resolve('./snow.js')];
const Fresh = require('./snow.js');
const quick = {fadeIn: 0, fadeOut: 0};

Fresh.set({direction: 90});
Fresh.setDefaults({wind: 77, direction: 45, gusts: {strength: 12}});
assert.strictEqual(Fresh.get('wind'), 77, 'setDefaults should show up before the first start');
Fresh.start(quick);
assert.strictEqual(Fresh.get('wind'), 77, 'setDefaults should reach the next start');
assert.strictEqual(Fresh.get('direction'), 90, 'a set() before start should still beat the defaults');
assert.strictEqual(Fresh.get('gusts').strength, 12, 'a default inside a group should reach the next start');
assert.strictEqual(Fresh.get('gusts').ramp, 2.5, 'and leave the rest of the group alone');
Fresh.setDefaults({wind: 5});
Fresh.set({intensity: 0.6});
assert.strictEqual(Fresh.get('wind'), 77, 'setDefaults should not change a run already going');
Fresh.stop({fade: false});
Fresh.start(quick);
assert.strictEqual(Fresh.get('wind'), 5, 'the run after it should pick the new default up');

Fresh.reset();
Fresh.setDefaults({wind: 0, direction: 180, gusts: {strength: 50}});
Fresh.reset();
Fresh.set({colour: '#ff0000', className: 'mine', mouseWind: {radius: 90}});
Fresh.start({preset: 'blizzard', opacity: 0.7});
assert.strictEqual(Fresh.get('direction'), 205, 'a preset in the options should apply while running');
assert.strictEqual(Fresh.get('opacity'), 0.7, 'options beside a preset should win over it');
assert.strictEqual(Fresh.get('preset'), undefined, 'the preset name should not end up as an option');
Fresh.preset('calm');
assert.strictEqual(Fresh.get('direction'), 180, 'a preset should not keep the last one\'s direction');
assert.deepStrictEqual(Fresh.get('sway').amount, [24, 80], 'or anything it left inside a group');
assert.strictEqual(Fresh.get('colour'), '#ff0000', 'a preset should leave what the page set alone');
assert.strictEqual(Fresh.get('mouseWind').radius, 90, 'and the same inside a group');
assert.deepStrictEqual(Fresh.get('kinds'), [{type: 'dot', weight: 1}], 'calm is all dots');
Fresh.preset('blizzard');
assert.strictEqual(Fresh.get('kinds').length, 2, 'the default mix should come back after a dots preset');
frames(3);
Fresh.set({wind: 10});
assert.strictEqual(Fresh.get('wind'), 10, 'set() after a preset should win');
Fresh.preset('blizzard');
assert.strictEqual(Fresh.get('wind'), 180, 'and picking the preset again should put its value back');
Fresh.start({preset: 'nope', wind: 33});
assert.strictEqual(Fresh.get('wind'), 33, 'an unknown preset should not lose the options beside it');
Fresh.reset();
assert.strictEqual(Fresh.get('colour'), '#f6f5f4', 'reset should clear what was set and the preset with it');
Fresh.stop({fade: false});
rafQueue = [];

Snow.start({spin: 0, fadeIn: 0, fadeOut: 0});
const wrong = {
	size: [5],
	speed: [10, NaN],
	layerSplit: 3,
	sway: {amount: 'x', speed: 1},
	gusts: {interval: [null, 2]},
	kinds: [{type: 'dot', size: ['a', 'b'], variants: 'lots', weight: undefined}],
};
Snow.set(wrong);
// Long enough for every flake to recycle, since a bad range only bites on a respawn
frames(500, 50);
resetDrawXs();
frames(3);
assert.ok(drawState().length && drawState().every(Number.isFinite), 'a wrong value should not put NaN in the field');
assert.deepStrictEqual(Snow.get('size'), [5, 25], 'a wrong range should leave the old one alone');
assert.strictEqual(Snow.get('sway').speed, 1, 'the good half of a group should still apply');
const complaints = Snow.debugInfo().warnings.join('\n');
for (const path of ['size', 'speed', 'layerSplit', 'sway.amount', 'gusts.interval', 'kinds[0].size', 'kinds[0].variants']) {
	assert.ok(complaints.includes(`ignored "${path}"`), `a wrong ${path} should be warned about`);
}
Snow.set({kinds: [{type: 'crystal', weight: 1}, {type: 'glyph', weight: 1}], sway: {speed: [0.25, 1.1]}});
Snow.stop({fade: false});

global.document.hidden = true;
Snow.start({fadeIn: 0, fadeOut: 0});
frames(1);
assert.strictEqual(rafQueue.length, 0, 'starting in a background tab should wait for the tab to be seen');
global.document.hidden = false;
fire('visibilitychange');
assert.ok(rafQueue.length, 'a run started in the background should begin once the tab is seen');
Snow.set({pauseWhenHidden: false});
global.document.hidden = true;
frames(20, 1000);
assert.strictEqual(Snow.state().degradeScale, 1, 'a throttled hidden tab is not load, so nothing should be shed');
Snow.pause();
Snow.resume();
assert.ok(rafQueue.length, 'resume should run in a hidden tab when pauseWhenHidden is off');
global.document.hidden = false;
Snow.set({pauseWhenHidden: true, pauseOnBlur: true});
fire('blur');
drawCalls = 0;
fire('resize');
frames(1);
assert.strictEqual(drawCalls, Snow.state().flakes, 'a resize while paused by blur should paint the field back');
Snow.set({pauseOnBlur: false});
fire('focus');
assert.ok(rafQueue.length, 'turning pauseOnBlur off while blurred should not leave the field stuck');
Snow.stop({fade: false});
rafQueue = [];

Snow.start({fadeIn: 0, fadeOut: 0});
assert.strictEqual(Snow.get('direction'), 0, 'options should survive a stop/start cycle');
Snow.reset();
assert.strictEqual(Snow.get('direction'), 180, 'reset should restore defaults');
Snow.stop({fade: false});

let stops = 0;
Snow.on('stop', () => stops++);
Snow.start({fadeIn: 0, fadeOut: 30});
Snow.stop();
assert.ok(body.children.length, 'a fade out should keep the canvases until it ends');
Snow.stop({fade: false});
assert.strictEqual(body.children.length, 0, 'stop({fade: false}) should cut a fade out short');
assert.strictEqual(stops, 1, 'and the stop event should fire with it');
Snow.start({fadeIn: 0, fadeOut: 30});
Snow.stop();
Snow.destroy();
assert.strictEqual(body.children.length, 0, 'destroy should not wait for a fade out');
assert.strictEqual(Object.values(listeners).flat().length, 0, 'destroy should leave no listeners behind');
stops = 0;
Snow.on('stop', () => stops++);

Snow.start({fadeIn: 0, fadeOut: 30});
Snow.stop();
Snow.start({fadeIn: 0, fadeOut: 30});
const canvasCount = body.children.length;
setTimeout(() => {
	assert.strictEqual(body.children.length, canvasCount, 'the old fade-out timer must not destroy the new canvases');
	assert.strictEqual(Snow.running, true, 'the restarted run should still be running');
	assert.strictEqual(stops, 0, 'and no stop event should fire from a fade that was cut off');
	Snow.stop({fade: false});

	reducedMotion = true;
	let blockedReason = null;
	Snow.on('blocked', detail => (blockedReason = detail.reason));
	Snow.start();
	assert.strictEqual(Snow.running, false, 'reduced motion should block start');
	assert.strictEqual(blockedReason, 'reduced-motion', 'blocked event should carry the reason');
	reducedMotion = false;

	let blocks = 0;
	Snow.on('blocked', () => blocks++);
	Snow.start({fadeIn: 0, fadeOut: 0});
	fire('change');
	assert.strictEqual(Snow.running, true, 'reduced motion going off should not stop anything');
	reducedMotion = true;
	fire('change');
	assert.strictEqual(Snow.running, false, 'turning reduced motion on should stop the snow already falling');
	assert.strictEqual(body.children.length, 0, 'and take the canvases with it');
	assert.strictEqual(blocks, 1, 'blocked should fire once for it');
	reducedMotion = false;
	fire('change');
	assert.strictEqual(Snow.running, false, 'turning it back off should not start the snow by itself');

	reducedMotion = true;
	Snow.start({respectReducedMotion: false});
	fire('change');
	assert.strictEqual(Snow.running, true, 'a page that opted out should carry on');
	Snow.set({respectReducedMotion: true});
	assert.strictEqual(Snow.running, false, 'opting back in should stop it');
	reducedMotion = false;

	motionEvents = false;
	Snow.start();
	assert.strictEqual(Snow.running, true, 'a browser that cannot listen to the query should still get its snow');
	Snow.stop();
	motionEvents = true;
	assert.strictEqual(Object.values(listeners).flat().length, 0, 'stop should leave no listeners behind');

	for (const name of Snow.presets) {
		Snow.start({preset: name, fadeIn: 0, fadeOut: 0});
		drawCalls = 0;
		frames(3);
		assert.ok(drawCalls > 0, `preset "${name}" should draw`);
		Snow.stop({fade: false});
	}

	Snow.start({
		fadeIn: 0,
		fadeOut: 0,
		kinds: [
			{type: 'glyph', weight: 1, char: '❅'},
			{type: 'image', weight: 1, src: 'nope.png'},
			{type: 'nonsense', weight: 1},
		],
	});
	frames(3);
	Snow.stop({fade: false});

	// The browser hands the newer syntaxes back as written, and an alpha put in the wrong place turns a soft flake into a hard disc
	const edge = colour => {
		gradient = [];
		Snow.start({kinds: [{type: 'dot', weight: 1}], colour, fadeIn: 0});
		Snow.stop({fade: false});
		return gradient[2];
	};
	assert.strictEqual(edge('#102030'), 'rgba(16,32,48,0)', 'a hex colour should fade out to nothing');
	assert.strictEqual(edge('rgba(9, 8, 7, 0.5)'), 'rgba(9, 8, 7, 0)', 'and one with an alpha');
	assert.strictEqual(edge('oklch(0.9 0.05 240)'), 'oklch(0.9 0.05 240 / 0)', 'and an oklch one');
	assert.strictEqual(edge('color(srgb 0.8 0.9 1 / 0.5)'), 'color(srgb 0.8 0.9 1 / 0)', 'and one with its alpha after a slash');

	Snow.start({fadeIn: 0});
	frames(3);
	drawCalls = 0;
	frames(1);
	const usual = drawCalls;
	fire('resize');
	drawCalls = 0;
	frames(1);
	assert.ok(drawCalls > usual * 1.5, 'a resize clears the canvas after the frame is drawn, so it should be drawn again');
	Snow.stop({fade: false});

	delete require.cache[require.resolve('./snow.js')];
	const other = require('./snow.js');
	other.start({fadeIn: 0});
	Snow.start({fadeIn: 0});
	Snow.destroy();
	assert.ok(byId.SnowStyles, 'destroy should leave the styles for another copy that is still running');
	other.destroy();
	assert.ok(!byId.SnowStyles, 'and the last one should take them');

	console.log('all checks passed');
}, 80);
