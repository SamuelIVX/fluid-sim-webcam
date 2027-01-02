// Curl magnitude uses scalar edge copying. The force retains the curl sign.
uniform float gain;
float magnitude(ivec2 c) {
  return abs(sampleCell(auxiliary, c, false).r);
}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec2 g = 0.5 * vec2(
    magnitude(c+ivec2(1,0)) - magnitude(c-ivec2(1,0)),
    magnitude(c+ivec2(0,1)) - magnitude(c-ivec2(0,1)));
  vec2 n = g / max(length(g), 0.000001);
  float w = texelFetch(auxiliary, c, 0).r;
  vec2 v = texelFetch(source, c, 0).xy + gain * w * vec2(n.y, -n.x);
  result = vec4(v, 0.0, 0.0);
}
