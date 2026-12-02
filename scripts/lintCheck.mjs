import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import ts from 'typescript';

const SRC_ROOT = path.resolve(process.cwd(), 'src');
const MAX_PRODUCTION_FILE_LINES = 900;

const SECRET_PATTERNS = [
  { name: 'Google/Gemini API Key', regex: /\bAIzaSy[0-9A-Za-z_-]{20,}\b/ },
  { name: 'OpenAI/DeepSeek-style Secret Key', regex: /\bsk-[A-Za-z0-9]{20,}\b/ },
];

function collectTypeScriptFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTypeScriptFiles(fullPath));
      continue;
    }
    if (
      entry.isFile() &&
      /\.(ts|tsx)$/.test(entry.name) &&
      !entry.name.endsWith('.d.ts')
    ) {
      results.push(fullPath);
    }
  }
  return results;
}

function getLineCol(sourceFile, pos) {
  const lc = sourceFile.getLineAndCharacterOfPosition(pos);
  return { line: lc.line + 1, col: lc.character + 1 };
}

function lintSourceFile(filePath, issues) {
  const relPath = path.relative(process.cwd(), filePath).replaceAll('\\', '/');
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/);
  const isTestFile = relPath.includes('/__tests__/') || /\.test\.(ts|tsx)$/.test(relPath);

  if (!isTestFile && lines.length > MAX_PRODUCTION_FILE_LINES) {
    issues.push(
      `${relPath}:1:1 [max-lines] File has ${lines.length} lines (limit ${MAX_PRODUCTION_FILE_LINES}). Split into cohesive modules.`,
    );
  }

  for (let i = 0; i < lines.length; i += 1) {
    const lineText = lines[i];
    const lineNumber = i + 1;

    if (/eslint-disable/i.test(lineText)) {
      issues.push(`${relPath}:${lineNumber}:1 [no-eslint-disable] Remove eslint-disable directive and resolve underlying cause.`);
    }

    if (/@ts-(ignore|nocheck|expect-error)\b/i.test(lineText)) {
      issues.push(`${relPath}:${lineNumber}:1 [no-ts-suppression] Remove TypeScript suppression comment.`);
    }

    if (!isTestFile) {
      for (const secret of SECRET_PATTERNS) {
        if (secret.regex.test(lineText)) {
          issues.push(`${relPath}:${lineNumber}:1 [no-hardcoded-secrets] Possible hardcoded ${secret.name} detected.`);
        }
      }
    }
  }

  const scriptKind = filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(
    relPath,
    content,
    ts.ScriptTarget.Latest,
    true,
    scriptKind,
  );

  function visit(node) {
    if (node.kind === ts.SyntaxKind.AnyKeyword) {
      const { line, col } = getLineCol(sourceFile, node.getStart(sourceFile));
      issues.push(`${relPath}:${line}:${col} [no-explicit-any] Explicit \`any\` type is prohibited.`);
    }

    if (
      !isTestFile &&
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === 'console' &&
      ['log', 'debug', 'info'].includes(node.expression.name.text)
    ) {
      const { line, col } = getLineCol(sourceFile, node.getStart(sourceFile));
      issues.push(
        `${relPath}:${line}:${col} [no-console-log] Unexpected \`console.${node.expression.name.text}()\` in production code.`,
      );
    }

    if (ts.isDebuggerStatement(node)) {
      const { line, col } = getLineCol(sourceFile, node.getStart(sourceFile));
      issues.push(`${relPath}:${line}:${col} [no-debugger] Remove \`debugger\` statement.`);
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return { relPath, lineCount: lines.length };
}

function main() {
  if (!fs.existsSync(SRC_ROOT)) {
    console.error(`Missing src directory at ${SRC_ROOT}`);
    process.exit(1);
  }

  const files = collectTypeScriptFiles(SRC_ROOT);
  const issues = [];
  const stats = [];

  for (const filePath of files) {
    stats.push(lintSourceFile(filePath, issues));
  }

  stats.sort((a, b) => b.lineCount - a.lineCount);
  const largest = stats[0];

  if (issues.length > 0) {
    console.error(`TraceMind static hygiene check failed (${issues.length} issue(s)):`);
    for (const issue of issues) {
      console.error(`  - ${issue}`);
    }
    process.exit(1);
  }

  console.log(
    `TraceMind lint check passed: ${files.length} files inspected, 0 issues (largest file: ${largest?.relPath ?? 'n/a'} @ ${largest?.lineCount ?? 0} lines).`,
  );
}

main();
