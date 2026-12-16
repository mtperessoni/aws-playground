import { Boxes, Inbox } from 'lucide-react'
import { useState } from 'react'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Badge,
  Button,
  Callout,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  EmptyState,
  Kbd,
  Meter,
  Progress,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  ScrollArea,
  Separator,
  SeverityBadge,
  Skeleton,
  Spinner,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/ui'
import { Demo, Item, Section } from './parts'

const ROWS = [
  { name: 'web-1', type: 'ec2', cidr: '10.0.11.14', status: 'ok' as const },
  { name: 'web-2', type: 'ec2', cidr: '10.0.12.27', status: 'warn' as const },
  { name: 'db', type: 'rds', cidr: '10.0.12.80', status: 'fail' as const },
]
const STATUS_TEXT = { ok: 'Healthy', warn: 'Under pressure', fail: 'Failing' }

function Navigation() {
  const [open, setOpen] = useState('a')
  return (
    <Demo
      title="Tabs and Accordion"
      note="Tabs: arrow keys move, Home/End jump. Accordion: Enter/Space toggle, arrow keys move between headers."
    >
      <Item label="Tabs (line)">
        <Tabs defaultValue="settings" className="w-80">
          <TabsList aria-label="Component details">
            <TabsTrigger value="settings">Settings</TabsTrigger>
            <TabsTrigger value="problems">Problems</TabsTrigger>
            <TabsTrigger value="lesson" disabled>
              Lesson
            </TabsTrigger>
          </TabsList>
          <TabsContent value="settings" className="p-3 text-sm text-fg-muted">
            Settings content.
          </TabsContent>
          <TabsContent value="problems" className="p-3 text-sm text-fg-muted">
            Problems content.
          </TabsContent>
        </Tabs>
      </Item>
      <Item label="Tabs (pill)">
        <Tabs defaultValue="a">
          <TabsList variant="pill" aria-label="View">
            <TabsTrigger value="a">Overview</TabsTrigger>
            <TabsTrigger value="b">Details</TabsTrigger>
          </TabsList>
          <TabsContent value="a" className="pt-2 text-sm text-fg-muted">
            Overview content.
          </TabsContent>
          <TabsContent value="b" className="pt-2 text-sm text-fg-muted">
            Details content.
          </TabsContent>
        </Tabs>
      </Item>
      <Item label="Accordion (single)">
        <Accordion
          type="single"
          collapsible
          value={open}
          onValueChange={setOpen}
          className="w-80 rounded-md border border-border px-3"
        >
          <AccordionItem value="a">
            <AccordionTrigger>Limits and quotas</AccordionTrigger>
            <AccordionContent>Each Region has default quotas that can be raised.</AccordionContent>
          </AccordionItem>
          <AccordionItem value="b">
            <AccordionTrigger>Cost model</AccordionTrigger>
            <AccordionContent>You pay per hour and per GB processed.</AccordionContent>
          </AccordionItem>
        </Accordion>
      </Item>
    </Demo>
  )
}

function Feedback() {
  return (
    <>
      <Demo
        title="Badge and SeverityBadge"
        note="Severity follows the rules engine: block = AWS rejects it, warn = AWS allows it but advises against, info = a note. Each badge has an icon and a word."
      >
        <Item label="Badge tones">
          <span className="flex flex-wrap gap-2">
            {(['neutral', 'brand', 'ok', 'warn', 'fail', 'info', 'outline'] as const).map(
              (tone) => (
                <Badge key={tone} tone={tone}>
                  {tone}
                </Badge>
              ),
            )}
          </span>
        </Item>
        <Item label="Badge md">
          <Badge size="md" tone="brand">
            Skeleton phase
          </Badge>
        </Item>
        <Item label="SeverityBadge">
          <span className="flex gap-2">
            <SeverityBadge severity="block" />
            <SeverityBadge severity="warn" />
            <SeverityBadge severity="info" />
          </span>
        </Item>
      </Demo>
      <Demo
        title="Callout"
        note="Inline message with an optional title and action. block and warn are announced as alerts."
      >
        <div className="grid w-full max-w-4xl grid-cols-1 gap-3 md:grid-cols-2">
          <Callout tone="info" title="Good to know">
            A NAT gateway lives in a public subnet.
          </Callout>
          <Callout tone="success" title="Design is valid">
            No rule is broken.
          </Callout>
          <Callout
            tone="warn"
            title="Single point of failure"
            action={<Button size="sm">Add a second AZ</Button>}
          >
            Everything runs in one Availability Zone.
          </Callout>
          <Callout tone="block" title="Blocked by AWS">
            An EC2 instance must be launched in a subnet.
          </Callout>
        </div>
      </Demo>
      <Demo title="Progress, Meter, Spinner, Skeleton">
        <Item label="Progress (determinate)">
          <Progress aria-label="Import" value={64} className="w-56" />
        </Item>
        <Item label="Progress (indeterminate)">
          <Progress aria-label="Loading lesson" value={null} className="w-56" />
        </Item>
        <Item label="Meter ok / warn / fail (from thresholds)">
          <div className="flex w-56 flex-col gap-2">
            <Meter aria-label="Healthy" value={0.4} valueText="40 %" />
            <Meter aria-label="High" value={0.78} valueText="78 %" />
            <Meter aria-label="Critical" value={1.1} valueText="110 %" />
          </div>
        </Item>
        <Item label="Spinner sm / md / lg">
          <span className="flex items-center gap-3">
            <Spinner size="sm" />
            <Spinner />
            <Spinner size="lg" />
          </span>
        </Item>
        <Item label="Skeleton">
          <div className="flex w-56 flex-col gap-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        </Item>
      </Demo>
      <Demo title="EmptyState">
        <div className="grid w-full max-w-4xl grid-cols-1 gap-4 md:grid-cols-2">
          <Card flat>
            <EmptyState
              icon={<Boxes />}
              title="Your canvas is empty"
              description="Drag a component from the palette, or start from a template."
              action={<Button variant="primary">Browse templates</Button>}
            />
          </Card>
          <Card flat>
            <EmptyState
              icon={<Inbox />}
              title="No problems"
              description="The design follows every rule."
            />
          </Card>
        </div>
      </Demo>
    </>
  )
}

function Data() {
  return (
    <>
      <Demo
        title="Table"
        note="Semantic table: always a caption or label. Pair a status colour with its word."
      >
        <Table className="max-w-3xl">
          <TableCaption className="sr-only">Components in this design</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Address</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ROWS.map((r) => (
              <TableRow key={r.name}>
                <TableCell className="font-medium">{r.name}</TableCell>
                <TableCell>
                  <Badge>{r.type}</Badge>
                </TableCell>
                <TableCell className="font-mono text-xs">{r.cidr}</TableCell>
                <TableCell>
                  <Badge tone={r.status}>{STATUS_TEXT[r.status]}</Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Demo>
      <Demo title="Card, Separator, Kbd, ScrollArea">
        <Card className="w-72">
          <CardHeader>
            <CardTitle>NAT gateway</CardTitle>
            <CardDescription>Lets private subnets reach the internet.</CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-fg-muted">
            Lives in a public subnet and needs an Elastic IP.
          </CardContent>
          <CardFooter>
            <Button size="sm">Open lesson</Button>
            <Button size="sm" variant="ghost">
              Dismiss
            </Button>
          </CardFooter>
        </Card>
        <Item label="Separator and Kbd">
          <div className="flex items-center gap-3 text-sm">
            <span>Save</span>
            <Kbd>Ctrl+S</Kbd>
            <Separator orientation="vertical" className="h-4" />
            <span>Undo</span>
            <Kbd>Ctrl</Kbd>
            <Kbd>Z</Kbd>
          </div>
        </Item>
        <Item label="ScrollArea (focusable)">
          <ScrollArea
            focusable
            viewportLabel="Lesson text"
            className="h-24 w-64 rounded-md border border-border"
          >
            <div className="p-3 text-sm text-fg-muted">
              {Array.from({ length: 8 }, (_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: static demo content
                <p key={i} className="mb-2">
                  Line {i + 1}: a styled scroll area keeps the native scrolling and keyboard
                  behaviour.
                </p>
              ))}
            </div>
          </ScrollArea>
        </Item>
      </Demo>
    </>
  )
}

function Panels() {
  return (
    <Demo
      title="ResizablePanels"
      note="Wrapper over react-resizable-panels. Drag a handle, or focus it and use the arrow keys. A number is pixels, a string without a unit is a percentage."
    >
      <div className="h-56 w-full max-w-4xl overflow-hidden rounded-lg border border-border">
        <ResizablePanelGroup orientation="horizontal" id="gallery-demo">
          <ResizablePanel
            id="g-left"
            defaultSize={220}
            minSize={140}
            groupResizeBehavior="preserve-pixel-size"
          >
            <div className="p-3 text-sm text-fg-muted">Palette</div>
          </ResizablePanel>
          <ResizableHandle aria-label="Resize palette" />
          <ResizablePanel id="g-centre" minSize="30%">
            <div className="p-3 text-sm text-fg-muted">Canvas</div>
          </ResizablePanel>
          <ResizableHandle aria-label="Resize settings" />
          <ResizablePanel
            id="g-right"
            defaultSize={220}
            minSize={140}
            groupResizeBehavior="preserve-pixel-size"
          >
            <div className="p-3 text-sm text-fg-muted">Settings</div>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </Demo>
  )
}

export function DisplaySection() {
  return (
    <Section
      id="display"
      title="Navigation, feedback and data"
      description="Tabs, accordions, status badges, callouts, progress and meters, tables, cards, empty states and resizable layout."
    >
      <Navigation />
      <Feedback />
      <Data />
      <Panels />
    </Section>
  )
}
