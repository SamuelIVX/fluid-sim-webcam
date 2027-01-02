// Interior velocity uses reflected normal components at solid walls.
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  float dx = sampleCell(source,c+ivec2(1,0),true).y - sampleCell(source,c-ivec2(1,0),true).y;
  float dy = sampleCell(source,c+ivec2(0,1),true).x - sampleCell(source,c-ivec2(0,1),true).x;
  result = vec4(0.5 * (dx - dy));
}
