precision highp float;

varying vec2  vLocal;
varying float vBokeh;
varying float vAlpha;
varying vec3  vColor;

void main() {
  float r = length(vLocal);
  if (r > 1.0) discard;

  // Чёткая звёздная точка.
  float sharp = exp(-r * r * 5.2) * (1.0 - smoothstep(0.6, 1.0, r));
  // Очень мягкое боке без жёсткой границы — просто расфокусированный свет.
  float soft = exp(-r * r * 3.4) * (1.0 - smoothstep(0.55, 1.0, r));
  float shape = mix(sharp, soft * 0.82, vBokeh);
  // Лёгкое яркое ядро (у боке — едва заметное).
  shape += exp(-r * r * 20.0) * 0.26 * (1.0 - vBokeh * 0.8);

  // Затухание к краям растянутых штрихов.
  shape *= 1.0 - 0.4 * smoothstep(0.45, 1.0, abs(vLocal.x)) * smoothstep(0.5, 1.0, vLocal.x * vLocal.x + vLocal.y * vLocal.y);

  vec3 col = vColor * shape * vAlpha * 1.7;
  gl_FragColor = vec4(col, 1.0);
}
