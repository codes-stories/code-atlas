import { describe, it, expect, beforeAll } from "vitest";
import * as path from "path";
import * as fs from "fs/promises";
import { GoParser } from "../../src/extension/parsers/GoParser";
import { TreeSitterLoader } from "../../src/extension/parsers/TreeSitterLoader";
import { NodeKind, EdgeKind, RelationshipType } from "../../src/shared/enums";

const WORKSPACE_ROOT = path.resolve(__dirname, "../../fixtures/sample-go-workspace");
const GRAMMAR_DIR = path.resolve(__dirname, "../../grammars");

let loader: TreeSitterLoader;
let parser: GoParser;

beforeAll(async () => {
  loader = new TreeSitterLoader();
  await loader.init(path.resolve(__dirname, "../../node_modules/web-tree-sitter"));
  parser = new GoParser(WORKSPACE_ROOT, loader, GRAMMAR_DIR);
}, 30_000);

describe("GoParser language support", () => {
  it("reports language 'go'", () => {
    expect(parser.language()).toBe("go");
  });

  it("supports .go files but skips _test.go files", () => {
    expect(parser.supports("/app/main.go")).toBe(true);
    expect(parser.supports("/app/main_test.go")).toBe(false);
    expect(parser.supports("/app/main.erl")).toBe(false);
  });
});

describe("GoParser.parseFile()", () => {
  it("extracts package module node and functions with structured signatures", async () => {
    const filePath = path.join(WORKSPACE_ROOT, "internal/store/store.go");
    const content = await fs.readFile(filePath, "utf8");
    const graph = await parser.parseFile({ filePath, content });
    const nodes = Object.values(graph.nodes);

    const pkg = nodes.find((n) => n.kind === NodeKind.Module);
    expect(pkg?.displayName).toBe("store");

    const get = nodes.find((n) => n.kind === NodeKind.Method && n.displayName === "Get");
    expect(get).toBeDefined();
    expect(get?.signatureInfo?.params).toEqual([{ name: "key", type: "string" }]);
    expect(get?.signatureInfo?.returnTypes).toEqual(["string", "error"]);

    const load = nodes.find((n) => n.displayName === "Load");
    expect(load?.kind).toBe(NodeKind.Function);
    expect(load?.signatureInfo?.params).toEqual([{ name: "port", type: "int" }]);
    expect(load?.signatureInfo?.returnTypes).toEqual(["string"]);
  });

  it("extracts direct call edges between functions in the same package", async () => {
    const filePath = path.join(WORKSPACE_ROOT, "internal/store/store.go");
    const content = await fs.readFile(filePath, "utf8");
    const graph = await parser.parseFile({ filePath, content });

    const load = Object.values(graph.nodes).find((n) => n.displayName === "Load")!;
    const helper = Object.values(graph.nodes).find((n) => n.displayName === "Helper")!;
    const hasEdge = Object.values(graph.edges).some(
      (e) => e.sourceId === load.id && e.targetId === helper.id && e.kind === EdgeKind.Call,
    );
    expect(hasEdge).toBe(true);
  });
});

describe("GoParser.parseWorkspace()", () => {
  it("links cross-package calls and goroutine spawn edges", async () => {
    const graph = await parser.parseWorkspace({
      workspaceRoot: WORKSPACE_ROOT,
      excludePatterns: [],
    });

    expect(graph.languages).toEqual(["go"]);
    const start = Object.values(graph.nodes).find((n) => n.displayName === "Start")!;
    const load = Object.values(graph.nodes).find((n) => n.displayName === "Load")!;
    const edges = Object.values(graph.edges);

    expect(start.signatureInfo?.params).toEqual([
      { name: "host", type: "string" },
      { name: "port", type: "int" },
    ]);
    expect(start.signatureInfo?.returnTypes).toEqual(["string", "error"]);
    expect(start.documentation).toContain("Start boots");

    const spawnEdge = edges.find((e) => e.sourceId === start.id && e.targetId === load.id);
    expect(spawnEdge?.kind).toBe(EdgeKind.Spawn);
    expect(spawnEdge?.relationshipType).toBe(RelationshipType.Goroutine);
  });

  it("finds definitions by symbol name", async () => {
    const defs = await parser.getDefinitions(
      path.join(WORKSPACE_ROOT, "internal/store/store.go"),
      "Helper",
    );
    expect(defs).toHaveLength(1);
    expect(defs[0]!.node.displayName).toBe("Helper");
  });
});
