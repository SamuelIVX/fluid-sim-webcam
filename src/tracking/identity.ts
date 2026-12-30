// Only two wrists are eligible. Enumerate matches in lexicographic pair order.
import type { Hand, HandFrame, Landmark } from "./types";

type CompleteHand = [Landmark, ...Landmark[]];
type Tracked = Hand & { landmarks: CompleteHand };
type Match = { id: number; index: number };
function matches(previous: Tracked[], current: CompleteHand[]) {
  let best: Match[] = [];
  let cost = Infinity;
  function visit(start: number, chosen: Match[], total: number) {
    if (
      chosen.length > best.length ||
      (chosen.length === best.length && total < cost)
    ) {
      best = chosen;
      cost = total;
    }
    for (const [i, prior] of previous.entries()) {
      if (i < start) continue;
      const wrist = prior.landmarks[0];
      for (const [index, points] of current.entries()) {
        if (chosen.some((pair) => pair.index === index)) continue;
        const next = points[0];
        const distance = Math.hypot(next.x - wrist.x, next.y - wrist.y);
        if (distance <= 0.2)
          visit(i + 1, [...chosen, { id: prior.id, index }], total + distance);
      }
    }
  }
  visit(0, [], 0);
  return best;
}
function complete(points: Landmark[]): points is CompleteHand {
  if (points.length !== 21) return false;
  for (const p of points)
    if (
      !p ||
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y) ||
      !Number.isFinite(p.z)
    )
      return false;
  return true;
}
export class Identities {
  private previous: Tracked[] = [];
  private next = 1;
  private last?: number;
  frame(timestampMs: number, raw: Landmark[][], lost = false): HandFrame {
    const stalled =
      lost || (this.last !== undefined && timestampMs - this.last > 250);
    this.last = timestampMs;
    const valid = raw.filter(complete).slice(0, 2);
    const pairs = matches(stalled ? [] : this.previous, valid);
    const hands = valid.map((landmarks, index) => ({
      landmarks,
      id: pairs.find((p) => p.index === index)?.id ?? this.next++,
    }));
    this.previous = [...hands].sort((a, b) => a.id - b.id);
    return { timestampMs, hands, mirrored: true, stalled };
  }
}
