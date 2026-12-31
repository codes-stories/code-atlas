import { describe, it, expect } from "vitest";
import { GraphLayoutEngine } from "../../src/ui/webview/graph/GraphLayoutEngine";
import type { CodeGraph } from "../../src/shared/models";

function chainGraph(): CodeGraph {
  const node = (id: string) => ({
    id, displayName: id, language: "go", kind: "function", module: "m",
    signature: id, location: { file: id, line: 1, column: 1 },
    range: { start: { file: id, line: 1, column: 1 }, end: { file: id, line: 2, column: 1 } },
    documentation: "", complexity: { cyclomatic: 1, cognitive: 0, loc: 2, parameters: 0 },
    incomingEdgeIds: [], outgoingEdgeIds: [], gitBlame: null, metadata: {},
  });
  return {
    id: "g1", builtAt: "", workspaceRoot: "/ws",
    nodes: { a: node("a"), b: node("b"), c: node("c"), d: node("d"), z: node("z") } as unknown as CodeGraph["nodes"],
    edges: {
      ab: { id: "ab", sourceId: "a", targetId: "b" },
      bc: { id: "bc", sourceId: "b", targetId: "c" },
      cd: { id: "cd", sourceId: "c", targetId: "d" },
    } as unknown as CodeGraph["edges"],
    languages: ["go"], fileCount: 5, parseTimeMs: 1,
  };
}

describe("GraphLayoutEngine focal mode", () => {
  it("renders full graph (capped) when focalNodeId is null", () => {
    const { nodes } = new GraphLayoutEngine().layout(chainGraph(), "dagre" as never, null);
    expect(nodes).toHaveLength(5);
  });

  it("limits graph to the 2-hop focal neighbourhood when focalNodeId is set", () => {
    const { nodes, edges } = new GraphLayoutEngine().layout(chainGraph(), "dagre" as never, "b");
    const ids = nodes.map((n) => n.id);
    expect(ids).toContain("b");
    expect(ids).toContain("a");
    expect(ids).toContain("c");
    expect(ids).toContain("d"); // 2 hops from b
    expect(ids).not.toContain("z");
    expect(edges.some((e) => e.id === "ab")).toBe(true);
    expect(edges.every((e) => e.sourceHandle && e.targetHandle)).toBe(true);
  });
});
