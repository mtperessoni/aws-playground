import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import JSZip from 'jszip'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { downloadBlob } from '@/core/files/io'
import { evaluateDesign } from '@/core/rules/engine'
import { registerContributions } from '@/core/shell/registry'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useShellStore } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import { AWS_PROVIDER_VERSION, blocksForNode, exportDesign, nodesAtLine } from '@/core/terraform'
import { getExportEntries } from '@/features/projects/exports'
import { TooltipProvider } from '@/ui'
import { TERRAFORM_DIALOG, TERRAFORM_PANEL } from '../actions'
import { CodeView } from '../CodeView'
import contributions from '../contributions'
import { ExportDialog } from '../ExportDialog'
import { haWebDesign, load, misplacedEc2Design } from './support'

vi.mock('@/core/files/io', async (original) => ({
  ...(await original<typeof import('@/core/files/io')>()),
  downloadBlob: vi.fn(),
}))

// The real exporter, observed: the closed dialog and the hidden panel must not run it.
vi.mock('@/core/terraform/export', async (original) => {
  const real = await original<typeof import('@/core/terraform/export')>()
  return { ...real, exportDesign: vi.fn(real.exportDesign) }
})

const mount = (ui: React.ReactElement) => render(<TooltipProvider>{ui}</TooltipProvider>)
const openDialog = () => act(() => useShellStore.getState().openDialog(TERRAFORM_DIALOG))
const dialog = () => screen.findByRole('dialog', { name: 'Export Terraform' })

beforeEach(() => {
  vi.mocked(downloadBlob).mockClear()
})

describe('REQ-010.4 the dialog refuses a design that breaks an AWS rule', () => {
  it('REQ-010.4 lists every blocking violation and disables the download', async () => {
    load(misplacedEc2Design())
    const blocking = evaluateDesign(useDesignStore.getState().design).filter(
      (f) => f.severity === 'block',
    )
    expect(blocking.length).toBeGreaterThan(0)

    mount(<ExportDialog />)
    openDialog()
    const d = await dialog()
    await within(d).findByTestId('terraform-refused')
    const items = within(within(d).getByRole('list', { name: 'Blocking violations' })).getAllByRole(
      'listitem',
    )
    expect(items).toHaveLength(blocking.length)
    for (const li of items) expect(li).toHaveAttribute('data-severity', 'block')
    // The explanation is open: every "no" teaches.
    expect(within(d).getAllByRole('link', { name: /AWS documentation/ }).length).toBeGreaterThan(0)
    expect(within(d).getByRole('button', { name: 'Download .zip' })).toBeDisabled()
    expect(within(d).queryByTestId('terraform-files')).toBeNull()
  })

  it('REQ-010.4 clicking a violation focuses its node on the canvas and leaves the dialog', async () => {
    load(misplacedEc2Design())
    mount(<ExportDialog />)
    openDialog()
    const d = await dialog()
    const list = await within(d).findByRole('list', { name: 'Blocking violations' })
    await userEvent.setup().click(within(list).getAllByRole('button')[0] as HTMLElement)
    expect(useSelectionStore.getState().focusNodeId).toBe('web-1')
    expect(useSelectionStore.getState().nodeIds).toEqual(['web-1'])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

describe('REQ-010.1 the dialog exports a zip of Terraform', () => {
  it('REQ-010.1 shows the files with sizes, the pinned provider, the variables and the never-applied note', async () => {
    load(haWebDesign())
    mount(<ExportDialog />)
    openDialog()
    const d = await dialog()
    const table = await within(d).findByTestId('terraform-files')
    for (const name of [
      'versions.tf',
      'providers.tf',
      'variables.tf',
      'main.tf',
      'outputs.tf',
      'README.md',
    ]) {
      const row = table.querySelector(`[data-file="${name}"]`) as HTMLElement
      expect(row, name).not.toBeNull()
      expect(row.textContent).toMatch(/\d+ (B|KB)/)
    }
    expect(within(d).getByTestId('terraform-provider')).toHaveTextContent(
      `hashicorp/aws pinned to exactly ${AWS_PROVIDER_VERSION}`,
    )
    expect(AWS_PROVIDER_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
    expect(within(d).getByText('This code was never applied')).toBeInTheDocument()
    expect(within(d).getByRole('button', { name: 'Download .zip' })).toBeEnabled()
  })

  it('REQ-010.5 lists region, CIDR blocks and instance types as variables with the design values', async () => {
    load(haWebDesign())
    mount(<ExportDialog />)
    openDialog()
    const vars = await within(await dialog()).findByTestId('terraform-variables')
    const row = (name: string) => vars.querySelector(`[data-variable="${name}"]`) as HTMLElement
    expect(row('region')).toHaveTextContent('us-east-1')
    expect(row('web_vpc_cidr_block')).toHaveTextContent('10.0.0.0/16')
    expect(row('public_a_cidr_block')).toHaveTextContent('10.0.1.0/24')
    expect(row('web_fleet_instance_type')).toHaveTextContent('t4g.micro')
  })

  it('REQ-010.1 Download .zip builds the zip of this design and starts the download', async () => {
    load(haWebDesign())
    mount(<ExportDialog />)
    openDialog()
    const d = await dialog()
    const button = within(d).getByRole('button', { name: 'Download .zip' })
    await waitFor(() => expect(button).toBeEnabled())
    await userEvent.setup().click(button)
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1))
    const [filename, blob] = vi.mocked(downloadBlob).mock.calls[0] as [string, Blob]
    expect(filename).toBe('highly-available-web-app-terraform.zip')
    expect(blob.type).toBe('application/zip')
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const versions = await zip
      .file('highly-available-web-app-terraform/versions.tf')
      ?.async('string')
    expect(versions).toContain(`version = "${AWS_PROVIDER_VERSION}"`)
    const names = Object.keys(zip.files)
    const exported = exportDesign(useDesignStore.getState().design)
    expect(names.sort()).toEqual(
      exported.files.map((f) => `highly-available-web-app-terraform/${f.path}`).sort(),
    )
  })

  it('REQ-010.7 "Read the code next to the canvas" opens the code view and leaves the dialog', async () => {
    load(haWebDesign())
    mount(<ExportDialog />)
    openDialog()
    const d = await dialog()
    await userEvent
      .setup()
      .click(await within(d).findByRole('button', { name: 'Read the code next to the canvas' }))
    expect(useShellStore.getState().openPanels.bottom).toBe(TERRAFORM_PANEL)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('REQ-010.1 does not call the exporter or download while the dialog is closed', async () => {
    load(haWebDesign())
    vi.mocked(exportDesign).mockClear()
    mount(<ExportDialog />)
    await new Promise((r) => setTimeout(r, 100))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(exportDesign).not.toHaveBeenCalled()
    expect(downloadBlob).not.toHaveBeenCalled()
    openDialog()
    await within(await dialog()).findByTestId('terraform-files')
    expect(exportDesign).toHaveBeenCalledTimes(1)
  })
})

describe('REQ-010.7 the code view highlights what a node produced', () => {
  it('REQ-010.7 shows the generated files as tabs with numbered, read-only lines', async () => {
    load(haWebDesign())
    mount(<CodeView active />)
    const tabs = await screen.findByRole('tablist', { name: 'Terraform files' })
    const names = within(tabs)
      .getAllByRole('tab')
      .map((t) => t.textContent)
    expect(names).toEqual(expect.arrayContaining(['main.tf', 'versions.tf', 'variables.tf']))
    const lines = await screen.findAllByTestId('code-line')
    expect(lines[0]).toHaveAttribute('data-line', '1')
    expect(screen.getByRole('region', { name: 'main.tf source, read only' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
    await userEvent.setup().click(within(tabs).getByRole('tab', { name: 'versions.tf' }))
    expect(await screen.findByText(AWS_PROVIDER_VERSION, { exact: false })).toBeInTheDocument()
  })

  it('REQ-010.7 selecting the ALB highlights its aws_lb block', async () => {
    load(haWebDesign())
    mount(<CodeView active />)
    await screen.findAllByTestId('code-line')
    expect(document.querySelector('[data-highlighted]')).toBeNull()

    act(() => useSelectionStore.getState().select({ nodeIds: ['alb'] }))

    const lb = await waitFor(() => {
      const el = document.querySelector('[data-address="aws_lb.web_alb"]') as HTMLElement
      expect(el).toHaveAttribute('data-highlighted')
      return el
    })
    expect(lb).toHaveTextContent('resource "aws_lb" "web_alb" {')
    const expected = blocksForNode(
      exportDesign(useDesignStore.getState().design).sourceMap,
      'alb',
    ).filter((e) => e.file === 'main.tf')
    const highlightedLines = document.querySelectorAll('[data-highlighted]').length
    expect(highlightedLines).toBe(expected.reduce((n, e) => n + e.endLine - e.startLine + 1, 0))
    // Another node's block stays plain.
    expect(document.querySelector('[data-address="aws_vpc.web_vpc"]')).not.toHaveAttribute(
      'data-highlighted',
    )
    expect(screen.getByTestId('code-status')).toHaveTextContent(/web-alb: \d+ highlighted blocks/)
    // The listener and target group the ALB maps to are highlighted too.
    expect(document.querySelector('[data-address^="aws_lb_listener."]')).toHaveAttribute(
      'data-highlighted',
    )
  })

  it('REQ-010.7 a selection whose code is in another file brings that file forward', async () => {
    load(haWebDesign())
    mount(<CodeView active />)
    await screen.findAllByTestId('code-line')
    // The region node owns the provider block (providers.tf) and var.region (variables.tf).
    act(() => useSelectionStore.getState().select({ nodeIds: ['region'] }))
    await waitFor(() => {
      const current = screen
        .getAllByRole('tab')
        .find((t) => t.getAttribute('data-state') === 'active')
      expect(current?.textContent).toMatch(/^(providers|variables)\.tf/)
    })
    expect(document.querySelector('[data-highlighted]')).not.toBeNull()
  })

  it('REQ-010.7 says so when the selected node produces no Terraform', async () => {
    load(haWebDesign())
    mount(<CodeView active />)
    await screen.findAllByTestId('code-line')
    act(() => useSelectionStore.getState().select({ nodeIds: ['users'] }))
    await waitFor(() =>
      expect(screen.getByTestId('code-status')).toHaveTextContent(/produces no Terraform/),
    )
    expect(document.querySelector('[data-highlighted]')).toBeNull()
  })

  it('REQ-010.7 clicking a block selects the node that produced it', async () => {
    load(haWebDesign())
    mount(<CodeView active />)
    const lb = await waitFor(() => {
      const el = document.querySelector('[data-address="aws_lb.web_alb"]') as HTMLElement
      expect(el).not.toBeNull()
      return el
    })
    await userEvent.setup().click(lb.querySelector('code') as HTMLElement)
    expect(useSelectionStore.getState().nodeIds).toEqual(['alb'])
    expect(useSelectionStore.getState().focusNodeId).toBe('alb')
    await waitFor(() =>
      expect(document.querySelector('[data-address="aws_lb.web_alb"]')).toHaveAttribute(
        'data-highlighted',
      ),
    )
  })

  it('REQ-010.7 the block buttons work from the keyboard: Enter selects, arrows move between blocks', async () => {
    load(haWebDesign())
    mount(<CodeView active />)
    const first = (
      await screen.findAllByRole('button', { name: /^Line \d+, select .* on the canvas/ })
    )[0] as HTMLElement
    const user = userEvent.setup()
    first.focus()
    await user.keyboard('{ArrowDown}')
    const second = document.activeElement as HTMLElement
    expect(second).not.toBe(first)
    expect(second).toHaveAttribute('data-block-button')
    await user.keyboard('{Enter}')
    const line = Number(second.dataset.line)
    const sourceMap = exportDesign(useDesignStore.getState().design).sourceMap
    const origins = [...new Set(nodesAtLine(sourceMap, 'main.tf', line).map((e) => e.nodeId))]
    expect(origins.length).toBeGreaterThan(0)
    expect(useSelectionStore.getState().nodeIds).toEqual(origins)
    // One tab stop for the whole file.
    const stops = document.querySelectorAll('[data-block-button]:not([tabindex="-1"])')
    expect(stops).toHaveLength(1)
  })

  it('REQ-010.7 copies the file shown', async () => {
    load(haWebDesign())
    const user = userEvent.setup() // installs its own clipboard stub: replace it after
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    mount(<CodeView active />)
    await screen.findAllByTestId('code-line')
    await user.click(screen.getByRole('button', { name: 'Copy main.tf' }))
    const main = exportDesign(useDesignStore.getState().design).files.find(
      (f) => f.path === 'main.tf',
    )
    expect(writeText).toHaveBeenCalledWith(main?.content)
  })

  it('REQ-010.4 shows the refusal instead of code when the design breaks a rule', async () => {
    load(misplacedEc2Design())
    mount(<CodeView active />)
    expect(await screen.findByTestId('terraform-refused')).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Blocking violations' })).toBeInTheDocument()
    expect(screen.queryAllByTestId('code-line')).toHaveLength(0)
    await userEvent
      .setup()
      .click(
        within(screen.getByRole('list', { name: 'Blocking violations' })).getAllByRole(
          'button',
        )[0] as HTMLElement,
      )
    expect(useSelectionStore.getState().focusNodeId).toBe('web-1')
  })

  it('REQ-010.7 follows the design: a change shows up after a short pause, and a break turns into the refusal', async () => {
    load(haWebDesign())
    mount(<CodeView active />)
    await screen.findAllByTestId('code-line')
    expect(document.body.textContent).toContain('web_alb')
    act(() =>
      useDesignStore.getState().commit((d) => {
        const alb = d.nodes.find((n) => n.id === 'alb')
        if (alb) alb.name = 'edge-balancer'
      }),
    )
    await waitFor(() => expect(document.body.textContent).toContain('edge_balancer'), {
      timeout: 3000,
    })
    expect(document.body.textContent).not.toContain('"web_alb"')
    act(() =>
      useDesignStore.getState().commit((d) => {
        const alb = d.nodes.find((n) => n.id === 'alb')
        if (alb) alb.parentId = 'region'
      }),
    )
    await screen.findByTestId('terraform-refused', undefined, { timeout: 3000 })
  })

  it('REQ-010.7 computes nothing while the panel is not the open one', async () => {
    load(haWebDesign())
    mount(<CodeView active={false} />)
    vi.mocked(exportDesign).mockClear()
    await new Promise((r) => setTimeout(r, 450))
    expect(screen.queryAllByTestId('code-line')).toHaveLength(0)
    expect(exportDesign).not.toHaveBeenCalled()
  })

  it('REQ-010.7 asks the learner to add something when the canvas is empty', async () => {
    load({ ...haWebDesign(), nodes: [], edges: [] })
    mount(<CodeView active />)
    expect(await screen.findByText('Nothing to export yet')).toBeInTheDocument()
  })
})

describe('REQ-010.1 the feature plugs into the shell', () => {
  it('REQ-010.1 contributes the code panel (bottom), a file toolbar button and the dialog', () => {
    expect(contributions.panels?.map((p) => [p.id, p.region])).toEqual([
      [TERRAFORM_PANEL, 'bottom'],
    ])
    expect(contributions.toolbar?.map((t) => [t.id, t.group])).toEqual([
      ['terraform-export', 'file'],
    ])
    expect(contributions.overlays?.map((o) => o.id)).toEqual(['terraform-dialog'])
  })

  it('REQ-010.1 adds "Export Terraform…" to the Export menu, which opens the dialog', () => {
    load(haWebDesign())
    const entry = getExportEntries().find((e) => e.id === 'terraform')
    expect(entry?.label).toBe('Export Terraform…')
    entry?.onSelect(useDesignStore.getState().design)
    expect(useShellStore.getState().dialogs[TERRAFORM_DIALOG]).toBe(true)
  })

  it('REQ-010.1 the toolbar button opens the dialog', async () => {
    registerContributions([contributions])
    load(haWebDesign())
    const Button = contributions.toolbar?.[0]?.component as React.ComponentType
    mount(<Button />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Terraform' }))
    expect(useShellStore.getState().dialogs[TERRAFORM_DIALOG]).toBe(true)
  })
})
