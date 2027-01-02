uniform bool fullPrecision;
uniform float dt;
uniform float decay;
void main() {
  vec2 flow = texelFetch(auxiliary, ivec2(gl_FragCoord.xy), 0).xy;
  // Cell space avoids a normalized-coordinate round trip.
  result = interpolate(gl_FragCoord.xy - 0.5 - dt * flow, vectorField) * decay;
  if (vectorField && !fullPrecision) result.xy = halfVelocity(result.xy);
}
