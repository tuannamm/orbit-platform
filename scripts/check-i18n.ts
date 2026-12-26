import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const vietnamese = /[\u00c0-\u1ef9\u0110\u0111]/u;
export type Finding = { file: string; line: number; text: string };
export function findVietnamese(root = "src"): Finding[] {
  const findings: Finding[] = [];
  function walk(directory: string) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) { walk(file); continue; }
      // Test fixtures contain user data. Comments never reach the interface.
      if (!/\.tsx?$/.test(file) || /\.(test|db)\.ts$/.test(file) || file === path.join(root, "lib/i18n/vi.ts")) continue;
      const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
      function visit(node: ts.Node) {
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node) || ts.isJsxText(node)) {
          const text = ts.isTemplateExpression(node) ? node.getText(source) : node.text;
          if (vietnamese.test(text)) {
            const start = node.getStart(source);
            findings.push({ file, line: source.getLineAndCharacterOfPosition(start).line + 1, text: text.trim().replace(/\s+/g, " ") });
          }
          // Report a template once, including its nested conditional text.
          if (ts.isTemplateExpression(node)) return;
        }
        ts.forEachChild(node, visit);
      }
      visit(source);
    }
  }
  walk(root);
  return findings;
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const findings = findVietnamese();
  if (process.argv.includes("--json")) console.log(JSON.stringify(findings, null, 2));
  else {
    for (const finding of findings) console.log(`${finding.file}:${finding.line}: ${finding.text}`);
    console.log(`${findings.length} Vietnamese texts remaining in production source outside vi.ts.`);
  }
  process.exitCode = findings.length ? 1 : 0;
}
