uniform bool fullPrecision;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  float dx = sampleCell(auxiliary,c+ivec2(1,0),false).x - sampleCell(auxiliary,c-ivec2(1,0),false).x;
  float dy = sampleCell(auxiliary,c+ivec2(0,1),false).x - sampleCell(auxiliary,c-ivec2(0,1),false).x;
  result = vec4(texelFetch(source,c,0).xy - 0.5*vec2(dx,dy),0,1);
  if (!fullPrecision) result.xy = halfVelocity(result.xy);
}
