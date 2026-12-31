// Wrap neighbors on the same torus as the agents. Weight the exact count only once.
uniform float deposit, diffuse, decay;
float combined(ivec2 p) {
  ivec2 size = textureSize(source,0);
  p = (p + size) % size;
  return texelFetch(source,p,0).r + deposit * texelFetch(auxiliary,p,0).r;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float sum = 0.;
  for(int y=-1; y<=1; ++y)
    for(int x=-1; x<=1; ++x)
      sum += combined(p+ivec2(x,y));
  result = vec4(decay * mix(combined(p),sum/9.,diffuse),0.,0.,1.);
}
