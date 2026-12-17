import { Component, type ReactNode } from 'react'
import { TriangleAlertIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { cn } from '@/lib/utils'

interface Props {
  children: ReactNode
  /** What broke, as the fallback's title ("This tab ran into a problem"). */
  title: string
  /** Rendering again from scratch when it changes (another file picked, the agent's new write). */
  resetKey?: unknown
  /** The fallback's button: "Try again" (render again) unless given. */
  action?: { label: string; run: () => void }
  /** Around the whole window, not a part of it. */
  fullScreen?: boolean
}

interface State {
  error: Error | null
  resetKey: unknown
}

/**
 * A part of the window that threw while rendering shows what went wrong in its place, the rest stays usable
 * (without one, React unmounts the whole window and leaves it blank). The root's `onCaughtError` (`main.tsx`) logs it
 * and sends it to Sentry.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, resetKey: this.props.resetKey }

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return Object.is(props.resetKey, state.resetKey) ? null : { error: null, resetKey: props.resetKey }
  }

  private retry = () => this.setState({ error: null })

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    const action = this.props.action ?? { label: 'Try again', run: this.retry }
    return (
      <Empty className={cn('flex-1', this.props.fullScreen && 'h-screen')}>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <TriangleAlertIcon />
          </EmptyMedia>
          <EmptyTitle>{this.props.title}</EmptyTitle>
          <EmptyDescription className="wrap-break-word">{error.message}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" size="sm" onClick={action.run}>
            {action.label}
          </Button>
        </EmptyContent>
      </Empty>
    )
  }
}
