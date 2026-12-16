import { Play, Redo2, Save, Undo2 } from 'lucide-react'
import type { Contributions } from '@/core/shell/contributions'
import {
  Button,
  ContainerBoundary,
  Field,
  IconButton,
  Input,
  MiniDiagram,
  NodeCard,
  SearchInput,
  ViolationItem,
} from '@/ui'
import { Shell } from '../Shell'
import { sourceFrom } from '../shellSource'
import { Demo, Section } from './parts'

const SAMPLE: Contributions = {
  canvas: () => (
    <div className="flex size-full items-center justify-center p-6">
      <ContainerBoundary kind="vpc" label="prod-vpc" meta="10.0.0.0/16" className="w-80">
        <NodeCard componentId="ec2" name="web-1" subtitle="t3.micro" selected />
      </ContainerBoundary>
    </div>
  ),
  panels: [
    {
      id: 'demo-palette',
      region: 'left',
      title: 'Palette',
      icon: 'layout-grid',
      order: 1,
      defaultOpen: true,
      component: () => (
        <div className="flex flex-col gap-3 p-3">
          <SearchInput aria-label="Search components" placeholder="Search components" />
          <p className="text-xs text-fg-muted">Drag a component onto the canvas.</p>
        </div>
      ),
    },
    {
      id: 'demo-settings',
      region: 'right',
      title: 'Settings',
      icon: 'settings',
      order: 1,
      defaultOpen: true,
      component: () => (
        <div className="p-3">
          <Field label="Name">
            <Input defaultValue="web-1" />
          </Field>
        </div>
      ),
    },
    {
      id: 'demo-lessons',
      region: 'right',
      title: 'Lesson',
      icon: 'book-open',
      order: 2,
      component: () => (
        <div className="p-3">
          <MiniDiagram scope="subnet" componentId="ec2" componentName="EC2 instance" />
        </div>
      ),
    },
    {
      id: 'demo-problems',
      region: 'bottom',
      title: 'Problems',
      icon: 'alert-triangle',
      order: 1,
      component: () => (
        <ul className="flex flex-col gap-2 p-3">
          <ViolationItem severity="warn" what="Single Availability Zone" subject="web-1" />
        </ul>
      ),
    },
  ],
  toolbar: [
    {
      id: 'demo-save',
      group: 'file',
      order: 1,
      component: () => (
        <Button size="sm" variant="secondary" leadingIcon={<Save />}>
          Save
        </Button>
      ),
    },
    {
      id: 'demo-undo',
      group: 'edit',
      order: 1,
      component: () => <IconButton label="Undo" icon={<Undo2 />} size="sm" />,
    },
    {
      id: 'demo-redo',
      group: 'edit',
      order: 2,
      component: () => <IconButton label="Redo" icon={<Redo2 />} size="sm" />,
    },
    {
      id: 'demo-run',
      group: 'run',
      order: 1,
      component: () => (
        <Button size="sm" variant="primary" leadingIcon={<Play />}>
          Run
        </Button>
      ),
    },
  ],
}

const source = sourceFrom(SAMPLE)

export function ShellSection() {
  return (
    <Section
      id="shell"
      title="App shell"
      description="The shell draws whatever features contribute: toolbar items by group, panels by region, one canvas and always-mounted overlays. This preview feeds it fake contributions. Drag a handle to resize, collapse a panel with its chevron, press Ctrl+K for the command palette."
    >
      <Demo
        title="Shell with sample contributions"
        note="Left: Palette (open by default). Right: Settings and Lesson tabs. Bottom: Problems, collapsed until opened."
      >
        <div
          className="h-[520px] w-full overflow-hidden rounded-lg border border-border"
          data-testid="shell-preview"
        >
          <Shell source={source} embedded className="h-full min-w-0" />
        </div>
      </Demo>
    </Section>
  )
}
