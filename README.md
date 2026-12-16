<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-dark.svg">
  <img src="docs/assets/logo.svg" alt="AWS Playground" width="338">
</picture>

### Build AWS architectures that obey the real AWS rules, learn how every component works, and fire realistic load at your design. No AWS account needed.

<br>

![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=white&labelColor=20232a)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646cff?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06b6d4?logo=tailwindcss&logoColor=white)
![No back end](https://img.shields.io/badge/back_end-none-4f46e5)
![Nothing real](https://img.shields.io/badge/AWS_calls-none-fbbf24)

[Features](#features) · [Screenshots](#screenshots) · [Quick start](#quick-start) · [How it works](#how-it-works) · [Documentation](#documentation) · [Roadmap](#roadmap)

<br>

<img src="docs/assets/screenshots/canvas.png" alt="The canvas with the highly available web app template: Region, VPC, two Availability Zones, public and private subnets, and the settings of an Application Load Balancer" width="940">

</div>

<br>

## Why

Learning AWS architecture usually means paying for a real account, or staying with theory and static diagrams that show neither the rules AWS enforces nor how a design behaves under load.

**AWS Playground is a visual, drag-and-drop simulator.** You place a VPC in a Region, subnets in Availability Zones, an instance in a subnet, a load balancer in front of it, and the playground behaves like AWS would:

- **AWS is the referee.** A placement or connection AWS rejects is blocked. One AWS allows but advises against is a warning. Every rule cites the AWS documentation page it comes from.
- **Every "no" teaches.** A refusal names the rule, says why AWS works that way, and links to the lesson that explains it.
- **Honest simulation.** Load results come from a queueing model with sourced quotas. Anything that is our own assumption is labelled `assumed` and shown to you.
- **Nothing real.** No credentials, no AWS API calls, no deploys. The Terraform export is text you take away.

## Features

### Build

- **Drag, nest and connect.** Region, AZ, VPC and subnets are real boundaries. While you drag, the containers that accept the component light up and the rest dim.
- **35 components** across network, compute, data, messaging, edge, containers, observability and external:

  | Area | Components |
  |---|---|
  | Network | Region, Availability Zone, VPC, subnet, route table, internet gateway, NAT gateway (zonal and regional), security group, VPC endpoint (gateway and interface), VPC peering |
  | Compute | EC2, Auto Scaling group, Lambda |
  | Data and messaging | RDS, ElastiCache, DynamoDB, S3, SQS |
  | Edge | Application and Network Load Balancer, API Gateway, CloudFront, Route 53 |
  | Containers | EKS cluster, managed node group, Fargate profile, ECS cluster and service |
  | Observability | New Relic, Datadog, CloudWatch agent, OpenTelemetry Collector, Fluent Bit, and the vendor backend |

- **Public or private is derived, never a label.** A subnet is public because its route table sends traffic to an internet gateway, which is exactly how AWS defines it.
- **Reachability trace.** Ask "can A reach B?" and get the path hop by hop, with the hop that blocks it named.
- **Undo and redo** for every build and configuration action, copy, paste, and a minimap.

### The rules engine

- **160 rules**, each with a documentation URL (10 are explicitly marked `assumed`), an explanation of what is wrong and why, and a link to the lesson section.
- **32 best practices** on top of the AWS rules, from the Well-Architected Framework, Security Hub controls and the service guides: Multi-AZ, backups, encryption, HTTPS, private data tiers, access logs, dead-letter queues, Graviton and more. They never block. Each names its pillar and source, and a per-design level picks how strict to be: **Production** (every practice), **Essentials** (what matters at any size) or **Off**.
- **A default-deny connection matrix**: an integration AWS does not support cannot be drawn.
- A change is refused only when it *adds* a blocking problem, so a file you open with problems can still be edited towards a valid design.

### Simulate

- **Fire load** from 1 to 10,000,000 requests per second, constant, ramp or spike, with a per-request work profile.
- **A flow and queueing model** that runs in a Web Worker: servers and Auto Scaling groups, load balancers, Lambda concurrency and scaling rate, API Gateway quotas, databases with connection limits, caches, queues and CDNs, and Kubernetes scheduling, HPA, Cluster Autoscaler and Karpenter.
- **The first failure, explained.** Which component fails first, when, and why, with a link to the lesson. Compare two designs under the same load, and open the **assumptions panel** to see every constant and where it comes from.
- The model agrees with queueing theory (M/M/c against Erlang C and Little's law within 5 % at utilisation up to 0.9) and is deterministic: same design, load and seed give identical results.

### Learn

- **49 lessons** with the same nine sections for every component (what it is, how it works, when to use it, when not to, compared with, limits and quotas, cost model, common mistakes, sources) and **8 comparison lessons** (ALB vs NLB vs API Gateway, RDS vs DynamoDB, NAT gateway vs VPC endpoint, EC2 vs Lambda, EKS vs ECS and more).
- Every number and behavioural claim carries a link to its source, enforced by a content test. A glossary of **138 terms** shows definitions on hover.
- **5 starter templates** (single EC2, highly available web app, serverless API, static site, async worker) with a guided tour that follows a request through the design and a suggested load test.

### Containers and workloads

- EKS and ECS on the canvas with their real rules: subnets in two AZs, Fargate only in private subnets, and the pod IP limit per instance type.
- **Forms for Kubernetes objects** (Deployment, Service, Ingress, HPA, probes) and ECS task definitions, with the generated manifest beside the form. The YAML is validated in tests against the official Kubernetes schemas.

### Export and keep your work

- **Terraform export**: a `.zip` for the AWS provider with a pinned provider version, variables for Region, CIDRs and instance types, and a code view that highlights the HCL a selected node produced. It never writes credentials, a backend or an account ID, and it refuses to export a design with blocking problems.
- **Save and open** versioned `.awsplayground.json` files (drag and drop works), keep a **project library** and an **autosave** in the browser, and restore your last design on the next visit. There is no back end, so the file is the portable copy.

### Built to be used

- A design system built on Radix primitives and Tailwind 4 tokens, in **light and dark**, documented at `#/design-system` in the running app.
- Accessibility checked with axe in the end-to-end suite: no serious or critical violations in either theme.

## Screenshots

| | |
|---|---|
| <img src="docs/assets/screenshots/templates.png" alt="The template gallery"> | <img src="docs/assets/screenshots/simulation.png" alt="A 1 million requests per second run with the first failure reported"> |
| **Start from a template.** Five baselines ordered as a learning path. | **Fire load, read the first failure.** One t3.micro at 1M req/s times out. |
| <img src="docs/assets/screenshots/lesson.png" alt="The NAT gateway lesson beside the canvas"> | <img src="docs/assets/screenshots/terraform.png" alt="The Terraform code view with the load balancer block highlighted"> |
| **A lesson one click away**, with a diagram of where the component sits. | **Terraform next to the canvas.** Select a node, see the HCL it produced. |

<details>
<summary>The design system</summary>
<br>
<img src="docs/assets/screenshots/design-system.png" alt="The design system gallery in the dark theme">
</details>

## Quick start

You need **Node.js 22 or newer**.

```bash
git clone https://github.com/mtperessoni/aws-playground.git
cd aws-playground
npm install
npm run dev
```

Open the address Vite prints (by default <http://localhost:5173>). On a first visit the template gallery opens; pick one, or start from a blank canvas.

| Command | What it does |
|---|---|
| `npm run dev` | Development server with hot reload |
| `npm run build` | Typecheck and production build into `dist/` |
| `npm run preview` | Serve the production build |
| `npm test` | Unit and component tests (Vitest) |
| `npm run e2e` | End-to-end tests (Playwright, headless Chromium) |
| `npm run typecheck` / `npm run lint` | TypeScript and Biome |
| `npm run check` | Typecheck, lint and unit tests |
| `npm run validate:terraform` | Export designs and run `terraform fmt`, `init` and `validate` (needs the `terraform` CLI) |

For the end-to-end tests install the browser once with `npx playwright install chromium`. Playwright builds and serves the app itself; set `E2E_PORT` to run several copies side by side.

## How it works

Everything runs in your browser. A design is plain JSON, and three engines read it:

```mermaid
flowchart LR
  D[("Design (JSON)")] --> R["Rules engine"]
  D --> S["Simulation engine<br/>(Web Worker)"]
  D --> T["Terraform generator"]
  R --> C["Canvas and panels"]
  S --> C
  T --> X[".zip and code view"]
```

- **Placement, connections and settings are all rules over the whole design.** The canvas asks "what if" (`proposePlacement`, `proposeConnection`, `proposeConfig`) before it commits anything, so building on the canvas never produces a design AWS would reject. Problems come mainly from files you import, and they are listed, not refused. (The workload forms are the one place that allows incremental edits: they show the findings before you submit.)
- **State** lives in one store (zustand with immer); each user action is one undo step.
- **Features and modules are found by file name**, so adding a service is adding files, never editing a central list.

```
src/
  core/        Contracts and engines: design schema, rules, simulation, Terraform, lessons, storage
  modules/     AWS knowledge, one folder per area (network, services, containers, ...)
  features/    The UI: canvas, inspector, simulation, lessons, templates, terraform, projects, ...
  ui/          The design system: tokens, primitives, domain visuals
  content/     Lessons (Markdown) and the glossary
e2e/           Playwright specs
docs/          Product requirements, architecture decisions, technical docs
```

<details>
<summary>Adding an AWS service</summary>
<br>

Drop files into `src/modules/<name>/`; they are discovered automatically:

| File | Provides |
|---|---|
| `components.ts` | The component: palette entry, settings form, defaults |
| `rules.ts` | Placement and settings rules, each with an AWS documentation URL |
| `connections.ts` | Which services it may connect to, and why |
| `sim.ts` | Its capacity model for the load simulation |
| `terraform.ts` | The AWS provider resources it maps to |
| `examples.ts` | A minimal valid design for the lesson's "Try it" button |

Add a lesson at `src/content/lessons/en/<id>.md` with the nine fixed sections and a source link on every claim; the content tests enforce it. The full contracts are in the [engineering guide](docs/engineering/README.md).

</details>

### Tech stack

| | |
|---|---|
| UI | React 19, TypeScript 7, Vite 8 |
| Styling and primitives | Tailwind CSS 4 with CSS-variable tokens, Radix UI, class-variance-authority, lucide icons |
| Canvas | [React Flow](https://reactflow.dev) (`@xyflow/react` 13) |
| State and validation | zustand, immer, zundo (undo and redo), zod 4 |
| Simulation and export | Web Worker with comlink, recharts, yaml, jszip |
| i18n | i18next, with every string behind a key (English today) |
| Quality | Vitest 5, Testing Library, fast-check, Playwright, axe-core, Biome |

There are over 2,200 unit tests and over 100 end-to-end tests.

## Documentation

| | |
|---|---|
| [Vision](docs/product/vision.md) | Why the product exists, who it is for, and what it is never |
| [Product requirements](docs/product/INDEX.md) | Ten PRDs, with requirements written in EARS form and an acceptance check for each |
| [Engineering guide](docs/engineering/README.md) | Stack, folders, contracts and working rules |
| [Architecture decisions](docs/adr/README.md) | Fifteen ADRs: stack, state, persistence, rules, simulation, design system and more |
| [Technical requirements](docs/trds) | One document per PRD: what was built, how it plugs in, open questions |
| [Design system](docs/design-system/README.md) | Principles, tokens, components and the rules for features |

## Roadmap

The ten PRDs are implemented. What is planned next:

- **Guided challenges**, such as "hold 50k req/s under a cost cap"
- **Failure injection**: lose an AZ, an instance or a dependency on purpose
- **Cost estimate** of the drawing
- **Multi-region and disaster recovery**
- More services, one rules block and one lesson each, and more languages (the strings are already behind keys)

### Known limitations

- **Desktop only.** Architecture drag and drop needs a screen of at least 1024 px.
- **A model, not AWS.** The simulation reports saturation and first failure convincingly, but it is not a benchmark. AWS publishes no fixed request capacity for ALB, EC2 or ElastiCache, so those numbers are assumptions drawn from published instance specs, and the app says so.
- **Rules follow the documentation at the time they were written.** AWS changes. If you find a rule that no longer matches the docs, please open an issue.
- The first bundle is large: everything loads up front. Splitting it by feature is on the list.

## Contributing

Issues and pull requests are welcome. A few conventions keep the project honest:

- A rule or a capacity number needs a documentation URL, or an explicit `assumed` label.
- A test is named after the requirement it proves (for example `REQ-002.1`), and a failing test is fixed, never loosened.
- UI is built only from `src/ui` and its tokens. No raw colours, no new UI kit.
- Run `npm run check` and, for UI changes, `npm run e2e` before opening a pull request.

Read the [engineering guide](docs/engineering/README.md) first.

## License

This repository does not declare a license yet. Until one is added, all rights are reserved by default.

## Disclaimer

AWS Playground is an independent, educational project. It is **not affiliated with, endorsed by or sponsored by Amazon Web Services**. It never connects to AWS and never creates a resource.

Amazon Web Services, AWS and the names of its services are trademarks of Amazon.com, Inc. or its affiliates. Terraform is a trademark of HashiCorp, Inc.; Kubernetes of The Linux Foundation. Datadog, New Relic and other vendor names appear only to identify the products whose placement the playground teaches, and no vendor logos are used.
