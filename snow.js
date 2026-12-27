/*!
 * snow-fx v0.1.1
 * https://github.com/Alphaproject1998/snow-fx
 * (c) 2026 Jack Briggs (Alphaproject) - MIT License
 */
const Snow = (() => {
	'use strict';

	const _defaults = {
		bounds: null,
		floor: null,
		zIndex: 9000,
		behindContent: true,
		behindZIndex: -1,
		behindLayers: 1,
		className: '',

		maxFlakes: 250,
		intensity: 0.5,

		direction: 180,
		speed: [50, 200],
		size: [5, 25],
		sway: {amount: [24, 80], speed: [0.25, 1.1]},
		spin: [-100, 100],
		opacity: [0.2, 0.5],
		flakeFade: {in: 0, out: 200},

		wind: 0,
		gusts: {enabled: true, strength: 50, interval: [4, 12], ramp: 2.5},
		mouseWind: {enabled: true, mode: 'bias', strength: 40, radius: 200, lift: 0.35},

		kinds: [{type: 'crystal', weight: 1}, {type: 'glyph', weight: 1}],
		colour: '#f6f5f4',
		blur: true,
		layers: 3,
		layerScale: [0.45, 0.75, 1],
		layerOpacity: [0.35, 0.7, 1],
		layerWind: [0.5, 0.85, 1.25],
		layerSplit: [0.45, 0.35, 0.2],

		fadeIn: 800,
		fadeOut: 600,
		pauseWhenHidden: true,
		pauseOnBlur: false,
		respectReducedMotion: true,

		tier: 'auto',
		maxDpr: 2,
		maxFps: 0,
		targetFps: 50,
		autoDegrade: true,
		debug: false,
	};

	const _presets = {
		calm: {maxFlakes: 120, speed: [12, 35], size: [2, 5], wind: 0, gusts: {enabled: false}, kinds: [{type: 'dot', weight: 1}]},
		gentle: {maxFlakes: 300, speed: [18, 55], sway: {amount: [10, 30]}},
		flurry: {maxFlakes: 600, speed: [45, 130], wind: 30, gusts: {strength: 70, interval: [2, 6]}},
		blizzard: {maxFlakes: 1100, speed: [140, 320], size: [1.5, 5], direction: 205, wind: 180, gusts: {strength: 140, interval: [1, 4], ramp: 1}, opacity: [0.3, 0.9], sway: {amount: [4, 14]}},
		dots: {kinds: [{type: 'dot', weight: 1}]},
		crystals: {kinds: [{type: 'crystal', weight: 1}], maxFlakes: 200, size: [6, 18], speed: [15, 45]},
	};

	const _kindDefaults = {
		crystal: {variants: 8, colour: null, size: null, speed: null, opacity: null, spin: null},
		dot: {variants: 2, colour: null, size: null, speed: null, opacity: null, spin: 0, soft: 0.55},
		glyph: {variants: 1, char: '\u2744', font: 'sans-serif', colour: null, size: null, speed: null, opacity: null, spin: null},
		image: {variants: 1, src: null, size: null, speed: null, opacity: null, spin: null},
	};

	const VERSION = '0.1.1';
	const MAX_WARNINGS = 20;
	const RANGES = new Set(['speed', 'size', 'spin', 'opacity', 'amount', 'interval']);
	const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
	const CELL = 96;

	// Kept apart so a preset can be swapped out without taking what the page asked for with it,
	// and so setDefaults() reaches the next start() without overruling an earlier set()
	let _base = _merge({}, _defaults);
	let _look = {};
	let _chosen = {};
	let _opts = _merge({}, _base);
	let _root = null;
	let _canvases = [];
	let _dpr = 1;
	let _width = 0;
	let _height = 0;

	let _atlas = null;
	let _spriteMeta = [];
	let _pickTable = [];
	let _atlasDirty = true;

	// Particle pool, flat arrays so the hot loop never allocates
	let _pool = 0;
	let _live = 0;
	let _requested = 0;
	let _px, _py, _pSize, _pSpeed, _pSway, _pSwaySpd, _pSwayPhase, _pRot, _pSpin, _pAlpha, _pLayer, _pSprite;

	let _running = false;
	let _paused = false;
	let _rafId = 0;
	let _lastTime = 0;
	let _due = 0;
	let _dirX = 0;
	let _dirY = 1;
	let _layerBase = 0;
	let _layerCount = 3;

	const _wind = {base: 0, gust: 0, gustTarget: 0, gustTimer: 0, ramp: 1};
	const _pointer = {x: -9999, y: -9999, vx: 0, vy: 0, active: false, lastMove: 0};

	// Ranges are normalised once here so _spawn never allocates a pair per flake
	const _ranges = {size: [2, 7], speed: [22, 75], opacity: [0.4, 1], spin: [-70, 70], swayAmount: [6, 26], swaySpeed: [0.25, 1.1]};
	let _rootLeft = 0;
	let _rootTop = 0;
	let _resizePending = 0;

	const _perf = {frames: 0, elapsed: 0, fps: 0, minDt: Infinity, capable: 0, scale: 1, cooldown: 0};
	let _caps = {flakes: 1, dpr: 2, blur: true, spin: true};
	let _generation = 0;
	const _handlers = {};
	const _cleanups = [];
	const _warnings = [];
	let _resizeObserver = null;
	let _tier = 'high';

	function _injectStyles() {
		if (document.getElementById('SnowStyles')) return;
		const style = document.createElement('style');
		style.id = 'SnowStyles';
		style.textContent = [
			'.snowfx-canvas{position:fixed;top:0;left:0;width:100%;height:100%;pointer-events:none;opacity:0;transition:opacity 600ms ease;}',
			'.snowfx-canvas.snowfx-visible{opacity:1;}',
			'.snowfx-scoped{position:absolute;}',
			'.snowfx-host{position:relative;}',
		].join('\n');
		document.head.appendChild(style);
	}

	function _merge(target, source) {
		for (const key in source) {
			const value = source[key];
			// A DOM node passed as bounds must survive by reference; cloning it strips the prototype
			if (_isPlain(value)) {
				target[key] = _merge(_isPlain(target[key]) ? target[key] : {}, value);
			} else {
				target[key] = Array.isArray(value) ? value.slice() : value;
			}
		}
		return target;
	}

	function _layered() {
		return _merge(_merge(_merge({}, _base), _look), _chosen);
	}

	// The newest call wins, so whatever the preset sets stops being the page's own choice
	function _useLook(name) {
		_look = _presets[name];
		_forget(_chosen, _look);
	}

	function _forget(target, source) {
		for (const key in source) {
			if (_isPlain(source[key]) && _isPlain(target[key])) _forget(target[key], source[key]);
			else delete target[key];
		}
	}

	function _range(value, fallback) {
		const v = value ?? fallback;
		if (Array.isArray(v)) return v;
		return [v, v];
	}

	function _rand(min, max) {
		return min + Math.random() * (max - min);
	}

	function _clamp(value, min, max) {
		return value < min ? min : value > max ? max : value;
	}

	// fillStyle hands back #rrggbb or rgba() for the older CSS colour syntaxes, so they parse themselves
	function _transparent(ctx, colour) {
		const previous = ctx.fillStyle;
		ctx.fillStyle = colour;
		const value = ctx.fillStyle;
		ctx.fillStyle = previous;
		if (typeof value !== 'string') return 'rgba(255,255,255,0)';
		if (value.startsWith('rgba')) return value.replace(/[\d.]+\s*\)$/, '0)');
		// oklch(), color() and the rest come back as they are, with the alpha after a slash if they have one at all
		if (value[0] !== '#') return value.replace(/\s*(\/[^)]*)?\)$/, ' / 0)');
		return `rgba(${parseInt(value.slice(1, 3), 16)},${parseInt(value.slice(3, 5), 16)},${parseInt(value.slice(5, 7), 16)},0)`;
	}

	function _warn(message) {
		console.warn(`[Snow] ${message}`);
		_warnings.push(message);
		if (_warnings.length > MAX_WARNINGS) _warnings.shift();
	}

	// An element React has rendered points back at itself, and one of those in the options makes JSON.stringify throw
	function _printable(value, parents = []) {
		if (!value || typeof value !== 'object') return value;
		if (value.nodeType) return `<${value.nodeName.toLowerCase()}${value.id ? ` id="${value.id}"` : ''}>`;
		if (parents.includes(value)) return '[circular]';
		const inside = [...parents, value];
		if (typeof value[Symbol.iterator] === 'function') return Array.from(value, entry => _printable(entry, inside));
		const proto = Object.getPrototypeOf(value);
		if (proto && proto !== Object.prototype) return `[${value.constructor?.name || 'object'}]`;
		return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, _printable(entry, inside)]));
	}

	function _emit(name, detail) {
		const list = _handlers[name];
		if (!list) return;
		for (const fn of list.slice()) {
			try {
				fn(detail);
			} catch (err) {
				_warn(`handler for "${name}" threw: ${err.message}`);
			}
		}
	}

	function _reducedMotion() {
		return window.matchMedia?.(REDUCED_MOTION).matches ?? false;
	}

	function _detectTier() {
		const memory = navigator.deviceMemory ?? 4;
		const cores = navigator.hardwareConcurrency ?? 4;
		const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
		const score = (memory >= 8 ? 2 : memory >= 4 ? 1 : 0) + (cores >= 8 ? 2 : cores >= 4 ? 1 : 0) - (coarse ? 1 : 0);
		if (score >= 3) return 'high';
		return score >= 1 ? 'medium' : 'low';
	}

	function _refreshCaps() {
		_tier = _opts.tier === 'auto' || !_opts.tier ? _detectTier() : _opts.tier;
		if (_tier === 'low') _caps = {flakes: 0.3, dpr: 1, blur: false, spin: false};
		else if (_tier === 'medium') _caps = {flakes: 0.6, dpr: 1.5, blur: true, spin: true};
		else _caps = {flakes: 1, dpr: _opts.maxDpr, blur: true, spin: true};
	}

	// Every flake is a drawImage out of this atlas, so a detailed crystal costs no more than a dot
	function _buildAtlas() {
		const caps = _caps;
		const kinds = _opts.kinds.length ? _opts.kinds : _defaults.kinds;
		_spriteMeta = [];
		_pickTable = [];

		const specs = [];
		for (const kind of kinds) {
			const base = _kindDefaults[kind.type];
			if (!base) {
				_warn(`unknown kind "${kind.type}", skipped`);
				continue;
			}
			const spec = _merge(_merge({}, base), kind);
			const variants = Math.max(1, Math.round(spec.variants));
			const weight = Math.max(1, Math.round(spec.weight ?? 1));
			const index = _spriteMeta.length;

			// _pSprite is a Uint8Array, so a 257th cell would wrap to 1 rather than fail
			if (specs.length + variants > 256) {
				_warn(`atlas is full at 256 sprites, "${kind.type}" skipped`);
				continue;
			}

			_spriteMeta.push({
				type: kind.type,
				first: specs.length,
				variants,
				size: spec.size ? _range(spec.size) : null,
				speed: spec.speed ? _range(spec.speed) : null,
				opacity: spec.opacity ? _range(spec.opacity) : null,
				spin: spec.spin !== null && spec.spin !== undefined ? _range(spec.spin) : null,
				rotates: kind.type !== 'dot',
			});
			for (let v = 0; v < variants; v++) specs.push({spec, variant: v});
			for (let w = 0; w < weight; w++) _pickTable.push(index);
		}

		if (!specs.length) {
			_warn('no usable kinds, falling back to dots');
			specs.push({spec: _merge(_merge({}, _kindDefaults.dot), {}), variant: 0});
			_spriteMeta.push({type: 'dot', first: 0, variants: 1, size: null, speed: null, opacity: null, spin: [0, 0], rotates: false});
			_pickTable.push(0);
		}

		const rows = caps.blur && _opts.blur ? 2 : 1;
		const canvas = document.createElement('canvas');
		canvas.width = CELL * specs.length;
		canvas.height = CELL * rows;
		const ctx = canvas.getContext('2d');

		specs.forEach((entry, index) => _drawSprite(ctx, canvas, entry.spec, entry.variant, index * CELL));

		if (rows === 2) _blurCells(ctx, canvas, 0, canvas.width);

		_atlas = canvas;
		_atlasDirty = false;
		_resprite();
	}

	// A rebuilt atlas can be narrower than the one live flakes were spawned against,
	// and a stale index draws from outside the image, which is silent rather than an error
	function _resprite() {
		for (let i = 0; i < _pool; i++) {
			const meta = _spriteMeta[_pickTable[(Math.random() * _pickTable.length) | 0]];
			const spinRange = meta.spin ?? _ranges.spin;
			_pSprite[i] = meta.first + ((Math.random() * meta.variants) | 0);
			_pSpin[i] = meta.rotates && _caps.spin ? (_rand(spinRange[0], spinRange[1]) * Math.PI) / 180 : 0;
		}
	}

	function _blurCells(ctx, canvas, x, width) {
		ctx.save();
		ctx.filter = 'blur(2.5px)';
		ctx.clearRect(x, CELL, width, CELL);
		ctx.drawImage(canvas, x, 0, width, CELL, x, CELL, width, CELL);
		ctx.restore();
	}

	function _drawSprite(ctx, canvas, spec, variant, ox) {
		const colour = spec.colour ?? _opts.colour;
		const cx = ox + CELL / 2;
		const cy = CELL / 2;
		const r = CELL / 2 - 6;

		if (spec.type === 'dot' || (!spec.type && spec.soft !== undefined)) {
			const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
			const soft = _clamp(spec.soft ?? 0.55, 0, 0.95);
			gradient.addColorStop(0, colour);
			gradient.addColorStop(soft, colour);
			gradient.addColorStop(1, _transparent(ctx, colour));
			ctx.fillStyle = gradient;
			ctx.beginPath();
			ctx.arc(cx, cy, r, 0, Math.PI * 2);
			ctx.fill();
			return;
		}

		if (spec.char) {
			ctx.fillStyle = colour;
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.font = `${r * 1.7}px ${spec.font}`;
			ctx.fillText(spec.char, cx, cy);
			return;
		}

		if (spec.src) {
			// onload fires long after this returns, so the repaint addresses its cell absolutely.
			const image = new Image();
			image.crossOrigin = 'anonymous';
			image.onload = () => {
				const scale = Math.min((r * 2) / image.width, (r * 2) / image.height);
				ctx.clearRect(ox, 0, CELL, CELL);
				ctx.drawImage(image, cx - (image.width * scale) / 2, cy - (image.height * scale) / 2, image.width * scale, image.height * scale);
				if (canvas.height > CELL) _blurCells(ctx, canvas, ox, CELL);
			};
			image.onerror = () => _warn(`sprite image failed to load: ${spec.src}`);
			image.src = spec.src;
			return;
		}

		_drawCrystal(ctx, cx, cy, r, colour, variant);
	}

	function _drawCrystal(ctx, cx, cy, r, colour, variant) {
		const branches = 2 + (variant % 3);
		const tilt = Math.PI / 4 + (variant % 4) * 0.09;
		ctx.strokeStyle = colour;
		ctx.lineCap = 'round';
		ctx.lineWidth = Math.max(1.5, r * 0.085);

		for (let arm = 0; arm < 6; arm++) {
			const angle = (arm * Math.PI) / 3;
			const dx = Math.cos(angle);
			const dy = Math.sin(angle);
			ctx.beginPath();
			ctx.moveTo(cx, cy);
			ctx.lineTo(cx + dx * r, cy + dy * r);
			ctx.stroke();

			for (let b = 1; b <= branches; b++) {
				const t = b / (branches + 1);
				const bx = cx + dx * r * t;
				const by = cy + dy * r * t;
				const length = r * 0.34 * (1 - t * 0.45);
				for (const side of [-1, 1]) {
					const a = angle + side * tilt;
					ctx.beginPath();
					ctx.moveTo(bx, by);
					ctx.lineTo(bx + Math.cos(a) * length, by + Math.sin(a) * length);
					ctx.stroke();
				}
			}
		}
	}

	function _resolveRoot() {
		const bounds = _opts.bounds;
		if (!bounds) return null;
		const el = typeof bounds === 'string' ? document.querySelector(bounds) : bounds;
		if (!el) {
			_warn(`bounds "${bounds}" matched nothing, falling back to the viewport`);
			return null;
		}
		return el;
	}

	function _buildCanvases() {
		_destroyCanvases();
		_root = _resolveRoot();

		const layerCount = _opts.behindContent ? 2 : 1;
		for (let i = 0; i < layerCount; i++) {
			const canvas = document.createElement('canvas');
			canvas.className = `snowfx-canvas ${_opts.className}`.trim();
			if (_root) canvas.classList.add('snowfx-scoped');
			canvas.style.zIndex = i === 0 && _opts.behindContent ? _opts.behindZIndex : _opts.zIndex;
			canvas.style.transitionDuration = `${_opts.fadeIn}ms`;
			(_root ?? document.body).appendChild(canvas);
			_canvases.push({el: canvas, ctx: canvas.getContext('2d'), identity: true});
		}

		if (_root && getComputedStyle(_root).position === 'static') _root.classList.add('snowfx-host');
		_checkBehindContent();
		_applyResize();

		if (!_root) return;
		_resizeObserver = new ResizeObserver(_resize);
		_resizeObserver.observe(_root);
	}

	// The behind canvas sits at a negative z-index,
	// so anything opaque on <body> hides it and the option looks broken rather than unsupported.
	// Loose string test: this is a hint, not a gate
	function _checkBehindContent() {
		if (!_opts.behindContent) return;
		const background = getComputedStyle(document.body).backgroundColor;
		if (!background || background === 'transparent' || background.endsWith(', 0)')) return;
		_warn('behindContent needs a see-through <body>, or the behind canvas is painted over. Put the page background on <html> or a wrapper');
	}

	function _destroyCanvases() {
		_resizeObserver?.disconnect();
		_resizeObserver = null;
		for (const layer of _canvases) layer.el.remove();
		_canvases = [];
		_root?.classList.remove('snowfx-host');
	}

	// A scoped root fires both the window listener and the ResizeObserver,
	// and every call reallocates the backing stores, so events coalesce into one pass per frame
	function _resize() {
		if (_resizePending) return;
		_resizePending = requestAnimationFrame(() => {
			_resizePending = 0;
			_applyResize();
			// Sizing a canvas clears it, and this frame has already been drawn by the time a resize gets its turn
			if (_rafId) _draw();
		});
	}

	function _applyResize() {
		_dpr = Math.min(window.devicePixelRatio || 1, _caps.dpr);
		const rect = _root ? _root.getBoundingClientRect() : {left: 0, top: 0, width: window.innerWidth, height: window.innerHeight};
		const previousWidth = _width;
		const previousHeight = _height;
		_rootLeft = rect.left;
		_rootTop = rect.top;
		_width = Math.max(1, Math.round(rect.width));
		// The canvas itself ends at the floor, so flakes slide out of sight there the way they do at the bottom of the window
		_height = Math.max(1, Math.round(Math.min(rect.height, _opts.floor ?? Infinity)));

		// Flakes wrap rather than respawn horizontally,
		// so a field left at the old size keeps its column and takes a full recycle to spread.
		// Stretch what is live onto the new box instead
		if (previousWidth && previousHeight && (_width !== previousWidth || _height !== previousHeight)) {
			const scaleX = _width / previousWidth;
			const scaleY = _height / previousHeight;
			for (let i = 0; i < _pool; i++) {
				_px[i] *= scaleX;
				_py[i] *= scaleY;
			}
		}

		for (const layer of _canvases) {
			layer.el.width = Math.round(_width * _dpr);
			layer.el.height = Math.round(_height * _dpr);
			layer.el.style.width = `${_width}px`;
			layer.el.style.height = `${_height}px`;
			layer.identity = true;
		}

		// Assigning width clears a canvas, and a field with its loop stopped has nothing left to paint it back
		if (_running && !_rafId) _draw();
	}

	function _allocate() {
		_requested = Math.max(1, Math.round(_opts.maxFlakes * _opts.intensity * _caps.flakes));

		// Give memory back only under half the pool, or a swept slider reallocates twelve arrays per input
		if (_requested <= _pool && _requested > _pool >> 1) {
			_live = _requested;
			return;
		}

		const previous = _pool;
		_pool = _requested;
		// TypedArray.set throws on a longer source, so a shrink has to copy the head only
		const grow = (old, Type) => {
			const next = new Type(_pool);
			if (old) next.set(old.length > _pool ? old.subarray(0, _pool) : old);
			return next;
		};

		_px = grow(_px, Float32Array);
		_py = grow(_py, Float32Array);
		_pSize = grow(_pSize, Float32Array);
		_pSpeed = grow(_pSpeed, Float32Array);
		_pSway = grow(_pSway, Float32Array);
		_pSwaySpd = grow(_pSwaySpd, Float32Array);
		_pSwayPhase = grow(_pSwayPhase, Float32Array);
		_pRot = grow(_pRot, Float32Array);
		_pSpin = grow(_pSpin, Float32Array);
		_pAlpha = grow(_pAlpha, Float32Array);
		_pLayer = grow(_pLayer, Uint8Array);
		_pSprite = grow(_pSprite, Uint8Array);

		for (let i = previous; i < _pool; i++) _spawn(i, true);
		_live = _requested;
	}

	function _updateRanges() {
		_ranges.size = _range(_opts.size);
		_ranges.speed = _range(_opts.speed);
		_ranges.opacity = _range(_opts.opacity);
		_ranges.spin = _range(_opts.spin);
		_ranges.swayAmount = _range(_opts.sway.amount);
		_ranges.swaySpeed = _range(_opts.sway.speed);
	}

	// Bands are indexed from the near end, so dropping layers takes background away rather than foreground
	function _updateLayers() {
		_layerCount = Math.max(1, Math.min(Math.round(_opts.layers), _opts.layerSplit.length));
		_layerBase = _opts.layerSplit.length - _layerCount;
	}

	function _pickLayer() {
		const split = _opts.layerSplit;
		let total = 0;
		for (let i = 0; i < _layerCount; i++) total += split[_layerBase + i];
		let roll = Math.random() * total;
		for (let i = 0; i < _layerCount; i++) {
			roll -= split[_layerBase + i];
			if (roll <= 0) return _layerBase + i;
		}
		return _layerBase + _layerCount - 1;
	}

	function _spawn(i, scatter) {
		const meta = _spriteMeta[_pickTable[(Math.random() * _pickTable.length) | 0]];
		const sprite = meta.first + ((Math.random() * meta.variants) | 0);
		const layer = _pickLayer();

		const sizeRange = meta.size ?? _ranges.size;
		const speedRange = meta.speed ?? _ranges.speed;
		const alphaRange = meta.opacity ?? _ranges.opacity;
		const spinRange = meta.spin ?? _ranges.spin;
		const swayAmount = _ranges.swayAmount;
		const swaySpeed = _ranges.swaySpeed;
		const scale = _opts.layerScale[layer] ?? 1;

		_pSprite[i] = sprite;
		_pLayer[i] = layer;
		_pSize[i] = _rand(sizeRange[0], sizeRange[1]) * scale;
		_pSpeed[i] = _rand(speedRange[0], speedRange[1]) * scale;
		_pAlpha[i] = _rand(alphaRange[0], alphaRange[1]) * (_opts.layerOpacity[layer] ?? 1);
		_pSway[i] = _rand(swayAmount[0], swayAmount[1]) * scale;
		_pSwaySpd[i] = _rand(swaySpeed[0], swaySpeed[1]);
		_pSwayPhase[i] = Math.random() * Math.PI * 2;
		_pRot[i] = Math.random() * Math.PI * 2;
		_pSpin[i] = meta.rotates && _caps.spin ? (_rand(spinRange[0], spinRange[1]) * Math.PI) / 180 : 0;

		_px[i] = Math.random() * _width;
		if (scatter) {
			_py[i] = Math.random() * _height;
		} else {
			const margin = _pSize[i] + 4;
			_py[i] = _dirY >= 0 ? -margin : _height + margin;
		}
	}

	function _updateDirection() {
		const radians = (_opts.direction * Math.PI) / 180;
		_dirX = Math.sin(radians);
		_dirY = -Math.cos(radians);
	}

	function _updateWind(dt) {
		const gusts = _opts.gusts;
		if (!gusts.enabled) {
			_wind.gust = 0;
		} else {
			_wind.gustTimer -= dt;
			if (_wind.gustTimer <= 0) {
				const interval = _range(gusts.interval);
				_wind.gustTimer = _rand(interval[0], interval[1]);
				_wind.gustTarget = _rand(-gusts.strength, gusts.strength);
				_wind.ramp = Math.max(0.1, gusts.ramp);
			}
			const step = Math.min(1, dt / _wind.ramp);
			_wind.gust += (_wind.gustTarget - _wind.gust) * step;
		}

		if (_pointer.active && performance.now() - _pointer.lastMove > 200) {
			_pointer.vx *= Math.max(0, 1 - dt * 4);
			_pointer.vy *= Math.max(0, 1 - dt * 4);
		}
	}

	function _step(dt) {
		_updateWind(dt);

		const windBase = _wind.base + _wind.gust;
		const mouse = _opts.mouseWind;
		const usePush = mouse.enabled && mouse.mode === 'push' && _pointer.active;
		const useBias = mouse.enabled && mouse.mode === 'bias' && _pointer.active;
		const biasWind = useBias ? ((_pointer.x / _width) * 2 - 1) * mouse.strength : 0;
		const radiusSq = mouse.radius * mouse.radius;
		const layerWinds = _opts.layerWind;

		for (let i = 0; i < _live; i++) {
			const layerWind = layerWinds[_pLayer[i]] ?? 1;
			const speed = _pSpeed[i];

			_pSwayPhase[i] += _pSwaySpd[i] * dt;
			const swayOffset = Math.cos(_pSwayPhase[i]) * _pSway[i] * _pSwaySpd[i];

			let vx = _dirX * speed + (windBase + biasWind) * layerWind + swayOffset;
			let vy = _dirY * speed;

			if (usePush) {
				const dx = _px[i] - _pointer.x;
				const dy = _py[i] - _pointer.y;
				const distSq = dx * dx + dy * dy;
				if (distSq < radiusSq) {
					const falloff = 1 - Math.sqrt(distSq) / mouse.radius;
					const push = falloff * falloff * mouse.strength * 0.02;
					vx += _pointer.vx * push;
					vy += _pointer.vy * push * mouse.lift;
				}
			}

			_px[i] += vx * dt;
			_py[i] += vy * dt;
			if (_pSpin[i]) _pRot[i] += _pSpin[i] * dt;

			// Horizontal wrap keeps angled snow filling the frame with no spawn wedge
			if (_px[i] < -20) _px[i] += _width + 40;
			else if (_px[i] > _width + 20) _px[i] -= _width + 40;

			const margin = _pSize[i] + 8;
			if (_dirY >= 0 ? _py[i] > _height + margin : _py[i] < -margin) _spawn(i, false);
		}
	}

	function _draw() {
		const behind = _opts.behindContent ? _layerBase + _opts.behindLayers : 0;
		const blurRow = _caps.blur && _opts.blur && _layerCount > 1 ? 1 : 0;
		const front = _canvases[_canvases.length - 1];
		// Sideways snow counts as falling, or rounding would pick which end it melts at.
		// Neither fade is longer than the fall itself, or in a short box no flake would ever be solid.
		const rising = _dirY < -0.001;
		const fadeTop = Math.min(rising ? _opts.flakeFade.out : _opts.flakeFade.in, _height);
		const fadeBottom = Math.min(rising ? _opts.flakeFade.in : _opts.flakeFade.out, _height);

		for (const layer of _canvases) {
			layer.ctx.setTransform(1, 0, 0, 1, 0, 0);
			layer.ctx.clearRect(0, 0, layer.el.width, layer.el.height);
			layer.identity = true;
		}

		for (let i = 0; i < _live; i++) {
			const target = _canvases.length > 1 && _pLayer[i] < behind ? _canvases[0] : front;
			const ctx = target.ctx;
			const size = _pSize[i];
			const sprite = _pSprite[i];
			const row = blurRow && _pLayer[i] === _layerBase ? CELL : 0;

			let alpha = _pAlpha[i];
			if (fadeTop > 0 || fadeBottom > 0) {
				// Measured from the flake's outer edge, so it's at nothing by the time it recycles
				const atTop = fadeTop > 0 ? (_py[i] + size / 2) / fadeTop : 1;
				const atBottom = fadeBottom > 0 ? (_height - _py[i] + size / 2) / fadeBottom : 1;
				const left = Math.min(atTop, atBottom, 1);
				if (left <= 0) continue;
				alpha *= left;
			}
			ctx.globalAlpha = alpha;

			if (_pSpin[i]) {
				const scale = (size * _dpr) / CELL;
				const cos = Math.cos(_pRot[i]);
				const sin = Math.sin(_pRot[i]);
				ctx.setTransform(cos * scale, sin * scale, -sin * scale, cos * scale, _px[i] * _dpr, _py[i] * _dpr);
				ctx.drawImage(_atlas, sprite * CELL, row, CELL, CELL, -CELL / 2, -CELL / 2, CELL, CELL);
				target.identity = false;
			} else {
				if (!target.identity) {
					ctx.setTransform(1, 0, 0, 1, 0, 0);
					target.identity = true;
				}
				const half = size / 2;
				ctx.drawImage(_atlas, sprite * CELL, row, CELL, CELL, (_px[i] - half) * _dpr, (_py[i] - half) * _dpr, size * _dpr, size * _dpr);
			}
		}

		for (const layer of _canvases) {
			layer.ctx.globalAlpha = 1;
			if (!layer.identity) {
				layer.ctx.setTransform(1, 0, 0, 1, 0, 0);
				layer.identity = true;
			}
		}

		if (_opts.debug) _drawDebug();
	}

	function _drawDebug() {
		const ctx = _canvases[_canvases.length - 1].ctx;
		const lines = [
			`fps ${_perf.fps.toFixed(0)}  flakes ${_live}/${_requested}`,
			`tier ${_tier}  dpr ${_dpr.toFixed(2)}  scale ${(_perf.scale * 100).toFixed(0)}%`,
			`wind ${(_wind.base + _wind.gust).toFixed(1)}  dir ${_opts.direction}`,
		];
		ctx.font = `${12 * _dpr}px monospace`;
		ctx.textBaseline = 'top';
		ctx.fillStyle = 'rgba(0,0,0,0.55)';
		ctx.fillRect(8 * _dpr, 8 * _dpr, 230 * _dpr, (lines.length * 16 + 8) * _dpr);
		ctx.fillStyle = '#8ff';
		lines.forEach((line, i) => ctx.fillText(line, 14 * _dpr, (14 + i * 16) * _dpr));
		if (_opts.floor !== null) ctx.fillRect(0, (_height - 1) * _dpr, _width * _dpr, _dpr);
	}

	function _governor(dt) {
		_perf.frames++;
		_perf.elapsed += dt;
		if (_perf.elapsed < 1) return;

		_perf.fps = _perf.frames / _perf.elapsed;
		// The fastest frame in the window stands in for what the display can deliver.
		// Without it refresh rate reads as load, and a 30Hz panel sheds to a fifth of the pool for nothing.
		_perf.capable = 1 / _perf.minDt;
		_perf.frames = 0;
		_perf.elapsed = 0;
		_perf.minDt = Infinity;
		if (!_opts.autoDegrade) return;

		if (_perf.cooldown > 0) {
			_perf.cooldown--;
			return;
		}

		// A cap can land on uneven frames, so the fastest one overstates what the loop is allowed to do
		const cap = _opts.maxFps > 0 ? _opts.maxFps : Infinity;
		const target = Math.min(_opts.targetFps, _perf.capable * 0.9, cap * 0.9);
		const before = _perf.scale;

		// 24 is the floor no display excuses, so below it the cause is load wherever it came from
		if (_perf.fps < target * 0.85 || _perf.fps < Math.min(24, cap * 0.8)) {
			_perf.scale = Math.max(0.2, _perf.scale - 0.15);
			_perf.cooldown = 2;
		} else if (_perf.fps > target * 1.05 && _perf.scale < 1) {
			_perf.scale = Math.min(1, _perf.scale + 0.05);
		}

		if (_perf.scale === before) return;
		_live = Math.max(1, Math.round(_requested * _perf.scale));
		_emit('degrade', {fps: _perf.fps, scale: _perf.scale, live: _live});
	}

	function _frame(now) {
		_rafId = requestAnimationFrame(_frame);
		const budget = _opts.maxFps > 0 ? 1000 / _opts.maxFps : 0;
		if (budget) {
			// The 1ms is for frames that land a hair early, which would otherwise be thrown away and halve the rate
			if (now < _due - 1) return;
			// Counted from when the frame was due rather than when it came, so 60 on a 144Hz screen averages 60 and not 48
			_due = now - _due > budget ? now + budget : _due + budget;
		}
		const raw = (now - _lastTime) / 1000;
		// Clamped so a stalled tab or a long task does not teleport the field.
		// The governor still gets the real interval, or a stall would measure as a comfortably fast frame
		const dt = Math.min(raw, Math.max(0.05, budget * 0.0015));
		_lastTime = now;
		if (dt <= 0) return;
		if (raw < _perf.minDt) _perf.minDt = raw;

		_step(dt);
		_draw();
		// Browsers throttle a hidden tab to about a frame a second, which would read as load
		if (!document.hidden) _governor(raw);
		if (_handlers.tick) _emit('tick', {dt, fps: _perf.fps});
	}

	function _loopStart() {
		if (_rafId) return;
		_lastTime = performance.now();
		_due = 0;
		_rafId = requestAnimationFrame(_frame);
	}

	function _asleep() {
		return _opts.pauseWhenHidden && document.hidden;
	}

	function _loopStop() {
		if (!_rafId) return;
		cancelAnimationFrame(_rafId);
		_rafId = 0;
	}

	function _onVisibility() {
		if (!_running) return;
		if (_asleep()) _loopStop();
		// A taskbar thumbnail of a minimised window reports the page visible without focus,
		// so this has to defer to pauseOnBlur or hovering the preview restarts the loop
		else if (!_paused && !(_opts.pauseOnBlur && !document.hasFocus())) _loopStart();
	}

	function _onBlur() {
		if (_running && _opts.pauseOnBlur && !_paused) _loopStop();
	}

	function _onFocus() {
		if (_running && !_paused && !_asleep()) _loopStart();
	}

	// Turning the setting on partway through is someone asking for the snow to stop, so it isn't left until the next start()
	function _checkMotion() {
		if (!_running || !_opts.respectReducedMotion || !_reducedMotion()) return;
		stop();
		_emit('blocked', {reason: 'reduced-motion'});
	}

	function _onPointer(e) {
		const x = e.clientX - _rootLeft;
		const y = e.clientY - _rootTop;
		const now = performance.now();
		const dt = Math.max(0.008, (now - _pointer.lastMove) / 1000);

		if (_pointer.active) {
			_pointer.vx = (x - _pointer.x) / dt;
			_pointer.vy = (y - _pointer.y) / dt;
		}
		_pointer.x = x;
		_pointer.y = y;
		_pointer.lastMove = now;
		_pointer.active = true;
	}

	function _syncRootOrigin() {
		if (!_root) return;
		const rect = _root.getBoundingClientRect();
		_rootLeft = rect.left;
		_rootTop = rect.top;
	}

	function _onPointerLeave() {
		_pointer.active = false;
		_pointer.vx = 0;
		_pointer.vy = 0;
	}

	function _bindGlobals() {
		// A restart during a fade out still has the last run's listeners on
		if (_cleanups.length) return;
		// pointerleave does not bubble and the boundary chain tops out at <html>, so window never sees it
		const html = document.documentElement;
		window.addEventListener('resize', _resize);
		window.addEventListener('scroll', _syncRootOrigin, {passive: true});
		document.addEventListener('visibilitychange', _onVisibility);
		window.addEventListener('blur', _onBlur);
		window.addEventListener('focus', _onFocus);
		window.addEventListener('pointermove', _onPointer, {passive: true});
		html.addEventListener('pointerleave', _onPointerLeave);
		html.addEventListener('pointercancel', _onPointerLeave);
		// Safari 13 has the query but no way to listen to it like this, so there the setting is only read at start()
		const motion = window.matchMedia?.(REDUCED_MOTION);
		motion?.addEventListener?.('change', _checkMotion);
		_cleanups.push(() => {
			window.removeEventListener('resize', _resize);
			window.removeEventListener('scroll', _syncRootOrigin);
			document.removeEventListener('visibilitychange', _onVisibility);
			window.removeEventListener('blur', _onBlur);
			window.removeEventListener('focus', _onFocus);
			window.removeEventListener('pointermove', _onPointer);
			html.removeEventListener('pointerleave', _onPointerLeave);
			html.removeEventListener('pointercancel', _onPointerLeave);
			motion?.removeEventListener?.('change', _checkMotion);
		});
	}

	function _show() {
		requestAnimationFrame(() => {
			for (const layer of _canvases) {
				layer.el.style.transitionDuration = `${_opts.fadeIn}ms`;
				layer.el.classList.add('snowfx-visible');
			}
		});
	}

	function _isPlain(value) {
		return !!value && typeof value === 'object' && !Array.isArray(value) && !value.nodeType;
	}

	function _fits(key, value, fallback) {
		if (RANGES.has(key)) {
			if (Array.isArray(value)) return value.length > 1 && Number.isFinite(value[0]) && Number.isFinite(value[1]);
			return Number.isFinite(value);
		}
		if (key === 'kinds') return Array.isArray(value) && value.every(_isPlain);
		if (key === 'floor') return value === null || Number.isFinite(value);
		if (key === 'flakeFade' && Number.isFinite(value)) return true;
		if (Array.isArray(fallback)) return Array.isArray(value) && value.length > 0 && value.every(Number.isFinite);
		if (_isPlain(fallback)) return _isPlain(value);
		if (typeof fallback === 'number') return Number.isFinite(value);
		if (typeof fallback === 'string') return typeof value === 'string';
		return true;
	}

	// null on a kind means "use the field's own", so it passes where the same key at the top level would not
	function _validateKind(kind, path) {
		const clean = {};
		for (const key in kind) {
			const value = kind[key];
			if (value === undefined) continue;
			const numeric = RANGES.has(key) || key === 'weight' || key === 'variants' || key === 'soft';
			if (value === null || !numeric || _fits(key, value, 0)) clean[key] = value;
			else _reject(`${path}.${key}`, value);
		}
		return clean;
	}

	function _reject(path, value) {
		_warn(`ignored "${path}": ${JSON.stringify(_printable(value)) ?? value} is not a valid value`);
	}

	// Checked against the defaults all the way down, which is enough to keep a wrong type out of the pool:
	// one NaN in a range leaves every position NaN and the field simply vanishes
	function _validate(source, defaults = _defaults, path = '') {
		const clean = {};
		for (const key in source) {
			const fallback = defaults[key];
			const value = source[key];
			if (!_fits(key, value, fallback)) _reject(path + key, value);
			else if (key === 'kinds') clean[key] = value.map((kind, i) => _validateKind(kind, `kinds[${i}]`));
			// One number does both ends
			else if (key === 'flakeFade' && typeof value === 'number') clean[key] = {in: value, out: value};
			else if (_isPlain(fallback)) clean[key] = _validate(value, fallback, `${path}${key}.`);
			else clean[key] = value;
		}
		return clean;
	}

	function _applyOpts(next, force, look) {
		next = _validate(next);
		// A preset moves its own keys, and puts back the ones only the last preset had
		const touched = look ? {..._look, ..._presets[look], ...next} : next;
		const previousColour = _opts.colour;
		if (look) _useLook(look);
		_merge(_chosen, next);
		_opts = _layered();

		const hadCanvases = _canvases.length > 0;
		const rebuildCanvas = hadCanvases && (force || 'bounds' in touched || 'behindContent' in touched || 'zIndex' in touched || 'behindZIndex' in touched || 'className' in touched);
		const rebuildAtlas = 'kinds' in touched || 'blur' in touched || 'tier' in touched || _opts.colour !== previousColour;

		_refreshCaps();
		_wind.base = _opts.wind;
		_updateDirection();
		_updateLayers();
		_updateRanges();

		if (rebuildAtlas || force) _atlasDirty = true;
		if (hadCanvases && !rebuildCanvas && ('tier' in touched || 'maxDpr' in touched || 'floor' in touched)) _resize();
		if (rebuildCanvas) {
			_buildCanvases();
			_show();
		}
		if (hadCanvases) {
			if (_atlasDirty) _buildAtlas();
			_allocate();
			_live = Math.max(1, Math.round(_requested * _perf.scale));
		}
		if (force || 'respectReducedMotion' in touched) _checkMotion();
	}

	function start(options = {}) {
		if (_running) {
			set(options);
			return api;
		}

		// _chosen is deliberately not cleared first, so a set() before start() sticks.
		const {preset: name, ...overrides} = typeof options === 'string' ? {preset: options} : options;
		_base = _merge({}, _defaults);
		if (name) {
			if (!_presets[name]) _warn(`unknown preset "${name}"`);
			else _useLook(name);
		}
		_merge(_chosen, _validate(overrides));
		_opts = _layered();

		if (_opts.respectReducedMotion && _reducedMotion()) {
			_emit('blocked', {reason: 'reduced-motion'});
			return api;
		}

		_injectStyles();
		_generation++;
		_refreshCaps();
		_wind.base = _opts.wind;
		_perf.scale = 1;
		_perf.capable = 0;
		_perf.minDt = Infinity;
		_updateDirection();
		_updateLayers();
		_updateRanges();
		_buildCanvases();
		_buildAtlas();
		_allocate();
		_bindGlobals();

		_running = true;
		_paused = false;
		if (!_asleep()) _loopStart();
		_show();
		_emit('start', {tier: _tier, flakes: _live});
		return api;
	}

	function _teardown() {
		_generation++;
		_destroyCanvases();
		while (_cleanups.length) _cleanups.pop()();
		_emit('stop', {});
	}

	function stop(options = {}) {
		const instant = options.fade === false;
		if (!_running) {
			// Already fading out, so there is still something to cut short
			if (instant && _canvases.length) _teardown();
			return api;
		}
		_running = false;
		_paused = false;
		_loopStop();

		// A restart during the fade-out must not have its canvases torn down by the old timer
		const generation = ++_generation;
		if (instant || !_opts.fadeOut) {
			_teardown();
			return api;
		}

		for (const layer of _canvases) {
			layer.el.style.transitionDuration = `${_opts.fadeOut}ms`;
			layer.el.classList.remove('snowfx-visible');
		}
		setTimeout(() => {
			if (generation === _generation) _teardown();
		}, _opts.fadeOut);
		return api;
	}

	function pause() {
		if (!_running || _paused) return api;
		_paused = true;
		_loopStop();
		_emit('pause', {});
		return api;
	}

	function resume() {
		if (!_running || !_paused) return api;
		_paused = false;
		if (!_asleep()) _loopStart();
		_emit('resume', {});
		return api;
	}

	function toggle(options) {
		return _running ? stop() : start(options);
	}

	function set(next = {}) {
		const {preset: name, ...rest} = typeof next === 'string' ? {preset: next} : next;
		if (name && _presets[name]) return preset(name, rest);
		if (name) _warn(`unknown preset "${name}"`);
		_applyOpts(rest);
		return api;
	}

	function get(key) {
		return key ? _opts[key] : _merge({}, _opts);
	}

	function reset() {
		_base = _merge({}, _defaults);
		_look = {};
		_chosen = {};
		_opts = _layered();
		if (_running) _applyOpts({}, true);
		return api;
	}

	function preset(name, overrides = {}) {
		if (!_presets[name]) {
			_warn(`unknown preset "${name}"`);
			return api;
		}
		if (!_running) return start({...overrides, preset: name});
		_applyOpts(overrides, false, name);
		return api;
	}

	function registerPreset(name, options) {
		_presets[name] = _validate(options);
		return api;
	}

	function setDefaults(options) {
		_merge(_defaults, _validate(options));
		if (_running) return api;
		_base = _merge({}, _defaults);
		_opts = _layered();
		return api;
	}

	function on(name, fn) {
		if (!_handlers[name]) _handlers[name] = [];
		_handlers[name].push(fn);
		return api;
	}

	function off(name, fn) {
		const list = _handlers[name];
		if (!list) return api;
		const index = list.indexOf(fn);
		if (index > -1) list.splice(index, 1);
		return api;
	}

	function state() {
		return {
			running: _running,
			paused: _paused || _asleep(),
			tier: _tier,
			fps: _perf.fps,
			flakes: _live,
			requested: _requested,
			degradeScale: _perf.scale,
			wind: _wind.base + _wind.gust,
			reducedMotion: _reducedMotion(),
		};
	}

	function debugInfo() {
		return {
			version: VERSION,
			userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
			viewport: {width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1},
			reducedMotion: _reducedMotion(),
			state: state(),
			options: _printable(_opts),
			presets: Object.keys(_presets),
			warnings: _warnings.slice(),
		};
	}

	function destroy() {
		stop({fade: false});
		// A second copy, bundled in with something else, shares the one style block
		if (!document.querySelector('.snowfx-canvas')) document.getElementById('SnowStyles')?.remove();
		for (const key in _handlers) delete _handlers[key];

		_atlas = null;
		_spriteMeta = [];
		_pickTable = [];
		_atlasDirty = true;
		_pool = 0;
		_live = 0;
		_requested = 0;
		_px = _py = _pSize = _pSpeed = _pSway = _pSwaySpd = _pSwayPhase = _pRot = _pSpin = _pAlpha = _pLayer = _pSprite = null;
		return api;
	}

	const api = {
		start, stop, toggle, pause, resume, destroy,
		set, get, reset, state, debugInfo,
		preset, registerPreset, setDefaults,
		on, off,
		get presets() {
			return Object.keys(_presets);
		},
		get running() {
			return _running;
		},
	};

	return api;
})();

if (typeof window !== 'undefined') window.Snow = Snow;
if (typeof module !== 'undefined' && module.exports) module.exports = Snow;
