export function LoadingDots() {
  return (
    <div role="status" className="flex gap-1 items-center py-2">
      <span className="sr-only">Assistant is thinking</span>
      <span
        aria-hidden="true"
        className="h-2 w-2 rounded-full bg-gray-500 animate-typing-dot"
        style={{ animationDelay: "0ms" }}
      />
      <span
        aria-hidden="true"
        className="h-2 w-2 rounded-full bg-gray-500 animate-typing-dot"
        style={{ animationDelay: "160ms" }}
      />
      <span
        aria-hidden="true"
        className="h-2 w-2 rounded-full bg-gray-500 animate-typing-dot"
        style={{ animationDelay: "320ms" }}
      />
    </div>
  );
}
