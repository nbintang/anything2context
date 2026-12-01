const privateKey = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g;
const providerToken =
  /\b(?:gh[pousr]_[a-zA-Z0-9]{36}|github_pat_[a-zA-Z0-9_]{82}|sk-(?:proj|svcacct|admin|ant-api03|ant-admin01)-[a-zA-Z0-9_-]{32,})(?![\w-])/g;

// shortcut: literal values on one line, extend when multiline credentials need coverage.
const assignment =
  /(?<![\w.-])(?:[\w.-]+[_-])?(?:api[_-]?key|(?:access|auth|refresh)[_-]?token|client[_-]?secret|secret[_-]?access[_-]?key|password|passwd|secret|token)["']?[ \t]*[:=][ \t]*(?:"([^"]*)"|'([^']*)'|([^\s"'`,;#]+))/gi;
const placeholder =
  /^(?:\$\{[^}]+\}|\$\w+|process\.env\.\w+|<[^>]+>|\[redacted\]|redacted|changeme|replace_me|your[_-][\w-]+|\*+)$/i;

export interface SecretFinding {
  readonly rule: "private-key" | "provider-token" | "credential-assignment";
  readonly line: number;
  readonly column: number;
}

export function scanSecrets(text: string): SecretFinding[] {
  const findings: SecretFinding[] = [];

  for (const [index, line] of text.split(/\r\n|\n|\r/).entries()) {
    const lineNumber = index + 1;

    for (const match of line.matchAll(privateKey)) {
      findings.push({
        rule: "private-key",
        line: lineNumber,
        column: match.index + 1,
      });
    }
    for (const match of line.matchAll(providerToken)) {
      findings.push({
        rule: "provider-token",
        line: lineNumber,
        column: match.index + 1,
      });
    }
    for (const match of line.matchAll(assignment)) {
      const value = (match[1] ?? match[2] ?? match[3] ?? "").trim();
      if (!value || placeholder.test(value)) continue;
      findings.push({
        rule: "credential-assignment",
        line: lineNumber,
        column: match.index + 1,
      });
    }
  }

  return findings.sort(
    (left, right) => left.line - right.line || left.column - right.column,
  );
}
