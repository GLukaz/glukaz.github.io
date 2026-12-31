/*
 * 3D world of the portfolio. Hand-written and unminified: edit this file directly, there is no build step.
 *
 * The main bundle imports it and passes in the Three.js (r183) classes it already ships, so nothing is
 * downloaded twice. Contract with the bundle:
 *   new World(canvas, onCoinCollected) · world.update(scrollProgress 0..1) · world.dispose()
 *
 * Everything static is merged into one vertex-coloured mesh per zone, so the whole world is few draw calls.
 */
export default (T) => {
  const V = (x, y, z) => new T.Vector3(x, y, z);
  const TAU = Math.PI * 2;
  const GROUND = -0.5;
  const COINS = 24;

  // Scroll rails: camera position, look-at point and character position.
  const CAMERA = [V(0, 5, 14), V(-2, 4, 6), V(2, 4, 0), V(7, 5, -6), V(12, 4.5, -12), V(17, 3.5, -7), V(23, 5, -4), V(24, 4.5, 4), V(27, 4, 16.5), V(34, 5, 20), V(38, 3.4, 29.5)];
  const LOOK = [V(0, 3.1, 0), V(0, 0.5, -1), V(3, 0, -3), V(8, 0, -8), V(10, 0, -10), V(16, 0, -4), V(20, 1, 0), V(20, 0.5, 8), V(20.6, 2.6, 12.2), V(26, 1, 20), V(29.5, 2.1, 23.6)];
  const WALK = [V(0, 0, 0), V(1, 0, -1), V(3, 0, -3), V(7, 0, -7), V(10, 0, -10), V(15, 0, -5), V(20, 0, 0), V(20, 0, 8), V(22.1, 0, 12.6), V(26, 0, 18), V(28, 0, 24)];

  const ISLANDS = {
    hero: { x: 0, z: 0, r: 5.2 },
    experience: { x: 10, z: -10, r: 5.2 },
    gallery: { x: 20, z: 0, r: 6.2 },
    contact: { x: 20, z: 12, r: 4.1 },
    bonus: { x: 30, z: 24, r: 5.6 },
  };

  // Time of day along the scroll: morning, noon, golden hour, sunset, night.
  const DAY = [
    { t: 0, top: 0x2a78dc, low: 0xb9e2ff, sun: 0xfff0d0, power: 2.5, fill: 1.5, night: 0 },
    { t: 0.3, top: 0x2484e6, low: 0xc4ecff, sun: 0xfff6e0, power: 2.6, fill: 1.5, night: 0 },
    { t: 0.43, top: 0x3a7ee0, low: 0xd3dcfb, sun: 0xffe9c4, power: 2.6, fill: 1.4, night: 0 },
    { t: 0.5, top: 0x4478da, low: 0xf6cfd6, sun: 0xffdca6, power: 2.6, fill: 1.35, night: 0 },
    { t: 0.58, top: 0x4a78d6, low: 0xffd0a6, sun: 0xffd08a, power: 2.6, fill: 1.3, night: 0 },
    { t: 0.78, top: 0x46398f, low: 0xffa48c, sun: 0xffc190, power: 2.2, fill: 1.1, night: 0.35 },
    { t: 1, top: 0x0d1238, low: 0x4c3b8c, sun: 0xa6b6ff, power: 1.3, fill: 0.95, night: 1 },
  ].map((k) => ({ ...k, top: new T.Color(k.top), low: new T.Color(k.low), sun: new T.Color(k.sun) }));

  const C = {
    grass: 0x63c74d, grassDark: 0x3e9b4a, dirt: 0xa8693f, rock: 0x7b6a7d, rockDark: 0x564a63,
    wood: 0x9a6238, woodLight: 0xc98d55, stone: 0xb9bccb, stoneDark: 0x85879c, white: 0xfdfbf5,
    leafA: 0x2fa85a, leafB: 0x55c15a, leafC: 0xff9db0, red: 0xf0524f, gold: 0xffc83a, goldDark: 0xd98e1f,
    ink: 0x23233f, violet: 0x6c63ff, cyan: 0x35d6f5, orange: 0xff8a3c, mint: 0x3df29b,
  };
  const FIREWORKS = [0xff2244, 0x44aaff, 0x44ff88, 0xffdd00, 0xff66cc, 0x00eeff, 0xffffff];

  // Seeded random: the world looks the same on every visit.
  const random = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const box = (w, h, d) => new T.Box(w, h, d);
  const cyl = (top, bottom, h, seg = 8, open = false) => new T.Cylinder(top, bottom, h, seg, 1, open);
  const cone = (r, h, seg = 7) => new T.Cylinder(0, r, h, seg);
  const ball = (r, w = 8, h = 6) => new T.Sphere(r, w, h);
  const ring = (r, tube, seg = 24) => new T.Torus(r, tube, 6, seg);
  const gem = (r) => new T.Octahedron(r, 0);

  /** Collects many coloured shapes and bakes them into one flat-shaded mesh (plus one for glowing parts). */
  class Batch {
    constructor() {
      this.solid = { pos: [], col: [] };
      this.glow = { pos: [], col: [] };
      this.parents = [new T.Group()];
    }
    /** Runs fn with all its shapes placed relative to (x, y, z). */
    at(x, y, z, fn, turn = 0, scale = 1) {
      const g = new T.Group();
      g.position.set(x, y, z);
      g.rotation.y = turn;
      g.scale.setScalar(scale);
      this.parents[this.parents.length - 1].add(g);
      this.parents.push(g);
      fn();
      this.parents.pop();
      return this;
    }
    add(geometry, color, x = 0, y = 0, z = 0, o = {}) {
      const node = new T.Group();
      node.position.set(x, y, z);
      node.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0);
      node.scale.set(o.sx || 1, o.sy || 1, o.sz || 1);
      this.parents[this.parents.length - 1].add(node);
      node.updateWorldMatrix(true, false);
      const flat = geometry.index ? geometry.toNonIndexed() : geometry;
      flat.applyMatrix4(node.matrixWorld);
      const p = flat.attributes.position.array;
      const out = o.glow ? this.glow : this.solid;
      const c = new T.Color(color);
      for (let i = 0; i < p.length; i += 3) {
        out.pos.push(p[i], p[i + 1], p[i + 2]);
        out.col.push(c.r, c.g, c.b);
      }
      return this;
    }
    triangle(a, b, c, color) {
      this.solid.pos.push(...a, ...b, ...c);
      for (let i = 0; i < 3; i++) this.solid.col.push(color.r, color.g, color.b);
    }
    build(mats, shadows = true) {
      const group = new T.Group();
      for (const kind of ["solid", "glow"]) {
        const { pos, col } = this[kind];
        if (!pos.length) continue;
        const g = new T.BufferGeometry();
        g.setAttribute("position", new T.BufferAttribute(new Float32Array(pos), 3));
        g.setAttribute("color", new T.BufferAttribute(new Float32Array(col), 3));
        g.computeVertexNormals();
        const mesh = new T.Mesh(g, mats[kind]);
        mesh.castShadow = mesh.receiveShadow = shadows && kind === "solid";
        group.add(mesh);
      }
      return group;
    }
  }

  /** Floating island: grass on top, dirt lip and a tapering rock underneath. Its surface sits at y = 0. */
  function island(b, x, y, z, r, rnd, grass = C.grass) {
    const seg = 18;
    const wobble = Array.from({ length: seg }, () => 0.94 + rnd() * 0.1);
    const layers = [
      [1, 0, null], [1.03, -0.28, C.grassDark], [0.93, -0.75, C.dirt],
      [0.72, -1.7, C.rock], [0.4, -3, C.rockDark], [0.08, -4.3, C.rockDark],
    ].map(([k, dy, color], level) => ({
      color,
      pts: wobble.map((w, i) => {
        const a = (i / seg) * TAU;
        const rough = level > 2 ? 0.82 + rnd() * 0.36 : 1;
        const depth = dy * Math.max(1, r / 4.5) * (level > 2 ? 0.85 + rnd() * 0.3 : 1);
        return [x + Math.cos(a) * r * k * w * rough, y + depth, z + Math.sin(a) * r * k * w * rough];
      }),
    }));
    const shade = (hex) => new T.Color(hex).multiplyScalar(0.9 + rnd() * 0.2);
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      b.triangle([x, y, z], layers[0].pts[j], layers[0].pts[i], new T.Color(grass));
      for (let l = 1; l < layers.length; l++) {
        const up = layers[l - 1].pts, low = layers[l].pts;
        b.triangle(up[i], up[j], low[i], shade(layers[l].color));
        b.triangle(up[j], low[j], low[i], shade(layers[l].color));
      }
    }
  }

  const props = {
    pine(b, rnd) {
      b.add(cyl(0.09, 0.13, 0.5, 6), C.wood, 0, 0.25, 0);
      for (let i = 0; i < 3; i++) b.add(cone(0.62 - i * 0.14, 0.75, 7), i % 2 ? C.leafB : C.leafA, 0, 0.75 + i * 0.42, 0, { ry: rnd() * 3 });
    },
    tree(b, rnd, color = C.leafB) {
      b.add(cyl(0.09, 0.15, 0.9, 6), C.wood, 0, 0.45, 0);
      b.add(ball(0.55, 7, 5), color, 0, 1.2, 0, { ry: rnd() * 3 });
      b.add(ball(0.36, 7, 5), color, 0.34, 0.98, 0.12, { ry: rnd() * 3 });
      b.add(ball(0.32, 7, 5), color, -0.3, 1.02, -0.14, { ry: rnd() * 3 });
    },
    rock(b, rnd) {
      b.add(gem(0.26), C.stone, 0, 0.1, 0, { ry: rnd() * 3, sx: 1.3, sy: 0.8 });
      b.add(gem(0.15), C.stoneDark, 0.28, 0.05, 0.1, { ry: rnd() * 3 });
    },
    bush(b, rnd) {
      b.add(ball(0.28, 7, 5), C.leafA, 0, 0.13, 0, { ry: rnd() * 3 });
      b.add(ball(0.2, 7, 5), C.leafB, 0.24, 0.1, 0.05, { ry: rnd() * 3 });
    },
    flower(b, rnd) {
      const color = [C.white, C.leafC, C.gold, 0xb79bff][Math.floor(rnd() * 4)];
      for (let i = 0; i < 3; i++) {
        const x = (rnd() - 0.5) * 0.5, z = (rnd() - 0.5) * 0.5;
        b.add(cyl(0.012, 0.012, 0.2, 4), C.grassDark, x, 0.1, z);
        b.add(gem(0.065), color, x, 0.23, z);
      }
    },
    mushroom(b) {
      b.add(cyl(0.07, 0.1, 0.26, 7), C.white, 0, 0.13, 0);
      b.add(ball(0.22, 9, 6), C.red, 0, 0.27, 0, { sy: 0.7 });
      for (let i = 0; i < 4; i++) b.add(gem(0.045), C.white, Math.cos(i * 1.57) * 0.15, 0.37, Math.sin(i * 1.57) * 0.15);
    },
    lamp(b) {
      b.add(cyl(0.035, 0.05, 1.3, 6), C.ink, 0, 0.65, 0);
      b.add(box(0.2, 0.24, 0.2), 0xffe08a, 0, 1.4, 0, { glow: true });
      b.add(cone(0.2, 0.14, 4), C.ink, 0, 1.59, 0, { ry: Math.PI / 4 });
    },
    pipe(b, h) {
      b.add(cyl(0.42, 0.42, h, 14), 0x27b04b, 0, h / 2, 0);
      b.add(cyl(0.54, 0.54, 0.26, 14), 0x3fd564, 0, h - 0.1, 0);
      b.add(cyl(0.4, 0.4, 0.02, 14), 0x0c3a1a, 0, h + 0.035, 0);
    },
  };

  /** Pixel-art icon made of small cubes. rows: strings where "#" is a lit pixel. */
  const pixels = (b, rows, color, size, y = 0, z = 0) =>
    rows.forEach((row, j) => [...row].forEach((c, i) => {
      if (c === "#") b.add(box(size, size, 0.03), color, (i - (row.length - 1) / 2) * size, y + ((rows.length - 1) / 2 - j) * size, z, { glow: true });
    }));
  const INVADER = ["..#...#..", "...###...", "..#####..", ".##.#.##.", ".#######.", ".#.....#.", "..##.##.."];

  const smooth = (x) => x * x * (3 - 2 * x);

  return class World {
    constructor(canvas, onCoinCollected) {
      this.onCoinCollected = onCoinCollected;
      this.calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      this.small = Math.min(window.innerWidth, window.innerHeight) < 600;

      this.scene = new T.Scene();
      this.scene.fog = new T.FogExp2(0xb9e2ff, 0.014);
      this.camera = new T.PerspectiveCamera(60, 1, 0.1, 260);
      this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = 1;

      this.cameraRail = new T.CatmullRomCurve3(CAMERA);
      this.lookRail = new T.CatmullRomCurve3(LOOK);
      this.walkRail = new T.CatmullRomCurve3(WALK);
      this.route = Array.from({ length: 161 }, (_, i) => this.walkRail.getPointAt(i / 160));

      this.mats = {
        solid: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 }),
        glow: new T.MeshBasicMaterial({ vertexColors: true }),
      };
      this.rnd = random(7);
      this.floaters = [];
      this.clouds = [];
      this.birds = [];
      this.coins = [];
      this.sparks = [];
      this.rockets = [];
      this.sparkGeometry = gem(0.1);
      this.sparkMaterials = new Map();
      this.pointer = { x: 0, y: 0 };
      this.progress = null;
      this.walkPhase = 0;
      this.walking = 0;
      this.last = 0;
      this.nextRocket = 0;
      this.volley = 0;
      this.look = V(0, 0, 0);
      this.ahead = V(0, 0, 0);
      this.side = V(0, 0, 0);

      this.buildSky();
      this.buildLights();
      this.buildCharacter();
      this.buildHero();
      this.buildExperience();
      this.buildGallery();
      this.buildContact();
      this.buildBonus();
      this.buildBridges();
      this.buildHorizon();
      this.buildCoins();

      this.onResize = () => this.resize();
      this.onPointer = (e) => {
        if (e.pointerType === "touch") return;
        this.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
        this.pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
      };
      window.addEventListener("resize", this.onResize);
      window.addEventListener("pointermove", this.onPointer, { passive: true });
      this.resize();
    }

    resize() {
      const w = window.innerWidth, h = window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.fov = w < h ? 72 : 60;
      this.camera.updateProjectionMatrix();
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.small ? 1.5 : 2));
      this.renderer.setSize(w, h);
    }

    // ---------------------------------------------------------------- setup

    /** Builds a batch, adds it to the scene and returns its group. */
    place(fn, shadows = true) {
      const b = new Batch();
      fn(b);
      const group = b.build(this.mats, shadows);
      this.scene.add(group);
      return group;
    }

    /** Animated object: hovers and optionally spins around its own centre. */
    float(x, y, z, fn, { spin = 0, lift = 0.12 } = {}) {
      const group = this.place(fn);
      group.position.set(x, y, z);
      this.floaters.push({ group, y, spin, lift, phase: this.rnd() * TAU });
      return group;
    }

    /** Scatters vegetation over an island, keeping the walking route and the given circles clear. */
    scatter(b, isle, list, blocked = []) {
      const spots = [];
      for (const [name, count, room, inner = 0] of list) {
        for (let n = 0, tries = 0; n < count && tries < 200; tries++) {
          const a = this.rnd() * TAU, d = isle.r * (inner + (0.9 - inner) * Math.sqrt(this.rnd()));
          const x = isle.x + Math.cos(a) * d, z = isle.z + Math.sin(a) * d;
          const far = (px, pz, gap) => Math.hypot(px - x, pz - z) > gap;
          if (!this.route.every((p) => far(p.x, p.z, 0.75 + room))) continue;
          if (!blocked.every(([bx, bz, br]) => far(bx, bz, br + room))) continue;
          if (!spots.every((s) => far(s[0], s[1], s[2] + room))) continue;
          spots.push([x, z, room]);
          const color = this.rnd() < 0.35 ? C.leafC : C.leafB;
          b.at(x, GROUND, z, () => props[name](b, this.rnd, name === "tree" ? color : undefined), this.rnd() * TAU, 0.85 + this.rnd() * 0.4);
          n++;
        }
      }
    }

    buildSky() {
      this.sky = new T.Mesh(ball(200, 32, 20), new T.ShaderMaterial({
        side: 1, depthWrite: false, fog: false,
        uniforms: {
          top: { value: new T.Color() }, low: { value: new T.Color() }, sun: { value: new T.Color() },
          dir: { value: V(0, 0, 0) }, night: { value: 0 },
        },
        vertexShader: "varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: `
          uniform vec3 top, low, sun, dir; uniform float night; varying vec3 vDir;
          void main(){
            vec3 d = normalize(vDir);
            vec3 c = mix(low, top, smoothstep(-0.06, 0.55, d.y));
            float s = max(dot(d, dir), 0.0);
            c += sun * (pow(s, 12.0) * 0.22 + smoothstep(0.9975, 0.9985, s) * 0.9) * (1.0 - night * 0.35);
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      }));
      this.sky.frustumCulled = false;
      this.sky.renderOrder = -2;
      this.scene.add(this.sky);

      const count = 500, pos = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const a = this.rnd() * TAU, y = 0.04 + this.rnd() * 0.96, r = Math.sqrt(1 - y * y);
        pos.set([Math.cos(a) * r * 180, y * 180, Math.sin(a) * r * 180], i * 3);
      }
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.BufferAttribute(pos, 3));
      this.stars = new T.Points(g, new T.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
      this.stars.frustumCulled = false;
      this.stars.renderOrder = -1;
      this.scene.add(this.stars);
    }

    buildLights() {
      this.fill = new T.HemisphereLight(0xffffff, 0x8a7f9c, 1.5);
      this.sun = new T.DirectionalLight(0xffffff, 2.5);
      this.sunOffset = V(9, 16, 8);
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(this.small ? 1024 : 2048, this.small ? 1024 : 2048);
      Object.assign(this.sun.shadow.camera, { near: 1, far: 50, left: -15, right: 15, top: 15, bottom: -15 });
      this.sun.shadow.normalBias = 0.04;
      this.scene.add(this.fill, this.sun, this.sun.target);
      // Warm light of the lighthouse and of the treasure, only visible after sunset.
      this.warm = [[20, 5.6, 12], [30, 4.4, 24]].map(([x, y, z]) => {
        const light = new T.PointLight(0xffb84d, 0, 22, 1.4);
        light.position.set(x, y, z);
        this.scene.add(light);
        return light;
      });
    }

    buildCharacter() {
      // Little robot explorer. It faces +z; its feet are at y = 0.
      const part = (parent, x, y, z, fn) => {
        const b = new Batch();
        fn(b);
        const g = b.build(this.mats);
        g.position.set(x, y, z);
        parent.add(g);
        return g;
      };
      this.hero = new T.Group();
      this.body = new T.Group();
      this.hero.add(this.body);
      part(this.body, 0, 0.55, 0, (b) => {
        b.add(new T.Capsule(0.25, 0.2, 4, 10), C.violet, 0, 0, 0);
        b.add(box(0.2, 0.12, 0.05), C.mint, 0, 0.04, 0.24, { glow: true });
        b.add(box(0.36, 0.38, 0.2), C.orange, 0, 0.03, -0.28);
        b.add(box(0.3, 0.12, 0.08), C.goldDark, 0, -0.04, -0.4);
        b.add(cyl(0.08, 0.08, 0.44, 7), C.leafC, 0, 0.29, -0.28, { rz: Math.PI / 2 });
        b.add(ring(0.2, 0.06, 10), C.red, 0, 0.26, 0, { rx: Math.PI / 2 });
      });
      this.head = part(this.body, 0, 1.12, 0, (b) => {
        b.add(box(0.56, 0.44, 0.46), C.white, 0, 0, 0);
        b.add(box(0.46, 0.3, 0.03), C.ink, 0, 0, 0.235);
        for (const s of [-1, 1]) {
          b.add(box(0.07, 0.13, 0.03), C.cyan, s * 0.11, 0.02, 0.255, { glow: true });
          b.add(cyl(0.09, 0.09, 0.07, 8), C.violet, s * 0.31, 0, 0, { rz: Math.PI / 2 });
        }
        b.add(cyl(0.015, 0.015, 0.2, 4), C.ink, 0, 0.31, 0);
        b.add(ball(0.06, 8, 6), C.gold, 0, 0.44, 0, { glow: true });
      });
      const limb = (x, y, length, tip) => part(this.body, x, y, 0, (b) => {
        b.add(cyl(0.06, 0.06, length, 6), C.ink, 0, -length / 2, 0);
        b.add(box(0.15, 0.12, tip ? 0.24 : 0.15), tip ? C.orange : C.white, 0, -length, tip ? 0.04 : 0);
      });
      this.arms = [limb(-0.31, 0.72, 0.3, false), limb(0.31, 0.72, 0.3, false)];
      this.legs = [limb(-0.12, 0.34, 0.28, true), limb(0.12, 0.34, 0.28, true)];
      this.scene.add(this.hero);
    }

    // ---------------------------------------------------------------- zones

    buildHero() {
      const isle = ISLANDS.hero;
      this.place((b) => {
        island(b, isle.x, GROUND, isle.z, isle.r, this.rnd);
        const pipes = [[3.6, 2.4, 1.3], [-3.7, 2.2, 0.9], [4, -1.4, 1.9]];
        for (const [x, z, h] of pipes) b.at(x, GROUND, z, () => props.pipe(b, h));
        b.at(-2.3, GROUND, 3.3, () => {
          b.add(box(0.1, 0.9, 0.1), C.wood, 0, 0.45, 0);
          b.add(box(1.05, 0.42, 0.08), C.woodLight, 0.05, 0.85, 0.05, { rz: 0.05 });
          b.add(box(0.5, 0.07, 0.02), C.ink, -0.05, 0.86, 0.1, { rz: 0.05 });
          b.add(cone(0.12, 0.18, 3), C.ink, 0.3, 0.88, 0.1, { rz: -Math.PI / 2 + 0.05 });
        }, 0.25);
        this.scatter(b, isle, [["tree", 3, 0.7, 0.6], ["pine", 4, 0.6, 0.6], ["rock", 3, 0.35], ["mushroom", 4, 0.25], ["bush", 5, 0.3], ["flower", 12, 0.2]],
          [...pipes.map(([x, z]) => [x, z, 0.5]), [-2.3, 3.3, 0.7], [0, 5, 1.2]]);
      });
      const brick = (b) => {
        b.add(box(0.72, 0.72, 0.72), 0xd9703f);
        for (const y of [-0.18, 0.18]) b.add(box(0.74, 0.04, 0.74), 0x8f4326, 0, y, 0);
        for (const x of [-0.18, 0.18]) b.add(box(0.04, 0.72, 0.74), 0x8f4326, x, 0, 0);
      };
      const lucky = (b) => {
        b.add(box(0.74, 0.74, 0.74), C.gold);
        for (const x of [-1, 1]) for (const y of [-1, 1]) b.add(box(0.1, 0.1, 0.78), C.goldDark, x * 0.29, y * 0.29, 0);
        for (const z of [-0.38, 0.38]) pixels(b, [".##.", "#..#", "..#.", "....", "..#."], C.white, 0.085, 0, z);
      };
      [[-3.3, 2.7, -1.6, brick], [-2.58, 2.7, -1.6, lucky], [-1.86, 2.7, -1.6, brick], [2.9, 3.3, -2.6, lucky]].forEach(([x, y, z, fn]) => {
        this.float(x, y, z, fn, { lift: 0.05 }).children.forEach((m) => { m.castShadow = true; });
      });
      this.float(-3.9, 2, 0.6, (b) => b.add(gem(0.32), C.cyan, 0, 0, 0, { sy: 1.4, glow: true }), { spin: 1 });
      this.float(3.6, 2.4, 0.4, (b) => b.add(gem(0.28), 0xff6584, 0, 0, 0, { sy: 1.4, glow: true }), { spin: -1 });
    }

    buildExperience() {
      // Game, web and mobile development: an arcade machine, a computer and a phone.
      const isle = ISLANDS.experience;
      const spots = [[7.3, -11.9, 0.6], [9.3, -13.3, 0.35], [12, -13, 0.1]];
      this.place((b) => {
        island(b, isle.x, GROUND, isle.z, isle.r, this.rnd, 0x7bd05a);
        for (const [x, z] of spots) {
          b.add(cyl(0.95, 1.05, 0.2, 8), C.stone, x, GROUND + 0.1, z);
          b.add(cyl(0.8, 0.8, 0.06, 8), C.stoneDark, x, GROUND + 0.22, z);
        }
        b.at(spots[0][0], GROUND + 0.25, spots[0][1], () => {
          b.add(box(0.95, 1.05, 0.8), C.violet, 0, 0.52, 0);
          b.add(box(0.95, 0.9, 0.5), C.violet, 0, 1.45, -0.15);
          b.add(box(0.76, 0.64, 0.04), C.ink, 0, 1.45, 0.11);
          pixels(b, INVADER, C.mint, 0.062, 1.46, 0.14);
          b.add(box(0.99, 0.26, 0.62), C.gold, 0, 2, -0.1, { glow: true });
          b.add(box(0.95, 0.08, 0.36), C.ink, 0, 1.08, 0.25, { rx: 0.2 });
          b.add(cyl(0.02, 0.02, 0.18, 5), C.white, -0.22, 1.19, 0.25);
          b.add(ball(0.06), C.red, -0.22, 1.29, 0.25);
          for (const x of [0.08, 0.24]) b.add(cyl(0.05, 0.05, 0.05, 8), x < 0.1 ? C.cyan : C.gold, x, 1.14, 0.27, { glow: true });
        }, spots[0][2]);
        b.at(spots[1][0], GROUND + 0.25, spots[1][1], () => {
          b.add(box(1.5, 0.08, 0.75), C.woodLight, 0, 0.75, 0);
          for (const x of [-0.65, 0.65]) for (const z of [-0.28, 0.28]) b.add(box(0.08, 0.75, 0.08), C.wood, x, 0.37, z);
          b.add(box(1.15, 0.75, 0.07), C.ink, 0, 1.42, -0.15);
          b.add(box(0.1, 0.3, 0.06), C.stoneDark, 0, 0.93, -0.18);
          b.add(box(1.05, 0.09, 0.02), 0x4b4b78, 0, 1.72, -0.1);
          [C.red, C.gold, C.mint].forEach((c, i) => b.add(box(0.045, 0.045, 0.02), c, -0.47 + i * 0.08, 1.72, -0.085, { glow: true }));
          [[0, 0.5, C.cyan], [0.12, 0.36, C.leafC], [0.12, 0.6, C.gold], [0, 0.28, C.mint]].forEach(([x, w, c], i) =>
            b.add(box(w, 0.06, 0.02), c, -0.46 + x + w / 2, 1.56 - i * 0.13, -0.1, { glow: true }));
          b.add(box(0.7, 0.04, 0.24), C.white, 0, 0.81, 0.18);
          b.add(cyl(0.07, 0.06, 0.15, 8), C.red, 0.58, 0.87, 0.1);
        }, spots[1][2]);
        b.at(spots[2][0], GROUND + 0.25, spots[2][1], () => {
          b.add(box(0.98, 1.9, 0.14), C.ink, 0, 1, 0);
          b.add(box(0.84, 1.62, 0.02), 0x2d62d8, 0, 1, 0.075, { glow: true });
          b.add(box(0.26, 0.05, 0.03), C.ink, 0, 1.74, 0.09);
          [C.red, C.gold, C.mint, C.leafC, C.cyan, C.orange, C.white, 0xb79bff, C.gold].forEach((c, i) =>
            b.add(box(0.18, 0.18, 0.04), c, (i % 3 - 1) * 0.25, 1.42 - Math.floor(i / 3) * 0.27, 0.09, { glow: true }));
          b.add(box(0.66, 0.16, 0.03), C.white, 0, 0.36, 0.09, { glow: true });
        }, spots[2][2]);
        this.scatter(b, isle, [["pine", 5, 0.6, 0.55], ["tree", 3, 0.6, 0.55], ["rock", 3, 0.3], ["bush", 5, 0.3], ["flower", 12, 0.2]],
          spots.map(([x, z]) => [x, z, 1.1]));
      });
    }

    buildGallery() {
      // One monument per featured game, plus arcade-coloured gems.
      const isle = ISLANDS.gallery;
      const cat = [16.6, -1.9], castle = [16.7, 2.4], burner = [22.6, -3.1];
      this.place((b) => {
        island(b, isle.x, GROUND, isle.z, isle.r, this.rnd, 0x8fcf57);
        // Lucky Cat: golden beckoning statue under a torii gate.
        b.at(cat[0], GROUND, cat[1], () => {
          b.add(cyl(0.85, 0.95, 0.35, 8), C.stone, 0, 0.17, 0);
          b.add(ball(0.52, 10, 8), C.gold, 0, 0.8, 0, { sy: 1.05 });
          b.add(ball(0.42, 10, 8), C.gold, 0, 1.52, 0, { sy: 0.9 });
          for (const s of [-1, 1]) {
            b.add(cone(0.16, 0.26, 4), C.gold, s * 0.24, 1.93, 0, { rz: -s * 0.25 });
            b.add(ball(0.05, 6, 5), C.ink, s * 0.15, 1.57, 0.37);
            b.add(ball(0.17, 7, 5), C.gold, s * 0.28, 0.4, 0.34);
          }
          b.add(cyl(0.11, 0.13, 0.75, 7), C.gold, 0.5, 1.3, 0.12);
          b.add(ball(0.17, 7, 5), C.gold, 0.5, 1.72, 0.14);
          b.add(ring(0.33, 0.06, 14), C.red, 0, 1.2, 0, { rx: Math.PI / 2 });
          b.add(ball(0.09, 7, 5), 0xffe690, 0, 1.12, 0.37, { glow: true });
          for (const s of [-1, 1]) b.add(cyl(0.1, 0.12, 2.6, 7), C.red, s * 1.15, 1.3, -0.5);
          b.add(box(2.9, 0.18, 0.26), C.red, 0, 2.65, -0.5);
          b.add(box(3.1, 0.1, 0.34), C.ink, 0, 2.79, -0.5);
          b.add(box(2.4, 0.13, 0.16), C.red, 0, 2.25, -0.5);
        }, 1.35);
        // Stackapult: castle tower and catapult.
        b.at(castle[0], GROUND, castle[1], () => {
          b.add(cyl(0.72, 0.82, 1.9, 10), C.stone, 0, 0.95, 0);
          b.add(cyl(0.9, 0.78, 0.25, 10), C.stoneDark, 0, 1.98, 0);
          for (let i = 0; i < 6; i++) b.add(box(0.26, 0.28, 0.2), C.stone, Math.cos(i * TAU / 6) * 0.76, 2.22, Math.sin(i * TAU / 6) * 0.76, { ry: -i * TAU / 6 });
          b.add(box(0.36, 0.6, 0.1), C.wood, 0, 0.3, 0.78);
          b.add(box(0.14, 0.32, 0.06), 0xffe08a, 0, 1.4, 0.75, { glow: true });
          b.add(cyl(0.025, 0.025, 1, 5), C.wood, 0, 2.6, 0);
          b.add(box(0.5, 0.28, 0.03), C.red, 0.26, 2.92, 0);
          b.at(1.7, 0, 0.75, () => {
            b.add(box(1.05, 0.12, 0.12), C.wood, 0, 0.26, -0.24);
            b.add(box(1.05, 0.12, 0.12), C.wood, 0, 0.26, 0.24);
            for (const x of [-0.38, 0.38]) for (const z of [-0.36, 0.36]) b.add(cyl(0.19, 0.19, 0.08, 10), C.woodLight, x, 0.19, z, { rx: Math.PI / 2 });
            b.add(box(0.09, 0.6, 0.09), C.wood, 0, 0.55, -0.24);
            b.add(box(0.09, 0.6, 0.09), C.wood, 0, 0.55, 0.24);
            b.add(box(1.25, 0.09, 0.09), C.woodLight, 0.2, 0.75, 0, { rz: 0.6 });
            b.add(ball(0.18, 7, 6), C.stoneDark, 0.72, 1.22, 0);
          }, 0.15);
        }, 1.2);
        // Corpses Cleanup: incinerator with hazard stripes.
        b.at(burner[0], GROUND, burner[1], () => {
          b.add(box(1.5, 1.25, 1.1), 0x5c6172, 0, 0.62, 0);
          b.add(box(1.62, 0.14, 1.22), C.ink, 0, 1.3, 0);
          b.add(box(0.8, 0.6, 0.04), 0xff7a1f, 0, 0.58, 0.55, { glow: true });
          b.add(box(0.5, 0.34, 0.05), 0xffd85a, 0, 0.48, 0.56, { glow: true });
          for (let i = 0; i < 7; i++) b.add(box(0.21, 0.13, 0.03), i % 2 ? C.ink : C.gold, (i - 3) * 0.21, 1.06, 0.56);
          b.add(cyl(0.2, 0.26, 1.7, 8), 0x737a8e, 0.42, 2.1, -0.2);
          b.add(cyl(0.25, 0.25, 0.14, 8), C.ink, 0.42, 2.95, -0.2);
          for (const [x, z] of [[-1.15, 0.2], [-1.05, 0.75]]) {
            b.add(cyl(0.22, 0.22, 0.6, 9), C.gold, x, 0.3, z);
            b.add(cyl(0.225, 0.225, 0.09, 9), C.ink, x, 0.38, z);
          }
        }, -0.35);
        this.scatter(b, isle, [["tree", 4, 0.6, 0.65], ["pine", 3, 0.6, 0.65], ["bush", 6, 0.3], ["rock", 3, 0.3], ["flower", 14, 0.2]],
          [[...cat, 1.7], [...castle, 1.3], [18.1, 1.4, 1.1], [...burner, 1.6]]);
        for (const [x, z] of [[21.3, 3], [18.7, 4.3], [21.4, -1.2]]) b.at(x, GROUND, z, () => props.lamp(b));
      });
      this.smoke = [0, 1, 2, 3].map((i) => {
        const puff = new T.Mesh(ball(0.26, 7, 5), new T.MeshStandardMaterial({ color: 0xe9e4ee, transparent: true, opacity: 0.6, roughness: 1 }));
        puff.userData.offset = i / 4;
        this.scene.add(puff);
        return puff;
      });
    }

    buildContact() {
      const isle = ISLANDS.contact;
      this.place((b) => {
        island(b, isle.x, GROUND, isle.z, isle.r, this.rnd, 0xa3cd5b);
        b.at(isle.x, GROUND, isle.z, () => {
          b.add(cyl(1.15, 1.3, 0.35, 10), C.stone, 0, 0.17, 0);
          for (let i = 0; i < 5; i++) b.add(cyl(0.8 - i * 0.08, 0.88 - i * 0.08, 0.95, 12), i % 2 ? C.white : C.red, 0, 0.82 + i * 0.95, 0);
          b.add(box(0.42, 0.75, 0.1), C.wood, 0.86, 0.72, 0, { ry: Math.PI / 2 });
          for (const y of [2.4, 4]) b.add(box(0.06, 0.32, 0.2), 0xffe08a, 0.73 - (y - 2.4) * 0.085, y, 0, { glow: true });
          b.add(cyl(0.75, 0.62, 0.16, 12), C.ink, 0, 5.3, 0);
          b.add(cyl(0.34, 0.34, 0.66, 10), 0xffe9a8, 0, 5.7, 0, { glow: true });
          for (let i = 0; i < 6; i++) b.add(cyl(0.025, 0.025, 0.7, 4), C.ink, Math.cos(i * TAU / 6) * 0.48, 5.72, Math.sin(i * TAU / 6) * 0.48);
          b.add(cone(0.68, 0.6, 12), C.red, 0, 6.35, 0);
          b.add(ball(0.09), C.gold, 0, 6.7, 0);
        });
        // Mailbox next to the route.
        b.at(21.6, GROUND, 9.8, () => {
          b.add(box(0.1, 0.75, 0.1), C.wood, 0, 0.37, 0);
          b.add(box(0.36, 0.3, 0.55), 0x3b82f6, 0, 0.88, 0);
          b.add(cyl(0.18, 0.18, 0.55, 10), 0x3b82f6, 0, 1.02, 0, { rx: Math.PI / 2 });
          b.add(box(0.03, 0.26, 0.06), C.red, 0.2, 1.16, 0);
        }, 0.7);
        this.scatter(b, isle, [["pine", 3, 0.5, 0.6], ["bush", 5, 0.3], ["rock", 5, 0.3], ["flower", 8, 0.2]], [[20, 12, 1.4], [21.6, 9.8, 0.5]]);
      });
      this.beam = new T.Group();
      this.beamMaterial = new T.MeshBasicMaterial({ color: 0xffe3a0, transparent: true, opacity: 0, depthWrite: false, side: 2, blending: 2, fog: false, vertexColors: true });
      // Additive blending: fading to black at the far end makes the ray dissolve.
      const cone3d = cyl(0.22, 1.7, 13, 20, true), py = cone3d.attributes.position, tint = new Float32Array(py.count * 3);
      for (let i = 0; i < py.count; i++) tint.fill(py.getY(i) > 0 ? 1 : 0, i * 3, i * 3 + 3);
      cone3d.setAttribute("color", new T.BufferAttribute(tint, 3));
      for (const s of [-1, 1]) {
        const ray = new T.Mesh(cone3d, this.beamMaterial);
        ray.rotation.z = s * Math.PI / 2;
        ray.position.x = s * 6.8;
        this.beam.add(ray);
      }
      this.beam.position.set(20, GROUND + 5.7, 12);
      this.scene.add(this.beam);
    }

    buildBonus() {
      const { x, z, r } = ISLANDS.bonus;
      this.place((b) => {
        island(b, x, GROUND, z, r, this.rnd, 0x54b06a);
        b.add(cyl(4.5, 4.6, 0.1, 24), C.goldDark, x, GROUND + 0.03, z);
        b.add(cyl(4.3, 4.4, 0.1, 24), 0xf0b73a, x, GROUND + 0.06, z);
        b.add(ring(3, 0.05, 40), 0xffe690, x, GROUND + 0.12, z, { rx: Math.PI / 2, glow: true });
        for (let i = 0; i < 8; i++) {
          const a = ((i + 0.5) / 8) * TAU;
          b.at(x + Math.cos(a) * 3.95, GROUND + 0.1, z + Math.sin(a) * 3.95, () => {
            b.add(box(0.55, 0.16, 0.55), C.stone, 0, 0.08, 0);
            b.add(cyl(0.16, 0.2, 1.9, 9), C.white, 0, 1.1, 0);
            b.add(box(0.5, 0.14, 0.5), C.stone, 0, 2.1, 0);
            b.add(cyl(0.2, 0.1, 0.18, 8), C.ink, 0, 2.26, 0);
            b.add(cone(0.15, 0.4, 6), 0xffb02e, 0, 2.52, 0, { glow: true });
            b.add(cone(0.08, 0.24, 6), 0xfff0a8, 0, 2.5, 0.08, { glow: true });
          }, -a);
        }
        // Stepped altar with an open treasure chest at its foot.
        b.add(cyl(1.25, 1.35, 0.28, 8), C.stone, x, GROUND + 0.24, z);
        b.add(cyl(0.9, 1, 0.28, 8), C.white, x, GROUND + 0.52, z);
        b.at(x + 1.9, GROUND + 0.1, z + 1.3, () => {
          b.add(box(0.95, 0.45, 0.6), C.wood, 0, 0.23, 0);
          for (const s of [-0.32, 0.32]) b.add(box(0.1, 0.47, 0.63), C.goldDark, s, 0.23, 0);
          b.add(box(0.95, 0.36, 0.1), C.wood, 0, 0.6, -0.32, { rx: -0.35 });
          b.add(ball(0.36, 9, 6), C.gold, 0, 0.4, 0.02, { sx: 1.15, sy: 0.55, sz: 0.7, glow: true });
          b.add(gem(0.1), C.red, 0.15, 0.62, 0.05, { glow: true });
          b.add(gem(0.09), C.cyan, -0.17, 0.6, 0.08, { glow: true });
        }, 0.9);
        this.scatter(b, ISLANDS.bonus, [["bush", 8, 0.25, 0.86], ["flower", 10, 0.15, 0.85]]);
      });
      this.float(x, GROUND + 1.75, z, (b) => {
        // Trophy
        b.add(cyl(0.32, 0.4, 0.16, 10), C.ink, 0, -0.62, 0);
        b.add(cyl(0.08, 0.14, 0.36, 8), C.goldDark, 0, -0.4, 0);
        b.add(cyl(0.52, 0.2, 0.7, 12), C.gold, 0, 0.08, 0);
        b.add(cyl(0.56, 0.56, 0.08, 12), 0xffe690, 0, 0.44, 0);
        for (const s of [-1, 1]) b.add(ring(0.2, 0.05, 12), C.goldDark, s * 0.54, 0.14, 0);
        for (const s of [-1, 1]) b.add(gem(0.17), C.white, 0, 0.1, s * 0.42, { sz: 0.5, glow: true });
      }, { spin: 0.7 });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU;
        this.float(x + Math.cos(a) * 1.9, 1.6 + (i % 2) * 0.5, z + Math.sin(a) * 1.9, (b) =>
          b.add(gem(0.16), [C.red, C.cyan, C.mint, 0xb79bff, C.orange][i], 0, 0, 0, { sy: 1.4, glow: true }), { spin: 1.4 });
      }
    }

    buildBridges() {
      // Planks follow the exact walking route between islands; stepping stones inside them.
      const inside = (p) => Object.values(ISLANDS).some((i) => Math.hypot(p.x - i.x, p.z - i.z) < i.r * 0.94);
      const length = this.walkRail.getLength();
      this.place((b) => {
        const steps = Math.round(length / 0.36);
        let posts = 0;
        for (let i = 1; i < steps; i++) {
          const t = i / steps, p = this.walkRail.getPointAt(t), d = this.walkRail.getTangentAt(t);
          const turn = Math.atan2(d.x, d.z);
          if (inside(p)) {
            const onGold = Math.hypot(p.x - 30, p.z - 24) < 4.6;
            if (i % 3 === 0 && !onGold) b.add(cyl(0.34, 0.36, 0.05, 7), 0xd9cfae, p.x, GROUND + 0.015, p.z, { ry: i, sx: 1.2 });
            continue;
          }
          b.add(box(1.35, 0.1, 0.3), i % 2 ? C.woodLight : 0xb67c48, p.x, GROUND - 0.05, p.z, { ry: turn, rz: (this.rnd() - 0.5) * 0.05 });
          for (const s of [-1, 1]) {
            const x = p.x + Math.cos(turn) * s * 0.66, z = p.z - Math.sin(turn) * s * 0.66;
            b.add(box(0.045, 0.045, 0.4), 0xe8d5a8, x, GROUND + 0.42, z, { ry: turn });
            if (posts % 4 === 0) b.add(cyl(0.05, 0.06, 0.72, 6), C.wood, x, GROUND + 0.2, z);
          }
          posts++;
        }
      });
    }

    buildHorizon() {
      // Distant islands, sea of clouds and birds.
      this.place((b) => {
        for (const [x, y, z, r] of [[-15, 1, -14, 3], [-8, 5, -29, 2.4], [6, -3, -31, 4], [27, 3, -25, 3.2], [40, -2, -10, 4], [41, 5, 5, 2.4], [2, -4, 22, 3.6], [5, 3, 34, 3], [22, -3, 38, 4], [46, 1, 36, 3.4], [-19, -3, 8, 4]]) {
          island(b, x, y, z, r, this.rnd, 0x6fc95a);
          for (let i = 0; i < 5; i++) {
            const a = this.rnd() * TAU, d = r * 0.7 * Math.sqrt(this.rnd());
            b.at(x + Math.cos(a) * d, y, z + Math.sin(a) * d, () => props[this.rnd() < 0.6 ? "pine" : "tree"](b, this.rnd), 0, 1.1);
          }
        }
      }, false);

      const shapes = [0, 1, 2].map(() => {
        const b = new Batch();
        const puffs = 5 + Math.floor(this.rnd() * 3);
        for (let i = 0; i < puffs; i++) {
          const k = (i / (puffs - 1)) * 2 - 1;
          b.add(ball(1.1 - Math.abs(k) * 0.5 + this.rnd() * 0.3, 9, 7), 0xffffff, k * 2.4, this.rnd() * 0.3, (this.rnd() - 0.5) * 0.9, { sy: 0.7 });
        }
        return b.build(this.mats, false).children[0].geometry;
      });
      this.cloudMaterial = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0xffffff, emissiveIntensity: 0.18 });
      const cloud = (x, y, z, size) => {
        const mesh = new T.Mesh(shapes[this.clouds.length % 3], this.cloudMaterial);
        mesh.position.set(x, y, z);
        mesh.scale.setScalar(size);
        mesh.rotation.y = (this.rnd() - 0.5) * 0.8;
        this.scene.add(mesh);
        this.clouds.push({ mesh, speed: 0.15 + this.rnd() * 0.25 });
      };
      for (let i = 0; i < 26; i++) cloud(-45 + this.rnd() * 115, -9 - this.rnd() * 5, -42 + this.rnd() * 95, 2.4 + this.rnd() * 2);
      for (let i = 0; i < 9; i++) cloud(-45 + this.rnd() * 115, 13 + this.rnd() * 7, -45 + this.rnd() * 100, 0.9 + this.rnd() * 0.9);

      const wing = (() => {
        const g = new T.BufferGeometry();
        g.setAttribute("position", new T.BufferAttribute(new Float32Array([0, 0, 0.14, 0, 0, -0.14, 0.6, 0, -0.08]), 3));
        return g;
      })();
      const feather = new T.MeshBasicMaterial({ color: 0xffffff, side: 2 });
      for (let i = 0; i < 6; i++) {
        const bird = new T.Group();
        const wings = [new T.Mesh(wing, feather), new T.Mesh(wing, feather)];
        wings[1].scale.x = -1;
        bird.add(...wings);
        this.scene.add(bird);
        this.birds.push({ bird, wings, center: i < 3 ? [4, -8] : [24, 10], radius: 9 + i * 1.7, height: 5 + (i % 3) * 0.9, phase: i * 0.35 });
      }
    }

    buildCoins() {
      const coin = new Batch();
      coin.add(cyl(0.22, 0.22, 0.05, 18), C.gold, 0, 0, 0, { rx: Math.PI / 2, glow: true });
      coin.add(cyl(0.16, 0.16, 0.07, 18), 0xffe690, 0, 0, 0, { rx: Math.PI / 2, glow: true });
      coin.add(box(0.05, 0.17, 0.085), C.goldDark, 0, 0, 0, { glow: true });
      const geometry = coin.build(this.mats).children[0].geometry;
      for (let i = 1; i <= COINS; i++) {
        const t = i / (COINS + 1), p = this.walkRail.getPointAt(t);
        const mesh = new T.Mesh(geometry, this.mats.glow);
        mesh.position.set(p.x, 1.25, p.z);
        this.scene.add(mesh);
        this.coins.push({ mesh, t, taken: false });
      }
    }

    // ---------------------------------------------------------------- effects

    spark(position, velocity, color, life, rocket = false) {
      if (!this.sparkMaterials.has(color)) this.sparkMaterials.set(color, new T.MeshBasicMaterial({ color, fog: false }));
      const mesh = new T.Mesh(this.sparkGeometry, this.sparkMaterials.get(color));
      mesh.position.copy(position);
      this.scene.add(mesh);
      (rocket ? this.rockets : this.sparks).push({ mesh, velocity, life, total: life, color });
    }

    burst(position, color, count, speed, life) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * TAU, u = Math.random() * 2 - 1, f = Math.sqrt(1 - u * u), s = speed * (0.55 + Math.random() * 0.45);
        this.spark(position, V(Math.cos(a) * f * s, u * s + speed * 0.25, Math.sin(a) * f * s), color, life);
      }
    }

    updateEffects(dt, now, p) {
      if (p < 0.68 || this.calm) this.nextRocket = now + 0.2;
      else if (now >= this.nextRocket) {
        const [x, z] = p > 0.88 ? [28, 24] : [20, 12];
        const a = Math.random() * TAU, d = 5 + Math.random() * 5;
        this.spark(V(x + Math.cos(a) * d, -2, z + Math.sin(a) * d), V((Math.random() - 0.5) * 1.5, 11 + Math.random() * 3.5, (Math.random() - 0.5) * 1.5), FIREWORKS[Math.floor(Math.random() * FIREWORKS.length)], 3, true);
        this.volley = (this.volley + 1) % 6;
        this.nextRocket = now + (this.volley ? 0.4 : 2.4);
      }
      const step = (list, gravity) => {
        for (let i = list.length - 1; i >= 0; i--) {
          const s = list[i];
          s.life -= dt;
          s.velocity.y -= gravity * dt;
          s.mesh.position.addScaledVector(s.velocity, dt);
          const boom = list === this.rockets && s.velocity.y <= 0;
          if (boom) this.burst(s.mesh.position, s.color, this.small ? 22 : 36, 6, 1.6);
          if (list === this.sparks) s.mesh.scale.setScalar(Math.max(0.01, Math.sqrt(s.life / s.total)));
          if (boom || s.life <= 0) {
            this.scene.remove(s.mesh);
            list.splice(i, 1);
          }
        }
      };
      step(this.rockets, 9);
      step(this.sparks, 5);
    }

    updateDay(p) {
      let i = 0;
      while (i < DAY.length - 2 && p > DAY[i + 1].t) i++;
      const a = DAY[i], b = DAY[i + 1], k = smooth(Math.min(1, Math.max(0, (p - a.t) / (b.t - a.t))));
      const mix = (key) => a[key] + (b[key] - a[key]) * k;
      const u = this.sky.material.uniforms, night = mix("night");
      u.top.value.copy(a.top).lerp(b.top, k);
      u.low.value.copy(a.low).lerp(b.low, k);
      u.sun.value.copy(a.sun).lerp(b.sun, k);
      u.night.value = night;
      this.scene.fog.color.copy(u.low.value);
      this.sun.color.copy(u.sun.value);
      this.sun.intensity = mix("power");
      this.fill.intensity = mix("fill");
      this.fill.color.copy(u.low.value).lerp(u.top.value, 0.25);
      this.stars.material.opacity = night * 0.9;
      this.cloudMaterial.emissive.copy(u.low.value);
      this.beamMaterial.opacity = 0.04 + night * 0.4;
      this.warm[0].intensity = night * 22;
      this.warm[1].intensity = night * 14;
      this.sunOffset.set(9 - p * 4, 17 - p * 5, 8);
      u.dir.value.copy(this.sunOffset).normalize();
    }

    updateCharacter(dt, time, p, speed) {
      const at = this.walkRail.getPointAt(p, this.hero.position);
      at.y = GROUND;
      this.walkRail.getTangentAt(p, this.ahead);
      // Greets the visitor before the journey starts, then follows the route.
      const greeting = p < 0.004;
      const goal = greeting ? 0 : Math.atan2(this.ahead.x, this.ahead.z) + (speed < -0.002 ? Math.PI : 0);
      const turn = Math.atan2(Math.sin(goal - this.hero.rotation.y), Math.cos(goal - this.hero.rotation.y));
      this.hero.rotation.y += turn * (1 - Math.exp(-9 * dt));

      this.walking += ((Math.abs(speed) > 0.002 ? 1 : 0) - this.walking) * (1 - Math.exp(-8 * dt));
      this.walkPhase += dt * (7 + Math.min(9, Math.abs(speed) * 90)) * this.walking;
      const swing = Math.sin(this.walkPhase) * 0.85 * this.walking;
      this.legs[0].rotation.x = swing;
      this.legs[1].rotation.x = -swing;
      this.arms[0].rotation.x = -swing;
      this.arms[1].rotation.x = swing;
      this.arms[0].rotation.z = -0.15;
      this.arms[1].rotation.z = greeting && !this.calm ? 2.5 + Math.sin(time * 7) * 0.3 : 0.15;
      this.body.position.y = Math.abs(Math.cos(this.walkPhase)) * 0.09 * this.walking + Math.sin(time * 2.2) * 0.015;
      this.body.rotation.x = 0.09 * this.walking;
      this.head.rotation.y = (1 - this.walking) * Math.sin(time * 0.8) * 0.25;
    }

    update(target) {
      const now = performance.now() / 1000;
      const dt = this.last ? Math.min(0.05, now - this.last) : 0.016;
      this.last = now;
      const goal = Math.min(1, Math.max(0, target || 0));
      const before = this.progress === null ? goal : this.progress;
      // Eases towards the scroll position so wheel steps do not jerk the camera.
      let p = this.calm ? goal : before + (goal - before) * (1 - Math.exp(-7 * dt));
      if (Math.abs(goal - p) < 0.00005) p = goal;
      this.progress = p;
      const time = this.calm ? 0 : now;

      this.updateDay(p);
      this.updateCharacter(dt, time, p, (p - before) / dt);

      this.cameraRail.getPointAt(p, this.camera.position);
      this.lookRail.getPointAt(p, this.look);
      this.camera.lookAt(this.look);
      if (!this.calm) {
        this.side.set(this.pointer.x * 0.5, -this.pointer.y * 0.3, 0).applyQuaternion(this.camera.quaternion);
        this.camera.position.add(this.side);
        this.camera.lookAt(this.look);
      }
      this.sky.position.copy(this.camera.position);
      this.stars.position.copy(this.camera.position);
      this.sun.target.position.copy(this.hero.position);
      this.sun.position.copy(this.hero.position).add(this.sunOffset);

      for (let i = 0; i < this.coins.length; i++) {
        const c = this.coins[i];
        if (c.taken) continue;
        c.mesh.rotation.y = time * 2.6 + i * 0.4;
        c.mesh.position.y = 1.25 + Math.sin(time * 2 + i * 0.5) * 0.1;
        if (p >= c.t - 0.008) {
          c.taken = true;
          this.scene.remove(c.mesh);
          this.burst(c.mesh.position, C.gold, 9, 2.6, 0.6);
          this.onCoinCollected();
        }
      }
      for (const f of this.floaters) {
        f.group.position.y = f.y + Math.sin(time * 1.5 + f.phase) * f.lift;
        f.group.rotation.y = time * f.spin;
      }
      for (const c of this.clouds) {
        if (!this.calm) c.mesh.position.x += c.speed * dt;
        if (c.mesh.position.x > 75) c.mesh.position.x = -50;
      }
      for (const { bird, wings, center, radius, height, phase } of this.birds) {
        const a = time * 0.22 + phase;
        bird.position.set(center[0] + Math.cos(a) * radius, height + Math.sin(time + phase * 5) * 0.4, center[1] + Math.sin(a) * radius);
        bird.rotation.y = -a + Math.PI;
        const flap = Math.sin(time * 9 + phase * 9) * 0.6;
        wings[0].rotation.z = flap;
        wings[1].rotation.z = -flap;
      }
      for (const puff of this.smoke) {
        const k = (time * 0.22 + puff.userData.offset) % 1;
        // Top of the incinerator chimney.
        puff.position.set(23.06 + k * 0.7, 2.6 + k * 2.4, -3.14);
        puff.scale.setScalar(0.5 + k * 1.5);
        puff.material.opacity = 0.6 * (1 - k);
      }
      this.beam.rotation.y = time * 0.5;
      this.updateEffects(dt, now, p);
      this.renderer.render(this.scene, this.camera);
    }

    dispose() {
      window.removeEventListener("resize", this.onResize);
      window.removeEventListener("pointermove", this.onPointer);
      this.renderer.dispose();
    }
  };
};
