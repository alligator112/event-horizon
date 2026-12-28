precision highp float;

/*
 * EVENT HORIZON — all-universe fragment shader (v2).
 *
 * Каждый пиксель — обратная трассировка луча в приближённой метрике
 * Шварцшильда (Rs = 1). Уравнение геодезической в картезианских координатах:
 *     x'' = -1.5 * h^2 * x / r^5,   h = |x × x'|.
 * Оно даёт тень, фотонное кольцо и линзирование фонового неба без
 * «плоского светящегося кольца».
 *
 * Аккреционный диск — тонкий кеплеровский: пересечения луча с плоскостью y=0
 * собирают излучение (включая вторичные и третичные изображения дальней
 * стороны диска). Над плоскостью — шумовая «корона» (3 слоя вдоль луча),
 * вдоль полюсов — слабые релятивистские струи. Доплеровское усиление и
 * красное смещение усилены художественно. Это кинематографическая модель,
 * а не инженерная симуляция.
 *
 * Дополнительно: карта реального звёздного неба (HYG v4.1), вторая далёкая
 * галактика за дырой (кольцо Эйнштейна), сюжетный импульс по диску,
 * режимы «плоское пространство», сетка линзирования и кольца (1 / 1.5 / 3 / 6.8 Rs)
 * для обсерватории.
 */

uniform vec2  uResolution;
uniform float uTime;

uniform vec3  uCamPos;
uniform vec3  uCamRight;
uniform vec3  uCamUp;
uniform vec3  uCamFwd;
uniform float uTanHalfFov;
uniform float uAspect;

uniform float uSteps;
uniform float uStepScale;
uniform float uPixelAngle;
uniform float uOctaves;
uniform float uNebulaOct;
// Облегчённый профиль для встроенной графики (экономичный режим).
uniform float uLowCost;
uniform float uStarLayers;

uniform float uStars;
uniform float uNebula;
uniform float uGalaxy;
uniform vec3  uGalaxyDir;
uniform vec3  uGalaxyRight;
uniform vec3  uGalaxyUp;
uniform float uGalaxySize;

// Вторая галактика — точно за дырой (источник кольца Эйнштейна).
uniform float uEinGain;
uniform vec3  uEinDir;
uniform vec3  uEinRight;
uniform vec3  uEinUp;
uniform float uEinSize;

// Карта реального звёздного неба (HYG).
uniform sampler2D uStarMap;
uniform float uCatGain;

uniform float uDiskInner;
uniform float uDiskOuter;
uniform float uDiskBrightness;
uniform float uDiskDoppler;
uniform float uDiskSpin;
uniform float uDiskHaze;
uniform float uRingBrightness;

uniform float uJet;
uniform float uSignal;

// Обсерватория / подсветка выносок.
uniform float uGrid;
uniform float uFlat;
uniform float uRings;
uniform float uHighlight;

#define MAX_STEPS 192
#define PI 3.14159265359
#define TAU 6.28318530718

/* ------------------------------------------------------------------ */
/*  Хеши и шум                                                          */
/* ------------------------------------------------------------------ */

vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
              i.z + vec4(0.0, i1.z, i2.z, 1.0))
            + i.y + vec4(0.0, i1.y, i2.y, 1.0))
            + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

float fbm(vec3 p, int octaves) {
  float sum = 0.0;
  float amp = 0.5;
  mat3 rot = mat3(
     0.00,  0.80,  0.60,
    -0.80,  0.36, -0.48,
    -0.60, -0.48,  0.64
  );
  for (int i = 0; i < 6; i++) {
    if (i >= octaves) break;
    sum += amp * snoise(p);
    p = rot * p * 2.03 + vec3(13.1, 7.7, 5.3);
    amp *= 0.5;
  }
  return sum;
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 hash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}

/* ------------------------------------------------------------------ */
/*  Далёкое звёздное небо (процедурное + каталог HYG)                   */
/* ------------------------------------------------------------------ */

vec3 starLayer(vec3 d, float scale, float density, float sizeRad, float seed) {
  vec3 p = d * scale + vec3(seed * 13.17, seed * 7.31, seed * 3.77);
  vec3 cell = floor(p);
  vec3 rnd = hash33(cell + floor(seed * 31.0));
  if (rnd.x > density) return vec3(0.0);

  vec3 rnd2 = hash33(cell * 1.73 + floor(seed * 17.0) + 5.1);
  vec3 center = cell + 0.5;
  vec3 starDir = normalize(center + (rnd - 0.5) * 0.72);
  float ang = length(d - starDir);

  float radius = sizeRad * mix(0.55, 1.45, rnd2.x * rnd2.x);
  float sigma = max(radius, uPixelAngle * 0.72);
  float q = ang / sigma;
  float core = exp(-q * q * 1.15);
  float halo = exp(-q * 0.85) * 0.055;
  float energy = min(1.7, (radius * radius) / (sigma * sigma) + 0.05);
  float mag = pow(rnd2.y, 4.0) * 2.7 + 0.13;

  vec3 col = mix(vec3(0.64, 0.79, 1.0), vec3(1.0, 0.90, 0.77), smoothstep(0.15, 0.86, rnd2.z));
  col = mix(col, vec3(1.0, 0.56, 0.40), smoothstep(0.88, 1.0, rnd2.z) * 0.82);
  return col * (core + halo) * mag * energy;
}

vec3 stars(vec3 d) {
  vec3 s = vec3(0.0);
  if (uStarLayers < 2.5) {
    // Два слоя с повышенной плотностью — заметно дешевле для слабых GPU.
    s += starLayer(d, 15.0, 0.26, 0.0023, 1.0);
    s += starLayer(d, 34.0, 0.31, 0.0016, 2.0);
  } else {
    s += starLayer(d, 15.0, 0.17, 0.00215, 1.0);
    s += starLayer(d, 30.0, 0.21, 0.00145, 2.0);
    s += starLayer(d, 62.0, 0.25, 0.00100, 3.0) * 0.9;
    s += starLayer(d, 128.0, 0.28, 0.00072, 4.0) * 0.68;
  }
  return s * uStars;
}

// Настоящие созвездия: равнопромежуточная проекция RA/Dec → текстура.
// Лучи сюда приходят уже изогнутыми, поэтому звёзды линзируются физически.
vec3 catalogStars(vec3 d) {
  float u = atan(d.z, d.x) * 0.15915494309;
  float v = asin(clamp(d.y, -1.0, 1.0)) * 0.31830988618 + 0.5;
  vec3 t = texture2D(uStarMap, vec2(u, v)).rgb;
  return pow(t, vec3(2.2)) * uCatGain;
}

/* ------------------------------------------------------------------ */
/*  Туманность (две оболочки с параллаксом)                             */
/* ------------------------------------------------------------------ */

vec4 nebulaColor(vec3 d) {
  vec3 ro = uCamPos;
  int oct = int(uNebulaOct);
  vec4 result = vec4(0.0);

  if (uLowCost > 0.5) {
    // Облегчённая туманность: 5 вызовов snoise вместо 13, без доменного искажения.
    vec3 qa = d * 2.5 + ro * 0.011 + vec3(2.7, 0.9, 4.3);
    float na = fbm(qa, 2);
    float na2 = snoise(qa * 2.3 + vec3(4.7, 1.3, 8.1));
    float band = 0.5 + 0.5 * sin(dot(d, vec3(1.3, 2.1, -1.7)) * 2.4 + 0.6 + d.y * 1.3);
    float shape = na + band * 0.3 - 0.1;
    float densA = smoothstep(0.05, 0.66, shape);
    densA *= smoothstep(-0.35, 0.4, band);
    densA *= 0.55 + 0.45 * smoothstep(-0.3, 0.4, na2);

    vec3 colA = mix(vec3(0.010, 0.024, 0.075), vec3(0.034, 0.030, 0.092), smoothstep(-0.25, 0.45, na2));
    colA = mix(colA, vec3(0.090, 0.038, 0.022), smoothstep(0.12, 0.78, na * 0.8 + na2 * 0.3 + 0.16));
    float edgeGlow = smoothstep(0.08, 0.5, shape) * (1.0 - smoothstep(0.5, 0.98, shape));
    colA += vec3(0.030, 0.060, 0.095) * edgeGlow * 0.55;

    vec3 qb = d * 4.4 + ro * 0.03 + vec3(-3.7, 2.1, -5.3);
    float nb = fbm(qb, 1);
    float nb2 = snoise(qb * 2.0 + vec3(2.5, 8.8, 4.2));
    float densB = smoothstep(0.18, 0.76, nb + 0.1) * (0.5 + 0.5 * nb2);
    vec3 colB = mix(
      vec3(0.016, 0.030, 0.070),
      vec3(0.100, 0.040, 0.021),
      smoothstep(-0.05, 0.62, nb2 * 0.8 + nb * 0.5 + 0.12)
    );

    vec3 colLow = (colA * densA + colB * densB * 0.6) * uNebula;
    float absLow = clamp(densA * 0.38 + densB * 0.48, 0.0, 0.86) * uNebula;
    result = vec4(colLow, absLow);
  } else {
    // Дальняя вуаль: холодные сине-бирюзовые облака с тёплыми краями.
    vec3 qa = d * 2.35 + ro * 0.011 + vec3(2.7, 0.9, 4.3);
    vec2 wa2 = vec2(snoise(qa * 0.58 + 1.7), snoise(qa * 0.58 + 5.1));
    vec3 wa = vec3(wa2.x, wa2.y, wa2.x * 0.6 - wa2.y * 0.4);
    float na = fbm(qa + wa * 0.9, oct);
    float na2 = fbm(qa * 2.3 + vec3(4.7, 1.3, 8.1) + wa * 0.5, 2);
    float ridge = snoise(qa * 4.3 + wa * 1.4 + 3.1);
    float band = 0.5 + 0.5 * sin(dot(d, vec3(1.3, 2.1, -1.7)) * 2.4 + 0.6 + d.y * 1.3);
    float shape = na + band * 0.28 - 0.1;
    float densA = smoothstep(0.05, 0.66, shape);
    densA *= smoothstep(-0.35, 0.4, band);
    densA *= 0.52 + 0.48 * smoothstep(-0.25, 0.45, na2);

    vec3 colA = mix(vec3(0.008, 0.024, 0.078), vec3(0.032, 0.030, 0.095), smoothstep(-0.25, 0.45, na2));
    colA = mix(colA, vec3(0.090, 0.036, 0.020), smoothstep(0.12, 0.78, na * 0.72 + na2 * 0.46 + 0.16));
    float filament = pow(clamp(1.0 - abs(ridge) * 1.55, 0.0, 1.0), 4.0);
    float edgeGlow = smoothstep(0.08, 0.5, shape) * (1.0 - smoothstep(0.5, 0.98, shape));
    colA += vec3(0.040, 0.085, 0.130) * filament * edgeGlow * 0.95;
    float laneA = smoothstep(0.2, 0.7, 1.0 - abs(na2) * 1.6) * densA;

    // Ближняя оболочка: тёплая пыль, сильнее реагирует на движение камеры.
    vec3 qb = d * 4.5 + ro * 0.034 + vec3(-3.7, 2.1, -5.3);
    vec2 wb2 = vec2(snoise(qb * 0.62 + 3.1), snoise(qb * 0.62 + 7.7));
    vec3 wb = vec3(wb2.x, wb2.y, wb2.x * 0.5 + wb2.y * 0.3);
    float nb = fbm(qb + wb * 0.82, max(1, oct - 1));
    float nb2 = snoise(qb * 2.0 + vec3(2.5, 8.8, 4.2));
    float densB = smoothstep(0.18, 0.76, nb + 0.1) * (0.5 + 0.5 * nb2);

    vec3 colB = mix(
      vec3(0.014, 0.030, 0.070),
      vec3(0.100, 0.040, 0.021),
      smoothstep(-0.05, 0.62, nb2 * 0.8 + nb * 0.5 + 0.12)
    );
    colB = mix(colB, vec3(0.070, 0.030, 0.068), smoothstep(0.25, 0.8, nb2 * 0.5 - nb * 0.6 + 0.35));
    float lanesB = smoothstep(0.22, 0.7, nb) * smoothstep(0.15, -0.45, nb2) * 0.8;

    vec3 colFull = (colA * densA * 0.95 + colB * densB * 0.56) * uNebula;
    float absFull = clamp(densA * 0.36 + laneA * 0.24 + densB * 0.46 + lanesB * 0.36, 0.0, 0.86) * uNebula;
    result = vec4(colFull, absFull);
  }
  return result;
}

/* ------------------------------------------------------------------ */
/*  Далёкие спиральные галактики (вариант 0 — герой, 1 — за дырой)       */
/* ------------------------------------------------------------------ */

vec3 galaxyColorAt(vec3 d, vec3 gdir, vec3 gright, vec3 gup, float gsize, float variant) {
  float gz = dot(d, gdir);
  if (gz < 0.6) return vec3(0.0);

  vec2 gp = vec2(dot(d, gright), dot(d, gup)) / (gz * gsize);
  gp.y /= mix(0.48, 0.7, variant); // наклон галактики к лучу зрения
  float r = length(gp);
  if (r > 2.4) return vec3(0.0);

  float phi = atan(gp.y, gp.x + 1e-6);
  float warp = fbm(vec3(gp * 1.9, 1.7 + variant * 4.1), 3);
  phi += warp * 0.24 * smoothstep(1.7, 0.2, r);
  float lr = log(r + 0.17);
  float phase = mix(0.0, 0.85, variant);

  float arms = sin(2.0 * phi - 4.2 * lr + phase);
  float armMask = smoothstep(-0.28, 0.86, arms);
  float armNoise = fbm(vec3(gp * 3.3, 5.1 + variant * 3.0), 4);

  float disk = exp(-r * 2.0);
  float armsGlow = exp(-r * mix(1.8, 1.55, variant)) * armMask * (0.58 + 0.42 * armNoise);
  float core = exp(-r * r * mix(24.0, 19.0, variant));
  float bulge = exp(-r * mix(5.2, 4.4, variant));

  // Тёмные пылевые полосы вдоль спиральных рукавов.
  float lane = smoothstep(0.2, 0.72, 0.5 + 0.5 * sin(2.0 * phi - 4.2 * lr + phase + 1.12));
  lane *= smoothstep(1.45, 0.3, r) * smoothstep(0.03, 0.2, r);
  float lane2 = smoothstep(0.3, 0.82, 0.5 + 0.5 * sin(2.0 * phi - 4.2 * lr + phase + 1.8));
  lane2 *= smoothstep(1.15, 0.35, r) * smoothstep(0.02, 0.13, r);

  float knotNoise = snoise(vec3(gp * 10.0, 2.0 + variant * 3.0));
  float knots = smoothstep(0.46, 0.86, knotNoise) * armsGlow;

  vec3 cCore = vec3(1.25, 0.86, 0.50) * core * mix(2.35, 2.9, variant);
  vec3 cBulge = vec3(0.92, 0.58, 0.34) * bulge * mix(0.46, 0.52, variant);
  vec3 armA = mix(vec3(0.28, 0.46, 0.92), vec3(0.58, 0.72, 1.0), variant);
  vec3 armB = mix(vec3(0.55, 0.45, 0.9), vec3(0.82, 0.66, 1.0), variant);
  vec3 cArm = mix(armA, armB, smoothstep(-0.45, 0.5, armNoise)) * armsGlow * mix(1.08, 1.2, variant);
  cArm = mix(cArm, vec3(1.0, 0.34, 0.38), knots * 0.72);

  vec3 col = cCore + cBulge + cArm;
  col *= 1.0 - 0.78 * max(lane, lane2 * 0.72) * smoothstep(0.0, 0.32, disk);
  col += vec3(0.26, 0.38, 0.62) * exp(-r * 2.5) * 0.07;

  float fade = smoothstep(2.3, 0.9, r);
  return col * fade * mix(0.84, 1.0, variant);
}

/* ------------------------------------------------------------------ */
/*  Аккреционный диск                                                   */
/* ------------------------------------------------------------------ */

vec3 diskPalette(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c = vec3(0.15, 0.020, 0.006);
  c = mix(c, vec3(0.58, 0.072, 0.014), smoothstep(0.00, 0.24, t));
  c = mix(c, vec3(1.18, 0.300, 0.050), smoothstep(0.20, 0.48, t));
  c = mix(c, vec3(2.05, 0.960, 0.280), smoothstep(0.44, 0.70, t));
  c = mix(c, vec3(2.95, 2.180, 1.380), smoothstep(0.66, 0.885, t));
  c = mix(c, vec3(2.35, 2.62, 3.10), smoothstep(0.885, 1.0, t));
  return c;
}

float diskAngle(float r, float theta) {
  float lr = log(r);
  float om = 0.95 / (r * sqrt(r));
  return theta + 1.55 * lr - om * uTime * uDiskSpin * 1.6;
}

vec3 sampleDisk(vec3 pc, vec3 rd, out float alpha) {
  float r = length(pc.xz);
  alpha = 0.0;
  if (r <= uDiskInner || r >= uDiskOuter) return vec3(0.0);

  float theta = atan(pc.z, pc.x);
  float lr = log(r);
  float tt = uTime * uDiskSpin;
  float invR15 = 1.0 / (r * sqrt(r));
  float om = 0.95 * invR15;
  float a = theta + 1.55 * lr - om * tt * 1.6;

  // Крупные спиральные структуры.
  vec3 q1 = vec3(cos(a) * 1.55, sin(a) * 1.55, lr * 3.7);
  float a2 = a * 1.62 + 0.7 - om * tt * 0.45;
  vec3 q2 = vec3(cos(a2) * 3.05, sin(a2) * 3.05, lr * 7.4 + 2.3);

  float n1;
  float n2;
  float thread;
  float gap;
  if (uLowCost > 0.5) {
    // Облегчённый диск: 3 вызова snoise на пересечение вместо 11.
    n1 = fbm(q1, 2);
    n2 = 2.0 * fbm(q2, 1);
    float t = sin(a * 3.0 + lr * 10.0 + 2.0 * n2 + tt * 0.05);
    thread = pow(clamp(1.0 - abs(t), 0.0, 1.0), 2.4);
    gap = smoothstep(0.55, 0.95, 0.5 + 0.5 * sin(a * 1.0 + lr * 5.2 + 4.0));
  } else {
    n1 = fbm(q1, 4);
    // Более мелкая турбулентность с доменным искажением.
    vec3 warp = vec3(
      snoise(q2 * 0.65 + 3.1),
      snoise(q2 * 0.65 + 7.7),
      0.0
    );
    n2 = fbm(q2 + warp * 0.6, 3);
    // Тонкие горячие волокна.
    float threadN = snoise(vec3(cos(a) * 4.6, sin(a) * 4.6, lr * 11.0 + tt * 0.02));
    thread = pow(clamp(1.0 - abs(threadN) * 1.6, 0.0, 1.0), 3.0);
    gap = smoothstep(0.62, 0.9, snoise(vec3(cos(a) * 0.85, sin(a) * 0.85, lr * 5.2 + 4.0)));
  }

  float x = clamp((r - uDiskInner) / (uDiskOuter - uDiskInner), 0.0, 1.0);
  float innerEdge = smoothstep(0.0, 0.022, x);
  float outerEdge = 1.0 - smoothstep(0.60, 1.0, x);
  float rFall = pow(uDiskInner / r, 2.35);

  float clouds = 0.5 + 0.58 * n1 + 0.36 * n2;
  float body = smoothstep(-0.05, 0.72, clouds);
  float lanes = smoothstep(-0.32, 0.38, n1 + 0.22 * n2);
  float density = innerEdge * outerEdge * rFall * body * (0.62 + 0.38 * lanes);

  // Раскалённая внутренняя кромка.
  float hot = pow(clamp(1.0 - x * 1.05, 0.0, 1.0), 3.0) * (0.45 + 0.55 * thread) * (0.72 + 0.28 * body);
  density += innerEdge * outerEdge * hot * 0.62;

  // Широкие тёмные промежутки.
  density *= 1.0 - 0.45 * gap * smoothstep(0.08, 0.35, x);

  // Сюжетный импульс EH-07: волна яркости, бегущая по диску (период ~4 с).
  float sigWave = 0.0;
  if (uSignal > 0.002) {
    float ph = r * 0.62 - uTime * 0.26 + 0.32 * n1;
    float phf = fract(ph) - 0.5;
    sigWave = exp(-phf * phf / 0.014) * uSignal;
    density *= 1.0 + sigWave * 1.05;
  }
  density = max(density, 0.0);

  float tHot = pow(clamp(1.0 - x * 1.1, 0.0, 1.0), 1.25);
  float noiseT = clamp(0.5 + 0.34 * n1 + 0.22 * n2 + 0.12 * thread, 0.0, 1.0);
  float temp = clamp(tHot * (0.78 + 0.38 * noiseT) + 0.035 * thread + sigWave * 0.09, 0.0, 1.0);

  // Доплеровское усиление (приближение: кеплеровская скорость, усилено).
  vec3 pdir = normalize(vec3(pc.x, 0.0, pc.z));
  vec3 vdir = normalize(cross(vec3(0.0, 1.0, 0.0), pdir));
  float beta = clamp(sqrt(0.5 / max(r, 1.7)) * 1.0, 0.0, 0.62);
  float gamma = inversesqrt(max(1.0 - beta * beta, 0.05));
  vec3 nObs = -normalize(rd);
  float mu = dot(vdir, nObs);
  float D = clamp(1.0 / (gamma * (1.0 - beta * mu) + 1e-4), 0.42, 2.3);
  float dop = mix(1.0, D, uDiskDoppler);
  float boost = mix(1.0, pow(dop, 2.7), 0.85);
  float shift = mix(1.0, dop, 0.62);
  float tempShift = clamp(temp * (0.80 + 0.24 * shift) + (shift - 1.0) * 0.17, 0.0, 1.0);

  vec3 col = diskPalette(tempShift);
  float grav = sqrt(max(1.0 - 1.0 / max(r, 1.05), 0.02));
  // 0.285 — откалиброванная экспозиция диска: сохраняем детали и цвета в HDR.
  col *= density * boost * mix(0.62, 1.0, grav) * uDiskBrightness * 0.285;
  alpha = clamp(density * 2.0, 0.0, 1.0);
  return col;
}

// Дешёвая аналитическая дымка для ECO-профиля (1 вызов шума на пересечение).
vec3 hazeAtCrossing(vec3 pc, float pr, float raySlope) {
  float x = clamp((pr - uDiskInner) / (uDiskOuter - uDiskInner), 0.0, 1.0);
  float h = 0.032 + 0.08 * x * (0.72 + 0.5 * (1.0 - x));
  float path = h * 2.5066 / max(raySlope, 0.085);
  float theta = atan(pc.z, pc.x);
  float lr = log(pr);
  float a = diskAngle(pr, theta) * 0.9;
  float n = 0.5 + 0.5 * snoise(vec3(cos(a) * 1.8, sin(a) * 1.8, lr * 3.7 + 2.0));
  float dens = smoothstep(0.2, 0.84, n) * path;
  float tHot = pow(clamp(1.0 - x * 1.05, 0.0, 1.0), 1.25);
  vec3 col = diskPalette(clamp(tHot * (0.65 + 0.3 * n) + 0.035, 0.0, 0.8));
  return col * dens;
}

// Объёмная корона (полный профиль): три слоя шума вдоль луча в гауссовом
// слое над/под плоскостью диска. Толщина растёт с радиусом, как у реальных
// «пухлых» дисков; языки плазмы дают ощущение объёма.
vec3 coronaAtCrossing(vec3 pc, vec3 rd, float pr) {
  float x = clamp((pr - uDiskInner * 0.95) / (uDiskOuter - uDiskInner), 0.0, 1.0);
  float h = 0.028 + 0.105 * pow(x, 1.2) * (0.72 + 0.5 * (1.0 - x));
  float slope = max(abs(rd.y), 0.15);
  float path = h * 2.5066 / max(abs(rd.y), 0.085);
  float accDens = 0.0;
  float nW = 0.0;
  for (int k = -1; k <= 1; k++) {
    float fk = float(k);
    float w = (k == 0) ? 1.0 : 0.72;
    vec3 p = pc + rd * (fk * h * 1.15 / slope);
    float rk = length(p.xz);
    float ak = diskAngle(max(rk, 1.2), atan(p.z, p.x)) * 0.95;
    float n = snoise(vec3(cos(ak) * 1.9, sin(ak) * 1.9, rk * 1.15 + fk * 1.25));
    float n2 = snoise(vec3(cos(ak) * 4.1, sin(ak) * 4.1, rk * 2.4 + fk * 1.9 + 5.0));
    float dk = (0.5 + 0.5 * n) * (0.5 + 0.55 * n2);
    accDens += dk * w;
    nW += n * w;
  }
  accDens /= 2.44;
  nW /= 2.44;
  float dens = smoothstep(0.10, 0.60, accDens);
  float tHot = pow(clamp(1.0 - x * 1.05, 0.0, 1.0), 1.22);
  vec3 col = diskPalette(clamp(tHot * (0.62 + 0.34 * nW) + 0.04, 0.0, 0.86));
  return col * dens * path;
}

// Кольца-ориентиры в плоскости диска (для обсерватории): 1, 1.5, 3 и 6.8 Rs.
void addRingLines(float pr, inout vec3 ringLines, inout vec3 iscoLine) {
  float lh = exp(-pow((pr - 1.0) / 0.03, 2.0));
  float lp = exp(-pow((pr - 1.5) / 0.03, 2.0));
  float li = exp(-pow((pr - 3.0) / 0.036, 2.0));
  float lo = exp(-pow((pr - 6.8) / 0.048, 2.0));
  ringLines += vec3(0.88, 0.94, 1.0) * lh * 0.50
             + vec3(0.32, 0.70, 1.0) * lp * 0.82
             + vec3(1.0, 0.64, 0.26) * li * 0.72
             + vec3(0.80, 0.82, 0.9) * lo * 0.20;
  iscoLine += vec3(1.0, 0.64, 0.26) * li * 0.85;
}

// Сетка на небесной сфере (20° × 20°, жирная каждые 60°). Сэмплируется по
// итоговому направлению луча, поэтому в искривлённом пространстве сетка
// изгибается вокруг тени, а в «плоском» режиме остаётся прямой.
vec3 lensingGrid(vec3 d) {
  float lon = atan(d.z, d.x) * 0.15915494309;
  float lat = asin(clamp(d.y, -1.0, 1.0)) * 0.31830988618;
  vec2 gp = vec2(lon * 18.0, lat * 9.0);
  vec2 fw = fwidth(gp);
  vec2 dl = abs(fract(gp + 0.5) - 0.5) / max(fw, vec2(1e-5));
  float minor = 1.0 - smoothstep(0.3, 1.2, min(dl.x, dl.y));
  vec2 gm = gp / 3.0;
  vec2 dm = abs(fract(gm + 0.5) - 0.5) / max(fwidth(gm), vec2(1e-5));
  float major = 1.0 - smoothstep(0.45, 1.55, min(dm.x, dm.y));
  return vec3(0.25, 0.64, 0.95) * (minor * 0.32 + major * 0.78);
}

// Ускорение геодезической: -1.5 h² x / r⁵ без вызовов pow.
vec3 geoAccel(vec3 p, float h2) {
  float r2 = dot(p, p);
  float invR = inversesqrt(max(r2, 1e-4));
  float invR2 = invR * invR;
  return p * (-1.5 * h2 * invR2 * invR2 * invR);
}

/* ------------------------------------------------------------------ */
/*  Основной проход                                                     */
/* ------------------------------------------------------------------ */

void main() {
  vec2 uv = (gl_FragCoord.xy / uResolution) * 2.0 - 1.0;
  vec3 rd = normalize(
    uCamFwd +
    uCamRight * (uv.x * uTanHalfFov * uAspect) +
    uCamUp * (uv.y * uTanHalfFov)
  );

  vec3 ro = uCamPos;
  float startR = length(ro);
  vec3 crossRV = cross(ro, rd);
  float h0 = length(crossRV);
  bool outgoing = dot(ro, rd) > 0.0;
  bool isFlat = uFlat > 0.5;

  // Подсветка выносок: 1 — фотонное кольцо, 2 — диск, 3 — тень (её подсвечивает CSS).
  float hiRing = 1.0 - step(0.5, abs(uHighlight - 1.0));
  float hiDisk = 1.0 - step(0.5, abs(uHighlight - 2.0));

  vec3 finalDir = rd;
  vec3 diskCol = vec3(0.0);
  vec3 hazeCol = vec3(0.0);
  vec3 jetCol = vec3(0.0);
  vec3 ringLines = vec3(0.0);
  vec3 iscoLine = vec3(0.0);
  float photon = 0.0;
  bool captured = false;

  if (isFlat) {
    // ── «Плоское пространство»: лучи прямые, линзирования нет. ─────────
    // Чёрная сфера горизонта всё ещё заслоняет свет строго позади неё.
    float tca = -dot(ro, rd);
    float d2 = dot(ro, ro) - tca * tca;
    float tSph = 1e9;
    if (d2 < 1.0 && tca > 0.0) {
      float thc = sqrt(max(1.0 - d2, 0.0));
      float t0 = tca - thc;
      if (t0 > 0.0) tSph = t0;
    }
    float tDisk = abs(rd.y) > 1e-4 ? -ro.y / rd.y : -1.0;
    if (tDisk > 0.0 && tDisk < tSph) {
      vec3 pc = ro + rd * tDisk;
      float pr = length(pc.xz);
      if (uDiskBrightness > 0.0001 && pr > uDiskInner && pr < uDiskOuter) {
        float aOut;
        diskCol += sampleDisk(pc, rd, aOut);
        if (uDiskHaze > 0.001) {
          if (uLowCost > 0.5) hazeCol += hazeAtCrossing(pc, pr, abs(rd.y));
          else hazeCol += coronaAtCrossing(pc, rd, pr);
        }
      }
      if (pr > 0.85 && pr < 8.2) {
        addRingLines(pr, ringLines, iscoLine);
      }
    }
    captured = tSph < 1e8;
    finalDir = rd;
  } else if (outgoing) {
    // Луч стартует «от дыры» — интегрировать нечего.
    finalDir = rd;
  } else if (h0 > 24.0) {
    // Слабое поле далеко от дыры: аналитический угол отклонения 2Rs/b.
    vec3 q = ro - dot(ro, rd) * rd;
    float ql = max(length(q), 1e-3);
    float alpha = 2.0 / max(h0, 1e-3);
    finalDir = normalize(rd - alpha * (q / ql));
  } else {
    float h2 = h0 * h0;
    // Выход из интегрирования: как только луч миновал перицентр и удалился
    // на безопасное расстояние, остаточное отклонение мало.
    float escapeR = max(startR * 1.06, 14.0);
    vec3 pos = ro;
    vec3 vel = rd;
    vec3 acc = geoAccel(pos, h2);

    for (int i = 0; i < MAX_STEPS; i++) {
      if (float(i) >= uSteps) break;
      float r = length(pos);
      if (r < 1.0 + 0.012) {
        captured = true;
        break;
      }

      // Крупный шаг в слабом поле, мелкий — у фотонной сферы.
      float dt = clamp(0.092 * r, 0.03, 12.0) * uStepScale;
      if (r < 2.2) {
        dt = min(dt, 0.08 * r * uStepScale + 0.004);
      }

      vec3 nextPos = pos + vel * dt + 0.5 * acc * dt * dt;
      float nr = length(nextPos);
      vec3 nacc = geoAccel(nextPos, h2);
      vec3 nextVel = vel + 0.5 * (acc + nacc) * dt;

      // Пересечение плоскости диска: диск, корона/дымка, кольца-ориентиры.
      if (pos.y * nextPos.y < 0.0) {
        float f = pos.y / (pos.y - nextPos.y);
        vec3 pc = mix(pos, nextPos, f);
        float pr = length(pc.xz);
        vec3 rayAt = normalize(mix(vel, nextVel, f));
        if (uDiskBrightness > 0.0001 && pr > uDiskInner && pr < uDiskOuter) {
          float aOut;
          diskCol += sampleDisk(pc, rayAt, aOut);
        }
        if (uDiskBrightness > 0.0001 && uDiskHaze > 0.001 && pr > uDiskInner * 0.95 && pr < uDiskOuter) {
          if (uLowCost > 0.5) hazeCol += hazeAtCrossing(pc, pr, abs(rayAt.y));
          else hazeCol += coronaAtCrossing(pc, rayAt, pr);
        }
        if (pr > 0.85 && pr < 8.2) {
          addRingLines(pr, ringLines, iscoLine);
        }
      }

      // Релятивистские струи вдоль оси ±y: узкий светящийся конус с
      // турбулентностью, уносящийся наружу.
      if (uJet > 0.001) {
        float ay = abs(pos.y);
        if (ay > 1.05) {
          float jr = length(pos.xz);
          float cone = 0.10 + 0.112 * ay;
          if (jr < cone * 1.7) {
            float prof = exp(-pow(jr / (cone * 0.62), 2.0));
            float tang = atan(pos.z, pos.x);
            float swirl = tang + ay * 0.55;
            float jn = snoise(vec3(cos(swirl) * 1.8, sin(swirl) * 1.8, ay * 1.15 - uTime * 1.25));
            float jn2 = snoise(vec3(cos(swirl) * 3.4, sin(swirl) * 3.4, ay * 2.5 - uTime * 2.1 + 4.0));
            float dens = prof * max(0.0, 0.5 + 0.5 * jn) * (0.55 + 0.45 * jn2);
            dens *= smoothstep(1.05, 2.35, ay) * exp(-ay * 0.085);
            vec3 jc = mix(vec3(0.28, 0.48, 1.0), vec3(0.82, 0.86, 1.0), clamp(0.5 + 0.5 * jn2, 0.0, 1.0));
            jetCol += jc * dens * dt;
          }
        }
      }

      // Накопление свечения вблизи фотонной сферы r = 1.5 Rs.
      // Используется только для вырвавшихся лучей (см. ниже).
      float mr = 0.5 * (r + nr);
      float pd = (mr - 1.5) / 0.062;
      photon += exp(-pd * pd) * dt;

      pos = nextPos;
      vel = nextVel;
      acc = nacc;

      if (nr < 1.0 + 0.012) {
        captured = true;
        break;
      }
      if (nr > escapeR && dot(pos, vel) > 0.0) {
        break;
      }
    }

    if (!captured) finalDir = normalize(vel);
  }

  vec3 col = vec3(0.0);

  if (!captured) {
    vec3 d = normalize(finalDir);

    vec4 neb = vec4(0.0);
    if (uNebula > 0.002) {
      neb = nebulaColor(d);
    }

    // Едва заметный холодный фон глубокого космоса.
    vec3 base = mix(
      vec3(0.0011, 0.0020, 0.0052),
      vec3(0.0024, 0.0034, 0.0080),
      smoothstep(-0.8, 0.9, d.y)
    );
    col = base * (1.0 - neb.a);
    col += neb.rgb;

    if (uGalaxy > 0.002) {
      col += galaxyColorAt(d, uGalaxyDir, uGalaxyRight, uGalaxyUp, uGalaxySize, 0.0) * uGalaxy * (1.0 - neb.a * 0.55);
    }
    // Далёкая галактика строго за дырой → кольцо Эйнштейна и тангенциальные дуги.
    if (uEinGain > 0.002) {
      col += galaxyColorAt(d, uEinDir, uEinRight, uEinUp, uEinSize, 1.0) * uEinGain * (1.0 - neb.a * 0.4);
    }

    float occ = 1.0 - clamp(neb.a * 0.82, 0.0, 0.85);
    if (uStars > 0.002) {
      col += stars(d) * occ;
      if (uCatGain > 0.001) {
        col += catalogStars(d) * occ;
      }
    }

    if (uGrid > 0.001) {
      col += lensingGrid(d) * uGrid;
    }

    // Тонкое свечение фотонного кольца. Важно: только для лучей, которые
    // действительно обогнули фотонную сферу и вырвались наружу. Захваченные
    // лучи не дают вклада — тень остаётся по-настоящему чёрной.
    vec3 ringCol = vec3(1.55, 1.06, 0.62);
    float ringHi = 1.0 + hiRing * (1.7 + 0.9 * sin(uTime * 3.4));
    col += ringCol * min(photon, 3.5) * 0.2 * uRingBrightness * uDiskBrightness * ringHi;
  }

  col += diskCol * (1.0 + hiDisk * (0.30 + 0.10 * sin(uTime * 2.8)));
  col += hazeCol * 0.17 * uDiskHaze * uDiskBrightness;
  col += jetCol * uJet * 0.42;
  if (uRings > 0.5) {
    col += ringLines;
  }
  col += iscoLine * hiDisk * (0.8 + 0.2 * sin(uTime * 2.8));

  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
