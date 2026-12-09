// Builds the morning push notification text.
//
// Today's report:
// There were 3 cards with active purchase flags (2 from PC Binder, 1 from Display Case 1).
// 41 tracked cards are currently under $10 (30 from Leader Masterset, 11 from PC Binder)
// ...
// There were 4 cards that changed price buckets - 3 moved to a lower one, 1 moved to a higher one.

export const BUCKETS = [
  { lo: 0, hi: 10, label: 'under $10' },
  { lo: 10, hi: 20, label: 'between $10 and $20' },
  { lo: 20, hi: 30, label: 'between $20 and $30' },
  { lo: 30, hi: 40, label: 'between $30 and $40' },
  { lo: 40, hi: 50, label: 'between $40 and $50' },
  { lo: 50, hi: 100, label: 'between $50 and $100' },
  { lo: 100, hi: Infinity, label: 'over $100' },
];
export const bucketOf = p => BUCKETS.findIndex(b => p >= b.lo && p < b.hi);

const plural = (k, one, many) => (k === 1 ? one : many);

// rows: [{ c: card row, s: stats or null }]; cards marked owned are skipped; s has cur (today), prev (previous check) and buy.
export function buildPush(rows, binders) {
  rows = rows.filter(r => !r.c.owned); // owned cards are left out of the notification entirely
  const order = new Map(binders.map((b, i) => [b.id, i]));
  const nameOf = id => binders.find(b => b.id === id)?.name || 'Other';
  const byBinder = list => {
    const m = new Map();
    for (const { c } of list) m.set(c.binder_id, (m.get(c.binder_id) || 0) + 1);
    return [...m].sort((a, b) => (order.get(a[0]) ?? 99) - (order.get(b[0]) ?? 99)).map(([id, k]) => `${k} from ${nameOf(id)}`).join(', ');
  };
  const priced = rows.filter(r => r.s && r.s.cur != null);
  const buys = priced.filter(r => r.s.buy);
  const lines = ["Today's report:"];

  lines.push(buys.length
    ? `There ${plural(buys.length, 'was 1 card with an active purchase flag', `were ${buys.length} cards with active purchase flags`)} (${byBinder(buys)}).`
    : 'There were no cards with active purchase flags.');

  for (let i = 0; i < BUCKETS.length; i++) {
    const inB = priced.filter(r => bucketOf(r.s.cur) === i), k = inB.length, label = BUCKETS[i].label;
    const now = i === 0 ? 'currently ' : '';
    lines.push(k
      ? `${k} tracked ${plural(k, 'card is', 'cards are')} ${now}${label} (${byBinder(inB)})`
      : `No tracked cards are ${now}${label}`);
  }

  let up = 0, down = 0;
  for (const r of priced) {
    if (r.s.prev == null) continue;
    const a = bucketOf(r.s.prev), b = bucketOf(r.s.cur);
    if (b > a) up++; else if (b < a) down++;
  }
  const moved = up + down;
  lines.push(moved
    ? `There ${plural(moved, 'was 1 card', `were ${moved} cards`)} that changed price buckets - ${down} moved to a lower one, ${up} moved to a higher one.`
    : 'No cards changed price buckets.');

  const unpriced = rows.length - priced.length;
  if (unpriced) lines.push(`(${unpriced} tracked ${plural(unpriced, 'card has', 'cards have')} no price yet.)`);

  const title = buys.length ? `OP Tracker: ${buys.length} purchase ${plural(buys.length, 'flag', 'flags')}` : 'OP Tracker: no purchase flags';
  return { title, lines, summary: lines[1], buckets: { up, down } };
}
