// Keep branches visible across swarm densities.
uniform float exposure;
void main() {
  float v = interpolate(uv * vec2(textureSize(source,0)) - .5,false).r * exposure;
  vec3 low = mix(vec3(.022,.035,.092),vec3(.37,.28,.84),smoothstep(.0,.7,v));
  vec3 high = mix(vec3(.25,.93,.75),vec3(1.,.96,.69),smoothstep(2.,6.,v));
  result = vec4(mix(low,high,smoothstep(.7,2.,v)),1.);
}
