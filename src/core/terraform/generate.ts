import { indexDesign } from '../design/design'
import type { Design, DesignNode } from '../design/schema'
import type { JsonValue } from '../json'
import {
  body,
  fromJson,
  nested,
  obj,
  outputBlock,
  printBlock,
  printFile,
  ref,
  str,
  type TfBlock,
  typeExpr,
  variableBlock,
} from './hcl'
import type { MapContext, TerraformMapper, VariableSpec, VariableType } from './mapper'
import { NameAllocator, sanitizeIdentifier } from './names'
import type { Diagnostic, SourceMapEntry, TfFile } from './types'

/** `hashicorp/aws` release pinned in every export (latest on registry.terraform.io, 2026-12-16). */
export const AWS_PROVIDER_VERSION = '6.75.0'
/** Oldest Terraform CLI the export is checked against (`terraform validate` on 1.9.8). */
export const TERRAFORM_REQUIRED_VERSION = '>= 1.9.0'
export const DEFAULT_REGION = 'us-east-1'

const ALLOWED_BLOCKS = new Set(['resource', 'data', 'locals', 'output', 'variable'])
const SECRET_NAME = /password|passwd|secret|token|credential|private_key|api_key|access_key/i
const REGION_CODE = /^[a-z]{2}(?:-[a-z]+)+-\d{1,2}$/

export interface GenerateResult {
  files: TfFile[]
  sourceMap: SourceMapEntry[]
  diagnostics: Diagnostic[]
}

/** Region the design is drawn in: the `region` node's config or name, else `us-east-1`. */
export function resolveRegion(design: Design): {
  node: DesignNode | undefined
  code: string
  found: boolean
  count: number
} {
  const regions = design.nodes.filter((n) => n.type === 'region')
  const node = regions[0]
  if (node) {
    const cfg = node.config
    for (const candidate of [cfg.region, cfg.code, cfg.regionCode, cfg.name, node.name]) {
      if (typeof candidate === 'string' && REGION_CODE.test(candidate.trim())) {
        return { node, code: candidate.trim(), found: true, count: regions.length }
      }
    }
  }
  return { node, code: DEFAULT_REGION, found: false, count: regions.length }
}

function variableTypeOk(type: VariableType, value: JsonValue): boolean {
  switch (type) {
    case 'string':
      return typeof value === 'string'
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
    case 'bool':
      return typeof value === 'boolean'
    case 'list(string)':
      return Array.isArray(value) && value.every((v) => typeof v === 'string')
    case 'map(string)':
      return (
        typeof value === 'object' &&
        value !== null &&
        !Array.isArray(value) &&
        Object.values(value).every((v) => typeof v === 'string')
      )
  }
}

function oneLine(text: string, max = 80): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: comments must stay on one line.
  const clean = text.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

function addressOf(block: TfBlock): string | undefined {
  const [a, b] = block.labels
  switch (block.type) {
    case 'resource':
      return `${a}.${b}`
    case 'data':
      return `data.${a}.${b}`
    case 'variable':
      return `var.${a}`
    case 'output':
      return `output.${a}`
    case 'provider':
      return `provider.${a}`
    default:
      return undefined
  }
}

interface Declared {
  block: TfBlock
  nodeIds: Set<string>
}

/**
 * Run every mapper over the design and assemble the Terraform files, with the source map of which
 * node produced which lines. Pure and deterministic. It does not look at AWS rule findings
 * (`exportDesign` does) and does not scan for forbidden content (`exportDesign` does).
 */
export function generateTerraform(
  design: Design,
  mappers: readonly TerraformMapper[],
): GenerateResult {
  const diagnostics: Diagnostic[] = []
  const index = indexDesign(design)
  const mapperById = new Map(mappers.map((m) => [m.componentId, m]))
  const region = resolveRegion(design)
  if (!region.found) {
    diagnostics.push({
      severity: 'warning',
      code: 'region-defaulted',
      message: region.node
        ? `The region node "${region.node.name}" has no recognisable region code; using ${DEFAULT_REGION}.`
        : `The design has no region; using ${DEFAULT_REGION}.`,
      nodeId: region.node?.id,
    })
  }
  if (region.count > 1) {
    diagnostics.push({
      severity: 'warning',
      code: 'multiple-regions',
      message: 'The design has several regions; the export uses the first one for the provider.',
    })
  }

  // Names are handed out up front, in design order, so they never depend on mapping order.
  const namer = new NameAllocator()
  for (const n of design.nodes) namer.allocate(n.id, n.name || n.type, n.type)
  const nameOf = (nodeId: string, suffix?: string): string => {
    const base = namer.get(nodeId)
    if (!base) throw new Error(`Unknown node "${nodeId}"`)
    return suffix ? namer.allocate(`${nodeId}#${suffix}`, `${base}_${suffix}`) : base
  }

  // Variables: `region` first, then whatever mappers declare.
  const variables = new Map<string, Declared>()
  const regionNodeIds = new Set<string>(region.node ? [region.node.id] : [])
  variables.set('region', {
    nodeIds: regionNodeIds,
    block: variableBlock('region', {
      type: typeExpr('string'),
      description: 'AWS region the design is drawn in',
      default: str(region.code),
    }),
  })

  const declareVariable = (node: DesignNode, block: TfBlock): void => {
    const name = block.labels[0] as string
    // A variable default is written into variables.tf: a secret must never travel that way.
    const dflt = block.body.attributes.find(([k]) => k === 'default')?.[1]
    if (SECRET_NAME.test(name) && dflt && !(dflt.kind === 'string' && dflt.value === '')) {
      diagnostics.push({
        severity: 'error',
        code: 'forbidden-content',
        message: `Variable "${name}" looks like a secret and has a default: secrets are never written into an export.`,
        nodeId: node.id,
      })
    }
    const existing = variables.get(name)
    if (!existing) {
      variables.set(name, { block, nodeIds: new Set([node.id]) })
      return
    }
    if (printBlock(existing.block) !== printBlock(block)) {
      diagnostics.push({
        severity: 'error',
        code: 'variable-conflict',
        message: `Variable "${name}" is declared twice with different settings.`,
        nodeId: node.id,
      })
    }
    existing.nodeIds.add(node.id)
  }

  const refs: { from: DesignNode; address: string }[] = []
  const deps = new Map<string, Set<string>>()
  const perNode = new Map<string, TfBlock[]>()
  const addresses = new Map<string, DesignNode>()

  for (const node of design.nodes) {
    const mapper = mapperById.get(node.type)
    if (!mapper) {
      diagnostics.push({
        severity: 'warning',
        code: 'unmapped-component',
        message: `No Terraform mapping for "${node.type}" ("${node.name}"): it is left out of the export.`,
        nodeId: node.id,
      })
      continue
    }
    const nodeDeps = new Set<string>()
    deps.set(node.id, nodeDeps)

    const ctx: MapContext = {
      node,
      design,
      index,
      name: (nodeId = node.id, suffix) => nameOf(nodeId, suffix),
      ref: (nodeId, resourceType, attribute = 'id', suffix, options) => {
        const name = nameOf(nodeId, suffix)
        const address = `${resourceType}.${name}`
        refs.push({ from: node, address })
        if (nodeId !== node.id && options?.order !== false) nodeDeps.add(nodeId)
        // An empty attribute is the resource itself (`depends_on = [aws_nat_gateway.a]`).
        return ref(attribute ? `${address}.${attribute}` : address)
      },
      variable: (spec: VariableSpec) => {
        const scope = spec.scope ?? 'node'
        // Node-scoped names go through the allocator so `web` + `a_b` and `web_a` + `b` never meet.
        const name =
          scope === 'global'
            ? sanitizeIdentifier(spec.name, 'value')
            : namer.allocate(
                `${node.id}#var#${spec.name}`,
                `${nameOf(node.id)}_${sanitizeIdentifier(spec.name, 'value')}`,
              )
        if (!variableTypeOk(spec.type, spec.default)) {
          diagnostics.push({
            severity: 'error',
            code: 'variable-type',
            message: `Variable "${name}" default does not match its type ${spec.type}.`,
            nodeId: node.id,
          })
        }
        declareVariable(
          node,
          variableBlock(name, {
            type: typeExpr(spec.type),
            description: spec.description,
            default: fromJson(spec.default),
          }),
        )
        return ref(`var.${name}`)
      },
      region: ref('var.region'),
      regionCode: region.code,
      tags: (extra = {}) => obj([['Name', str(node.name || node.type)], ...Object.entries(extra)]),
    }

    let blocks: TfBlock[]
    try {
      blocks = mapper.map(ctx)
    } catch (error) {
      diagnostics.push({
        severity: 'error',
        code: 'mapper-failed',
        message: `The "${node.type}" mapper failed on "${node.name}": ${
          error instanceof Error ? error.message : String(error)
        }`,
        nodeId: node.id,
      })
      continue
    }

    const kept: TfBlock[] = []
    for (const block of blocks) {
      if (!ALLOWED_BLOCKS.has(block.type)) {
        diagnostics.push({
          severity: 'error',
          code: 'forbidden-block',
          message: `The "${node.type}" mapper emitted a "${block.type}" block; only resource, data, locals, output and variable blocks are allowed.`,
          nodeId: node.id,
        })
        continue
      }
      if (block.type === 'variable') {
        declareVariable(node, block)
        continue
      }
      const address = addressOf(block)
      if (address) {
        const clash = addresses.get(address)
        if (clash) {
          diagnostics.push({
            severity: 'error',
            code: 'duplicate-address',
            message: `${address} is produced by both "${clash.name}" and "${node.name}".`,
            nodeId: node.id,
          })
          continue
        }
        addresses.set(address, node)
      }
      kept.push(block)
    }
    perNode.set(node.id, kept)
  }

  for (const r of refs) {
    if (!addresses.has(r.address)) {
      diagnostics.push({
        severity: 'error',
        code: 'unresolved-reference',
        message: `"${r.from.name}" refers to ${r.address}, which no mapper produced.`,
        nodeId: r.from.id,
      })
    }
  }

  // Order nodes so what is referenced comes first; ties go to shallower nodes, then design order.
  const order = dependencyOrder(design, deps, diagnostics)

  // ---- assemble ---------------------------------------------------------------------------
  const mainBlocks: TfBlock[] = []
  for (const nodeId of order) {
    const node = index.node(nodeId) as DesignNode
    const blocks = perNode.get(nodeId) ?? []
    blocks.forEach((block, i) => {
      mainBlocks.push({
        ...block,
        nodeIds: block.nodeIds ?? [nodeId],
        comment:
          block.comment ??
          (i === 0 ? `${oneLine(node.name || node.type)} (${node.type})` : undefined),
      })
    })
  }
  const dataAndResources = mainBlocks.filter((b) => b.type !== 'output')
  const outputs = mainBlocks.filter((b) => b.type === 'output')

  const regionIds = [...regionNodeIds]
  const versions: TfBlock = {
    type: 'terraform',
    labels: [],
    body: body({ required_version: str(TERRAFORM_REQUIRED_VERSION) }, [
      nested('required_providers', {
        aws: obj({ source: str('hashicorp/aws'), version: str(AWS_PROVIDER_VERSION) }),
      }),
    ]),
  }
  // The provider takes its region from a variable and nothing else: no credentials, no profile.
  const provider: TfBlock = {
    type: 'provider',
    labels: ['aws'],
    body: body({ region: ref('var.region') }, [
      nested('default_tags', { tags: obj({ ManagedBy: str('aws-playground') }) }),
    ]),
    nodeIds: regionIds,
  }
  const variableBlocks: TfBlock[] = [...variables.entries()]
    .sort(([a], [b]) => (a === 'region' ? -1 : b === 'region' ? 1 : a < b ? -1 : a > b ? 1 : 0))
    .map(([, v]) => ({ ...v.block, nodeIds: [...v.nodeIds] }))
  const outputBlocks: TfBlock[] = [
    {
      ...outputBlock('region', ref('var.region'), 'Region the design is deployed to'),
      nodeIds: regionIds,
    },
    ...outputs,
  ]

  const files: TfFile[] = []
  const sourceMap: SourceMapEntry[] = []
  const emit = (path: string, blocks: TfBlock[], empty: string): void => {
    const printed = printFile(blocks)
    files.push({ path, content: blocks.length === 0 ? empty : printed.text })
    for (const range of printed.ranges) {
      const block = blocks[range.index] as TfBlock
      for (const nodeId of block.nodeIds ?? []) {
        sourceMap.push({
          file: path,
          startLine: range.startLine,
          endLine: range.endLine,
          blockType: block.type,
          address: addressOf(block) ?? block.type,
          nodeId,
          ...(block.edgeId ? { edgeId: block.edgeId } : {}),
        })
      }
    }
  }

  emit('versions.tf', [versions], '')
  emit('providers.tf', [provider], '')
  emit('variables.tf', variableBlocks, '')
  emit('main.tf', dataAndResources, '# This design maps to no Terraform resources.\n')
  emit('outputs.tf', outputBlocks, '')
  files.push({ path: '.gitignore', content: GITIGNORE })
  files.push({ path: 'README.md', content: readme(design, region.code, sourceMap) })

  return { files, sourceMap, diagnostics }
}

function dependencyOrder(
  design: Design,
  deps: Map<string, Set<string>>,
  diagnostics: Diagnostic[],
): string[] {
  const index = indexDesign(design)
  const position = new Map(design.nodes.map((n, i) => [n.id, i]))
  const depth = (id: string) => index.ancestors(id).length
  const remaining = new Set(deps.keys())
  const done = new Set<string>()
  const out: string[] = []
  const rank = (a: string, b: string) =>
    depth(a) - depth(b) || (position.get(a) as number) - (position.get(b) as number)
  while (remaining.size > 0) {
    const ready = [...remaining].filter((id) =>
      [...(deps.get(id) ?? [])].every((d) => done.has(d) || !deps.has(d)),
    )
    if (ready.length === 0) {
      const stuck = [...remaining].sort(rank)
      diagnostics.push({
        // A warning: two nodes can refer to each other through separate resources (two security
        // groups and their rules) and still be a valid Terraform graph. `terraform validate`
        // reports a real cycle.
        severity: 'warning',
        code: 'dependency-cycle',
        message: `Nodes refer to each other in a cycle (exported in design order): ${stuck
          .map((id) => index.node(id)?.name ?? id)
          .join(', ')}.`,
        nodeId: stuck[0],
      })
      for (const id of stuck) out.push(id)
      break
    }
    ready.sort(rank)
    const next = ready[0] as string
    remaining.delete(next)
    done.add(next)
    out.push(next)
  }
  return out
}

const GITIGNORE = `# Terraform working files and state: never commit these.
.terraform/
*.tfstate
*.tfstate.*
crash.log
*.tfvars
`

function readme(design: Design, region: string, sourceMap: SourceMapEntry[]): string {
  const resources = new Set(
    sourceMap.filter((e) => e.blockType === 'resource').map((e) => e.address),
  ).size
  return `# ${oneLine(design.name || 'AWS Playground design')} (Terraform)

This Terraform code was generated by AWS Playground from a drawing. **It has never been applied**:
the playground creates nothing in any AWS account, and nobody has run \`terraform plan\` or
\`terraform apply\` on it. At most it was checked with \`terraform validate\`.

- Provider: \`hashicorp/aws\` pinned to \`${AWS_PROVIDER_VERSION}\`; Terraform \`${TERRAFORM_REQUIRED_VERSION}\`.
- Region: \`${region}\` (variable \`region\`). Every value drawn on the canvas is a variable default
  in \`variables.tf\`; change it there or with a \`-var\` flag.
- Resources: ${resources} in \`main.tf\`.
- No credentials, no account id and no remote-state configuration are written anywhere. Terraform
  keeps its state in a local file; configure your own storage before sharing the code.

## Try it

\`\`\`sh
terraform init
terraform validate
\`\`\`

Reading the code is the point. Review what \`terraform plan\` would create, and what it would
cost, in an account you control before you ever run \`terraform apply\`.
${teardownNote(design)}`
}

/** Deletion protection makes `terraform destroy` fail, so the README says how to turn it off first. */
function teardownNote(design: Design): string {
  const names = design.nodes
    .filter((n) => n.config.deletionProtection === true)
    .map((n) => `\`${oneLine(n.name || n.id)}\``)
  if (names.length === 0) return ''
  return `
## Tear it down

Deletion protection is on for ${names.join(', ')}. \`terraform destroy\` fails on those resources
until you turn it off: set \`enable_deletion_protection\` (load balancer) or
\`deletion_protection\` (database) to \`false\`, run \`terraform apply\`, then destroy.
`
}
