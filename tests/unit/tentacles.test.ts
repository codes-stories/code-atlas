import { describe, it, expect } from "vitest";
import { computeTentacles } from "../../src/ui/webview/graph/tentacles";
import type { CodeGraph, GraphEdge, GraphNode } from "../../src/shared/models";

function makeTinyGraph(): Pick<CodeGraph, "nodes" | "edges"> {
  const node = (id: string): GraphNode => ({ id } as unknown as GraphNode);
  const edge = (id: string, s: string, t: string): GraphEdge => ({ id, sourceId: s, targetId: t } as GraphEdge);
  return {
    nodes: { a: node("a"), b: node("b"), c: node("c"), d: node("d"), iso: node("iso") },
    edges: {
      e1: edge("e1", "a", "b"),
      e2: edge("e2", "c", "a"),
      e3: edge("e3", "b", "d"),
      e4: edge("e4", "d", "b"),
    },
  };
}

describe("computeTentacles", () => {
  it("collects 1-hop incoming and outgoing neighbours with directions", () => {
    const n = computeTentacles(makeTinyGraph(), "a", 1);
    expect([...n.nodeIds].sort()).toEqual(["a", "b", "c"]);
    expect(n.edgeDirs.get("e1")).toBe("out");
    expect(n.edgeDirs.get("e2")).toBe("in");
    expect(n.edgeDirs.has("e3")).toBe(false);
  });

  it("expands to 2-hop neighbours when requested and excludes isolated nodes", () => {
    const n = computeTentacles(makeTinyGraph(), "a", 2);
    expect([...n.nodeIds].sort()).toEqual(["a", "b", "c", "d"]);
    expect(n.nodeIds.has("iso")).toBe(false);
    expect(n.edgeDirs.get("e3")).toBe("out");
  });
});
