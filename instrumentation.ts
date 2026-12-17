// Next.js runs this once as the server starts (05 §2). In production it builds the composition root
// right away and exits if the environment guard refuses it, so a misconfigured task never takes
// traffic (src/composition/boot.ts). The Node-only part lives in its own file, as Next requires.

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") await import("./instrumentation-node");
}
