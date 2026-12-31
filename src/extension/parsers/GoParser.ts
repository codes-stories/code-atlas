import * as path from "path";
import type { ParseFileInput, ParseWorkspaceInput, DefinitionResult } from "../../shared/LanguageParser";
import type {
  CodeGraph,
  GraphNode,
  GraphEdge,
  SourceRange,
  SignatureParam,
} from "../../shared/models";
import {
  NodeKind,
  EdgeKind,
  RelationshipType,
  ConditionKind,
} from "../../shared/enums";
import { AbstractParser } from "./AbstractParser";
import { ErlangSyntaxHelper } from "./ErlangSyntaxHelper";
import type { TreeSitterLoader } from "./TreeSitterLoader";
import type { Node as SyntaxNode } from "web-tree-sitter";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LANGUAGE = "go";
const EXTENSIONS = [".go"];
const GRAMMAR_FILENAME = "tree-sitter-go.wasm";
const DEFAULT_COMPLEXITY = { cyclomatic: 1, cognitive: 0, loc: 0, parameters: 0 };

interface GoParseState {
  filePath: string;
  source: string;
  packageName: string;
  imports: Record<string, string>;
  nodes: GraphNode[];
  edges: GraphEdge[];
  pendingCalls: Array<{
    sourceNodeId: string;
    pkg?: string;
    name: string;
    isMethod: boolean;
    loc: { file: string; line: number; column: number };
    sourceCode: string;
    isGo: boolean;
  }>;
}

// ---------------------------------------------------------------------------
// GoParser
// ---------------------------------------------------------------------------

/**
 * Go language parser using tree-sitter-go.
 *
 * Extracts:
 * - Package (module) nodes from `package` clause
 * - Function and method nodes (kind: method when a receiver is present)
 * - Structured signatures: parameter names + Go types + return types
 * - Direct call edges (same-package and cross-package)
 * - Goroutine spawn edges (`go f()`) → EdgeKind.Spawn / RelationshipType.Goroutine
 */
export class GoParser extends AbstractParser {
  private readonly helper: ErlangSyntaxHelper = new ErlangSyntaxHelper();
  private readonly grammarPath: string;

  constructor(workspaceRoot: string, loader: TreeSitterLoader, grammarDir?: string) {
    super(workspaceRoot, loader);
    const dir = grammarDir ?? path.join(workspaceRoot, "grammars");
    this.grammarPath = path.join(dir, GRAMMAR_FILENAME);
  }

  language(): string {
    return LANGUAGE;
  }

  supports(filePath: string): boolean {
    return EXTENSIONS.some((ext) => filePath.endsWith(ext)) && !filePath.endsWith("_test.go");
  }

  protected override supportedExtensions(): ReadonlyArray<string> {
    return EXTENSIONS;
  }

  async parseWorkspace(
    input: ParseWorkspaceInput,
    onProgress?: (parsed: number, total: number, currentFile?: string) => void,
  ): Promise<CodeGraph> {
    await this.ensureGrammarLoaded();

    const files =
      input.files ??
      (await this.discovery.discover(input.workspaceRoot, {
        excludePatterns: [...input.excludePatterns],
        extensions: this.supportedExtensions(),
      }));
    const supportedFiles = files.filter((f) => this.supports(f));

    const nodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];
    const pending: GoParseState["pendingCalls"] = [];
    const fileSet = new Set<string>();
    let totalParseMs = 0;
    let parsed = 0;

    for (const filePath of supportedFiles) {
      const content = await this.readFile(filePath);
      if (content !== null) {
        const start = Date.now();
        const partial = await this.parseFileInternal({ filePath, content });
        totalParseMs += Date.now() - start;
        for (const n of Object.values(partial.graph.nodes)) {
          nodes.push(n);
          fileSet.add(n.location.file);
        }
        edges.push(...Object.values(partial.graph.edges));
        pending.push(...partial.pending);
      }
      parsed++;
      onProgress?.(parsed, supportedFiles.length, filePath);
    }

    edges.push(...this.resolvePendingCalls(pending, nodes));

    return this.builder.build({
      workspaceRoot: input.workspaceRoot,
      nodes,
      edges,
      fileCount: fileSet.size,
      parseTimeMs: totalParseMs,
    });
  }

  async parseFile(input: ParseFileInput): Promise<CodeGraph> {
    const { graph, pending } = await this.parseFileInternal(input);
    const nodes = Object.values(graph.nodes);
    const extra = this.resolvePendingCalls(pending, nodes);
    if (extra.length === 0) return graph;
    return this.builder.build({
      workspaceRoot: this.workspaceRoot,
      nodes,
      edges: [...Object.values(graph.edges), ...extra],
      fileCount: 1,
      parseTimeMs: graph.parseTimeMs,
    });
  }

  async getDefinitions(filePath: string, symbolName: string): Promise<ReadonlyArray<DefinitionResult>> {
    const content = await this.readFile(filePath);
    if (!content) return [];
    const { graph } = await this.parseFileInternal({ filePath, content });
    return Object.values(graph.nodes)
      .filter((n) => n.displayName === symbolName || `${n.module}.${n.displayName}` === symbolName)
      .map((node) => ({ node, location: node.location }));
  }

  // ---------------------------------------------------------------------------
  // Private — file parse
  // ---------------------------------------------------------------------------

  private async parseFileInternal(
    input: ParseFileInput,
  ): Promise<{ graph: CodeGraph; pending: GoParseState["pendingCalls"] }> {
    await this.ensureGrammarLoaded();
    const parser = this.loader.createParser(LANGUAGE);
    const tree = parser.parse(input.content);

    if (!tree) return { graph: this.emptyGraph(), pending: [] };

    const state: GoParseState = {
      filePath: input.filePath,
      source: input.content,
      packageName: "",
      imports: {},
      nodes: [],
      edges: [],
      pendingCalls: [],
    };

    this.extractPackage(tree.rootNode, state);
    this.extractImports(tree.rootNode, state);
    this.extractDeclarations(tree.rootNode, state);
    this.extractCalls(tree.rootNode, state);

    tree.delete();

    const graph = this.builder.build({
      workspaceRoot: this.workspaceRoot,
      nodes: state.nodes,
      edges: state.edges,
      fileCount: 1,
      parseTimeMs: 0,
    });
    return { graph, pending: state.pendingCalls };
  }

  private extractPackage(root: SyntaxNode, state: GoParseState): void {
    const pkgClause = root.namedChildren.find((c) => c.type === "package_clause");
    const nameNode = pkgClause?.namedChildren.find((c) => c.type === "package_identifier");
    state.packageName = nameNode?.text ?? "";
    if (!state.packageName) return;

    const loc = this.helper.startLocation(pkgClause!, state.filePath);
    const endLoc = this.helper.endLocation(pkgClause!, state.filePath);
    state.nodes.push({
      id: this.idGen.generate(LANGUAGE, state.filePath, "", state.packageName, loc.line, loc.column),
      displayName: state.packageName,
      language: LANGUAGE,
      kind: NodeKind.Module,
      module: state.packageName,
      signature: `package ${state.packageName}`,
      location: loc,
      range: { start: loc, end: endLoc },
      documentation: "",
      complexity: DEFAULT_COMPLEXITY,
      incomingEdgeIds: [],
      outgoingEdgeIds: [],
      gitBlame: null,
      metadata: { isPackage: true },
    });
  }

  private extractImports(root: SyntaxNode, state: GoParseState): void {
    for (const imp of this.helper.descendants(root, "import_spec")) {
      const pathNode = imp.namedChildren.find((c) => c.type.includes("string_literal"));
      if (!pathNode) continue;
      const importPath = pathNode.text.replace(/["`]/g, "");
      const shortName = importPath.split("/").pop() ?? importPath;
      const explicit = imp.childForFieldName("name") ?? imp.namedChildren[0];
      const alias =
        explicit && explicit.type === "package_identifier" ? explicit.text : shortName;
      state.imports[alias] = shortName;
    }
  }

  private extractDeclarations(root: SyntaxNode, state: GoParseState): void {
    const topLevel = root.namedChildren.filter(
      (n) => n.type === "function_declaration" || n.type === "method_declaration",
    );

    for (const decl of topLevel) {
      const nameNode = decl.childForFieldName("name");
      if (!nameNode) continue;
      const name = nameNode.text;
      const isMethod = decl.type === "method_declaration";
      const kind = isMethod ? NodeKind.Method : NodeKind.Function;
      const params = this.extractParams(decl.childForFieldName("parameters"));
      const returnTypes = this.extractReturnTypes(decl.childForFieldName("result"));

      let receiverType = "";
      const receiverNode = decl.childForFieldName("receiver");
      if (receiverNode) {
        const typeNode = receiverNode.childForFieldName("type") ?? receiverNode.namedChildren[0];
        if (typeNode) receiverType = typeNode.text.replace(/^\*/, "").trim();
      }

      const loc = this.helper.startLocation(decl, state.filePath);
      const endLoc = this.helper.endLocation(decl, state.filePath);
      const range: SourceRange = { start: loc, end: endLoc };
      const signature = `${name}(${params.map((p) => (p.type ? `${p.name} ${p.type}` : p.name)).join(", ")})${
        returnTypes.length ? ` ${returnTypes.length > 1 ? `(${returnTypes.join(", ")})` : returnTypes[0]}` : ""
      }`;
      const doc = this.extractDocComment(decl, state.source);

      state.nodes.push({
        id: this.idGen.generate(LANGUAGE, state.filePath, state.packageName, signature, loc.line, loc.column),
        displayName: name,
        language: LANGUAGE,
        kind,
        module: state.packageName,
        signature,
        signatureInfo: {
          params,
          returnTypes,
          hasExplicitTypes: returnTypes.length > 0 || params.some((p) => Boolean(p.type)),
        },
        location: loc,
        range,
        documentation: doc,
        complexity: { ...DEFAULT_COMPLEXITY, cyclomatic: this.computeCyclomatic(decl), loc: endLoc.line - loc.line + 1, parameters: params.length },
        incomingEdgeIds: [],
        outgoingEdgeIds: [],
        gitBlame: null,
        metadata: { receiverType, packageName: state.packageName },
      });
    }
  }

  private extractParams(listNode: SyntaxNode | null): SignatureParam[] {
    if (!listNode) return [];
    const params: SignatureParam[] = [];
    for (const child of listNode.namedChildren) {
      if (child.type !== "parameter_declaration") continue;
      const typeNode = child.childForFieldName("type");
      const type = typeNode?.text;
      const names: SyntaxNode[] = [];
      for (let i = 0; i < child.childCount; i++) {
        const c = child.child(i);
        if (c && child.fieldNameForChild(i) === "name") names.push(c);
      }
      if (names.length === 0) {
        // Unnamed parameter like `(string)` — label by position placeholder `_`
        params.push({ name: "_", ...(type ? { type } : {}) });
      } else {
        for (const n of names) {
          params.push({ name: n.text, ...(type ? { type } : {}) });
        }
      }
    }
    return params;
  }

  private extractReturnTypes(resultNode: SyntaxNode | null): string[] {
    if (!resultNode) return [];
    if (resultNode.type === "parameter_list") {
      const types: string[] = [];
      for (const child of resultNode.namedChildren) {
        if (child.type !== "parameter_declaration") continue;
        const t = child.childForFieldName("type")?.text ?? child.text;
        const namesCount = this.countField(child, "name");
        // `(a, b int)` means two `int` returns; unnamed `int` is one
        const repeat = Math.max(1, namesCount);
        for (let i = 0; i < repeat; i++) types.push(t);
      }
      return types;
    }
    return [resultNode.text.replace(/\s+/g, " ")];
  }

  private countField(node: SyntaxNode, field: string): number {
    let count = 0;
    for (let i = 0; i < node.childCount; i++) {
      if (node.fieldNameForChild(i) === field) count++;
    }
    return count;
  }

  // ---------------------------------------------------------------------------
  // Private — calls & goroutines
  // ---------------------------------------------------------------------------

  private extractCalls(root: SyntaxNode, state: GoParseState): void {
    const calls = this.helper.descendants(root, "call_expression");
    for (const call of calls) {
      const funcNode = call.childForFieldName("function");
      if (!funcNode) continue;
      // Skip immediately-invoked func literals (`func(){...}()`)
      if (funcNode.type === "func_literal") continue;

      const loc = this.helper.startLocation(call, state.filePath);
      const sourceNode = this.findEnclosingFunc(call, state);
      if (!sourceNode) continue;

      const isGo = this.isInsideGoStatement(call);
      let pkg: string | undefined;
      let name = funcNode.text;
      let isMethod = false;

      if (funcNode.type === "selector_expression") {
        const operand = funcNode.childForFieldName("operand");
        const field = funcNode.childForFieldName("field");
        name = field?.text ?? name;
        const operandText = operand?.text ?? "";
        if (state.imports[operandText]) {
          pkg = state.imports[operandText];
        } else if (operand?.type === "identifier" && this.isTopLevelPackageIdent(operandText, root)) {
          // Selector on a lowercase package name (local package or unindexed import)
          pkg = operandText;
        } else {
          isMethod = true;
        }
      }

      state.pendingCalls.push({
        sourceNodeId: sourceNode.id,
        ...(pkg ? { pkg } : {}),
        name,
        isMethod,
        loc,
        sourceCode: call.text.slice(0, 120),
        isGo,
      });
    }
  }

  /** Heuristic: package identifiers in Go conventionally start lowercase; variables/receivers that are fields resolve via fallback. */
  private isTopLevelPackageIdent(text: string, root: SyntaxNode): boolean {
    for (const imp of this.helper.descendants(root, "import_spec")) {
      if (imp.text.includes(text)) return true;
    }
    return false;
  }

  private resolvePendingCalls(
    pending: GoParseState["pendingCalls"],
    allNodes: GraphNode[],
  ): GraphEdge[] {
    const funcNodes = allNodes.filter((n) => n.kind === NodeKind.Function || n.kind === NodeKind.Method);
    const edges: GraphEdge[] = [];
    const seen = new Set<string>();

    for (const call of pending) {
      const candidates = funcNodes.filter((n) => {
        if (n.displayName !== call.name) return false;
        if (call.pkg) return n.module === call.pkg;
        return true;
      });
      // Prefer same module/package to disambiguate method names across types
      const preferred = candidates.filter((n) => {
        const caller = allNodes.find((x) => x.id === call.sourceNodeId);
        return caller && n.module === caller.module;
      });
      const target = (preferred.length > 0 ? preferred : candidates)[0];
      if (!target || target.id === call.sourceNodeId) continue;

      const edgeId = this.idGen.generateEdgeId(call.sourceNodeId, target.id, call.isGo ? RelationshipType.Goroutine : RelationshipType.FunctionCall, call.loc.line);
      if (seen.has(edgeId)) continue;
      seen.add(edgeId);

      edges.push({
        id: edgeId,
        sourceId: call.sourceNodeId,
        targetId: target.id,
        kind: call.isGo ? EdgeKind.Spawn : EdgeKind.Call,
        relationshipType: call.isGo ? RelationshipType.Goroutine : RelationshipType.FunctionCall,
        location: call.loc,
        sourceCode: call.sourceCode,
        reason: call.isGo ? "goroutine (`go` statement)" : "",
        conditionKind: call.isGo ? ConditionKind.Spawn : ConditionKind.Unconditional,
        conditionExpression: "",
        examples: [],
        metadata: {},
      });
    }
    return edges;
  }

  private findEnclosingFunc(node: SyntaxNode, state: GoParseState): GraphNode | null {
    let cursor: SyntaxNode | null = node.parent;
    while (cursor) {
      if (cursor.type === "function_declaration" || cursor.type === "method_declaration") {
        return state.nodes.find(
          (n) => (n.kind === NodeKind.Function || n.kind === NodeKind.Method) &&
            n.location.line === cursor!.startPosition.row + 1,
        ) ?? null;
      }
      cursor = cursor.parent;
    }
    return null;
  }

  private isInsideGoStatement(node: SyntaxNode): boolean {
    let cursor: SyntaxNode | null = node.parent;
    while (cursor) {
      if (cursor.type === "go_statement") return true;
      if (cursor.type === "function_declaration" || cursor.type === "method_declaration") return false;
      cursor = cursor.parent;
    }
    return false;
  }

  private extractDocComment(node: SyntaxNode, _source: string): string {
    const comments: string[] = [];
    let prev = node.previousNamedSibling;
    while (prev && prev.type === "comment" && prev.startPosition.row >= node.startPosition.row - 2) {
      comments.unshift(prev.text.replace(/^\/\/\s?/, ""));
      prev = prev.previousNamedSibling;
    }
    return comments.join("\n").trim();
  }

  private computeCyclomatic(decl: SyntaxNode): number {
    let count = 1;
    for (const type of ["if_statement", "for_statement", "expression_switch_statement", "type_switch_statement", "select_statement"]) {
      count += this.helper.descendants(decl, type).length;
    }
    return count;
  }

  private async ensureGrammarLoaded(): Promise<void> {
    if (this.loader.getLanguage(LANGUAGE)) return;
    await this.loader.loadLanguage({ language: LANGUAGE, wasmPath: this.grammarPath });
  }
}
