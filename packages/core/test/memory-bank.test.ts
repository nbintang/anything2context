import { expect, it } from "vitest";
import { inspectMemoryBank, memoryBankDraft } from "../src/index.js";
it("preserves authored text, distinguishes five statuses and reopens changed evidence", () => {
  const fact = { path: "package.json", digest: "a".repeat(64), valid: true };
  const body =
    memoryBankDraft("Authored", [fact], {
      action: "intentional",
      path: fact.path,
    }) + "Suffix";
  const inspect = (facts: (typeof fact)[], text = body) =>
    inspectMemoryBank(text, facts).findings[0];
  expect(inspect([fact])).toMatchObject({
    status: "Valid",
    decision: "intentional",
  });
  expect(inspect([{ ...fact, digest: "b".repeat(64) }])).toMatchObject({
    status: "Outdated",
    decision: undefined,
  });
  expect(inspect([])?.status).toBe("Missing");
  expect(inspect([{ ...fact, valid: false }])?.status).toBe("Invalid");
  expect(inspect([fact], body + body)?.status).toBe("Conflict");
  expect(memoryBankDraft(body, [fact])).toBe(body);
});
