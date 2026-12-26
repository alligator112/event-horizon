// EVENT HORIZON — instanced dust & near stars.
// Каждая частица живёт в «бесконечном» объёме, обёрнутом вокруг виртуальной камеры.
// Квады растягиваются по направлению от центра экрана, создавая ощущение полёта.

attribute vec2 aCorner;
attribute vec3 aSeed;
attribute vec4 aMeta; // x: world size, y: brightness, z: color temp, w: random seed / type

uniform vec3  uCamPos;
uniform vec3  uCamRight;
uniform vec3  uCamUp;
uniform vec3  uCamFwd;
uniform vec3  uBox;
uniform float uTanHalfFov;
uniform float uAspect;
uniform float uViewHeight;
uniform float uTime;
uniform float uDustOpacity;
uniform float uStreak;
uniform float uSizeScale;
uniform float uMaskRadius;
uniform vec2  uMaskCenter; // NDC центра ЧД

varying vec2  vLocal;
varying float vBokeh;
varying float vAlpha;
varying vec3  vColor;

void main() {
  vec2 corner = aCorner;

  // Бесконечное поле: оборачиваем координаты вокруг камеры.
  vec3 local = mod(aSeed * uBox - uCamPos, uBox) - 0.5 * uBox;

  float cz = dot(local, uCamFwd);
  float cx = dot(local, uCamRight);
  float cy = dot(local, uCamUp);

  float tanH = uTanHalfFov;
  // Экранные координаты в «высотно-нормированной» системе (круг остаётся кругом).
  vec2 p = vec2(cx, cy) / (max(cz, 0.001) * tanH);

  float px = aMeta.x * uSizeScale * uViewHeight / (2.0 * max(cz, 0.001) * tanH);
  float pxClamped = min(px, 96.0);

  float fadeNear = smoothstep(0.35, 1.8, cz);
  float fadeBig = 1.0 - smoothstep(42.0, 92.0, px);
  float fadeFar = 1.0 - smoothstep(uBox.z * 0.42, uBox.z * 0.52, cz);
  float alive = step(0.9, cz) * fadeNear * fadeBig * fadeFar;

  // Не даём пыли рисоваться поверх тени чёрной дыры.
  vec2 bhc = vec2(uMaskCenter.x * uAspect, uMaskCenter.y);
  float bdist = length(p - bhc);
  float mask = smoothstep(uMaskRadius * 0.96, uMaskRadius * 1.18, bdist);

  // Растяжение по направлению от центра экрана (звёздные штрихи в полёте).
  // Мелкие звёзды вытягиваются сильнее, крупное боке почти не растягивается.
  vec2 dir = normalize(p + vec2(1e-5));
  float edge = smoothstep(0.05, 0.95, length(p));
  float stretch = uStreak * edge * mix(1.0, 0.22, step(1.5, aMeta.w));
  float lenPx = pxClamped * (1.0 + stretch * 4.4);
  float widPx = pxClamped * (1.0 - 0.22 * stretch);

  float unit = 2.0 / uViewHeight; // одна «высотная» единица в пикселях
  vec2 offset = (dir * corner.x * lenPx + vec2(-dir.y, dir.x) * corner.y * widPx) * unit * 0.5;
  vec2 pFinal = p + offset;
  vec2 ndc = vec2(pFinal.x / uAspect, pFinal.y);

  gl_Position = vec4(ndc, 0.0, 1.0);
  if (cz < 0.5 || alive * mask < 0.002) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }

  float twinkle = 0.84 + 0.16 * sin(uTime * (0.6 + aMeta.w * 0.8) + aSeed.x * 37.0);
  float bokeh = smoothstep(8.0, 30.0, px);

  vLocal = corner;
  vBokeh = bokeh;
  vAlpha = alive * mask * uDustOpacity * aMeta.y * twinkle / (1.0 + stretch * 2.2);

  vec3 cCool = vec3(0.68, 0.81, 1.0);
  vec3 cWarm = vec3(1.0, 0.90, 0.78);
  vec3 cHot = vec3(1.0, 0.64, 0.44);
  vec3 col = mix(cCool, cWarm, smoothstep(0.0, 0.55, aMeta.z));
  col = mix(col, cHot, smoothstep(0.62, 1.0, aMeta.z) * 0.85);
  vColor = col;
}
