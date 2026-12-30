uniform float a;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec4 sum = sampleCell(source,c-ivec2(1,0),vectorField) + sampleCell(source,c+ivec2(1,0),vectorField)
           + sampleCell(source,c-ivec2(0,1),vectorField) + sampleCell(source,c+ivec2(0,1),vectorField);
  result = (texelFetch(auxiliary,c,0)+a*sum)/(1.0+4.0*a);
}
