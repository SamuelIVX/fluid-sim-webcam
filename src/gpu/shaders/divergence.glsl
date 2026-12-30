void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  float dx = sampleCell(source,c+ivec2(1,0),true).x - sampleCell(source,c-ivec2(1,0),true).x;
  float dy = sampleCell(source,c+ivec2(0,1),true).y - sampleCell(source,c-ivec2(0,1),true).y;
  result = vec4((dx+dy)*0.5);
}
