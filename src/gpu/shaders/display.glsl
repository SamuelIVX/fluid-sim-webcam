void main() {
  vec3 dye = interpolate(uv * vec2(textureSize(source,0)) - 0.5, false).rgb;
  result = vec4(vec3(dot(dye, vec3(1.0/3.0))), 1.0);
}
