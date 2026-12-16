import {
  Handle,
  type NodeProps,
  NodeResizeControl,
  Position,
  ResizeControlVariant,
} from '@xyflow/react'
import { memo, useState } from 'react'
import { ContainerBoundary, Input, NodeCard } from '@/ui'
import { renameNode, resizeContainer } from './actions'
import type { ContainerNode, ResourceNode } from './mapping'
import { useCanvasUi } from './store'

/**
 * Four small handles start a connection (they appear on hover and when selected); one invisible
 * handle covering the whole node receives it, so a drop anywhere on a node counts.
 */
function Handles({ receiveOnly = false }: { receiveOnly?: boolean }) {
  return (
    <>
      {receiveOnly ? null : (
        <>
          <Handle
            id="top"
            type="source"
            position={Position.Top}
            isConnectableEnd={false}
            className="canvas-handle"
          />
          <Handle
            id="right"
            type="source"
            position={Position.Right}
            isConnectableEnd={false}
            className="canvas-handle"
          />
          <Handle
            id="bottom"
            type="source"
            position={Position.Bottom}
            isConnectableEnd={false}
            className="canvas-handle"
          />
          <Handle
            id="left"
            type="source"
            position={Position.Left}
            isConnectableEnd={false}
            className="canvas-handle"
          />
        </>
      )}
      <Handle
        id="in"
        type="target"
        position={Position.Top}
        isConnectableStart={false}
        className="canvas-target-handle"
        aria-label="Connection target"
      />
    </>
  )
}

/** Inline rename: Enter or leaving the field saves, Esc cancels. */
function RenameInput({ nodeId, initial }: { nodeId: string; initial: string }) {
  const [value, setValue] = useState(initial)
  const [done, setDone] = useState(false)
  const finish = (save: boolean) => {
    if (done) return
    setDone(true)
    if (save) renameNode(nodeId, value)
    useCanvasUi.getState().setRenaming(null)
  }
  return (
    <Input
      autoFocus
      size="sm"
      aria-label="Component name"
      wrapperClassName="nodrag nopan nowheel absolute -top-9 left-0 z-popover w-56"
      value={value}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(true)
        if (e.key === 'Escape') finish(false)
      }}
      onBlur={() => finish(true)}
    />
  )
}

function useRenaming(nodeId: string): boolean {
  return useCanvasUi((s) => s.renamingId === nodeId)
}

/** A resource card: an EC2 instance, a load balancer, a bucket. */
export const ResourceNodeView = memo(function ResourceNodeView({
  data,
  selected,
}: NodeProps<ResourceNode>) {
  const renaming = useRenaming(data.nodeId)
  const overlay = data.overlay
  return (
    <>
      <NodeCard
        componentId={data.typeId}
        icon={data.icon}
        category={data.category}
        name={data.name}
        subtitle={data.subtitle}
        placement={data.placement}
        selected={selected}
        dimmed={data.dimmed}
        validation={data.validation}
        run={overlay?.status}
        badge={overlay?.badge}
        utilization={overlay?.utilization}
        flag={
          overlay?.role && overlay.flag ? { kind: overlay.role, text: overlay.flag } : undefined
        }
        className="w-40"
        data-testid="resource-node"
        data-node-id={data.nodeId}
        data-parent-id={data.parentId}
        data-type={data.typeId}
        data-connect={data.connect}
        data-heat={overlay?.heat}
        data-traced={overlay?.traced || undefined}
      />
      {renaming ? <RenameInput nodeId={data.nodeId} initial={data.name} /> : null}
      <Handles receiveOnly={data.external} />
    </>
  )
})

/** A Region, AZ, VPC or subnet: a boundary the learner nests other nodes inside. */
export const ContainerNodeView = memo(function ContainerNodeView({
  data,
  selected,
}: NodeProps<ContainerNode>) {
  const renaming = useRenaming(data.nodeId)
  const onEnd = (_: unknown, p: { width: number; height: number }) => {
    resizeContainer(data.nodeId, { width: p.width, height: p.height })
    useCanvasUi.getState().setLiveSizes(new Map())
  }
  return (
    <>
      {selected ? (
        <>
          <NodeResizeControl
            position="right"
            variant={ResizeControlVariant.Line}
            resizeDirection="horizontal"
            minWidth={data.minWidth}
            minHeight={data.minHeight}
            onResizeEnd={onEnd}
          />
          <NodeResizeControl
            position="bottom"
            variant={ResizeControlVariant.Line}
            resizeDirection="vertical"
            minWidth={data.minWidth}
            minHeight={data.minHeight}
            onResizeEnd={onEnd}
          />
          <NodeResizeControl
            position="bottom-right"
            minWidth={data.minWidth}
            minHeight={data.minHeight}
            onResizeEnd={onEnd}
            className="canvas-resize-handle"
          />
        </>
      ) : null}
      <ContainerBoundary
        kind={data.boundary}
        label={data.name}
        meta={data.meta}
        state={data.state}
        className="size-full"
        data-testid="container-node"
        data-node-id={data.nodeId}
        data-parent-id={data.parentId}
        data-type={data.typeId}
        data-selected={selected || undefined}
        data-connect={data.connect}
      />
      {renaming ? <RenameInput nodeId={data.nodeId} initial={data.name} /> : null}
      <Handles />
    </>
  )
})
