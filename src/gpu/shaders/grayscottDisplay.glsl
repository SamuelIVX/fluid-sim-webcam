// Interpolate concentrations before applying the color ramp.
void main() {
  float v = interpolate(uv * vec2(textureSize(source,0)) - 0.5, false).g;
  vec3 low = mix(vec3(0.025,0.045,0.115), vec3(0.19,0.86,0.87), smoothstep(0.01,0.23,v));
  result = vec4(mix(low, vec3(1.,0.83,0.45), smoothstep(0.23,0.45,v)),1.);
}
