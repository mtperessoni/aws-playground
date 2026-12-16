import { FileCode } from 'lucide-react'
import type { Contributions } from '@/core/shell/contributions'
// The one cross-feature import: the Export menu is owned by `projects`, which documents
// `registerExportEntry` as the way for other features to add an entry to it.
import { registerExportEntry } from '@/features/projects/exports'
import { IconButton } from '@/ui'
import { openExportDialog, TERRAFORM_PANEL } from './actions'
import { TerraformPanel } from './CodeView'
import { ExportDialog } from './ExportDialog'
import { t } from './strings'

registerExportEntry({
  id: 'terraform',
  label: t('menu.export', 'Export Terraform…'),
  order: 30,
  onSelect: () => openExportDialog(),
})

function TerraformButton() {
  return (
    <IconButton
      label={t('toolbar.label', 'Terraform')}
      icon={<FileCode />}
      onClick={openExportDialog}
    />
  )
}

/** Terraform export (PRD-010): the Export menu entry, a toolbar button, the dialog and the code view. */
export default {
  panels: [
    {
      id: TERRAFORM_PANEL,
      region: 'bottom',
      title: 'Terraform',
      icon: 'code',
      order: 30,
      component: TerraformPanel,
    },
  ],
  toolbar: [{ id: 'terraform-export', group: 'file', order: 45, component: TerraformButton }],
  overlays: [{ id: 'terraform-dialog', component: ExportDialog }],
} satisfies Contributions
