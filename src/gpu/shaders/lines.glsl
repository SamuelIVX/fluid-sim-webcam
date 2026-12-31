#version 300 es
precision highp float;
in float height;
out vec4 result;
void main() {
  vec3 stem = mix(vec3(.22,.65,.87), vec3(.35,.96,.73), smoothstep(.0,.55,height));
  result = vec4(mix(stem,vec3(1.,.88,.49),smoothstep(.55,.95,height)),1.);
}
