#version 300 es
// Fit the tree without stretching it on rectangular targets.
layout(location=0) in vec2 point;
uniform vec4 view;
out float height;
void main() {
  vec2 p = (point - view.xy) * view.zw;
  gl_Position = vec4(p,0.,1.);
  height = .5 + .5*p.y;
}
