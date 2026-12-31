#version 300 es
// One vertex both writes the next agent and rasterizes its unit deposit.
precision highp float;
precision highp int;
uniform highp sampler2D trail;
uniform uint seed, tick;
uniform int existing;
uniform vec4 motion; // sensor angle, distance, turn, step
uniform vec3 attractor;
layout(location=0) in vec3 agent;
out vec3 moved;
const float tau = 6.28318530718;

uint hashWord(uint x) {
  x ^= x >> 16;
  x *= 0x7feb352du;
  x ^= x >> 15;
  x *= 0x846ca68bu;
  return x ^ (x >> 16);
}
float randomUnit(uint x) { return float(hashWord(x) >> 8) / 16777216.; }
vec2 direction(float a) { return vec2(cos(a),sin(a)); }
// Tiny negative coordinates can round up to n after mod. Keep both paths in [0,n).
vec2 wrapGrid(vec2 position, float n) {
  vec2 p = mod(position, n);
  return mix(p, vec2(0.), greaterThanEqual(p, vec2(n)));
}
float sense(vec2 position, float angle, float n) {
  vec2 p = wrapGrid(position + motion.y * direction(angle), n);
  float value = texelFetch(trail, ivec2(p), 0).r;
  if (attractor.z > 0.) {
    vec2 delta = mod(p - attractor.xy + .5*n, n) - .5*n;
    value += attractor.z / (1. + dot(delta,delta) / (n*n*.01));
  }
  return value;
}
void main() {
  float n = float(textureSize(trail,0).x);
  uint key = hashWord(seed) ^ uint(gl_VertexID);
  vec3 a = agent;
  if (gl_VertexID >= existing)
    a = vec3(randomUnit(key),randomUnit(key ^ 0xabcdef01u),randomUnit(key ^ 0x13579bdfu)) * vec3(n,n,tau);
  float center = sense(a.xy,a.z,n);
  float left = sense(a.xy,a.z+motion.x,n);
  float right = sense(a.xy,a.z-motion.x,n);
  if (max(left,right) > center) {
    bool positive = left > right || (left == right && (hashWord(key ^ hashWord(tick)) & 1u) != 0u);
    a.z += positive ? motion.z : -motion.z;
  }
  moved = vec3(wrapGrid(a.xy + motion.w * direction(a.z), n),mod(a.z,tau));
  gl_Position = vec4((floor(moved.xy)+.5)*2./n-1.,0.,1.);
  gl_PointSize = 1.;
}
