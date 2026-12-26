/* CBI combat - layer one, built on the engine path.
   Two fighters in one room, both moving, both able to hit, health draining slowly,
   one attack with flash and shake on the hit, a winner and a loser screen, and
   knives bought inside the fight only.

   Numbers come from the design notes for this game: 260 HP, 60 second rounds,
   health drains slowly instead of the round running long, knives are bought inside
   fight mode and nowhere else, a landed hit flashes and shakes. */
(function () {
  "use strict";

  var W = 1024, H = 600, RS = 2;
  var MAX_HP = 260, ROUND_S = 60;
  var HIT_OMS = 5, WIN_OMS = 50, START_OMS = 100;
  var SPEED = 205;
  var ARENA_L = 620, ARENA_R = 1480;   // world x: the camera sits on 1050, so this is the visible middle

  var FISTS = { id: "fists", name: "إيدك", damage: 8, reach: 92, cd: 600 };
  var KNIVES = [
    { id: "folding", name: "مطواة", price: 30, damage: 12, reach: 96, cd: 520, detail: "خفيفة وسريعة" },
    { id: "chef", name: "سكينة شيف", price: 60, damage: 18, reach: 122, cd: 660, detail: "نصل أطول ومدى أوسع" },
    { id: "curved", name: "خنجر منحني", price: 100, damage: 24, reach: 110, cd: 780, detail: "ضربة أقوى مع مدى متوسط" }
  ];

  var msgEl = document.getElementById("msg");
  function fail(t) { msgEl.textContent = t; msgEl.style.display = "flex"; }

  // the page is one 1024x600 box scaled to the screen, so the canvas and the
  // Arabic HUD share one coordinate space and nothing drifts when it scales
  function fit() {
    var st = document.getElementById("stage");
    var vw = innerWidth, vh = innerHeight;
    st.style.transformOrigin = "top left";
    if (vw >= vh) {
      // landscape screen: the 1024x600 stage fills it, nothing cut off
      var s = Math.min(vw / W, vh / H);
      st.style.transform = "translate(" + Math.round((vw - W * s) / 2) + "px," +
        Math.round((vh - H * s) / 2) + "px) scale(" + s + ")";
    } else {
      // upright screen: the game is landscape by her design, so the whole stage turns
      // on its side and fills the tall screen instead of sitting in it as a strip
      var t = Math.min(vh / W, vw / H);
      st.style.transform = "translate(" + Math.round((vw + H * t) / 2) + "px," +
        Math.round((vh - W * t) / 2) + "px) rotate(90deg) scale(" + t + ")";
    }
  }

  addEventListener("resize", fit);
  fit();

  var keys = {};
  addEventListener("keydown", function (e) { keys[e.key.toLowerCase()] = true; });
  addEventListener("keyup", function (e) { keys[e.key.toLowerCase()] = false; });

  // Buttons take pointer events, and touch events as well, because a tablet is the
  // device this is played on and a dead button there is the whole game.
  function hold(id, on, off) {
    var b = document.getElementById(id);
    if (!b) return;
    b.addEventListener("pointerdown", function (e) { e.preventDefault(); on(); });
    b.addEventListener("pointerup", function (e) { e.preventDefault(); off && off(); });
    b.addEventListener("pointercancel", function () { off && off(); });
    b.addEventListener("pointerleave", function () { off && off(); });
    b.addEventListener("touchstart", function (e) { e.preventDefault(); on(); }, { passive: false });
    b.addEventListener("touchend", function (e) { e.preventDefault(); off && off(); }, { passive: false });
    b.addEventListener("touchcancel", function () { off && off(); });
  }

  var pad = { l1: false, r1: false, l2: false, r2: false };
  hold("l1", function () { pad.l1 = true; }, function () { pad.l1 = false; });
  hold("r1", function () { pad.r1 = true; }, function () { pad.r1 = false; });
  hold("l2", function () { pad.l2 = true; }, function () { pad.l2 = false; });
  hold("r2", function () { pad.r2 = true; }, function () { pad.r2 = false; });

  // attack is a tap, not a hold: one press, one swing
  var atk = { p1: false, p2: false };
  function tap(id, who) {
    var b = document.getElementById(id);
    if (!b) return;
    var fire = function (e) { if (e && e.cancelable) e.preventDefault(); atk[who] = true; };
    b.addEventListener("pointerdown", fire);
    b.addEventListener("touchstart", fire, { passive: false });
    b.addEventListener("click", fire);
  }
  tap("a1", "p1");
  tap("a2", "p2");

  function puff(scene, key, size, rgb) {
    var c = document.createElement("canvas");
    c.width = c.height = size;
    var g = c.getContext("2d");
    var gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gr.addColorStop(0, "rgba(" + rgb + ",0.95)");
    gr.addColorStop(0.5, "rgba(" + rgb + ",0.45)");
    gr.addColorStop(1, "rgba(" + rgb + ",0)");
    g.fillStyle = gr;
    g.beginPath(); g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); g.fill();
    scene.textures.addCanvas(key, c);
  }

  var fight = null;          // the running match, so the shop can reach it

  function start(man, base) {
    var FLOOR = man.canvas.floor;
    var CELL_H = man.cell.h, BASE = man.cell.baseline;

    function preload() {
      var k;
      for (k in man.layers) this.load.image("L_" + k, base + man.layers[k].file);
      for (k in man.anims) this.load.image("A_" + k, base + man.anims[k].file);
    }

    function create() {
      var self = this;
      this.cameras.main.setBounds(0, 0, man.canvas.w, man.canvas.h).setZoom(RS).setBackgroundColor("#efe4cf");
      this.add.image(0, 0, "L_far").setOrigin(0, 0).setScrollFactor(0.55, 1).setDepth(0);
      if (man.layers.mid) this.add.image(0, 0, "L_mid").setOrigin(0, 0).setScrollFactor(1, 1).setDepth(5);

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
          frameRate: k === "walk" ? 12 : 1,
          repeat: -1
        });
      }

      puff(this, "spark", 32, "255,236,190");

      // a chevron over each head, pointing at the other one: the drawing faces the
      // camera, so this is what shows who is facing whom
      var mkchev = function (key, fill) {
        var cv = document.createElement("canvas");
        cv.width = 34; cv.height = 24;
        var cg = cv.getContext("2d");
        cg.beginPath(); cg.moveTo(3, 3); cg.lineTo(31, 12); cg.lineTo(3, 21); cg.closePath();
        cg.fillStyle = fill; cg.fill();
        cg.lineWidth = 3; cg.strokeStyle = "#3b2b22"; cg.stroke();
        self.textures.addCanvas(key, cv);
      };
      mkchev("chev1", "#8fd07a");
      mkchev("chev2", "#8fb8e0");
      this.sparks = this.add.particles(0, 0, "spark", {
        lifespan: { min: 160, max: 320 },
        speed: { min: 60, max: 190 },
        angle: { min: 0, max: 360 },
        gravityY: 220,
        scale: { start: 0.5, end: 0.1 },
        alpha: { start: 0.95, end: 0 },
        emitting: false
      }).setDepth(18);

      if (man.layers.near) this.add.image(0, 0, "L_near").setOrigin(0, 0).setScrollFactor(1.15, 1).setDepth(20);

      var mid = man.canvas.w / 2;
      var mk = function (name, x, facing, key) {
        var s = self.add.sprite(x, FLOOR, "A_idle", 0).setOrigin(0.5, BASE / CELL_H).setDepth(10);
        s.setFlipX(facing < 0);
        return {
          name: name, key: key, sprite: s, x: x, facing: facing,
          hp: MAX_HP, disp: MAX_HP, oms: START_OMS, knife: null,
          cd: 0, swing: 0, flash: 0, hurt: 0, moving: false, won: false
        };
      };
      var p1 = mk("سارة", mid - 120, 1, "1");
      var p2 = mk("خصمك", mid + 120, -1, "2");

      this.shadow1 = this.add.ellipse(p1.x, FLOOR + 6, 92, 20, 0x000000, 0.2).setDepth(9);
      this.shadow2 = this.add.ellipse(p2.x, FLOOR + 6, 92, 20, 0x000000, 0.2).setDepth(9);

      this.slashG = this.add.graphics().setDepth(15);
      this.flash1 = this.add.graphics().setDepth(11);
      this.flash2 = this.add.graphics().setDepth(11);
      this.chev1 = this.add.image(0, 0, "chev1").setDepth(12);
      this.chev2 = this.add.image(0, 0, "chev2").setDepth(12);

      fight = {
        scene: this, p1: p1, p2: p2, left: ROUND_S, over: false,
        elapsed: 0, startAt: 0, hitStop: 0, lastHit: null
      };
      window.__fight = function () {
        return {
          hp1: Math.round(p1.hp), hp2: Math.round(p2.hp),
          d1: Math.round(p1.disp), d2: Math.round(p2.disp),
          oms1: p1.oms, oms2: p2.oms,
          knife1: p1.knife ? p1.knife.id : "fists",
          knife2: p2.knife ? p2.knife.id : "fists",
          left: Math.round(fight.left * 10) / 10, over: fight.over,
          x1: Math.round(p1.x), x2: Math.round(p2.x)
        };
      };
      syncHud();
      document.getElementById("shop1").disabled = false;
      document.getElementById("shop2").disabled = false;
    }

    var last = 0;

    function update(time, delta) {
      var scene = this;
      var dt = Math.min(delta, 60) / 1000;
      if (!fight) return;

      // hit stop: a short freeze on contact, real time so it lands the same
      if (fight.hitStop > 0) {
        fight.hitStop -= dt;
        dt *= 0.12;
      }
      if (!fight.over) fight.left -= dt;

      var p1 = fight.p1, p2 = fight.p2;

      // ---- movement -------------------------------------------------------
      var v1 = 0, v2 = 0;
      if (!fight.over) {
      if (keys["a"] || pad.l1) v1 -= 1;
      if (keys["d"] || pad.r1) v1 += 1;
      if (keys["arrowleft"] || pad.l2) v2 -= 1;
      if (keys["arrowright"] || pad.r2) v2 += 1;
      }
      p1.moving = v1 !== 0; p2.moving = v2 !== 0;

      p1.x = Phaser.Math.Clamp(p1.x + v1 * SPEED * dt, ARENA_L, ARENA_R);
      p2.x = Phaser.Math.Clamp(p2.x + v2 * SPEED * dt, ARENA_L, ARENA_R);
      // they cannot walk through each other
      var gap = 86;   // closer than the shortest reach, so a fighter with bare hands can still land
      if (p2.x - p1.x < gap) {
        var mid = (p1.x + p2.x) / 2;
        p1.x = mid - gap / 2; p2.x = mid + gap / 2;
      }

      // facing follows the other one
      p1.facing = p1.x <= p2.x ? 1 : -1;
      p2.facing = -p1.facing;
      p1.sprite.setFlipX(p1.facing < 0);
      p2.sprite.setFlipX(p2.facing < 0);

      // ---- attack input ---------------------------------------------------
      if (!fight.over) {
        if (atk.p1 || keys["f"] || keys[" "]) { atk.p1 = false; tryAttack(p1, p2, time); }
        if (atk.p2 || keys["k"] || keys["enter"] || keys["arrowup"]) { atk.p2 = false; tryAttack(p2, p1, time); }
      }

      [p1, p2].forEach(function (p, i) {
        var other = i === 0 ? p2 : p1;
        p.cd = Math.max(0, p.cd - dt * 1000);
        if (p.swing > 0) {
          p.swing -= dt;
          if (p.swing <= 0) drawSlash(null);
        }
        if (p.flash > 0) {
          p.flash -= dt;
          var fg = i === 0 ? scene.flash1 : scene.flash2;
          fg.clear();
          if (p.flash > 0) {
            var a = 0.72 * Math.min(1, p.flash / 0.16);
            fg.fillStyle(0xffffff, a);
            fg.fillRoundedRect(p.x - 39, FLOOR - 178, 78, 178, 30);
          }
          if (p.flash <= 0) p.sprite.clearTint();
        }
        if (p.hurt > 0) p.hurt -= dt;

        var anim = p.swing > 0 ? "idle" : (p.moving ? "walk" : "idle");
        if (p.sprite.anims.currentAnim && p.sprite.anims.currentAnim.key !== anim) p.sprite.play(anim, true);
        if (!p.sprite.anims.isPlaying) p.sprite.play(anim, true);

        p.sprite.x = p.x;
        p.sprite.y = FLOOR + (p.moving ? -1.5 : 0);
        p.sprite.setDepth(10 + (i === 0 ? 1 : 0));

        // health bar eases down so the drain is visible, not a jump
        p.disp += (p.hp - p.disp) * Math.min(1, dt * 5);
        if (Math.abs(p.disp - p.hp) < 0.3) p.disp = p.hp;
      });

      var s1 = this.shadow1, s2 = this.shadow2;
      s1.setPosition(p1.x, FLOOR + 6); s2.setPosition(p2.x, FLOOR + 6);
      this.chev1.setPosition(p1.x, FLOOR - 203).setFlipX(p1.facing < 0);
      this.chev2.setPosition(p2.x, FLOOR - 203).setFlipX(p2.facing < 0);

      // camera stays on the arena; a hit shakes it
      this.cameras.main.centerOn(man.canvas.w / 2, H / 2);

      syncHud();

      if (!fight.over && (fight.left <= 0 || p1.hp <= 0 || p2.hp <= 0)) endFight();
    }

    function drawSlash(p) {
      var g = fight.scene.slashG;
      g.clear();
      if (!p) return;
      var dir = p.facing;
      var cy = FLOOR - 96;
      g.lineStyle(7, 0xffffff, 0.95);
      g.beginPath();
      g.arc(p.x + dir * 10, cy, 58, dir > 0 ? -0.9 : Math.PI - 0.9, dir > 0 ? 0.9 : Math.PI + 0.9, false);
      g.strokePath();
      g.lineStyle(3, 0xfff3d0, 0.85);
      g.beginPath();
      g.arc(p.x + dir * 10, cy, 70, dir > 0 ? -0.75 : Math.PI - 0.75, dir > 0 ? 0.75 : Math.PI + 0.75, false);
      g.strokePath();
    }

    function tryAttack(a, d, time) {
      if (a.cd > 0 || a.swing > 0) return;
      var weapon = a.knife || FISTS;
      a.cd = weapon.cd;
      a.swing = 0.16;
      drawSlash(a);
      // a small lunge toward the other one
      var dir = a.facing;
      a.x = Phaser.Math.Clamp(a.x + dir * 10, ARENA_L, ARENA_R);

      var dist = Math.abs(d.x - a.x);
      var inFront = (d.x - a.x) * dir > 0;
      if (!inFront || dist > weapon.reach) return;

      // landed
      var dmg = weapon.damage;
      d.hp = Math.max(0, d.hp - dmg);
      d.flash = 0.16;
      d.hurt = 0.25;
      d.sprite.setTintFill(0xffffff);
      d.x = Phaser.Math.Clamp(d.x + dir * 16, ARENA_L, ARENA_R);

      a.oms += HIT_OMS;
      fight.hitStop = 0.05;
      fight.lastHit = { at: time, x: (a.x + d.x) / 2 };

      fight.scene.cameras.main.shake(110, 0.009);
      fight.scene.sparks.emitParticleAt((a.x + d.x) / 2, FLOOR - 96, 8);

      var t = fight.scene.add.text(d.x, FLOOR - 245, "-" + dmg, {
        fontFamily: "system-ui, 'Noto Sans Arabic', Tahoma, sans-serif",
        fontSize: "30px", color: "#b3261e", fontStyle: "bold"
      }).setOrigin(0.5).setDepth(25);
      fight.scene.tweens.add({
        targets: t, y: FLOOR - 300, alpha: 0, duration: 620,
        onComplete: function () { t.destroy(); }
      });
      syncHud();
    }

    function endFight() {
      fight.over = true;
      var p1 = fight.p1, p2 = fight.p2;
      var p1Wins = p1.hp > p2.hp;
      var byTime = fight.left <= 0;
      if (p1Wins) { p1.oms += WIN_OMS; p1.won = true; }

      document.getElementById("shop1").disabled = true;
      document.getElementById("shop2").disabled = true;
      document.getElementById("over").classList.add("open");
      document.getElementById("overTitle").textContent = p1Wins ? "كسبت" : "خسرت";
      document.getElementById("overSub").textContent = byTime
        ? "خلص الوقت، وصحتك كانت أعلى"
        : (p1Wins ? "خصمك وقع" : "وقعت");
      document.getElementById("overLines").innerHTML =
        "صحتك: " + Math.round(p1.hp) + " · صحة خصمك: " + Math.round(p2.hp) +
        "<br>أومس: " + p1.oms + (p1Wins ? " (منهم " + WIN_OMS + " مكافأة الفوز)" : "");
    }

    new Phaser.Game({
      type: Phaser.AUTO,
      parent: "game",
      backgroundColor: "#efe4cf",
      // the canvas is pinned to the stage's own 1024x600 box and the stage is what scales,
      // so the canvas and the Arabic HUD scale together instead of twice
      scale: { mode: Phaser.Scale.NONE, width: W * RS, height: H * RS },
      render: { antialias: true, roundPixels: false },
      scene: { preload: preload, create: create, update: update }
    });
  }

  // ---- HUD ---------------------------------------------------------------
  function syncHud() {
    if (!fight) return;
    var p1 = fight.p1, p2 = fight.p2;
    document.getElementById("hp1").style.width = (p1.disp / MAX_HP * 100) + "%";
    document.getElementById("hp2").style.width = (p2.disp / MAX_HP * 100) + "%";
    document.getElementById("n1").textContent = Math.round(p1.disp);
    document.getElementById("n2").textContent = Math.round(p2.disp);
    document.getElementById("w1").textContent = p1.oms + " أومس" + (p1.knife ? " · " + p1.knife.name : "");
    document.getElementById("w2").textContent = p2.oms + " أومس" + (p2.knife ? " · " + p2.knife.name : "");
    document.getElementById("clock").textContent = Math.max(0, Math.ceil(fight.left));
  }

  // ---- the knife shop, inside the fight and nowhere else -----------------
  var shopFor = null;
  function openShop(p) {
    if (!fight || fight.over) return;
    shopFor = p;
    document.getElementById("shopWho").textContent = p.name + " · " + p.oms + " أومس";
    var list = document.getElementById("knifeList");
    list.innerHTML = "";
    KNIVES.forEach(function (kn) {
      var owned = p.knife && p.knife.id === kn.id;
      var row = document.createElement("div");
      row.className = "knife" + (owned ? " owned" : "");
      row.innerHTML = "<div><b>" + kn.name + "</b><small>" + kn.detail +
        " · ضرر " + kn.damage + " · مدى " + kn.reach + "</small></div>";
      var b = document.createElement("button");
      b.className = "buy";
      b.textContent = owned ? "ماسكها" : (kn.price + " أومس");
      b.disabled = owned || p.oms < kn.price;
      b.addEventListener("click", function () {
        p.oms -= kn.price;
        p.knife = kn;
        syncHud();
        openShop(p);
      });
      row.appendChild(b);
      list.appendChild(row);
    });
    document.getElementById("shop").classList.add("open");
  }
  function closeShop() { document.getElementById("shop").classList.remove("open"); }

  document.getElementById("shop1").addEventListener("click", function () { openShop(fight && fight.p1); });
  document.getElementById("shop2").addEventListener("click", function () { openShop(fight && fight.p2); });
  document.getElementById("shopClose").addEventListener("click", closeShop);
  document.getElementById("again").addEventListener("click", function () { location.reload(); });

  var roomName = null;
  try { roomName = new URLSearchParams(location.search).get("room"); } catch (e) {}
  var manURL = roomName ? "../rooms/" + roomName + "/manifest.json" : "../manifest.json";
  var manBase = manURL.replace(/[^/]*$/, "");

  fetch(manURL, { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("manifest.json " + r.status); return r.json(); })
    .then(function (man) {
      if (!man || !man.layers || !man.layers.far) { fail("المانيفست مفيهوش طبقات كفاية"); return; }
      start(man, manBase);
    })
    .catch(function (e) { fail("مش لاقي " + manURL + " — " + e.message); });
})();
