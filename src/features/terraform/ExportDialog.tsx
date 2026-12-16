import { Code, Download } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import type { Design } from '@/core/design/schema'
import type { Finding } from '@/core/rules/types'
import { useShellStore } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import {
  AWS_PROVIDER_VERSION,
  downloadTerraformZip,
  type ExportResult,
  TERRAFORM_REQUIRED_VERSION,
  zipFolderName,
} from '@/core/terraform'
import {
  Badge,
  Button,
  Callout,
  Dialog,
  DialogClose,
  DialogContent,
  Spinner,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from '@/ui'
import {
  closeExportDialog,
  focusFinding,
  nodeLabel,
  openCodeView,
  TERRAFORM_DIALOG,
} from './actions'
import { ExportRefusal, FindingRow } from './ExportRefusal'
import { t } from './strings'
import { useTerraformExport } from './useTerraformExport'
import { byteLength, formatBytes, readVariables } from './variables'

function Section({
  title,
  count,
  children,
}: {
  title: string
  count?: number
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-fg">
        {title}
        {count === undefined ? null : <Badge>{count}</Badge>}
      </h3>
      {children}
    </section>
  )
}

function FileTable({ result }: { result: ExportResult }) {
  return (
    <Table aria-label={t('dialog.files.label', 'Files in the zip')} data-testid="terraform-files">
      <TableCaption className="sr-only">{t('dialog.files.label', 'Files in the zip')}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>{t('dialog.files.name', 'File')}</TableHead>
          <TableHead className="text-right">{t('dialog.files.lines', 'Lines')}</TableHead>
          <TableHead className="text-right">{t('dialog.files.size', 'Size')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {result.files.map((f) => (
          <TableRow key={f.path} data-file={f.path}>
            <TableCell className="font-mono text-xs">{f.path}</TableCell>
            <TableCell className="text-right font-mono text-xs">
              {f.content.split('\n').length - (f.content.endsWith('\n') ? 1 : 0)}
            </TableCell>
            <TableCell className="text-right font-mono text-xs">
              {formatBytes(byteLength(f.content))}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function VariableTable({ result }: { result: ExportResult }) {
  const variables = readVariables(result.files, result.sourceMap)
  return (
    <Table
      aria-label={t('dialog.variables.label', 'Variables in variables.tf')}
      data-testid="terraform-variables"
    >
      <TableCaption className="sr-only">
        {t('dialog.variables.label', 'Variables in variables.tf')}
      </TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>{t('dialog.variables.name', 'Variable')}</TableHead>
          <TableHead>{t('dialog.variables.default', 'Default (from the design)')}</TableHead>
          <TableHead>{t('dialog.variables.description', 'What it sets')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {variables.map((v) => (
          <TableRow key={v.name} data-variable={v.name}>
            <TableCell className="font-mono text-xs">{v.name}</TableCell>
            <TableCell className="font-mono text-xs">
              {v.defaultValue === '' ? '""' : v.defaultValue}
            </TableCell>
            <TableCell className="text-xs text-fg-muted">{v.description}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** Warnings of the export: components it could not map, defaults it chose, and advisory rule findings. */
function Warnings({
  result,
  design,
  onSelectFinding,
}: {
  result: ExportResult
  design: Design
  onSelectFinding: (finding: Finding) => void
}) {
  const diagnostics = result.diagnostics.filter((d) => d.severity === 'warning')
  const count = diagnostics.length + result.warnings.length
  if (count === 0) return null
  return (
    <Section title={t('dialog.warnings', 'Warnings')} count={count}>
      <ul
        aria-label={t('dialog.warnings', 'Warnings')}
        className="flex flex-col gap-1.5"
        data-testid="terraform-warnings"
      >
        {diagnostics.map((d) => (
          <li
            key={`${d.code}:${d.nodeId ?? ''}:${d.message}`}
            data-code={d.code}
            className="flex items-start gap-2 rounded-md border border-border bg-surface-raised p-2 text-sm"
          >
            <Badge tone="warn" size="sm">
              {t('dialog.warning', 'Warning')}
            </Badge>
            <span className="min-w-0 flex-1">
              {d.message}
              {d.nodeId ? (
                <span className="block font-mono text-xs text-fg-muted">
                  {nodeLabel(design, d.nodeId)}
                </span>
              ) : null}
            </span>
          </li>
        ))}
        {result.warnings.map((f) => (
          <FindingRow key={f.key} finding={f} design={design} onSelect={onSelectFinding} />
        ))}
      </ul>
    </Section>
  )
}

function ExportSummary({
  result,
  design,
  onSelectFinding,
}: {
  result: ExportResult
  design: Design
  onSelectFinding: (finding: Finding) => void
}) {
  return (
    <div className="flex flex-col gap-4">
      <Callout tone="info" title={t('dialog.neverApplied.title', 'This code was never applied')}>
        {t(
          'dialog.neverApplied.body',
          'The playground never runs terraform plan or apply and never holds AWS credentials. The code has no credentials, no remote backend and no account id. Read it, then run terraform init and terraform validate before you trust it.',
        )}
      </Callout>
      <Section title={t('dialog.provider.title', 'Provider')}>
        <p className="text-sm text-fg" data-testid="terraform-provider">
          <span className="font-mono">hashicorp/aws</span>{' '}
          {t('dialog.provider.pinned', 'pinned to exactly')}{' '}
          <span className="font-mono font-semibold">{AWS_PROVIDER_VERSION}</span>
          {', Terraform '}
          <span className="font-mono">{TERRAFORM_REQUIRED_VERSION}</span>
        </p>
      </Section>
      <Section title={t('dialog.files.title', 'Files')} count={result.files.length}>
        <FileTable result={result} />
        <Button
          variant="link"
          size="sm"
          className="self-start"
          leadingIcon={<Code />}
          onClick={() => {
            openCodeView()
            closeExportDialog()
          }}
        >
          {t('dialog.openCode', 'Read the code next to the canvas')}
        </Button>
      </Section>
      <Section
        title={t('dialog.variables.title', 'Variables')}
        count={readVariables(result.files, result.sourceMap).length}
      >
        <p className="text-xs text-fg-muted">
          {t(
            'dialog.variables.hint',
            'The region, CIDR blocks, instance types and sizes of your design, each with your value as the default.',
          )}
        </p>
        <VariableTable result={result} />
      </Section>
      <Warnings result={result} design={design} onSelectFinding={onSelectFinding} />
    </div>
  )
}

/**
 * The export dialog (REQ-010.1, REQ-010.4): refuses and lists the violations when the design
 * breaks an AWS rule, otherwise shows what the zip holds and downloads it.
 */
export function ExportDialog() {
  const open = useShellStore((s) => Boolean(s.dialogs[TERRAFORM_DIALOG]))
  const openDialog = useShellStore((s) => s.openDialog)
  const closeDialog = useShellStore((s) => s.closeDialog)
  const state = useTerraformExport(open, 0)
  const [busy, setBusy] = useState(false)

  const result = state?.result ?? null
  const design = state?.design
  const refused = result !== null && !result.ok
  const ready = Boolean(result?.ok) && !state?.stale

  // The dialog is modal: to show the node on the canvas it has to get out of the way.
  const showOnCanvas = (finding: Finding) => {
    closeExportDialog()
    focusFinding(finding)
  }

  const download = async () => {
    const current = useDesignStore.getState().design
    setBusy(true)
    try {
      const outcome = await downloadTerraformZip(current)
      if (outcome.ok) {
        toast.success(
          t('dialog.downloaded', 'Downloaded {{name}}.zip', { name: zipFolderName(current) }),
        )
      } else {
        toast.error(
          t('dialog.downloadRefused', 'The design changed and is now refused; review the list.'),
        )
      }
    } catch (e) {
      toast.error(
        t('dialog.downloadFailed', 'Could not build the zip: {{message}}', {
          message: e instanceof Error ? e.message : String(e),
        }),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => (o ? openDialog(TERRAFORM_DIALOG) : closeDialog(TERRAFORM_DIALOG))}
    >
      <DialogContent
        size="lg"
        title={t('dialog.title', 'Export Terraform')}
        description={t(
          'dialog.description',
          'Terraform for the AWS provider, generated from the design on the canvas.',
        )}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="ghost">{t('dialog.close', 'Close')}</Button>
            </DialogClose>
            <Button
              variant="primary"
              leadingIcon={<Download />}
              disabled={!ready}
              loading={busy}
              onClick={() => void download()}
            >
              {t('dialog.download', 'Download .zip')}
            </Button>
          </>
        }
      >
        {result === null || design === undefined ? (
          <div className="flex items-center gap-2 p-4 text-sm text-fg-muted">
            {state?.error ? (
              <Callout tone="block" title={t('dialog.failed', 'The export failed')}>
                {state.error}
              </Callout>
            ) : (
              <>
                <Spinner size="sm" label={null} />
                <span role="status">{t('dialog.preparing', 'Generating Terraform…')}</span>
              </>
            )}
          </div>
        ) : refused ? (
          <ExportRefusal result={result} design={design} onSelectFinding={showOnCanvas} expanded />
        ) : (
          <ExportSummary result={result} design={design} onSelectFinding={showOnCanvas} />
        )}
      </DialogContent>
    </Dialog>
  )
}
