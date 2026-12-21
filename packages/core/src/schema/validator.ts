import { z } from "zod";

// Browser validators must skip the eval capability probe under the dashboard CSP.
if (typeof window !== "undefined") z.config({ jitless: true });

export { z };
