// Both species read the previous RG state. A negative sentinel survives until inspection.
uniform bool initialize;
uniform bool inject;
uniform vec4 pulse;
uniform vec4 rates; // Du, Dv, feed, kill

vec2 cell(ivec2 p) { return sampleCell(source, p, false).rg; }

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int n = textureSize(source, 0).x;
  if (initialize) {
    int side = max(1, n / 8);
    ivec2 offset = p - ivec2((n - side) / 2);
    bool central = all(greaterThanEqual(offset, ivec2(0))) && all(lessThan(offset, ivec2(side)));
    result = central ? vec4(0.5, 0.25, 0., 1.) : vec4(1., 0., 0., 1.);
    return;
  }
  vec2 c = cell(p);
  vec2 next = c;
  if (inject) {
    vec2 d = (gl_FragCoord.xy - pulse.xy) / pulse.z;
    float amount = 0.35 * exp(-0.5 * dot(d, d));
    next.y += min(amount, max(0., 0.65 - c.y));
  } else {
    vec2 lap = cell(p + ivec2(1,0)) + cell(p - ivec2(1,0))
             + cell(p + ivec2(0,1)) + cell(p - ivec2(0,1)) - 4. * c;
    float reaction = c.x * c.y * c.y;
    vec2 change = rates.xy * lap + vec2(rates.z * (1. - c.x) - reaction,
                                       reaction - (rates.z + rates.w) * c.y);
    next += 0.25 * change;
  }
  bool invalid = c.x < 0. || any(isnan(next)) || any(isinf(next))
              || any(lessThan(next, vec2(0.))) || any(greaterThan(next, vec2(1.5)));
  result = vec4(invalid ? vec2(-1.) : halfVelocity(next), 0., 1.);
}
