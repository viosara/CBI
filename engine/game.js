/* CBI engine - layer one.
   Reads the manifest the drawing harness exports and puts the room and the player
   on screen from it. Nothing here knows about a specific room or a specific drawing:
   if the manifest is right, the room appears. */
(function () {
  "use strict";

  var VIEW_W = 1024, VIEW_H = 600;   // what the camera shows, in room pixels
  var RS = 2;                        // render at 2x so the art stays crisp on a tablet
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
          frameRate: k === "walk" ? 10 : 1,
          repeat: -1
        });
      }

      // the player stands on the floor line with the cell's baseline at the feet
      this.player = this.add.sprite(W / 2, FLOOR, "A_" + firstAnim, 0)
        .setOrigin(0.5, BASE / CELL_H)
        .setDepth(10);
      if (firstAnim) this.player.play(firstAnim);

      // contact shadow
      this.shadow = this.add.ellipse(W / 2, FLOOR + 6, 96, 22, 0x000000, 0.18).setDepth(9);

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

      this.scale.on("resize", function () { self.cameras.main.setZoom(RS); });
    }

    var SPEED = 190;

    function update(time, delta) {
      var dt = delta / 1000;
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

      this.shadow.setPosition(this.player.x, FLOOR + 6);

      // camera follows along the room only: the room is 2100 wide, the screen is not,
      // and the floor is one line so there is nothing to follow up or down.
      var viewW = this.cam.width / this.cam.zoom;   // world px the camera can see
      var tx = Phaser.Math.Clamp(this.player.x, viewW / 2, Math.max(viewW / 2, W - viewW / 2));
      var cx = this.cam.midPoint.x;
      var nx = cx + (tx - cx) * Math.min(1, 0.12 + dt * 5);
      this.cam.centerOn(nx, H / 2);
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
