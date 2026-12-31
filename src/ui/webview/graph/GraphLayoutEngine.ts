import dagre from "@dagrejs/dagre";
import { MarkerType } from "reactflow";
import type { Node as RFNode, Edge as RFEdge } from "reactflow";
import type { CodeGraph } from "../../../shared/models";
import type { LayoutAlgorithm } from "../../../shared/enums";

// ---------------------------------------------------------------------------
// Layout options
// ---------------------------------------------------------------------------

export interface LayoutOptions {
  /** Graph layout direction. LR = left-to-right, TB = top-to-bottom. */
  readonly rankdir: "LR" | "TB";
  /** Minimum space between nodes horizontally. */
  readonly nodeSepX: number;
  /** Minimum space between ranks (rows/columns). */
  readonly rankSep: number;
}

const DEFAULT_NODE_WIDTH = 240;
const DEFAULT_NODE_HEIGHT = 88;

const LAYOUT_CONFIGS: Record<string, LayoutOptions> = {
  dagre:      { rankdir: "LR", nodeSepX: 50,  rankSep: 110 },
  horizontal: { rankdir: "LR", nodeSepX: 50,  rankSep: 110 },
  vertical:   { rankdir: "TB", nodeSepX: 60,  rankSep: 90  },
  tree:       { rankdir: "TB", nodeSepX: 50,  rankSep: 80  },
  force:      { rankdir: "LR", nodeSepX: 50,  rankSep: 110 }, // fallback
  radial:     { rankdir: "LR", nodeSepX: 50,  rankSep: 110 }, // fallback
};

// ---------------------------------------------------------------------------
// GraphLayoutEngine
// ---------------------------------------------------------------------------

/**
 * Converts a {@link CodeGraph} snapshot into React Flow node/edge arrays with
 * Dagre-computed x/y positions.
 *
 * One instance is stateless — `layout()` can be called any number of times.
 */
export class GraphLayoutEngine {
  /**
   * Runs Dagre layout on the graph and returns positioned React Flow nodes
   * and edges.
   *
   * @param graph         The CodeGraph snapshot to lay out.
   * @param algorithm     The layout algorithm selected by the user.
   * @param focalNodeId   When set, the focal node is highlighted in the data.
   * @param maxNodes      Safety cap — only the first N nodes are rendered.
   */
  layout(
    graph: CodeGraph,
    algorithm: LayoutAlgorithm,
    focalNodeId: string | null,
    maxNodes = 500,
  ): { nodes: RFNode[]; edges: RFEdge[] } {
    const opts = LAYOUT_CONFIGS[algorithm] ?? LAYOUT_CONFIGS["dagre"]!;

    const g = new dagre.graphlib.Graph({ multigraph: true });
    g.setDefaultEdgeLabel(() => ({}));
    g.setGraph({
      rankdir: opts.rankdir,
      nodesep: opts.nodeSepX,
      ranksep: opts.rankSep,
      marginx: 40,
      marginy: 40,
    });

    // --- Select nodes (focal neighbourhood when a focal node is given) ---
    const allIds = Object.keys(graph.nodes);
    const nodeIds =
      focalNodeId && graph.nodes[focalNodeId]
        ? selectFocalNeighbourhood(graph, focalNodeId, maxNodes)
        : allIds.slice(0, maxNodes);
    const nodeSet = new Set(nodeIds);

    for (const id of nodeIds) {
      g.setNode(id, { width: DEFAULT_NODE_WIDTH, height: DEFAULT_NODE_HEIGHT });
    }

    // --- Add edges (only between nodes in the visible set) ---
    const edgeIds = Object.keys(graph.edges);
    const visibleEdgeIds: string[] = [];

    for (const edgeId of edgeIds) {
      const edge = graph.edges[edgeId]!;
      if (nodeSet.has(edge.sourceId) && nodeSet.has(edge.targetId)) {
        // Dagre needs unique edge names when there are parallel edges
        g.setEdge(edge.sourceId, edge.targetId, {}, edgeId);
        visibleEdgeIds.push(edgeId);
      }
    }

    // --- Run layout ---
    dagre.layout(g);

    // --- Build React Flow nodes ---
    const isVertical = opts.rankdir === "TB";

    const rfNodes: RFNode[] = nodeIds.map((id) => {
      const dagreNode = g.node(id);
      const graphNode = graph.nodes[id]!;
      const height = graphNode.signatureInfo ? DEFAULT_NODE_HEIGHT + 14 : 60;

      return {
        id,
        type: rfNodeType(graphNode.kind as string),
        position: {
          x: (dagreNode?.x ?? 0) - DEFAULT_NODE_WIDTH / 2,
          y: (dagreNode?.y ?? 0) - height / 2,
        },
        data: {
          label: graphNode.displayName,
          signature: graphNode.signature,
          signatureInfo: graphNode.signatureInfo,
          module: graphNode.module,
          language: graphNode.language,
          kind: graphNode.kind,
          complexity: graphNode.complexity,
          isFocal: id === focalNodeId,
          loc: graphNode.location,
        },
      };
    });

    // --- Build React Flow edges ---
    const rfEdges: RFEdge[] = visibleEdgeIds.map((edgeId) => {
      const edge = graph.edges[edgeId]!;
      return {
        id: edgeId,
        source: edge.sourceId,
        target: edge.targetId,
        type: "atlasEdge",
        sourceHandle: isVertical ? "source-bottom" : "source-right",
        targetHandle: isVertical ? "target-top" : "target-left",
        animated: edge.kind === "spawn" || edge.kind === "async",
        data: {
          kind: edge.kind,
          label: edgeLabel(edge.kind as string),
          relationshipType: edge.relationshipType,
        },
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: edgeColor(edge.kind) },
      };
    });

    return { nodes: rfNodes, edges: rfEdges };
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function rfNodeType(kind: string): string {
  switch (kind) {
    case "module":      return "moduleNode";
    case "gen_server":  return "genServerNode";
    case "actor":       return "genServerNode";
    default:            return "functionNode";
  }
}

export { edgeColor };

function edgeColor(kind: string): string {
  switch (kind) {
    case "spawn":
    case "async":    return "#a6e3a1";
    case "reads":    return "#cba6f7";
    case "writes":   return "#f38ba8";
    default:         return "#89b4fa";
  }
}

function edgeLabel(kind: string): string {
  switch (kind) {
    case "call":       return "";
    case "spawn":      return "spawn";
    case "async":      return "async";
    case "publish":    return "pub";
    case "subscribe":  return "sub";
    case "reads":      return "read";
    case "writes":     return "write";
    case "imports":    return "import";
    case "implements": return "impl";
    case "extends":    return "extends";
    default:           return kind;
  }
}

/** BFS up to 2 hops around focalNodeId, prioritising direct neighbours. */
function selectFocalNeighbourhood(
  graph: CodeGraph,
  focalNodeId: string,
  maxNodes: number,
): string[] {
  const adj = new Map<string, Set<string>>();
  for (const e of Object.values(graph.edges)) {
    if (!graph.nodes[e.sourceId] || !graph.nodes[e.targetId]) continue;
    if (!adj.has(e.sourceId)) adj.set(e.sourceId, new Set());
    if (!adj.has(e.targetId)) adj.set(e.targetId, new Set());
    adj.get(e.sourceId)!.add(e.targetId);
    adj.get(e.targetId)!.add(e.sourceId);
  }
  const seen = new Set<string>([focalNodeId]);
  const ordered: string[] = [focalNodeId];
  let frontier = [focalNodeId];
  for (let hop = 0; hop < 2 && frontier.length > 0 && ordered.length < maxNodes; hop++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const nb of adj.get(id) ?? []) {
        if (seen.has(nb)) continue;
        seen.add(nb);
        ordered.push(nb);
        next.push(nb);
        if (ordered.length >= maxNodes) break;
      }
      if (ordered.length >= maxNodes) break;
    }
    frontier = next;
  }
  return ordered;
}
