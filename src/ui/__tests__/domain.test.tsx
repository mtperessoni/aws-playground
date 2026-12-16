import './helpers'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useShellStore } from '@/core/shell/shellStore'
import {
  COMPONENT_ICON_IDS,
  ComponentIcon,
  ContainerBoundary,
  categoryOf,
  ExplanationBlock,
  edgeStyle,
  hasComponentIcon,
  MetricBar,
  MiniDiagram,
  NodeCard,
  ViolationItem,
} from '@/ui'

// Component ids fixed in docs/engineering/README.md section 7.
const GUIDE_IDS = [
  'region',
  'az',
  'vpc',
  'subnet',
  'route-table',
  'internet-gateway',
  'nat-gateway',
  'security-group',
  'vpc-endpoint',
  'vpc-peering',
  'ec2',
  'auto-scaling-group',
  'alb',
  'nlb',
  'lambda',
  'rds',
  'elasticache',
  'dynamodb',
  's3',
  'sqs',
  'api-gateway',
  'cloudfront',
  'route53',
  'clients',
  'eks-cluster',
  'eks-node-group',
  'fargate-profile',
  'ecs-cluster',
  'ecs-service',
  'agent-newrelic',
  'agent-datadog',
  'agent-cloudwatch',
  'agent-otel',
  'agent-fluent-bit',
  'backend',
]

describe('ComponentIcon', () => {
  it('maps every component id of the engineering guide', () => {
    for (const id of GUIDE_IDS) {
      expect(hasComponentIcon(id), id).toBe(true)
      expect(COMPONENT_ICON_IDS).toContain(id)
      expect(categoryOf(id)).not.toBeUndefined()
    }
  })

  it('falls back to a generic icon for an unknown id', () => {
    const { container } = render(<ComponentIcon id="brand-new-thing" label="New thing" />)
    expect(screen.getByRole('img', { name: 'New thing' })).toBeInTheDocument()
    expect(container.querySelector('svg')).not.toBeNull()
  })

  it('is hidden from assistive tech when decorative', () => {
    const { container } = render(<ComponentIcon id="ec2" />)
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true')
  })
})

describe('NodeCard', () => {
  it('names itself with its state and exposes validation and run states as attributes', () => {
    render(
      <NodeCard componentId="ec2" name="web-1" subtitle="t3.micro" selected validation="error" />,
    )
    const card = screen.getByRole('group', { name: /web-1, t3.micro \(selected, error\)/ })
    expect(card).toHaveAttribute('data-selected', 'true')
    expect(card).toHaveAttribute('data-validation', 'error')
    expect(screen.getByRole('img', { name: 'Error' })).toBeInTheDocument()
  })

  it('shows a utilisation meter', () => {
    render(<NodeCard componentId="ec2" name="web-2" run="warn" utilization={0.8} />)
    expect(screen.getByRole('meter', { name: 'web-2 utilisation' })).toHaveAttribute(
      'data-status',
      'warn',
    )
    expect(screen.getByRole('img', { name: 'Under pressure' })).toBeInTheDocument()
  })

  it('shows and names the subnets a component spans', () => {
    render(
      <NodeCard
        componentId="auto-scaling-group"
        name="web-fleet"
        subtitle="t4g.micro"
        placement="in private-a · private-b"
      />,
    )
    expect(
      screen.getByRole('group', { name: 'web-fleet, t4g.micro, in private-a · private-b' }),
    ).toBeInTheDocument()
    expect(screen.getByTestId('node-placement')).toHaveTextContent('in private-a · private-b')
  })

  it('has no placement line when the drawing already shows where it runs', () => {
    render(<NodeCard componentId="ec2" name="web-3" subtitle="t3.micro" />)
    expect(screen.queryByTestId('node-placement')).toBeNull()
  })
})

describe('ContainerBoundary', () => {
  it('labels public and private subnets with a word, not only a colour', () => {
    render(
      <>
        <ContainerBoundary kind="subnet-public" label="public-a" meta="10.0.1.0/24" />
        <ContainerBoundary kind="subnet-private" label="app-a" state="violation" />
      </>,
    )
    expect(screen.getByText('Public')).toBeInTheDocument()
    expect(screen.getByText('Private')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /Public subnet public-a/ })).toHaveAttribute(
      'data-kind',
      'subnet-public',
    )
    expect(
      screen.getByRole('group', { name: /Private subnet app-a \(has a violation\)/ }),
    ).toHaveAttribute('data-state', 'violation')
  })
})

describe('ExplanationBlock and ViolationItem', () => {
  beforeEach(() => useShellStore.setState({ lesson: null, openPanels: {} }))

  it('opens the lesson through the shell by default', async () => {
    const user = userEvent.setup()
    render(
      <ExplanationBlock
        what="EC2 must be in a subnet"
        why="Instances get an address from a subnet"
        lesson={{ lessonId: 'ec2', section: 'how-it-works' }}
        docUrl="https://docs.aws.amazon.com/x"
      />,
    )
    expect(screen.getByText(/Instances get an address/)).toBeInTheDocument()
    const link = screen.getByRole('link', { name: /AWS documentation/ })
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(link).toHaveAttribute('target', '_blank')
    await user.click(screen.getByRole('button', { name: 'Open lesson' }))
    expect(useShellStore.getState().lesson).toEqual({ lessonId: 'ec2', section: 'how-it-works' })
  })

  it('uses onOpenLesson when given, and flags assumed rules', async () => {
    const user = userEvent.setup()
    const onOpenLesson = vi.fn()
    render(
      <ExplanationBlock
        what="x"
        lesson={{ lessonId: 'vpc' }}
        onOpenLesson={onOpenLesson}
        assumed
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Open lesson' }))
    expect(onOpenLesson).toHaveBeenCalledWith({ lessonId: 'vpc' })
    expect(screen.getByText('Assumed')).toBeInTheDocument()
  })

  it('ViolationItem selects on click and discloses the explanation', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    render(
      <ul>
        <ViolationItem
          severity="warn"
          what="Single AZ"
          why="One AZ is a single point of failure"
          subject="nat-a"
          lesson={{ lessonId: 'nat-gateway' }}
          onSelect={onSelect}
        />
      </ul>,
    )
    await user.click(screen.getByRole('button', { name: /Single AZ/ }))
    expect(onSelect).toHaveBeenCalledTimes(1)
    const toggle = screen.getByRole('button', { name: 'Show explanation' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await user.click(toggle)
    expect(screen.getByRole('button', { name: 'Hide explanation' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    expect(screen.getByText(/single point of failure/)).toBeInTheDocument()
  })
})

describe('MiniDiagram, MetricBar, edgeStyle', () => {
  it('MiniDiagram describes its nesting in words', () => {
    render(<MiniDiagram scope="subnet" componentName="NAT gateway" componentId="nat-gateway" />)
    expect(
      screen.getByRole('img', {
        name: /NAT gateway\. Lives in a subnet, inside an Availability Zone, inside a VPC, inside a Region\./,
      }),
    ).toBeInTheDocument()
  })

  it('MetricBar repeats its status as a word', () => {
    render(<MetricBar label="CPU" value={0.95} />)
    expect(screen.getByText('Critical')).toBeInTheDocument()
    expect(screen.getByRole('meter', { name: 'CPU' })).toHaveAttribute('aria-valuetext', '95 %')
  })

  it('edgeStyle reads from the edge tokens', () => {
    expect(edgeStyle('route').stroke).toBe('var(--edge-route)')
    expect(edgeStyle('blocked').strokeDasharray).toBe('var(--edge-blocked-dash)')
  })
})
