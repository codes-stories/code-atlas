import type { CodeGraph } from "../../../shared/models";

export interface TentacleNeighbourhood {
  /** Node IDs within `maxDepth` hops (including the root). */
  readonly nodeIds: ReadonlySet<string>;
  /** Edge ID → whether it flows out of ("out") or into ("in") the highlighted set relative to parent hop. */
  readonly edgeDirs: ReadonlyMap<string, "out" | "in">;
}

/**
 * Computes the BFS neighbourhood around `rootId` up to `maxDepth` hops over
 * directed graph edges, purely from a `CodeGraph` snapshot. Language-agnostic.
 */
export function computeTentacles(
  graph: Pick<CodeGraph, "nodes" | "edges">,
  rootId: string,
  maxDepth: 1 | 2 = 1,
): TentacleNeighbourhood {
  const nodeIds = new Set<string>([rootId]);
  const edgeDirs = new Map<string, "out" | "in">();

  const outgoingBySource = new Map<string, string[]>();
  const incomingByTarget = new Map<string, string[]>();
  for (const [id, edge] of Object.entries(graph.edges)) {
    if (!graph.nodes[edge.sourceId] || !graph.nodes[edge.targetId]) continue;
    const out = outgoingBySource.get(edge.sourceId) ?? [];
    out.push(id);
    outgoingBySource.set(edge.sourceId, out);

    const inc = incomingByTarget.get(edge.targetId) ?? [];
    inc.push(id);
    incomingByTarget.set(edge.targetId, inc);
  }

  // Track shortest hop distance so deeper edges only point inward toward the set.
  const depthOf = new Map<string, number>([[rootId, 0]]);
  const queue: string[] = [rootId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    const d = depthOf.get(current) ?? 0;
    if (d >= maxDepth) continue;

    for (const dir of ["out", "in"] as const) {
      const edgeIds = dir === "out" ? outgoingBySource.get(current) : incomingByTarget.get(current);
      for (const edgeId of edgeIds ?? []) {
        const edge = graph.edges[edgeId]!;
        const nextId = dir === "out" ? edge.targetId : edge.sourceId;
        const known = depthOf.get(nextId);
        if (known === undefined) {
          depthOf.set(nextId, d + 1);
          nodeIds.add(nextId);
          edgeDirs.set(edgeId, dir);
          queue.push(nextId);
        } else if (d < known && !edgeDirs.has(edgeId)) {
          // Backward link from closer hop — orient according to its flow
          edgeDirs.set(edgeId, dir);
        }
      }
    }
  }

  return { nodeIds, edgeDirs };
}
