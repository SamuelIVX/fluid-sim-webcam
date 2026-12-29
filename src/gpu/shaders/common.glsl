#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 result;
uniform sampler2D source;
uniform sampler2D auxiliary;
uniform bool vectorField;

// Coordinates refer to zero-based interior cells. Mirror only the normal component.
vec4 sampleCell(sampler2D field, ivec2 cell, bool velocity) {
  ivec2 last = textureSize(field, 0) - 1;
  ivec2 inside = clamp(cell, ivec2(0), last);
  vec4 value = texelFetch(field, inside, 0);
  if (velocity) {
    if (all(notEqual(cell, inside))) return vec4(0.0);
    if (cell.x != inside.x) value.x = -value.x;
    if (cell.y != inside.y) value.y = -value.y;
  }
  return value;
}
vec4 interpolate(vec2 coord, bool velocity) {
  vec2 p = clamp(coord, vec2(-0.5), vec2(textureSize(source, 0)) - 0.5);
  ivec2 c = ivec2(floor(p));
  vec2 t = fract(p);
  return mix(
    mix(sampleCell(source,c,velocity), sampleCell(source,c+ivec2(1,0),velocity), t.x),
    mix(sampleCell(source,c+ivec2(0,1),velocity), sampleCell(source,c+ivec2(1,1),velocity), t.x),
    t.y);
}

// Metal may truncate half-float render target writes. Round velocity explicitly.
vec2 halfVelocity(vec2 v) {
  return unpackHalf2x16(packHalf2x16(v));
}
