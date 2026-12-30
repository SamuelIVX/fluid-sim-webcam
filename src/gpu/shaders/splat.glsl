uniform vec4 brush;
uniform vec4 impulse;
void main() {
  // Divide both displacement and radius by N implicitly in their ratio.
  vec2 delta = (gl_FragCoord.xy - 0.5 - brush.xy) / brush.z;
  float weight = exp(-dot(delta, delta));
  result = texelFetch(source,ivec2(gl_FragCoord.xy),0) + impulse*weight;
}
