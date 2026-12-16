import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useShellStore } from '@/core/shell/shellStore'
import { add } from '@/modules/workloads/testing'
import {
  clusters,
  ECS,
  EKS,
  openView,
  paneText,
  pick,
  typeInto,
  undoSteps,
  withWebApp,
  workloads,
} from './support'

const button = (name: string | RegExp) => screen.getByRole('button', { name })
const number = (name: string) => screen.getByRole('spinbutton', { name })

describe('Deployment form', () => {
  it('REQ-008.2 submit creates the Deployment, draws its pods and the YAML shows the fields', async () => {
    const user = openView(clusters())
    await user.click(button('Add Deployment'))
    await typeInto(user, screen.getByRole('textbox', { name: 'Name' }), 'checkout')
    await typeInto(
      user,
      screen.getByRole('textbox', { name: 'Container image' }),
      'shop/checkout:2.1',
    )
    await typeInto(user, number('Replicas'), '4')
    await typeInto(user, number('CPU request'), '150')
    await typeInto(user, number('Memory request'), '200')

    const yaml = paneText()
    for (const line of [
      'name: checkout',
      'image: shop/checkout:2.1',
      'replicas: 4',
      'cpu: 150m',
      'memory: 200Mi',
    ])
      expect(yaml).toContain(line)

    const before = undoSteps()
    await user.click(button('Create Deployment'))
    expect(undoSteps()).toBe(before + 1)
    expect(workloads().deployments.map((d) => d.name)).toEqual(['checkout'])
    expect(screen.getAllByTestId('pod')).toHaveLength(4)
    // Back on the cluster view, the namespace is drawn.
    expect(screen.getByRole('region', { name: 'Namespace default' })).toBeInTheDocument()
  })

  it('REQ-008.8 the YAML follows every keystroke of the replicas box', async () => {
    const user = openView(clusters())
    await user.click(button('Add Deployment'))
    const replicas = number('Replicas')
    await user.clear(replicas)
    await user.type(replicas, '1')
    expect(paneText()).toContain('replicas: 1\n')
    await user.type(replicas, '2')
    expect(paneText()).toContain('replicas: 12\n')
    // The manifest pane is read-only text, not a field.
    expect(screen.getByTestId('manifest-text').tagName).toBe('PRE')
  })

  it('REQ-008.2 an invalid name is marked on the field and blocks Create', async () => {
    const user = openView(clusters())
    await user.click(button('Add Deployment'))
    await typeInto(user, screen.getByRole('textbox', { name: 'Name' }), 'Bad_Name')
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeInvalid()
    expect(screen.getByText(/must be lowercase letters/)).toBeInTheDocument()
    expect(button('Create Deployment')).toBeDisabled()
    await typeInto(user, screen.getByRole('textbox', { name: 'Name' }), 'fine')
    expect(button('Create Deployment')).toBeEnabled()
  })

  it('REQ-008.2 labels and container ports are edited as rows', async () => {
    const user = openView(clusters())
    await user.click(button('Add Deployment'))
    await user.click(button('Add label'))
    await user.type(screen.getByRole('textbox', { name: 'label 2 key' }), 'tier')
    await user.type(screen.getByRole('textbox', { name: 'label 2 value' }), 'frontend')
    await user.click(button('Add port'))
    await typeInto(user, number('Port 2 number'), '9090')
    const yaml = paneText()
    expect(yaml).toContain('tier: frontend')
    expect(yaml).toContain('containerPort: 9090')
    await user.click(button('Remove label 2'))
    expect(paneText()).not.toContain('tier: frontend')
  })

  it('REQ-008.7 readiness and liveness probes are set in the form and shown in the YAML', async () => {
    const user = openView(clusters())
    await user.click(button('Add Deployment'))
    await user.click(screen.getByRole('switch', { name: /Readiness probe/ }))
    await typeInto(user, screen.getByRole('textbox', { name: 'Readiness probe path' }), '/ready')
    await user.click(screen.getByRole('switch', { name: /Liveness probe/ }))
    const yaml = paneText()
    expect(yaml).toContain('readinessProbe:')
    expect(yaml).toContain('path: /ready')
    expect(yaml).toContain('livenessProbe:')
    await user.click(screen.getByRole('switch', { name: /Readiness probe/ }))
    expect(paneText()).not.toContain('readinessProbe:')
  })

  it('REQ-008.2 an existing Deployment is edited in place as one undo step', async () => {
    const user = openView(withWebApp())
    const before = undoSteps()
    await user.click(button('Edit Deployment web'))
    await typeInto(user, number('Replicas'), '6')
    await user.click(button('Save changes'))
    expect(workloads().deployments[0]?.replicas).toBe(6)
    expect(undoSteps()).toBe(before + 1)
    expect(screen.getAllByTestId('pod')).toHaveLength(6)
  })
})

describe('Service form', () => {
  it('REQ-008.3 a Service selecting app=web is drawn with a line to the Deployment pods', async () => {
    const user = openView(withWebApp())
    await user.click(button('Add Service'))
    await typeInto(user, screen.getByRole('textbox', { name: 'Name' }), 'web-internal')
    // The picker offers the labels of the existing Deployment, app=web already picked.
    expect(screen.getByRole('button', { name: /app=web/, pressed: true })).toBeInTheDocument()
    expect(paneText()).toContain('app: web')
    await user.click(button('Create Service'))

    const service = workloads().services.find((s) => s.name === 'web-internal')
    expect(service?.selector).toEqual({ app: 'web' })
    expect(document.querySelector(`[data-edge="${service?.id}->dep-web"]`)).not.toBeNull()
    const card = screen.getByRole('article', { name: 'Service web-internal' })
    expect(within(card).getByTestId('endpoints')).toHaveTextContent('3 of 3 pods ready')
  })

  it('REQ-008.4 a selector that matches no pod warns that the Service has no endpoints', async () => {
    const user = openView(withWebApp())
    await user.click(button('Add Service'))
    await typeInto(user, screen.getByRole('textbox', { name: 'Name' }), 'orphan')
    // Un-pick app=web and type app=wrong instead.
    await user.click(screen.getByRole('button', { name: /app=web/ }))
    await user.click(button('Add label'))
    await user.type(screen.getByRole('textbox', { name: 'label 1 key' }), 'app')
    await user.type(screen.getByRole('textbox', { name: 'label 1 value' }), 'wrong')
    // The rule explains it before the Service exists.
    const findings = screen.getByRole('region', { name: /What the rules say about this Service/ })
    expect(within(findings).getByText(/has no endpoints/)).toBeInTheDocument()
    expect(findings.querySelector('[data-rule="wl.service.no-endpoints"]')).not.toBeNull()
    await user.click(button('Create Service'))

    const card = screen.getByRole('article', { name: 'Service orphan' })
    expect(within(card).getByTestId('no-endpoints')).toHaveTextContent('app=wrong')
    const orphan = workloads().services.find((s) => s.name === 'orphan')
    expect(document.querySelector(`[data-edge^="${orphan?.id}->"]`)).toBeNull()
  })

  it('REQ-008.3 the type switches the fields: node port for NodePort, scheme for LoadBalancer', async () => {
    const user = openView(withWebApp())
    await user.click(button('Add Service'))
    expect(screen.queryByRole('spinbutton', { name: /Node port/ })).toBeNull()
    expect(screen.queryByRole('textbox', { name: /Node port/ })).toBeNull()
    await user.click(screen.getByRole('radio', { name: 'NodePort' }))
    expect(screen.getByRole('textbox', { name: 'Node port 1' })).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'LoadBalancer' }))
    await user.click(screen.getByRole('radio', { name: 'internet-facing' }))
    expect(paneText()).toContain('type: LoadBalancer')
    expect(paneText()).toContain('aws-load-balancer-scheme: internet-facing')
  })
})

describe('Ingress form', () => {
  it('REQ-008.5 an Ingress routing /api to the Service api is drawn as a rule and a line', async () => {
    const base = add(clusters(), EKS, 'deployment', {
      id: 'dep-api',
      name: 'api',
      image: 'shop/api:1',
      replicas: 2,
      labels: { app: 'api' },
      ports: [{ containerPort: 8080, protocol: 'TCP' }],
    })
    const withService = add(base, EKS, 'service', {
      id: 'svc-api',
      name: 'api',
      selector: { app: 'api' },
      ports: [{ port: 80, targetPort: 8080, protocol: 'TCP' }],
    })
    const user = openView(withService)
    await user.click(button('Add Ingress'))
    await typeInto(user, screen.getByRole('textbox', { name: 'Rule 1 path 1' }), '/api')
    expect(paneText()).toContain('path: /api')
    expect(paneText()).toContain('name: api')
    await user.click(button('Create Ingress'))

    const rule = screen.getByTestId('ingress-rule')
    expect(rule).toHaveTextContent('*/api → api:80')
    const ingress = workloads().ingresses[0]
    expect(document.querySelector(`[data-edge^="${ingress?.id}->svc-api"]`)).not.toBeNull()
  })

  it('REQ-008.5 the Service of a path is chosen from the Services of the namespace', async () => {
    const admin = add(withWebApp(), EKS, 'service', {
      id: 'svc-admin',
      name: 'admin',
      selector: { app: 'web' },
      ports: [{ port: 8080, targetPort: 80, protocol: 'TCP' }],
    })
    const user = openView(admin)
    await user.click(button('Edit Ingress web'))
    await pick(user, 'Rule 1 path 1 Service', 'admin')
    expect(paneText()).toContain('name: admin')
    // The port follows the Service picked.
    expect(paneText()).toContain('number: 8080')
    expect(paneText()).toContain('alb.ingress.kubernetes.io/scheme: internet-facing')
  })
})

describe('HPA form', () => {
  it('REQ-008.6 an autoscaler of 2 to 10 pods at 70 % is shown as YAML and linked to its Deployment', async () => {
    const user = openView(
      add(clusters(), EKS, 'deployment', {
        id: 'dep-web',
        name: 'web',
        image: 'nginx:1.27',
        replicas: 2,
        labels: { app: 'web' },
        ports: [{ containerPort: 80, protocol: 'TCP' }],
      }),
    )
    await user.click(button('Add HPA'))
    const yaml = paneText()
    expect(yaml).toContain('minReplicas: 2')
    expect(yaml).toContain('maxReplicas: 10')
    expect(yaml).toContain('averageUtilization: 70')
    expect(yaml).toContain('kind: Deployment')
    await user.click(button('Create HorizontalPodAutoscaler'))
    const hpa = workloads().hpas[0]
    expect(hpa).toMatchObject({
      minReplicas: 2,
      maxReplicas: 10,
      cpuTargetPercent: 70,
      targetDeployment: 'web',
    })
    expect(document.querySelector(`[data-edge="${hpa?.id}->dep-web"]`)).not.toBeNull()
    expect(screen.getByText('2 to 10 pods at 70% CPU')).toBeInTheDocument()
  })

  it('REQ-008.6 max below min is marked and blocks the form', async () => {
    const user = openView(withWebApp())
    await user.click(button('Edit Autoscaler web'))
    await typeInto(user, number('Max replicas'), '1')
    expect(screen.getByText(/below min replicas/)).toBeInTheDocument()
    expect(button('Save changes')).toBeDisabled()
  })
})

describe('ECS forms', () => {
  it('REQ-008.9 a task definition and a service are created, tasks drawn and the JSON shown', async () => {
    const user = openView(clusters(), ECS)
    await user.click(button('Add task definition'))
    await typeInto(user, screen.getByRole('textbox', { name: 'Family' }), 'orders')
    await typeInto(user, screen.getByRole('textbox', { name: 'Container image' }), 'shop/orders:3')
    await pick(user, 'CPU (units)', '512')
    await pick(user, 'Memory (MiB)', '2048')
    const json = JSON.parse(paneText())
    expect(json).toMatchObject({
      family: 'orders',
      cpu: '512',
      memory: '2048',
      requiresCompatibilities: ['FARGATE'],
    })
    expect(json.containerDefinitions[0].image).toBe('shop/orders:3')
    await user.click(button('Create task definition'))

    await user.click(button('Add ECS service'))
    await typeInto(user, number('Desired count'), '3')
    expect(JSON.parse(paneText())).toMatchObject({
      serviceName: 'orders',
      desiredCount: 3,
      launchType: 'FARGATE',
    })
    await user.click(button('Create ECS service'))
    expect(screen.getAllByTestId('task')).toHaveLength(3)
    const td = workloads(ECS).taskDefinitions[0]
    expect(document.querySelector(`[data-edge$="->${td?.id}"]`)).not.toBeNull()

    await user.click(screen.getByRole('tab', { name: 'Manifests' }))
    expect(screen.getByRole('region', { name: 'Task definition orders (JSON)' })).toHaveTextContent(
      '"family": "orders"',
    )
    expect(screen.getByRole('region', { name: 'Service orders (JSON)' })).toHaveTextContent(
      '"desiredCount": 3',
    )
  })

  it('REQ-008.9 switching to EC2 frees the CPU and memory boxes and the network mode', async () => {
    const user = openView(clusters(), ECS)
    await user.click(button('Add task definition'))
    await user.click(screen.getAllByRole('radio', { name: 'EC2' })[0] as HTMLElement)
    await typeInto(user, number('CPU (units)'), '300')
    expect(JSON.parse(paneText())).toMatchObject({ requiresCompatibilities: ['EC2'], cpu: '300' })
    await pick(user, 'Network mode', 'bridge')
    expect(JSON.parse(paneText()).networkMode).toBe('bridge')
  })
})

describe('lessons', () => {
  const cases: [string, string, string][] = [
    ['Add Deployment', 'Open the Deployment lesson', 'k8s-deployment'],
    ['Add Service', 'Open the Service lesson', 'k8s-service'],
    ['Add Ingress', 'Open the Ingress lesson', 'k8s-ingress'],
    ['Add HPA', 'Open the HorizontalPodAutoscaler lesson', 'k8s-hpa'],
  ]
  it.each(cases)(
    'REQ-008.10 the info button of "%s" opens the %s',
    async (open, name, lessonId) => {
      const user = openView(withWebApp())
      await user.click(button(open))
      await user.click(button(name))
      expect(useShellStore.getState().lesson?.lessonId).toBe(lessonId)
    },
  )

  it('REQ-008.10 the probes and the ECS task definition have their lessons too', async () => {
    const user = openView(clusters())
    await user.click(button('Add Deployment'))
    await user.click(button('Open the probes lesson'))
    expect(useShellStore.getState().lesson?.lessonId).toBe('k8s-probes')
  })

  it('REQ-008.10 the ECS forms open the task definition lesson', async () => {
    const user = openView(clusters(), ECS)
    await user.click(button('Add task definition'))
    await user.click(button('Open the task definition lesson'))
    expect(useShellStore.getState().lesson?.lessonId).toBe('ecs-task')
    await user.click(button('Cancel'))
    await user.click(button('Add ECS service'))
    useShellStore.setState({ lesson: null })
    await user.click(button('Open the ECS service lesson'))
    expect(useShellStore.getState().lesson?.lessonId).toBe('ecs-task')
  })
})
