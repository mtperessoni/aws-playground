# TRD-008 Workload editor (UI layer)

> Load this when you change the cluster view, the workload forms, the manifest pane or the cleanup that follows a deleted cluster node.

status: draft · owner: Matheus · reviewed: 2026-12-16 · PRD: ../../product/prds/PRD-008-workload-editor/README.md · domain layer: [README.md](README.md) · code: `src/features/workloads/`

## 1. What exists

| File | Role |
|---|---|
| `contributions.tsx` | Toolbar button "Open cluster view" (`edit` group), the always-mounted `ClusterViewDialog` and the cleanup watcher (overlays) |
| `ClusterViewDialog.tsx` | The window (shell dialog id `cluster-view`): add buttons, namespace picker, tabs "Cluster" and "Manifests", the rule findings of the cluster |
| `ClusterView.tsx` | The drawing: nodes, namespaces, Ingress / Service / Deployment (pods) / autoscaler cards, ECS task definitions and services with their tasks |
| `EdgeLayer.tsx` | SVG lines between cards (`data-edge` on each path, `EdgeList` repeats them as text) |
| `forms/ObjectEditor.tsx` | One form with everything around its fields: validation, rule findings, manifest pane, lesson button, submit |
| `forms/fields.tsx`, `editors.tsx`, `controls.tsx`, `drafts.ts` | The fields of the six forms, row editors (labels, ports, probes), shared controls, valid starting values |
| `ManifestPane.tsx` | Read-only generated text with a copy button |
| `cluster.ts` | Selected cluster, canvas capacity (node groups, Fargate profiles, ECS capacity), `wl.*` findings by object |
| `cleanup.ts` | Removes the workloads of a deleted cluster node |
| `__tests__/` | RTL: `forms.test.tsx`, `view.test.tsx` (REQ-named) |
| `e2e/workloads.spec.ts` | Playwright on the real canvas, light and dark axe |

Opening: select an `eks-cluster` or `ecs-cluster` node, then the toolbar button, or from any code `useSelectionStore().select({ nodeIds: [id] })` followed by `useShellStore().openDialog('cluster-view')` (`CLUSTER_VIEW_DIALOG`). The view follows the selection while it is open. The canvas currently uses double-click for rename, so it does not open the view; when the canvas owner wants that, the two calls above are the whole contract.

## 2. Requirement trace

| REQ | Where proven |
|---|---|
| REQ-008.1 | `view.test.tsx` (namespace, nodes, pods, lines, selection, empty states); e2e (namespace `default`, 2 nodes) |
| REQ-008.2 | `forms.test.tsx` Deployment form (N pods, YAML fields, one undo step, edit in place, labels and ports rows, validation); e2e |
| REQ-008.3 | `forms.test.tsx` Service form (edge to the Deployment, picker from labels, type fields); e2e |
| REQ-008.4 | `forms.test.tsx` (warning inside the form before creating, on the card after); `view.test.tsx` (ExplanationBlock in the cluster list); e2e |
| REQ-008.5 | `forms.test.tsx` Ingress form (`/api` to Service `api`, rule and line drawn) |
| REQ-008.6 | `forms.test.tsx` HPA form (2 to 10 at 70 %, YAML, link; max below min blocks) |
| REQ-008.7 (form half) | `forms.test.tsx` probes switch on and off and show in the YAML |
| REQ-008.8 | `forms.test.tsx` (YAML after each keystroke); `view.test.tsx` (Manifests tab); e2e |
| REQ-008.9 | `forms.test.tsx` ECS forms (JSON, tasks drawn, Manifests tab) |
| REQ-008.10 | `forms.test.tsx` lessons (`k8s-deployment`, `k8s-service`, `k8s-ingress`, `k8s-hpa`, `k8s-probes`, `ecs-task`); e2e (Service lesson panel opens) |
| Node deletion | `view.test.tsx` "deleting a cluster node" |

## 3. Decisions

1. **The cluster view is a non-modal dialog docked to the left.** The "Lesson" button of a form opens the lesson in the right panel (`openLesson`); a modal window would put that panel behind a scrim. The dialog ignores outside interaction (it closes on Esc or its button), so the Settings and Lessons panels stay usable. Focus is not trapped; the dialog still has a title and returns focus on close.
2. **The form is a draft; the design changes once, on submit.** Typing never touches the store. Submit is `commit(asRecipe(...addObject | updateObject))`, one undo step; a refused edit records none. Delete is one step too.
3. **Validation is `checkObject`, shown on the field.** Defaults (`drafts.ts`) are valid, so a form opens without errors and Create is disabled only when an error is shown. Issues no field claims are listed under the form.
4. **Rule findings before submit ("what if").** When the form has no error, the object is applied to a copy of the design and the `wl.*` rules run on it; the findings about this object are shown with `ExplanationBlock`. A Service whose selector matches nothing is explained before it exists. Rules do not block submit: ADR-0013 keeps referential problems as consequences the learner should see. Only `wl.*` rules run, so a keystroke costs a few milliseconds.
5. **Numbers are text boxes that report every keystroke.** `NumberInput` reports on blur or Enter, which would break "updated on each change" (REQ-008.8). `IntField` is an `Input` with `role="spinbutton"`, digits only, arrow keys step. An emptied box is `NaN`: the schema refuses it, the manifest pane shows `0`.
6. **Selector picker plus rows.** The Service form offers the label pairs of the namespace's Deployments as toggle buttons (REQ-008.3) and the same selector as editable rows, so `app=wrong` (REQ-008.4) can be typed. Both edit one map.
7. **Lines are drawn from the same data the rules read** (`endpointsOf`, `backendsOf`, `targetOf`). The SVG layer is `aria-hidden`; every line also exists as text (`EdgeList`, the "Selects ..." and "n of m pods ready" lines of the cards). Pods are capped at 24 per Deployment on screen, with "+N more".
8. **Cleanup of a deleted cluster node (REQ-008.1 consequence of ADR-0013).** The canvas does not know about `extensions.workloads`, so `watchClusterNodes` subscribes to the design store. When a cluster id that had workloads was a node in the previous design and is not in the new one, it removes that cluster's data in a microtask, with undo tracking paused. Trade-off: the cleanup is not an undo step of its own. Deleting the node is one step; undo restores the node and the workloads (the snapshot before the deletion holds both); redo lands on the cleaned design. The alternative (a second `commit`) would make "Undo" undo only the cleanup and leave a node with no workloads. A file opened with workloads for a missing node is left alone (`wl.cluster.missing` reports it). If the canvas later deletes `extensions.workloads` itself, this file can go.

## 4. Open questions and adopted defaults

| # | Question | Adopted default |
|---|---|---|
| 1 | The containers module reads `deployments[].clusterId` (TRD-007 section 5); the workloads data is keyed by cluster id one level up and has no `clusterId` field | Not changed here (`src/modules/**` is not this round's). The containers analysis and load balancer plan will not see these Deployments until its reader adopts `clusters[id].deployments`. Reported to the owner |
| 2 | Open the view on double-click of the cluster node | The canvas keeps double-click for rename; a toolbar button and the shell dialog id are the entry points |
| 3 | Where do new objects go when there are several namespaces | A "Namespace for new objects" picker above the diagram, plus a "New namespace" popover |
| 4 | Pod to node placement in the drawing | Not drawn: nodes are listed as capacity, pods appear inside their Deployment (placement belongs to the simulation round) |
| 5 | Simulation-only fields (`behavior.startupSeconds`, `healthy`) | Kept untouched on edit; no control yet (REQ-008.7 simulation half) |
