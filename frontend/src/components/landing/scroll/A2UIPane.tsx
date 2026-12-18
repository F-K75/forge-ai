import type { ReactNode } from "react";
import type { A2UIComponent } from "../../../os/contracts";
import { createRenderContext } from "../../../os/genui/renderContext";
import { resolveComponent } from "../../../os/genui/registry";
import type { DispatchHint } from "../../../os/genui/registry/types";

/**
 * Renders sample A2UI components through Forge's real catalog registry (the
 * same components the OS shell renders), with a local action handler instead
 * of a session. Static data model: these surfaces bind nothing.
 */
export function A2UISurface({
  components,
  surfaceId,
  onAction,
}: {
  components: A2UIComponent[];
  surfaceId: string;
  onAction?: (name: string, hint?: DispatchHint) => void;
}) {
  const byId = new Map(components.map((c) => [c.id, c]));
  const renderNode = (id: string, scope: string | null, key: string): ReactNode => {
    const node = byId.get(id);
    const entry = node ? resolveComponent(node.component) : null;
    if (!node || !entry || entry.kind !== "core") return null;
    const ctx = createRenderContext({
      surfaceId,
      dataModel: {},
      scope,
      renderChild: renderNode,
      dispatch: (action, _binding, _extra, hint) => {
        const name = (action as { event?: { name?: unknown } } | null)?.event?.name;
        if (typeof name === "string") onAction?.(name, hint);
      },
      write: () => {},
    });
    return <entry.Component key={key} node={node} ctx={ctx} />;
  };
  return <>{renderNode("root", null, "root")}</>;
}
