precision highp float;

uniform sampler2D tDiffuse;
uniform vec2  uResolution;
uniform float uTime;
uniform float uExposure;
uniform float uVignette;
uniform float uGrain;
uniform float uChroma;
uniform float uSpeed;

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

void main() {
  vec2 uv = vUv;
  vec2 c = uv - 0.5;
  float r2 = dot(c, c);

  // Хроматическая аберрация только к краям кадра, усиливается в полёте.
  vec2 dir = c * (0.0010 + uChroma * (0.0012 + 0.0018 * uSpeed)) * (0.35 + r2 * 3.2);
  vec3 col;
  col.r = texture2D(tDiffuse, uv - dir).r;
  col.g = texture2D(tDiffuse, uv).g;
  col.b = texture2D(tDiffuse, uv + dir).b;

  col *= uExposure;
  col = aces(col);

  // Мягкое киношное разделение тонов: холодные тени, тёплые света.
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  vec3 shadowTint = col * vec3(0.92, 0.985, 1.08);
  vec3 highTint = col * vec3(1.035, 1.0, 0.955);
  col = mix(shadowTint, col, smoothstep(0.0, 0.22, luma));
  col = mix(col, highTint, smoothstep(0.55, 1.0, luma) * 0.6);
  col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 1.055);

  // Виньетка.
  float vig = smoothstep(1.02, 0.28, length(c * vec2(1.0, 0.94)));
  col *= mix(1.0 - uVignette, 1.0, vig);

  // В sRGB.
  col = linearToSRGB(max(col, 0.0));

  // Плёночное зерно, сильнее в полутонах, и дизеринг против бандинга.
  float g = hash12(gl_FragCoord.xy + fract(uTime) * 371.0) - 0.5;
  float midWeight = 1.0 - abs(clamp(luma * 2.0, 0.0, 1.0) - 0.65);
  col += g * uGrain * (0.55 + 0.45 * midWeight);
  col += (hash12(gl_FragCoord.xy + 19.19) - 0.5) / 255.0;

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
