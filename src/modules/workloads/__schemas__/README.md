# Kubernetes JSON schemas (test fixtures)

Used only by `../testing.ts` to validate generated manifests with `ajv` (the `kubeconform` equivalent for CI, PRD-008 goal "100 % of generated YAML valid").

- Source: https://github.com/yannh/kubernetes-json-schema, directory `v1.37.4-standalone-strict` (fetched 2026-12-16 from `https://raw.githubusercontent.com/yannh/kubernetes-json-schema/master/v1.37.4-standalone-strict/<file>`). "Strict" means unknown fields are rejected.
- Kubernetes version: 1.37.4, the patch of 1.37, the newest minor in Amazon EKS standard support (https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html).
- Files: `namespace-v1`, `deployment-apps-v1`, `service-v1`, `ingress-networking-v1`, `horizontalpodautoscaler-autoscaling-v2`.
- The files are committed unchanged in content (formatting may differ). To move to a new version, fetch the same file names from the new directory, change `KUBERNETES_VERSION` and `KUBERNETES_SCHEMA_VERSION` in `../ids.ts`, and run the suite.
