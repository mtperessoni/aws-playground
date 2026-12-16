import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Callout } from '@/ui'

interface Props {
  /** Names the contribution in the message ("panel violations"). */
  what: string
  children: ReactNode
}

/** A feature that throws must not blank the whole app: its slot shows an error, the rest keeps working. */
export class ContributionBoundary extends Component<Props, { error: Error | null }> {
  override state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[shell] ${this.props.what} crashed`, error, info.componentStack)
  }

  override render() {
    if (this.state.error) {
      return (
        <Callout tone="block" title={`The ${this.props.what} failed to load`} className="m-3">
          {this.state.error.message}
        </Callout>
      )
    }
    return this.props.children
  }
}
