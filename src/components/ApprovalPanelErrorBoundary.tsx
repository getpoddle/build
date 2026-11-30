import { Component, ReactNode, ErrorInfo } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface BoundaryState {
  hasError: boolean;
  errorMessage: string;
}

interface BoundaryProps {
  children: ReactNode;
  /** Changing this remounts the boundary and clears a shown error. */
  resetKey?: string;
}

// Scoped to the approval panel: a crash inside one decision's approval interface
// must not take down the whole Decision Record or My Approvals page.
export default class ApprovalPanelErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  constructor(props: BoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { hasError: true, errorMessage: error?.message || 'An unexpected error occurred.' };
  }

  componentDidUpdate(prevProps: BoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ApprovalPanelErrorBoundary] Approval interface crash:', error.message, info.componentStack);
  }

  handleRetry = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-4 rounded-lg space-y-2" style={{ border: '1px solid var(--negative, #dc2626)', background: 'var(--negative-bg, rgba(220,38,38,0.06))' }}>
          <p className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--negative, #dc2626)' }}>
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            The approval interface could not be displayed
          </p>
          <p className="text-xs break-words" style={{ color: 'var(--app-text-secondary)' }}>{this.state.errorMessage}</p>
          <p className="text-xs" style={{ color: 'var(--app-text-secondary)' }}>
            The rest of this decision record is still available. Try again; if it keeps failing, reload the page.
          </p>
          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={this.handleRetry}
              className="btn-secondary flex items-center gap-1.5 text-xs"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Try again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-ghost text-xs"
            >
              Reload page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
