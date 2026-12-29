void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  float sum = sampleCell(source,c-ivec2(1,0),false).x + sampleCell(source,c+ivec2(1,0),false).x
            + sampleCell(source,c-ivec2(0,1),false).x + sampleCell(source,c+ivec2(0,1),false).x;
  result = vec4((sum-texelFetch(auxiliary,c,0).x)*0.25);
}
