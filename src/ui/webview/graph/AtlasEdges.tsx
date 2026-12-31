import { memo } from "react";
import { getBezierPath, EdgeLabelRenderer } from "reactflow";
import type { EdgeProps } from "reactflow";

// ---------------------------------------------------------------------------
// Edge data
// ---------------------------------------------------------------------------

export interface AtlasEdgeData {
  kind: string;
  label: string;
  relationshipType: string;
  /** True when this edge is a highlighted "tentacle" of a hovered node. */
  tentacle?: boolean;
  /** True when unrelated to the hovered node — faded out. */
  dimmed?: boolean;
  /** Direction relative to the hovered node. */
  tentacleDirection?: "out" | "in";
}

// ---------------------------------------------------------------------------
// AtlasEdge — custom labeled bezier edge
// ---------------------------------------------------------------------------

export const AtlasEdge = memo(({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
  markerEnd,
}: EdgeProps<AtlasEdgeData>): React.ReactElement => {
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const edgeClass = [
    "ca-edge",
    `ca-edge--${data?.kind ?? "call"}`,
    selected ? "ca-edge--selected" : "",
    data?.tentacle ? "ca-edge--tentacle" : "",
    data?.tentacle && data.tentacleDirection === "in" ? "ca-edge--tentacle-in" : "",
    data?.dimmed ? "ca-edge--dimmed" : "",
  ].filter(Boolean).join(" ");

  const label = data?.tentacle
    ? (data.tentacleDirection === "in" ? "← called by" : "calls →")
    : data?.label;
  const showLabel = Boolean(label) || Boolean(data?.tentacle);

  return (
    <>
      {data?.tentacle && (
        <path className="ca-edge__glow" d={edgePath} fill="none" />
      )}
      <path
        id={id}
        className={edgeClass}
        d={edgePath}
        markerEnd={markerEnd as string}
        fill="none"
      />
      {showLabel && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: data?.tentacle ? "none" : "all",
            }}
            className={
              data?.tentacle
                ? `ca-tentacle-badge ca-tentacle-badge--${data.tentacleDirection ?? "out"}`
                : `ca-edge__label ca-edge__label--${data?.kind ?? "call"}`
            }
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
AtlasEdge.displayName = "AtlasEdge";

// ---------------------------------------------------------------------------
// edgeTypes map — passed to <ReactFlow edgeTypes={…} />
// ---------------------------------------------------------------------------

export const EDGE_TYPES = {
  atlasEdge: AtlasEdge,
} as const;
