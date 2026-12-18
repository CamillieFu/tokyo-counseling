import { z } from "zod";

// Under the pages' strict CSP, zod's one-time `new Function` probe is reported as a violation even
// though zod catches it; jitless skips the probe. Imported by the browser's parsers only, so the
// server keeps zod's faster compiled parsing.
z.config({ jitless: true });
