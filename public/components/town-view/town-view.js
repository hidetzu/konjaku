// 街の立体 <konjaku-town-view>。渡された建物と地面の絵を、斜め上から見た 1 枚に描き、回す・近づくを受ける。
//   何の街か、どこか、地面の絵に何が描いてあるかは知らない。字は、使う画面が持つ。
//   中は 4 つ。計算（三角、見る向き、絵のどこに映るか）と、振る舞い（いつ描き、いつ片づけるか）は、DOM を知らない。描き手（WebGL）と、要素が、画面に触る。
//   長さは m。x は東、y は上、z は南が正。
//
// 使い方: 画面の初めに defineTownView() を 1 回呼ぶ。大きさは、画面の CSS が決める
//   <konjaku-town-view label="読み上げの 1 文"></konjaku-town-view>
// 環境: import は、ブラウザと Node。defineTownView は、ブラウザだけ

/**
 * @typedef {{ x: number, z: number }} Spot
 * @typedef {{ height: number, rings: Spot[][] }} Building  rings の始めが外の縁、残りは穴。始めの点は、終わりに繰り返さない
 * @typedef {{ turn: number, tilt: number, distance: number }} Eye  turn は回した角、tilt は見下ろす角（ラジアン）。distance は、真ん中からの遠さ
 *
 * @typedef {{ left: number, top: number, width: number, height: number }} Area  地面の絵の広さ（m）。真ん中から見た、西と北の端
 * @typedef {{ x: number, y: number, z: number, label: string }} Pin  y は、地面からの高さ
 * @typedef {object} Town
 * @property {Building[]} buildings
 * @property {TexImageSource | null} ground  地面の絵。透明な所は描かず、半分より濃い所は、その色で透けずに描く。null なら、まだ描かない
 *   部品が持ち続け、画面に付け直したときにも使う。ImageBitmap なら、clear() か次の show() まで close しない
 * @property {Area} area
 * @property {Pin[]} pins  建物に隠れない
 *
 * @typedef {{ setGround: (image: TexImageSource | null) => void, recolor: () => void, draw: (matrix: number[]) => void, close: () => void }} Picture
 */

// ---- 建物の三角 ----

// 正なら、x から z への向きに回る輪
const areaOf = (ring) => ring.reduce((sum, { x, z }, i) => { const next = ring[(i + 1) % ring.length]; return sum + x * next.z - next.x * z; }, 0) / 2;
const sideOf = (a, b, c) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
const isSame = (a, b) => a.x === b.x && a.z === b.z;
const facing = (ring, isPositive) => ((areaOf(ring) > 0) === isPositive ? ring : ring.toReversed());

// 穴は、いちばん近い角どうしを結ぶ切れ目で、外の輪につなぐ。近い穴から順につなぐので、切れ目がほかの穴を横切らない
const joinHoles = ([outline, ...holes]) => {
  let ring = outline;
  for (let rest = holes; rest.length;) {
    let best = { distance: Infinity, hole: rest[0], i: 0, j: 0 };
    for (const hole of rest) ring.forEach((a, i) => hole.forEach((b, j) => { const distance = Math.hypot(a.x - b.x, a.z - b.z); if (distance < best.distance) best = { distance, hole, i, j }; }));
    const { hole, i, j } = best;
    ring = [...ring.slice(0, i + 1), ...hole.slice(j), ...hole.slice(0, j + 1), ...ring.slice(i)];
    rest = rest.filter((other) => other !== hole);
  }
  return ring;
};

// 耳（ほかの角を含まない、出っ張った三角）を 1 つずつ切る。建物の角は多くて数十なので、速さの工夫は要らない
const triangulate = (rings) => {
  const rest = [...joinHoles(rings)], triangles = [];
  const cornerAt = (i) => [rest.at(i - 1), rest[i], rest[(i + 1) % rest.length]];
  const isEar = (_, i) => {
    const [a, b, c] = cornerAt(i);
    return sideOf(a, b, c) > 0 && !rest.some((spot) => ![a, b, c].some((corner) => isSame(spot, corner)) && sideOf(a, b, spot) >= 0 && sideOf(b, c, spot) >= 0 && sideOf(c, a, spot) >= 0);
  };
  while (rest.length > 3) {
    const i = Math.max(rest.findIndex(isEar), 0);   // 耳が無いのは、つぶれた形だけ
    triangles.push(cornerAt(i)); rest.splice(i, 1);
  }
  return [...triangles, rest];
};

/** 屋根と壁の三角。1 つの角につき、場所と向きの 6 つの数。三角は、外から見て左回り。 @param {Building[]} buildings */
const buildMesh = (buildings) => {
  const mesh = [];
  for (const { height, rings } of buildings) {
    const faces = rings.map((ring, i) => facing(ring, i === 0));
    for (const triangle of triangulate(faces)) for (const { x, z } of triangle.toReversed()) mesh.push(x, height, z, 0, 1, 0);
    for (const ring of faces) ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length], long = Math.hypot(b.x - a.x, b.z - a.z);
      if (!long) return;
      const outward = [(b.z - a.z) / long, 0, (a.x - b.x) / long];
      for (const [{ x, z }, y] of [[a, 0], [b, height], [b, 0], [a, 0], [a, height], [b, height]]) mesh.push(x, y, z, ...outward);
    });
  }
  return new Float32Array(mesh);
};

// ---- 見る向き ----

/** 初めの向き。南西から、斜めに見下ろす */
const START_EYE = Object.freeze({ turn: -0.55, tilt: 0.55, distance: 640 });
// 地面より下や真上へ回らない。近すぎて建物に入ることも、街が点になることも無い
const TILT = [0.2, 1.5], DISTANCE = [150, 1400];
const clamp = (value, [low, high]) => Math.min(Math.max(value, low), high);

/** 向きを替える。range の外へは行かない。zoom は、何倍に近づくか。 @param {Eye} eye @param {{ turn?: number, tilt?: number, zoom?: number }} change @returns {Eye} */
const moveEye = (eye, { turn = 0, tilt = 0, zoom = 1 }) => (
  { turn: (eye.turn + turn) % (2 * Math.PI), tilt: clamp(eye.tilt + tilt, TILT), distance: clamp(eye.distance / zoom, DISTANCE) });

// ---- 絵への写し方。行列は、列ごとに並べた 16 個 ----

const FIELD = 38 * Math.PI / 180, NEAR = 2, FAR = 5000;
const AHEAD = 40;   // 見るのは、真ん中より、この分（m）だけ手前。真ん中に立つ建物と札が、絵の中ほどに来る
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const toUnit = (a) => a.map((value) => value / Math.hypot(...a));
const multiply = (a, b) => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((sum, k) => sum + a[k * 4 + i % 4] * b[(i >> 2) * 4 + k], 0));
// from から、to を見る
const lookAt = (from, to) => {
  const back = toUnit(from.map((value, i) => value - to[i])), right = toUnit(cross([0, 1, 0], back)), up = cross(back, right);
  return [right[0], up[0], back[0], 0, right[1], up[1], back[1], 0, right[2], up[2], back[2], 0, -dot(right, from), -dot(up, from), -dot(back, from), 1];
};

/** 絵への行列。aspect は、幅 ÷ 高さ。 @param {Eye} eye */
const toEyeMatrix = ({ turn, tilt, distance }, aspect) => {
  const scale = 1 / Math.tan(FIELD / 2), flat = distance * Math.cos(tilt) + AHEAD, [x, z] = [Math.sin(turn), Math.cos(turn)];
  const perspective = [scale / aspect, 0, 0, 0, 0, scale, 0, 0, 0, 0, (FAR + NEAR) / (NEAR - FAR), -1, 0, 0, 2 * FAR * NEAR / (NEAR - FAR), 0];
  return multiply(perspective, lookAt([x * flat, distance * Math.sin(tilt), z * flat], [x * AHEAD, 0, z * AHEAD]));
};

/** 日の向き。 */
const SUN = Object.freeze(toUnit([-0.53, 0.78, 0.33]));
/** 日から見た行列。真ん中から reach までが入る。 */
const toSunMatrix = (reach) => multiply([1 / reach, 0, 0, 0, 0, 1 / reach, 0, 0, 0, 0, -1 / reach, 0, 0, 0, 0, 1], lookAt(SUN, [0, 0, 0]));

/** 場所が、絵のどこに映るか。左と上の端からの割合（0〜1）。映らなければ null。 @param {{ x: number, y: number, z: number }} place */
const projectPlace = (matrix, { x, y, z }) => {
  const [across, up, , depth] = [0, 1, 2, 3].map((i) => matrix[i] * x + matrix[4 + i] * y + matrix[8 + i] * z + matrix[12 + i]);
  if (Math.abs(across) > depth || Math.abs(up) > depth) return null;
  return { left: (across / depth + 1) / 2, top: (1 - up / depth) / 2 };
};

// ---- 振る舞い ----

/**
 * @param {object} ports
 * @param {() => { width: number, height: number }} ports.measure  見えていないあいだは 0
 * @param {(town: Town, lost: () => void) => Picture} ports.open  描き手を用意する。描けない端末なら、投げる。途中で描けなくなったら、lost を呼ぶ
 * @param {(pins: { label: string, left: number, top: number }[]) => void} ports.placePins
 * @param {() => void} ports.fail
 */
const createTownBehavior = ({ measure, open, placePins, fail }) => {
  let town = null, picture = null, eye = START_EYE, isRunning = false, held = null;
  const close = () => { picture?.close(); picture = null; placePins([]); };
  const giveUp = () => { town = null; close(); fail(); };   // 同じ端末で、もう一度は試さない。次に渡されたら、試す
  const render = () => {
    const { width, height } = measure();
    if (!town || !isRunning || !width || !height) return;
    if (!picture) {
      try { picture = open(town, giveUp); picture.setGround(town.ground); } catch { giveUp(); return; }
    }
    const matrix = toEyeMatrix(eye, width / height);
    picture.draw(matrix);
    placePins(town.pins.flatMap((pin) => { const at = projectPlace(matrix, pin); return at ? [{ label: pin.label, ...at }] : []; }));
  };
  const move = (change) => { eye = moveEye(eye, change); render(); };
  return {
    show(next) { close(); town = next; eye = START_EYE; render(); },
    setGround(ground) { if (!town) return; town = { ...town, ground }; picture?.setGround(ground); render(); },
    move,
    /** 指かマウスを置いた。引くのは初めの 1 本だけ。2 本で広げる操作は、ページの拡大に任せる */
    press(id, spot) { if (held) return false; held = { id, ...spot }; return true; },
    drag(id, { x, y }) {
      if (held?.id !== id) return;
      const perPixel = Math.PI / measure().width, change = { turn: (held.x - x) * perPixel, tilt: (y - held.y) * perPixel };   // 幅いっぱいに引くと、半周する
      held = { id, x, y }; move(change);
    },
    release(id) { if (held?.id === id) held = null; },
    reset() { eye = START_EYE; render(); },
    recolor() { picture?.recolor(); render(); },
    resize: render,
    clear() { town = null; close(); },
    start() { isRunning = true; render(); },
    stop() { isRunning = false; held = null; close(); },
  };
};

// ---- 描き手 ----

const SHADOW_SIZE = 2048, OVERHANG = 50;   // OVERHANG は、地面の端からはみ出す建物の分（m）
const SCENE = [`#version 300 es
in vec3 place; in vec3 facing; uniform mat4 eye, sun; out vec3 at, normal, lit; out float depth;
void main() {
  at = place; normal = facing; gl_Position = eye * vec4(place, 1.); depth = gl_Position.w;
  lit = (sun * vec4(place + facing * 1.5, 1.)).xyz * .5 + .5;   // 面から少し離して影を見る。自分の影が、縞になって出ないように
}`, `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 at, normal, lit; in float depth; uniform vec3 sunWay, wall, sky; uniform vec4 area; uniform bool isGround; uniform sampler2D ground; uniform sampler2DShadow shadow; out vec4 color;
void main() {
  vec4 base = isGround ? texture(ground, (at.xz - area.xy) / area.zw) : vec4(wall, 1.);
  if (base.a < .5) discard;
  float open = 0.;
  for (int x = -1; x < 2; x++) for (int y = -1; y < 2; y++) open += texture(shadow, vec3(lit.xy + vec2(x, y) / ${SHADOW_SIZE}., lit.z - .001)) / 9.;
  float light = mix(.62, .74, normal.y * .5 + .5) + .31 * max(dot(normal, sunWay), 0.) * open;
  color = vec4(mix(base.rgb / base.a * light, sky, smoothstep(900., 2200., depth)), 1.);   // 遠くは、空の色へ霞む
}`];
const SHADE = ["#version 300 es\nin vec3 place; uniform mat4 sun; void main() { gl_Position = sun * vec4(place, 1.); }", "#version 300 es\nprecision lowp float; void main() {}"];

const createProgram = (gl, sources) => {
  const program = gl.createProgram();
  for (const [i, source] of sources.entries()) {
    const shader = gl.createShader([gl.VERTEX_SHADER, gl.FRAGMENT_SHADER][i]);
    gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, "place"); gl.bindAttribLocation(program, 1, "facing"); gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "program");
  return { program, at: (name) => gl.getUniformLocation(program, name) };
};
// 影は、建物が替わらないので、初めに 1 度だけ描く。日から見た近さを、1 枚に残す
const drawShadow = (gl, sunMatrix, count) => {
  const { program, at } = createProgram(gl, SHADE), texture = gl.createTexture(), frame = gl.createFramebuffer();
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texture); gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, name, gl.LINEAR);
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
  gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE); gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.useProgram(program); gl.uniformMatrix4fv(at("sun"), false, sunMatrix); gl.drawArrays(gl.TRIANGLES, 0, count);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
};

/** @param {HTMLCanvasElement} canvas @param {Town} town @param {() => { wall: number[], sky: number[] }} readColors  0〜1 の赤・緑・青 @returns {Picture} */
const openPicture = (canvas, { buildings, area: { left, top, width, height } }, readColors) => {
  const gl = canvas.getContext("webgl2");
  if (!gl) throw new Error("no webgl2");
  const mesh = buildMesh(buildings), count = mesh.length / 6, right = left + width, bottom = top + height;
  const floor = [[left, top], [left, bottom], [right, bottom], [left, top], [right, bottom], [right, top]].flatMap(([x, z]) => [x, 0, z, 0, 1, 0]);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, mesh.byteLength + floor.length * 4, gl.STATIC_DRAW);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, mesh); gl.bufferSubData(gl.ARRAY_BUFFER, mesh.byteLength, new Float32Array(floor));
  for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, i * 12); }
  gl.enable(gl.DEPTH_TEST);
  const sunMatrix = toSunMatrix(Math.hypot(width, height) / 2 + OVERHANG);
  drawShadow(gl, sunMatrix, count);
  const { program, at } = createProgram(gl, SCENE);
  gl.useProgram(program); gl.uniformMatrix4fv(at("sun"), false, sunMatrix); gl.uniform3fv(at("sunWay"), SUN); gl.uniform4f(at("area"), left, top, width, height); gl.uniform1i(at("shadow"), 1);
  const eye = at("eye"), isGround = at("isGround"), sharpness = gl.getExtension("EXT_texture_filter_anisotropic");
  let ground = null;
  const recolor = () => { const { wall, sky } = readColors(); gl.uniform3fv(at("wall"), wall); gl.uniform3fv(at("sky"), sky); gl.clearColor(...sky, 1); };
  recolor();
  return {
    recolor,
    setGround(image) {
      gl.deleteTexture(ground); ground = null;
      if (!image) return;
      ground = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, ground); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image); gl.generateMipmap(gl.TEXTURE_2D);
      for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, name, gl.CLAMP_TO_EDGE);
      if (sharpness) gl.texParameteri(gl.TEXTURE_2D, sharpness.TEXTURE_MAX_ANISOTROPY_EXT, 8);   // 斜めに見る地面の線が、ぼけないように
    },
    draw(matrix) {
      gl.viewport(0, 0, canvas.width, canvas.height); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.uniformMatrix4fv(eye, false, matrix);
      gl.uniform1i(isGround, 0); gl.drawArrays(gl.TRIANGLES, 0, count);
      if (ground) { gl.uniform1i(isGround, 1); gl.drawArrays(gl.TRIANGLES, count, 6); }
    },
    close() { gl.getExtension("WEBGL_lose_context")?.loseContext(); },   // 片づけの番を待たずに、メモリを放す
  };
};

// ---- 要素 ----

const TAG = "konjaku-town-view";
const TURN_STEP = Math.PI / 12, TILT_STEP = Math.PI / 24, ZOOM_STEP = 1.25;
const KEYS = { ArrowLeft: { turn: -TURN_STEP }, ArrowRight: { turn: TURN_STEP }, ArrowUp: { tilt: TILT_STEP }, ArrowDown: { tilt: -TILT_STEP }, "+": { zoom: ZOOM_STEP }, ";": { zoom: ZOOM_STEP }, "=": { zoom: ZOOM_STEP }, "-": { zoom: 1 / ZOOM_STEP } };
const toZoom = ({ deltaY, deltaMode }) => 2 ** (-deltaY * [1, 16, 400][deltaMode] / 500);   // 行や頁で数えるブラウザも在る
const toParts = (color) => color.match(/[\d.]+/g).slice(0, 3).map((part) => part / 255);

/**
 * 要素を登録する。2 回呼んでもよい。
 * 属性（付けたときに読む）: label  読み上げの 1 文
 * イベント（親へは上がらない）: fail  この端末では描けないか、途中で描けなくなった。絵は消えている
 */
const defineTownView = () => {
  if (customElements.get(TAG)) return;
  customElements.define(TAG, class extends HTMLElement {
    #canvas = null; #pins = []; #listening = null; #sizes = null;
    #canZoom = false;   // ホイールは、絵を 1 度押したあとだけ。初めから効くと、ページを送れない
    #behavior = createTownBehavior({ measure: () => ({ width: this.clientWidth, height: this.clientHeight }), open: (town, lost) => this.#open(town, lost),
      placePins: (pins) => this.#placePins(pins), fail: () => this.dispatchEvent(new CustomEvent("fail")) });

    connectedCallback() {
      this.#listening = new AbortController();
      const { signal } = this.#listening;
      this.tabIndex = 0; this.setAttribute("role", "img"); this.setAttribute("aria-label", this.getAttribute("label") ?? "");
      this.addEventListener("pointerdown", ({ button, pointerId, clientX: x, clientY: y }) => { if (button === 0 && this.#behavior.press(pointerId, { x, y })) { this.#canZoom = true; this.setPointerCapture(pointerId); } }, { signal });
      this.addEventListener("pointermove", ({ pointerId, clientX: x, clientY: y }) => this.#behavior.drag(pointerId, { x, y }), { signal });
      for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) this.addEventListener(name, ({ pointerId }) => this.#behavior.release(pointerId), { signal });
      this.addEventListener("blur", () => { this.#canZoom = false; }, { signal });
      // Ctrl が付くのは、ページの拡大（トラックパッドで指を広げる操作も、この形で届く）
      this.addEventListener("wheel", (event) => { if (this.#canZoom && !event.ctrlKey) { event.preventDefault(); this.#behavior.move({ zoom: toZoom(event) }); } }, { signal, passive: false });
      this.addEventListener("keydown", (event) => { const change = !event.ctrlKey && !event.metaKey && !event.altKey && KEYS[event.key]; if (change) { event.preventDefault(); this.#behavior.move(change); } }, { signal });
      this.#sizes = new ResizeObserver(() => { this.#fit(); this.#behavior.resize(); });
      this.#sizes.observe(this);
      this.#behavior.start();
    }
    disconnectedCallback() { this.#listening.abort(); this.#sizes.disconnect(); this.#canZoom = false; this.#behavior.stop(); }

    /** 街を見せる。向きは、初めに戻る。 @param {Town} town */
    show(town) { this.#behavior.show(town); }
    /** 地面の絵だけを替える。向きは、そのまま。 @param {TexImageSource | null} image */
    setGround(image) { this.#behavior.setGround(image); }
    /** 回す。1 で、矢印の 1 回分。負なら、逆へ。 @param {number} steps */
    turn(steps) { this.#behavior.move({ turn: steps * TURN_STEP }); }
    /** 近づく。1 で、＋の 1 回分。負なら、離れる。 @param {number} steps */
    zoom(steps) { this.#behavior.move({ zoom: ZOOM_STEP ** steps }); }
    /** 初めの向きへ戻す。 */
    reset() { this.#behavior.reset(); }
    /** 画面の明暗が替わった。部品は、自分では聞かない。 */
    recolor() { this.#behavior.recolor(); }
    /** 街を消して、メモリを放す。 */
    clear() { this.#behavior.clear(); }

    #open(town, lost) {
      const canvas = document.createElement("canvas");
      canvas.className = "town-view__picture"; this.#canvas?.remove(); this.#canvas = canvas; this.prepend(canvas); this.#fit();
      let isClosed = false;
      canvas.addEventListener("webglcontextlost", () => { if (!isClosed) lost(); });
      const close = () => { isClosed = true; canvas.remove(); };
      try {
        const picture = openPicture(canvas, town, () => { const { color, backgroundColor } = getComputedStyle(canvas); return { wall: toParts(color), sky: toParts(backgroundColor) }; });
        return { ...picture, close() { close(); picture.close(); } };
      } catch (error) { close(); throw error; }
    }
    #fit() {
      if (!this.#canvas) return;
      const density = Math.min(devicePixelRatio || 1, 2);
      for (const [side, long] of [["width", this.clientWidth], ["height", this.clientHeight]]) { const value = Math.round(long * density); if (this.#canvas[side] !== value) this.#canvas[side] = value; }
    }
    #placePins(pins) {
      for (const pin of this.#pins) pin.remove();
      this.#pins = pins.map(({ label, left, top }) => {
        const pin = document.createElement("span");
        pin.className = "town-view__pin"; pin.textContent = label; pin.style.left = `${left * 100}%`; pin.style.top = `${top * 100}%`;
        return pin;
      });
      this.append(...this.#pins);
    }
  });
};

export { START_EYE, buildMesh, createTownBehavior, defineTownView, moveEye, projectPlace, toEyeMatrix };
