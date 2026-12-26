// EVENT HORIZON — fullscreen ray-marched universe.
// Геометрия — обычный полноэкранный quad; вершина сразу пишется в clip-space.
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
