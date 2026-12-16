/**
 * Constants of the workloads module (PRD-008, TRD-008, ADR-0013).
 * The data lives in `design.extensions.workloads`; the clusters it belongs to are nodes owned by
 * the containers module (PRD-007), referenced here by their component ids as plain strings.
 */

/** Key of the module's data in `design.extensions` (never rename: it is written into saved files). */
export const WORKLOADS_KEY = 'workloads'

/** Version of the persisted shape. Bump it and add an entry to `MIGRATIONS` in `model.ts`. */
export const WORKLOADS_VERSION = 1

/** Cluster component ids owned by the containers module (docs/engineering/README.md section 7). */
export const EKS_CLUSTER_ID = 'eks-cluster'
export const ECS_CLUSTER_ID = 'ecs-cluster'

/**
 * The Kubernetes minor version the generated manifests and the schema check target: the newest
 * version in EKS standard support on 2026-12-16 (EKS release 2026-10-01, standard support ends
 * 2027-12-01). Source: https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html
 */
export const KUBERNETES_VERSION = '1.37'

/** Patch release of the JSON schemas committed under `__schemas__/` (yannh/kubernetes-json-schema). */
export const KUBERNETES_SCHEMA_VERSION = '1.37.4'

/** API versions pinned for the target version. */
export const API_VERSIONS = {
  namespace: 'v1',
  deployment: 'apps/v1',
  service: 'v1',
  ingress: 'networking.k8s.io/v1',
  hpa: 'autoscaling/v2',
} as const

/** Kubernetes object kinds the module edits, in the order a manifest bundle lists them. */
export const K8S_KINDS = ['deployment', 'service', 'ingress', 'hpa'] as const
export type K8sKind = (typeof K8S_KINDS)[number]

/** ECS object kinds. */
export const ECS_KINDS = ['taskDefinition', 'ecsService'] as const
export type EcsKind = (typeof ECS_KINDS)[number]

export type WorkloadKind = K8sKind | EcsKind

/** Lesson ids written for this module (REQ-008.10). */
export const LESSON_IDS = {
  deployment: 'k8s-deployment',
  service: 'k8s-service',
  ingress: 'k8s-ingress',
  hpa: 'k8s-hpa',
  probes: 'k8s-probes',
  ecsTask: 'ecs-task',
} as const

/** Default namespace every cluster has. */
export const DEFAULT_NAMESPACE = 'default'

/** Limits used by form validation. */
export const LIMITS = {
  maxReplicas: 1000,
  nodePortMin: 30000,
  nodePortMax: 32767,
  nameMax: 63,
} as const
