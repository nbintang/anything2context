import { expect, it } from "vitest";
import { scanSecrets } from "../src/index.js";

it("reports credential locations across frontmatter and Markdown without values", () => {
  const input = [
    "---",
    '  "api_key": "synthetic-value"',
    "---",
    "```text",
    `  Bearer ghp_${"A".repeat(36)}`,
    "-----BEGIN OPENSSH PRIVATE KEY-----",
    "```",
  ].join("\r\n");

  expect(scanSecrets(input)).toEqual([
    { rule: "credential-assignment", line: 2, column: 4 },
    { rule: "provider-token", line: 5, column: 10 },
    { rule: "private-key", line: 6, column: 1 },
  ]);
});

it("ignores common placeholders, environment references, and public keys", () => {
  const input = [
    "API_KEY=${API_KEY}",
    "password: <password>",
    '  token: "[REDACTED]"',
    "export TOKEN=process.env.TOKEN",
    "MY_API_KEY=YOUR_API_KEY",
    "-----BEGIN PUBLIC KEY-----",
    "Never hardcode credentials or API keys.",
  ].join("\n");

  expect(scanSecrets(input)).toEqual([]);
});

it("reports multiple occurrences on the same line in source order", () => {
  const input = `password=synthetic ${"sk-proj-" + "A".repeat(32)} token='demo value'`;

  expect(scanSecrets(input)).toEqual([
    { rule: "credential-assignment", line: 1, column: 1 },
    { rule: "provider-token", line: 1, column: 20 },
    { rule: "credential-assignment", line: 1, column: 61 },
  ]);
});

it("recognizes TypeScript config examples without exempting literal credentials", () => {
  const input = [
    "```typescript",
    "  DB_PASSWORD: Joi.string().required(),",
    "  JWT_SECRET: Joi.string().min(32).required(),",
    "  password: config.get('database.password'),",
    "  password: string;",
    "  password: 'string',",
    "  JWT_SECRET: Joi.string().default('local-test-value').required(),",
    "  password: config.get('database.password') || 'local-test-value',",
    "```",
    "password: string;",
  ].join("\n");

  expect(scanSecrets(input).map(({ line }) => line)).toEqual([6, 7, 8, 10]);
});
