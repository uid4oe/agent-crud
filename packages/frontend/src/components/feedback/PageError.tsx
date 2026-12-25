import { AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "../ui/button";

interface PageErrorProps {
  resourceName: string;
  message: string;
  onRetry?: () => void;
}

export function PageError({ resourceName, message, onRetry }: PageErrorProps) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center h-64 text-center gap-4 px-4"
    >
      <div className="w-12 h-12 rounded-full bg-red-50 flex items-center justify-center">
        <AlertCircle className="h-5 w-5 text-red-600" aria-hidden="true" />
      </div>
      <div>
        <p className="text-sm font-medium text-gray-900">Failed to load {resourceName}</p>
        <p className="text-sm text-gray-500 mt-1">{message}</p>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onRetry ?? (() => window.location.reload())}
      >
        <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />
        Retry
      </Button>
    </div>
  );
}
