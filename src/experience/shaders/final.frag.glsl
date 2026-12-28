precision highp float;

uniform sampler2D tDiffuse;
uniform vec2  uResolution;
uniform vec2  uTexel;
uniform float uTime;
uniform float uExposure;
uniform float uVignette;
uniform float uGrain;
uniform float uChroma;
uniform float uSpeed;
uniform float uSharpen;
uniform float uZoomBlur;
uniform float uAnamorph;
uniform vec3  uTint;
uniform float uContrast;
uniform float uSat;

varying vec2 vUv;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// ACES filmic approximation (Narkowicz).
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

vec3 linearToSRGB(vec3 c) {
  return mix(
    1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055,
    12.92 * c,
    step(c, vec3(0.0031308))
  );
}

vec3 chromaSample(vec2 uv, vec2 dir) {
  return vec3(
    texture2D(tDiffuse, uv - dir).r,
    texture2D(tDiffuse, uv).g,
    texture2D(tDiffuse, uv + dir).b
  );
}

void main() {
  vec2 uv = vUv;
  vec2 c = uv - 0.5;
  float r2 = dot(c, c);

  // Хроматическая аберрация только к краям кадра, усиливается в полёте.
  vec2 ca = c * (0.0010 + uChroma * (0.0012 + 0.0018 * uSpeed)) * (0.35 + r2 * 3.2);
  vec3 col = chromaSample(uv, ca);

  // Радиальный смаз при быстрой прокрутке (motion blur по скорости).
  if (uZoomBlur > 0.0008) {
    vec3 acc = col;
    for (int i = 1; i <= 5; i++) {
      float t = float(i) / 5.0;
      acc += texture2D(tDiffuse, uv - c * uZoomBlur * t).rgb;
    }
    col = acc / 6.0;
  }

  // Контрастно-адаптивное повышение резкости (лёгкий CAS-подобный фильтр):
  // возвращает «хрусткость» кадру, который рендерился в пониженном разрешении.
  if (uSharpen > 0.001) {
    vec3 n = texture2D(tDiffuse, uv + vec2(uTexel.x, 0.0)).rgb
           + texture2D(tDiffuse, uv - vec2(uTexel.x, 0.0)).rgb
           + texture2D(tDiffuse, uv + vec2(0.0, uTexel.y)).rgb
           + texture2D(tDiffuse, uv - vec2(0.0, uTexel.y)).rgb;
    vec3 sharpened = col + uSharpen * (col - 0.25 * n);
    col = max(mix(col, sharpened, 0.9), vec3(0.0));
  }

  // Мягкие горизонтальные (анаморфные) блики от самых ярких источников.
  if (uAnamorph > 0.001) {
    float sx = uTexel.x;
    vec3 streak = vec3(0.0);
    for (int i = 1; i <= 4; i++) {
      float o = float(i * i) * 3.4 * sx;
      float w = 1.0 / float(i);
      vec3 a = texture2D(tDiffuse, uv + vec2(o, 0.0)).rgb;
      vec3 b = texture2D(tDiffuse, uv - vec2(o, 0.0)).rgb;
      streak += (max(a - vec3(1.25), vec3(0.0)) + max(b - vec3(1.25), vec3(0.0))) * w;
    }
    col += vec3(0.42, 0.62, 1.0) * streak * uAnamorph * 0.30;
  }

  // Цветокоррекция по главам и экспозиция (HDR-линейное пространство).
  col = max(col, vec3(0.0)) * uTint * uExposure;
  col = aces(col);

  // Насыщенность и контраст (пивот — средний серый линейного пространства).
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(luma), col, uSat);
  col = clamp((col - 0.18) * uContrast + 0.18, 0.0, 1.0);

  // Мягкое киношное разделение тонов: холодные тени, тёплые света.
  luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  vec3 shadowTint = col * vec3(0.92, 0.985, 1.08);
  vec3 highTint = col * vec3(1.035, 1.0, 0.955);
  col = mix(shadowTint, col, smoothstep(0.0, 0.22, luma));
  col = mix(col, highTint, smoothstep(0.55, 1.0, luma) * 0.6);

  // Виньетка.
  float vig = smoothstep(1.02, 0.28, length(c * vec2(1.0, 0.94)));
  col *= mix(1.0 - uVignette, 1.0, vig);

  // В sRGB.
  col = linearToSRGB(clamp(col, 0.0, 1.0));

  // Плёночное зерно, сильнее в полутонах, и дизеринг против бандинга.
  float g = hash12(gl_FragCoord.xy + fract(uTime) * 371.0) - 0.5;
  float midWeight = 1.0 - abs(clamp(luma * 2.0, 0.0, 1.0) - 0.65);
  col += g * uGrain * (0.55 + 0.45 * midWeight);
  col += (hash12(gl_FragCoord.xy + 19.19) - 0.5) / 255.0;

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
