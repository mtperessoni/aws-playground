import { act, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useShellStore } from '@/core/shell/shellStore'
import { TooltipProvider } from '@/ui'
import { TERRAFORM_DIALOG } from '../actions'
import { ExportDialog } from '../ExportDialog'
import { haWebDesign, load } from './support'

// The real exporter, plus the warning a component without a mapper would produce.
vi.mock('@/core/terraform/export', async (original) => {
  const real = await original<typeof import('@/core/terraform/export')>()
  return {
    ...real,
    exportDesign: (...args: Parameters<typeof real.exportDesign>) => {
      const result = real.exportDesign(...args)
      return {
        ...result,
        diagnostics: [
          ...result.diagnostics,
          {
            severity: 'warning' as const,
            code: 'unmapped-component' as const,
            message: 'Component "web-alb" (alb) has no Terraform mapping yet.',
            nodeId: 'alb',
          },
        ],
      }
    },
  }
})

describe('REQ-010.1 warnings of the exporter', () => {
  it('REQ-010.1 lists a component without a mapping next to the files, and still allows the download', async () => {
    load(haWebDesign())
    render(
      <TooltipProvider>
        <ExportDialog />
      </TooltipProvider>,
    )
    act(() => useShellStore.getState().openDialog(TERRAFORM_DIALOG))
    const dialog = await screen.findByRole('dialog', { name: 'Export Terraform' })
    const warnings = await within(dialog).findByTestId('terraform-warnings')
    const row = warnings.querySelector('[data-code="unmapped-component"]') as HTMLElement
    expect(row).toHaveTextContent('has no Terraform mapping yet')
    expect(row).toHaveTextContent('web-alb')
    expect(within(dialog).getByRole('button', { name: 'Download .zip' })).toBeEnabled()
  })
})
