/* CBI engine - layer one.
   Reads the manifest the drawing harness exports and puts the room and the player
   on screen from it. Nothing here knows about a specific room or a specific drawing:
   if the manifest is right, the room appears.

   Motion is driven off the walk cycle's own frames, not off a timer: a footfall is a
   pose in the drawing, so the bob, the dust and the shadow all land on the step that
   is actually drawn, and they stay locked to it if the device drops frames. */
(function () {
  "use strict";

  var VIEW_W = 1024, VIEW_H = 600;   // what the camera shows, in room pixels
  var RS = 2;                        // render at 2x so the art stays crisp on a tablet

  var Q = { get: function () { return null; } };
  try { Q = new URLSearchParams(location.search); } catch (e) { /* old browser */ }
  function qnum(k, d) { var v = parseFloat(Q.get(k)); return isFinite(v) ? v : d; }
  function qflag(k, d) { var v = Q.get(k); return v === null ? d : v !== "0"; }

  // motion tuning; every number can be overridden from the URL so it can be tried
  // on the real screen instead of guessed at
  var WALK_FPS  = qnum("wfps", 12);      // walk frames per second
  var BOB_PX    = qnum("bob", 4.5);      // how far she sinks on a footfall
  var LEAN_DEG  = qnum("lean", 2.6);     // tilt into the walk
  var SETTLE_PX = qnum("settle", 2.2);   // sink when she stops
  var DUST_ON   = qflag("dust", true);
  var DBG       = qflag("dbg", false);
  var CAM_TAU   = 0.10;                  // seconds the camera takes to catch up

  var msgEl = document.getElementById("msg");
  var metaEl = document.getElementById("meta");
  var ctl = { left: false, right: false, sitting: false, wantSit: false };

  function fail(t) { msgEl.textContent = t; msgEl.style.display = "flex"; }

  function bindPad(id, on, off) {
    var b = document.getElementById(id);
    if (!b) return;
    b.addEventListener("pointerdown", function (e) { e.preventDefault(); on(); });
    b.addEventListener("pointerup", function (e) { e.preventDefault(); off(); });
    b.addEventListener("pointercancel", function () { off(); });
    b.addEventListener("pointerleave", function () { off(); });
  }
  bindPad("btnL", function () { ctl.left = true; }, function () { ctl.left = false; });
  bindPad("btnR", function () { ctl.right = true; }, function () { ctl.right = false; });
  var sitBtn = document.getElementById("btnSit");
  if (sitBtn) sitBtn.addEventListener("pointerdown", function (e) {
    e.preventDefault(); ctl.wantSit = !ctl.wantSit;
    sitBtn.textContent = ctl.wantSit ? "اقف" : "اقعد";
  });

  // a soft round puff, drawn here so the dust needs no file and no drawing
  function makePuff(scene, key, size, rgb) {
    var c = document.createElement("canvas");
    c.width = c.height = size;
    var g = c.getContext("2d");
    var grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, "rgba(" + rgb + ",0.85)");
    grad.addColorStop(0.45, "rgba(" + rgb + ",0.4)");
    grad.addColorStop(1, "rgba(" + rgb + ",0)");
    g.fillStyle = grad;
    g.beginPath();
    g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    g.fill();
    scene.textures.addCanvas(key, c);
  }

  function start(man, base) {
    var W = man.canvas.w, H = man.canvas.h, FLOOR = man.canvas.floor;
    var CELL_W = man.cell.w, CELL_H = man.cell.h, BASE = man.cell.baseline;
    var animNames = Object.keys(man.anims || {});
    var firstAnim = animNames.indexOf("idle") >= 0 ? "idle" : animNames[0];

    metaEl.textContent = (man.room || "room") + " · " + (man.format || "?") +
      " · " + Object.keys(man.layers).join("/");

    function preload() {
      var k;
      for (k in man.layers) this.load.image("L_" + k, base + man.layers[k].file);
      for (k in man.anims) this.load.image("A_" + k, base + man.anims[k].file);
    }

    function create() {
      var self = this;
      this.cameras.main.setBounds(0, 0, W, H).setZoom(RS).setBackgroundColor("#efe4cf");

      // layers: far behind, mid under the player, near in front of the player
      this.add.image(0, 0, "L_far").setOrigin(0, 0).setScrollFactor(0.55, 1).setDepth(0);
      if (man.layers.mid) this.add.image(0, 0, "L_mid").setOrigin(0, 0).setScrollFactor(1, 1).setDepth(5);

      // frames inside each strip, straight from the manifest
      var k, i, f;
      for (k in man.anims) {
        var tex = this.textures.get("A_" + k);
        var frames = man.anims[k].frames || [];
        for (i = 0; i < frames.length; i++) {
          f = frames[i];
          if (!tex.has(f.index)) tex.add(f.index, 0, f.x, f.y, f.w, f.h);
        }
        this.anims.create({
          key: k,
          frames: frames.map(function (fr) { return { key: "A_" + k, frame: fr.index }; }),
          frameRate: k === "walk" ? WALK_FPS : 1,
          repeat: -1
        });
      }

      // the player stands on the floor line with the cell's baseline at the feet
      this.player = this.add.sprite(W / 2, FLOOR, "A_" + firstAnim, 0)
        .setOrigin(0.5, BASE / CELL_H)
        .setDepth(10);
      if (firstAnim) this.player.play(firstAnim);

      // one step is half a walk cycle: 2 poses on a 4-frame walk, 4 on an 8-frame walk.
      // The first pose of each step is the footfall.
      var wf = (man.anims.walk && man.anims.walk.frames) ? man.anims.walk.frames.length : 4;
      this.walkFrames = Math.max(2, wf);
      this.stepEvery = Math.max(1, Math.round(this.walkFrames / 2));
      this.frameMs = 1000 / WALK_FPS;
      this.poseStart = 0;
      this.lastFrame = -1;
      this.walkAmt = 0;      // 0 standing, 1 walking; eases so start and stop are not a jump
      this.lean = 0;
      this.footfalls = 0;
      this.stopping = false;
      this.stopT = 0;
      this.stopFrom = 0;
      this.lastBob = 0;
      this.wasWalking = false;
      this.stepPhase = 0;

      // contact shadow
      this.shadow = this.add.ellipse(W / 2, FLOOR + 6, 96, 22, 0x000000, 0.18).setDepth(9);

      // footstep dust: two emitters, one per direction, so the puffs trail behind her
      if (DUST_ON) {
        makePuff(this, "puff", 32, "150,126,92");
        var pcfg = {
          lifespan: { min: 170, max: 300 },
          speed: { min: 14, max: 52 },
          gravityY: 40,
          scale: { start: 0.3, end: 0.9 },
          alpha: { start: 0.6, end: 0 },
          emitting: false
        };
        this.dustR = this.add.particles(0, 0, "puff", Object.assign({ angle: { min: 158, max: 208 } }, pcfg)).setDepth(8);
        this.dustL = this.add.particles(0, 0, "puff", Object.assign({ angle: { min: -28, max: 22 } }, pcfg)).setDepth(8);
      }

      if (man.layers.near) this.add.image(0, 0, "L_near").setOrigin(0, 0).setScrollFactor(1.15, 1).setDepth(20);
      if (man.layers.shadow) this.add.image(0, 0, "L_shadow").setOrigin(0, 0).setScrollFactor(1.15, 1).setDepth(30);

      this.cursors = this.input.keyboard.createCursorKeys();
      this.keys = this.input.keyboard.addKeys("A,D,S");
      this.cam = this.cameras.main;
      this.cam.scrollY = 0;
      window.__dbg = function () {
        var wv = self.cam.worldView;
        return JSON.stringify({sx: Math.round(self.cam.scrollX), sy: Math.round(self.cam.scrollY),
          z: self.cam.zoom, px: Math.round(self.player.x),
          view: [Math.round(wv.x), Math.round(wv.y), Math.round(wv.width), Math.round(wv.height)],
          canvas: [self.scale.width, self.scale.height],
          css: [self.game.canvas.clientWidth, self.game.canvas.clientHeight]});
      };
      window.__anim = function () {
        var cf = self.player.anims.currentFrame;
        return {
          frame: cf ? (cf.textureFrame | 0) : -1,
          bob: +(self.player.y - FLOOR).toFixed(2),
          lean: +(self.player.rotation * 180 / Math.PI).toFixed(2),
          shx: +self.shadow.scaleX.toFixed(3),
          shy: +self.shadow.scaleY.toFixed(3),
          walkAmt: +self.walkAmt.toFixed(2),
          stepPhase: +self.stepPhase.toFixed(3),
          px: Math.round(self.player.x),
          camx: Math.round(self.cam.midPoint.x),
          footfalls: self.footfalls,
          dust: (self.dustR ? self.dustR.getAliveParticleCount() + self.dustL.getAliveParticleCount() : 0)
        };
      };

      this.scale.on("resize", function () { self.cameras.main.setZoom(RS); });
    }

    var SPEED = 190;

    function update(time, delta) {
      var dt = Math.min(delta, 60) / 1000;
      if (ctl.wantSit !== ctl.sitting) {
        ctl.sitting = ctl.wantSit;
      }
      var vx = 0;
      if (this.cursors.left.isDown || this.keys.A.isDown || ctl.left) vx -= SPEED;
      if (this.cursors.right.isDown || this.keys.D.isDown || ctl.right) vx += SPEED;
      if (ctl.sitting) vx = 0;

      if (vx !== 0) {
        this.player.x = Phaser.Math.Clamp(this.player.x + vx * dt, 140, W - 140);
      }

      var want = ctl.sitting && man.anims.sit ? "sit"
        : (vx !== 0 && man.anims.walk ? "walk"
          : (man.anims.idle ? "idle" : firstAnim));
      var cur = this.player.anims.currentAnim ? this.player.anims.currentAnim.key : null;
      if (cur !== want && man.anims[want]) this.player.play(want, true);

      var walking = (want === "walk");

      // ---- step phase, read from the drawing's own poses --------------------
      // A new pose is a new drawing. The first pose of each step is the footfall, and
      // how far into that pose we are sets the bob. Nothing here counts seconds since
      // a timer, so a dropped frame cannot slide the bob off the feet.
      var bob = 0;
      if (walking) {
        var cf = this.player.anims.currentFrame;
        var fi = cf ? (cf.textureFrame | 0) : 0;
        if (fi !== this.lastFrame) {
          this.lastFrame = fi;
          this.poseStart = time;
          if (fi % this.stepEvery === 0) this.footfalls++;
          if (fi % this.stepEvery === 0 && this.dustR) {
            var n = 2 + (Math.random() < 0.5 ? 1 : 0);
            var em = vx > 0 ? this.dustR : this.dustL;
            for (var d = 0; d < n; d++) {
              em.emitParticleAt(this.player.x + (vx > 0 ? -6 : 6) + (Math.random() * 16 - 8), FLOOR - 4, 1);
            }
          }
        }
        var inPose = Phaser.Math.Clamp((time - this.poseStart) / this.frameMs, 0, 1);
        var ph = (((fi % this.walkFrames) + inPose) % this.walkFrames) / this.walkFrames;
        this.stepPhase = ph;
      } else {
        this.lastFrame = -1;
      }

      // start/stop ease, so the bob fades in instead of snapping
      var wantAmt = walking ? 1 : 0;
      this.walkAmt += (wantAmt - this.walkAmt) * (1 - Math.exp(-dt / 0.07));
      if (this.walkAmt < 0.002) this.walkAmt = 0;

      // ---- bob: down on the footfall, up on the passing pose ----------------
      // It only ever goes down, never up: a bob that lifts her feet off the floor
      // line reads as hovering, a bob that sinks her a few pixels reads as weight.
      if (walking && this.walkAmt > 0) {
        bob = -BOB_PX * (1 + Math.cos(4 * Math.PI * this.stepPhase)) / 2 * this.walkAmt;
      }

      // ---- settle: she carries her weight down into the stop ----------------
      // The body comes down from wherever the last step left it and dips a little
      // past the standing line before it settles, so stopping is not a snap.
      if (this.wasWalking && !walking) { this.stopFrom = this.lastBob; this.stopT = 0; this.stopping = true; }
      if (walking) this.stopping = false;
      this.wasWalking = walking;
      var settle = 0;
      if (this.stopping) {
        this.stopT += dt;
        var p = Math.min(1, this.stopT / 0.24);
        settle = this.stopFrom * (1 - p) + SETTLE_PX * Math.sin(Math.PI * p);
        if (p >= 1) { this.stopping = false; settle = 0; }
      }

      // ---- lean: eases in while walking, zero when standing -----------------
      var leanTarget = walking ? (vx > 0 ? LEAN_DEG : -LEAN_DEG) : 0;
      this.lean += (leanTarget - this.lean) * (1 - Math.exp(-dt / 0.11));

      this.lastBob = bob;
      this.player.y = FLOOR + bob + settle;
      this.player.rotation = this.lean * Math.PI / 180;

      // ---- shadow squashes with the bob, so the feet stay planted -----------
      var sq = BOB_PX ? -bob / BOB_PX : 0;          // 0 on the floor, 1 at the lowest dip
      this.shadow.setPosition(this.player.x, FLOOR + 6);
      this.shadow.scaleX = 1 + 0.10 * sq;
      this.shadow.scaleY = 1 - 0.18 * sq;
      this.shadow.setAlpha(0.18 + 0.05 * Math.max(0, sq));

      // camera follows along the room only: the room is 2100 wide, the screen is not,
      // and the floor is one line so there is nothing to follow up or down.
      // The target leads her by exactly the smoothing time, so the camera sits on her
      // while she walks instead of trailing behind.
      var viewW = this.cam.width / this.cam.zoom;
      var tx = Phaser.Math.Clamp(this.player.x + vx * CAM_TAU, viewW / 2, Math.max(viewW / 2, W - viewW / 2));
      var cx = this.cam.midPoint.x;
      var nx = cx + (tx - cx) * (1 - Math.exp(-dt / CAM_TAU));
      this.cam.centerOn(nx, H / 2);

      if (DBG) {
        var a = window.__anim();
        metaEl.textContent = "f" + a.frame + " ph" + a.stepPhase + " bob" + a.bob +
          " lean" + a.lean + " sh" + a.shx + "/" + a.shy + " dust" + a.dust +
          " px" + a.px + " cam" + a.camx;
      }
    }

    new Phaser.Game({
      type: Phaser.AUTO,
      parent: "game",
      backgroundColor: "#efe4cf",
      scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH,
        width: VIEW_W * RS,
        height: VIEW_H * RS
      },
      render: { antialias: true, roundPixels: false },
      scene: { preload: preload, create: create, update: update }
    });
  }

  var roomName = null;
  try { roomName = new URLSearchParams(location.search).get("room"); } catch (e) {}
  var manURL = roomName ? "rooms/" + roomName + "/manifest.json" : "manifest.json";
  var manBase = manURL.replace(/[^/]*$/, "");

  fetch(manURL, { cache: "no-store" })
    .then(function (r) {
      if (!r.ok) throw new Error("manifest.json " + r.status);
      return r.json();
    })
    .then(function (man) {
      if (!man || !man.layers || !man.layers.far || !man.layers.mid) {
        fail("المانيفست مفيهوش طبقات كفاية");
        return;
      }
      start(man, manBase);
    })
    .catch(function (e) { fail("مش لاقي " + manURL + " — " + e.message); });
})();
