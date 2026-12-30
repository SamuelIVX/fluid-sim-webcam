void main() {
  vec3 dye = interpolate(uv * vec2(textureSize(source,0)) - 0.5, false).rgb;
  result = vec4(dye, 1.0);
}
