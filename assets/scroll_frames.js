(function (global) {
  'use strict';

  function ScrollFrames(opts) {
    this.canvas = opts.canvas;
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.scroller = opts.scroller || this.canvas.parentElement;
    this.dir = String(opts.dir || 'assets/frames').replace(/\/$/, '');
    this.meta = opts.meta || {};
    this.total = this.meta.frames || 321;
    this.fit = opts.fit || 'cover';
    this.onFrame = opts.onFrame || null;
    this.timeline = opts.timeline || null;
    this.segments = this.timeline ? this.buildTimeline(this.timeline) : null;
    this.padColor = '#0d0b09';

    this.images = new Array(this.total);
    this.loadedCount = 0;
    this.targetProgress = 0;
    this.currentProgress = 0;
    this.isRendering = false;

    this.onScroll = this.onScroll.bind(this);
    this.onResize = this.onResize.bind(this);
    this.renderLoop = this.renderLoop.bind(this);
  }

  ScrollFrames.prototype.start = function () {
    var self = this;
    this.resizeCanvas();

    // Priority 1: Load frame 0 immediately and draw it
    this.loadImage(0, function () {
      self.drawProgress(0);
    });

    // Priority 2: Load main keyframes
    [80, 160, 240, this.total - 1].forEach(function(i) {
      if (i < self.total) self.loadImage(i);
    });

    // Priority 3: Progressive preloading of all frames
    this.preloadAll();

    global.addEventListener('scroll', this.onScroll, { passive: true });
    global.addEventListener('resize', this.onResize, { passive: true });
    global.addEventListener('touchmove', this.onScroll, { passive: true });

    // Initial position calculation
    this.onScroll();
    this.drawProgress(this.currentProgress);

    this.isRendering = true;
    requestAnimationFrame(this.renderLoop);
  };

  ScrollFrames.prototype.frameURL = function (i) {
    var s = String(i);
    while (s.length < 4) s = '0' + s;
    return this.dir + '/frame_' + s + '.jpg';
  };

  ScrollFrames.prototype.loadImage = function (i, cb) {
    if (i < 0 || i >= this.total) return;
    if (this.images[i]) {
      if (cb) cb(this.images[i]);
      return;
    }
    var self = this;
    var img = new Image();
    img.decoding = 'async';
    img.onload = function () {
      self.images[i] = img;
      self.loadedCount++;
      // If this is currently needed frame, redraw
      var curFrame = Math.round(self.currentProgress * (self.total - 1));
      if (Math.abs(curFrame - i) <= 1 || self.loadedCount <= 2) {
        self.drawProgress(self.currentProgress);
      }
      if (cb) cb(img);
    };
    img.onerror = function () {
      if (cb) cb(null);
    };
    img.src = this.frameURL(i);
  };

  ScrollFrames.prototype.preloadAll = function () {
    var self = this;
    var passes = [8, 4, 2, 1];
    var pIdx = 0;

    function nextPass() {
      if (pIdx >= passes.length) return;
      var step = passes[pIdx++];
      var queue = [];
      for (var i = 0; i < self.total; i += step) {
        if (!self.images[i]) queue.push(i);
      }
      var at = 0;
      var LANES = 8;

      function batch() {
        if (at >= queue.length) {
          nextPass();
          return;
        }
        var chunk = queue.slice(at, at + LANES);
        at += LANES;
        var left = chunk.length;

        chunk.forEach(function(idx) {
          self.loadImage(idx, function() {
            left--;
            if (left === 0) batch();
          });
        });
      }
      batch();
    }

    nextPass();
  };

  ScrollFrames.prototype.nearestLoaded = function (idx) {
    if (this.images[idx] && this.images[idx].complete && this.images[idx].naturalWidth > 0) return idx;
    for (var d = 1; d < this.total; d++) {
      var p = idx - d;
      if (p >= 0 && this.images[p] && this.images[p].complete && this.images[p].naturalWidth > 0) return p;
      var n = idx + d;
      if (n < this.total && this.images[n] && this.images[n].complete && this.images[n].naturalWidth > 0) return n;
    }
    return -1;
  };

  ScrollFrames.prototype.resizeCanvas = function () {
    var dpr = Math.min(global.devicePixelRatio || 1, 2);
    var rect = this.canvas.getBoundingClientRect();
    var w = rect.width || global.innerWidth || 1280;
    var h = rect.height || global.innerHeight || 720;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
  };

  ScrollFrames.prototype.buildTimeline = function (timeline) {
    var total = 0, i;
    for (i = 0; i < timeline.length; i++) total += (timeline[i].scroll == null ? 1 : timeline[i].scroll);
    var segments = [], scrollAt = 0, frameAt = 0;
    for (i = 0; i < timeline.length; i++) {
      var seg = timeline[i];
      var share = (seg.scroll == null ? 1 : seg.scroll) / total;
      var to = Math.min(1, Math.max(0, seg.to));
      segments.push({ s0: scrollAt, s1: scrollAt + share, f0: frameAt, f1: to });
      scrollAt += share;
      frameAt = to;
    }
    segments[segments.length - 1].s1 = 1;
    segments[segments.length - 1].f1 = 1;
    return segments;
  };

  ScrollFrames.prototype.curve = function (p) {
    if (!this.segments) return p;
    var seg = null;
    for (var i = 0; i < this.segments.length; i++) {
      if (p <= this.segments[i].s1) { seg = this.segments[i]; break; }
    }
    if (!seg) seg = this.segments[this.segments.length - 1];
    var span = seg.s1 - seg.s0;
    var t = span > 0 ? (p - seg.s0) / span : 1;
    t = Math.max(0, Math.min(1, t));
    t = t * t * (3 - 2 * t);
    return seg.f0 + (seg.f1 - seg.f0) * t;
  };

  ScrollFrames.prototype.getScrollProgress = function () {
    var rect = this.scroller.getBoundingClientRect();
    var travel = rect.height - global.innerHeight;
    if (travel <= 0) return 0;
    return Math.min(1, Math.max(0, -rect.top / travel));
  };

  ScrollFrames.prototype.onScroll = function () {
    this.targetProgress = this.curve(this.getScrollProgress());
  };

  ScrollFrames.prototype.onResize = function () {
    this.resizeCanvas();
    this.drawProgress(this.currentProgress);
  };

  ScrollFrames.prototype.renderLoop = function () {
    if (!this.isRendering) return;

    var diff = this.targetProgress - this.currentProgress;
    if (Math.abs(diff) > 0.0001) {
      this.currentProgress += diff * 0.15;
      this.drawProgress(this.currentProgress);
    }

    requestAnimationFrame(this.renderLoop);
  };

  ScrollFrames.prototype.drawSingle = function (img, alpha) {
    if (!img || !img.complete || img.naturalWidth === 0) return;
    var cw = this.canvas.width, ch = this.canvas.height;
    var sx = cw / img.naturalWidth, sy = ch / img.naturalHeight;
    var scale = this.fit === 'contain' ? Math.min(sx, sy) : Math.max(sx, sy);
    var w = img.naturalWidth * scale, h = img.naturalHeight * scale;

    var bleed = 4;
    this.ctx.globalAlpha = alpha;
    this.ctx.drawImage(
      img,
      (cw - w) / 2 - bleed,
      (ch - h) / 2 - bleed,
      w + bleed * 2,
      h + bleed * 2
    );
  };

  ScrollFrames.prototype.drawProgress = function (progress) {
    var floatFrame = Math.max(0, Math.min(this.total - 1, progress * (this.total - 1)));
    var f0 = Math.floor(floatFrame);
    var f1 = Math.min(this.total - 1, f0 + 1);
    var blendAlpha = floatFrame - f0;

    var idx0 = this.nearestLoaded(f0);
    var idx1 = this.nearestLoaded(f1);

    var cw = this.canvas.width, ch = this.canvas.height;
    if (cw === 0 || ch === 0) {
      this.resizeCanvas();
      cw = this.canvas.width;
      ch = this.canvas.height;
    }

    this.ctx.fillStyle = this.padColor;
    this.ctx.fillRect(0, 0, cw, ch);

    if (idx0 >= 0 && this.images[idx0]) {
      this.drawSingle(this.images[idx0], 1.0);
    }
    if (idx1 >= 0 && idx1 !== idx0 && this.images[idx1] && blendAlpha > 0.005) {
      this.drawSingle(this.images[idx1], blendAlpha);
    }
    this.ctx.globalAlpha = 1.0;

    if (this.onFrame) {
      this.onFrame(progress, floatFrame);
    }
  };

  global.ScrollFrames = ScrollFrames;
}(window));
