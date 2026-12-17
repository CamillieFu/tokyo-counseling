/** How much of today's AI budget this instance has used (0 = none, 1 = all), for the slowdown (06 §8). */
export interface SpendStatus {
  shareUsedToday(): number;
}
