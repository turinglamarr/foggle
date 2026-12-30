import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const SOURCE_ROOTS = [
  'packages/core/src',
  'packages/web/src',
  'packages/react/src',
  'packages/audit/src',
  'packages/a2ui-cards/src',
  'demo/src',
  'dashboard/src',
  'scripts',
]

const SOURCE_EXTENSIONS = /\.(?:ts|tsx|mjs)$/
const EXCLUDED_FILES = /(?:\.d\.(?:ts|mts)|\.test\.(?:ts|tsx|mjs))$/

const ASSIGN_OPS = new Set([
  ts.SyntaxKind.EqualsToken,
  ts.SyntaxKind.PlusEqualsToken,
  ts.SyntaxKind.MinusEqualsToken,
  ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.SlashEqualsToken,
  ts.SyntaxKind.PercentEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
])

const MUTATING_METHODS = new Set([
  'push',
  'pop',
  'shift',
  'unshift',
  'splice',
  'sort',
  'reverse',
  'fill',
  'copyWithin',
])

const COMMENT_KINDS = new Set([
  ts.SyntaxKind.SingleLineCommentTrivia,
  ts.SyntaxKind.MultiLineCommentTrivia,
])

const SUPPRESSION_DIRECTIVE = /^(?:eslint-disable(?:-next-line|-line)?|biome-ignore|@ts-ignore|@ts-expect-error|@ts-nocheck)\b/

const TRANSPARENT_WRAPPERS = new Set([
  ts.SyntaxKind.ParenthesizedExpression,
  ts.SyntaxKind.NonNullExpression,
  ts.SyntaxKind.AsExpression,
  ts.SyntaxKind.TypeAssertionExpression,
  ts.SyntaxKind.SatisfiesExpression,
])

const EMPTY_SCOPE = Object.freeze({ params: new Set(), aliases: new Map() })

function isSourceFile(name) {
  return SOURCE_EXTENSIONS.test(name) && !EXCLUDED_FILES.test(name)
}

function walkSourceFiles(dir) {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return walkSourceFiles(full)
    return isSourceFile(entry.name) ? [full] : []
  })
}

function childrenOf(node, sf) {
  return node.getChildren(sf)
}

/** Root identifier of an access chain such as `a.b[0]!`, or null. */
function rootIdentifier(expr) {
  const current = unwrap(expr)
  if (ts.isIdentifier(current)) return current.text
  if (
    ts.isPropertyAccessExpression(current) ||
    ts.isElementAccessExpression(current)
  ) {
    return rootIdentifier(current.expression)
  }
  return null
}

function unwrap(expr) {
  if (TRANSPARENT_WRAPPERS.has(expr.kind)) return unwrap(expr.expression)
  return expr
}

function bindingNames(name) {
  if (ts.isIdentifier(name)) return [name.text]
  if (!ts.isObjectBindingPattern(name) && !ts.isArrayBindingPattern(name)) return []
  return name.elements.flatMap((element) =>
    ts.isBindingElement(element) ? bindingNames(element.name) : [],
  )
}

function enterFunction(fnNode, scope) {
  const names = fnNode.parameters.flatMap((param) => bindingNames(param.name))
  return { params: new Set([...scope.params, ...names]), aliases: new Map() }
}

/** Parameter a name refers to: itself when it is a parameter, else its alias target. */
function parameterFor(name, scope) {
  if (name === null) return null
  if (scope.params.has(name)) return name
  return scope.aliases.get(name) ?? null
}

function aliasTarget(node, scope) {
  if (!ts.isVariableDeclaration(node) || !ts.isIdentifier(node.name) || !node.initializer) return null
  const target = parameterFor(rootIdentifier(node.initializer), scope)
  return target === null ? null : { alias: node.name.text, target }
}

function withAliases(node, scope, sf) {
  const own = aliasTarget(node, scope)
  const declared = own === null ? [] : [[own.alias, own.target]]
  const inner = childrenOf(node, sf).flatMap((child) => collectAliases(child, scope, sf))
  return [...declared, ...inner]
}

function collectAliases(node, scope, sf) {
  if (ts.isFunctionLike(node) || isNestedScope(node)) return []
  return withAliases(node, scope, sf)
}

/** Scope after a statement runs: aliases declared by it stay visible to later siblings. */
function scopeAfter(statement, scope, sf) {
  const added = collectAliases(statement, scope, sf)
  if (added.length === 0) return scope
  return { params: scope.params, aliases: new Map([...scope.aliases, ...added]) }
}

function isNestedScope(node) {
  return ts.isBlock(node) || ts.isCaseClause(node) || ts.isDefaultClause(node)
}

function isStatementList(node) {
  return ts.isSourceFile(node) || ts.isBlock(node) || ts.isSyntaxList(node) || ts.isModuleBlock(node) || ts.isCaseOrDefaultClause(node)
}

function readScannedToken(scanner) {
  const kind = scanner.scan()
  return { kind, text: scanner.getTokenText(), pos: scanner.getTokenPos() }
}

function* tokensFromScanner(scanner) {
  while (true) {
    const token = readScannedToken(scanner)
    if (token.kind === ts.SyntaxKind.EndOfFileToken) return
    yield token
  }
}

function scanTokens(scanner) {
  return [...tokensFromScanner(scanner)]
}

function directiveInCommentLine(line) {
  const body = line.replace(/^[\s*/]+/, '')
  const match = SUPPRESSION_DIRECTIVE.exec(body)
  return match === null ? [] : [match[0]]
}

function commentDirectives(comment) {
  return comment.text.split('\n').flatMap((line, index) =>
    directiveInCommentLine(line).map((directive) => ({ pos: comment.pos, lineOffset: index, directive })),
  )
}

function checkSuppressions(filePath, sf, text) {
  const variant = filePath.endsWith('.tsx') || filePath.endsWith('.jsx')
    ? ts.LanguageVariant.JSX
    : ts.LanguageVariant.Standard
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, variant, text)
  const comments = scanTokens(scanner).filter((token) => COMMENT_KINDS.has(token.kind))
  return comments.flatMap(commentDirectives).map(({ pos, lineOffset, directive }) => ({
    file: filePath,
    line: sf.getLineAndCharacterOfPosition(pos).line + 1 + lineOffset,
    rule: 'no-lint-suppression',
    message: `Avoid "${directive}" in comments. Fix the underlying issue instead of suppressing checks.`,
  }))
}

function extendsAllowedClass(node) {
  const heritage = node.heritageClauses ?? []
  return heritage.some(
    (clause) =>
      clause.token === ts.SyntaxKind.ExtendsKeyword &&
      clause.types.some(
        (type) =>
          ts.isIdentifier(type.expression) &&
          (type.expression.text === 'Error' ||
            type.expression.text === 'LitElement' ||
            type.expression.text === 'FoggleCardBase'),
      ),
  )
}

function isNeverType(type) {
  return type !== undefined && type.kind === ts.SyntaxKind.NeverKeyword
}

function isNeverCheck(node) {
  if (ts.isVariableDeclaration(node) || ts.isParameter(node)) return isNeverType(node.type)
  if (ts.isSatisfiesExpression(node)) {
    return isNeverType(node.type)
  }
  return false
}

function containsNeverCheck(node, sf) {
  if (isNeverCheck(node)) return true
  return childrenOf(node, sf).some((child) => containsNeverCheck(child, sf))
}

function switchHasNeverDefault(node, sf) {
  const defaults = node.caseBlock.clauses.filter(ts.isDefaultClause)
  return defaults.some((clause) => containsNeverCheck(clause, sf))
}

function mutatingCallTarget(node) {
  if (!ts.isCallExpression(node)) return null
  const callee = unwrap(node.expression)
  if (!ts.isPropertyAccessExpression(callee)) return objectAssignTarget(node, callee)
  if (MUTATING_METHODS.has(callee.name.text)) {
    return { root: rootIdentifier(callee.expression), what: `.${callee.name.text}()` }
  }
  return objectAssignTarget(node, callee)
}

function objectAssignTarget(node, callee) {
  if (!ts.isPropertyAccessExpression(callee)) return null
  if (!ts.isIdentifier(callee.expression) || callee.expression.text !== 'Object') return null
  if (callee.name.text !== 'assign' || node.arguments.length === 0) return null
  return { root: rootIdentifier(node.arguments[0]), what: 'Object.assign()' }
}

function incrementTarget(node) {
  const isIncrement =
    (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
    (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)
  if (!isIncrement) return null
  return { root: rootIdentifier(node.operand), what: '++/--' }
}

function assignmentTarget(node) {
  if (!ts.isBinaryExpression(node) || !ASSIGN_OPS.has(node.operatorToken.kind)) return null
  return { root: rootIdentifier(node.left), what: 'assignment' }
}

function paramMutations(node, scope) {
  return [assignmentTarget(node), incrementTarget(node), mutatingCallTarget(node)]
    .filter((candidate) => candidate !== null)
    .map((candidate) => ({ ...candidate, param: parameterFor(candidate.root, scope) }))
    .filter((candidate) => candidate.param !== null)
}

/**
 * Checks a single TypeScript/TSX/JS source file against the repo's standing code rules.
 * Returns an array of { file, line, rule, message } violations.
 */
export function checkSource(filePath, text) {
  const kind = filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, kind)
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
  const violation = (node, rule, message) => ({ file: filePath, line: lineOf(node), rule, message })

  function nestedIfViolation(node, ifDepth) {
    if (!ts.isIfStatement(node) || ifDepth === 0) return []
    return [violation(node, 'no-nested-if', 'Nested if statement. Use early returns, guard clauses, or extract a helper.')]
  }

  function visitIf(node, ctx) {
    const elseDepth = node.elseStatement && ts.isIfStatement(node.elseStatement)
      ? ctx.ifDepth
      : ctx.ifDepth + 1
    const elseVisits = node.elseStatement
      ? visit(node.elseStatement, { ...ctx, ifDepth: elseDepth })
      : []
    return [
      ...nestedIfViolation(node, ctx.ifDepth),
      ...visit(node.expression, ctx),
      ...visit(node.thenStatement, { ...ctx, ifDepth: ctx.ifDepth + 1 }),
      ...elseVisits,
    ]
  }

  function nodeViolations(node, ctx) {
    const paramHits = paramMutations(node, ctx.scope).map((hit) =>
      violation(node, 'no-param-mutation', `Parameter "${hit.param}" is mutated (${hit.what}). Return a new value instead of mutating arguments.`),
    )
    const deleteHits = ts.isDeleteExpression(node)
      ? [violation(node, 'no-delete-operator', 'Avoid the delete operator. Construct a new object without the omitted key.')]
      : []
    const anyHits = node.kind === ts.SyntaxKind.AnyKeyword
      ? [violation(node, 'no-explicit-any', 'Avoid explicit any. Use unknown with narrowing or a concrete type.')]
      : []
    const isClass = ts.isClassDeclaration(node) || ts.isClassExpression(node)
    const classHits = isClass && !extendsAllowedClass(node)
      ? [violation(node, 'no-classes', 'Prefer pure functions and plain objects over classes (classes extending Error or LitElement are allowed).')]
      : []
    const switchHits = ts.isSwitchStatement(node) && !switchHasNeverDefault(node, sf)
      ? [violation(node, 'exhaustive-switch', 'Switch default must contain a never check, e.g. `const exhaustive: never = value`.')]
      : []
    return [...paramHits, ...deleteHits, ...anyHits, ...classHits, ...switchHits]
  }

  function visitSequence(children, ctx) {
    return children.reduce(
      (acc, child) => ({
        found: [...acc.found, ...visit(child, { ...ctx, scope: acc.scope })],
        scope: scopeAfter(child, acc.scope, sf),
      }),
      { found: [], scope: ctx.scope },
    ).found
  }

  function visit(node, ctx) {
    if (ts.isIfStatement(node)) return visitIf(node, ctx)
    const scope = ts.isFunctionLike(node) ? enterFunction(node, ctx.scope) : ctx.scope
    const childCtx = {
      ifDepth: ts.isFunctionLike(node) ? 0 : ctx.ifDepth,
      scope,
    }
    const children = childrenOf(node, sf)
    const childVisits = isStatementList(node)
      ? visitSequence(children, childCtx)
      : children.flatMap((child) => visit(child, childCtx))
    return [...nodeViolations(node, childCtx), ...childVisits]
  }

  return [...checkSuppressions(filePath, sf, text), ...visit(sf, { ifDepth: 0, scope: EMPTY_SCOPE })]
}

export function checkRepo(repoRoot) {
  const files = SOURCE_ROOTS.flatMap((rel) => walkSourceFiles(path.join(repoRoot, rel))).sort()
  const violations = files.flatMap((absPath) =>
    checkSource(path.relative(repoRoot, absPath), fs.readFileSync(absPath, 'utf8')),
  )
  return { filesScanned: files.length, violations }
}

function report({ filesScanned, violations }) {
  violations.forEach((v) => console.error(`${v.file}:${v.line} [${v.rule}] ${v.message}`))
  if (violations.length === 0) {
    console.log(`code rules: ${filesScanned} source files clean`)
    return
  }
  console.error(`\n${violations.length} rule violation(s) across ${filesScanned} files.`)
  process.exitCode = 1
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  report(checkRepo(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')))
}
