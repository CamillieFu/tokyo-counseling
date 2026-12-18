/**
 * Flags operators flip without a redeploy (05 §3): the SSM parameter in production, read every 30 s;
 * an environment variable locally. Reads are synchronous: the adapter keeps the last value it saw.
 */
export interface RuntimeFlags {
  /** The kill switch (03 §11, layer 8): no model calls at all; every screen points to people. */
  killSwitchOn(): boolean;
}
