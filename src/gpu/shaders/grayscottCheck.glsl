// Reduce each 8x8 tile to a flag so the host never downloads the full field.
void main() {
  ivec2 base = ivec2(gl_FragCoord.xy) * 8;
  ivec2 size = textureSize(source,0);
  float failed = 0.;
  for (int y=0; y<8; ++y) for (int x=0; x<8; ++x) {
    ivec2 p = base + ivec2(x,y);
    if (all(lessThan(p,size)) && texelFetch(source,p,0).r < 0.) failed = 1.;
  }
  result = vec4(failed);
}
