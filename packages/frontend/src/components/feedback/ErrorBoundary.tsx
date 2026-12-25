import { AlertTriangle, RefreshCw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { withPreservedDemoParam } from "../../lib/url-state";
import { Button } from "../ui/button";

const PROD_FALLBACK_MESSAGE = "An unexpected error occurred. Try reloading the page.";
const DEV_FALLBACK_MESSAGE = "An unexpected error occurred.";
const MAX_DEV_ERROR_MESSAGE_LENGTH = 200;

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  onReset?: () => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  static getSafeErrorMessage(error: Error | null, isProd: boolean = import.meta.env.PROD): string {
    if (isProd) {
      return PROD_FALLBACK_MESSAGE;
    }
    const raw = error?.message?.trim();
    if (!raw) {
      return DEV_FALLBACK_MESSAGE;
    }
    if (raw.length > MAX_DEV_ERROR_MESSAGE_LENGTH) {
      return `${raw.slice(0, MAX_DEV_ERROR_MESSAGE_LENGTH)}…`;
    }
    return raw;
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("ErrorBoundary caught:", error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    if (this.props.onReset) {
      this.props.onReset();
    } else {
      window.location.href = withPreservedDemoParam("/", window.location.search);
    }
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      const buttonLabel = this.props.onReset ? "Try Again" : "Reload Application";

      return (
        <div
          role="alert"
          className="h-full overflow-y-auto flex flex-col items-center bg-gray-50 px-4"
        >
          <div className="my-auto text-center p-6 sm:p-8 max-w-md w-full">
            <div className="flex justify-center mb-4">
              <div className="p-3 bg-red-100 rounded-full">
                <AlertTriangle className="h-8 w-8 text-red-600" aria-hidden="true" />
              </div>
            </div>
            <h1 className="text-xl font-semibold text-gray-900 mb-2">Something went wrong</h1>
            <p className="text-gray-500 mb-6">
              {ErrorBoundary.getSafeErrorMessage(this.state.error)}
            </p>
            <Button onClick={this.handleReset} className="gap-2">
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              {buttonLabel}
            </Button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
