import { Loader2 } from "lucide-react";
import { memo } from "react";
import { PRIMARY_SUGGESTIONS, QUICK_ACTIONS } from "./welcome-screen.data";

interface WelcomeScreenProps {
  onNewChat: (initialMessage?: string) => void;
  isCreating: boolean;
  onPreload?: () => void;
}

export const WelcomeScreen = memo(function WelcomeScreen({
  onNewChat,
  isCreating,
  onPreload,
}: WelcomeScreenProps) {
  return (
    <div className="welcome-container grow shrink-0 flex flex-col items-center justify-start md:justify-center px-4 sm:px-6 pt-4 pb-8 md:py-12">
      {/* Hero */}
      <div className="w-full max-w-4xl flex flex-col items-center mb-8 md:mb-10 text-center">
        <h1 className="leading-tight tracking-tight [text-wrap:balance]">
          <span className="block text-4xl md:text-5xl font-medium bg-gradient-to-r from-indigo-600 via-purple-500 to-pink-500 text-transparent bg-clip-text">
            Hello,
          </span>
          <span className="block text-2xl sm:text-3xl md:text-4xl font-medium text-[#747775] mt-1">
            How can I help you today?
          </span>
        </h1>
        <p className="text-[13px] text-ink-faded mt-3 text-center max-w-xl [text-wrap:balance]">
          Tasks, notes, and goals in one place — ask anything or pick a prompt below
        </p>
      </div>

      {/* Primary suggestion cards */}
      <div className="welcome-suggestions-grid gap-2.5 md:gap-3 max-w-4xl w-full">
        {PRIMARY_SUGGESTIONS.map(({ icon: Icon, title, description, prompt }, i) => (
          <button
            key={title}
            type="button"
            onClick={() => onNewChat(prompt)}
            onPointerEnter={onPreload}
            onFocus={onPreload}
            disabled={isCreating}
            className="flex flex-col items-start p-3.5 sm:p-4 min-h-[104px] md:min-h-[124px] bg-surface rounded-2xl text-left transition-[background-color,border-color,transform] duration-200 cursor-pointer w-full min-w-0 overflow-hidden border border-transparent hover:border-gray-200 hover:bg-surface-hover/60 motion-safe:hover:-translate-y-0.5 active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none group animate-message-in"
            style={{
              animationDelay: `${i * 60}ms`,
              animationFillMode: "backwards",
            }}
          >
            <div className="flex flex-col flex-1 w-full min-w-0 justify-between gap-3">
              <div className="min-w-0 w-full">
                <div className="text-[15px] text-ink font-medium leading-snug mb-0.5 break-words">
                  {title}
                </div>
                {description && (
                  <div className="text-[12px] text-ink-faded leading-snug break-words">
                    {description}
                  </div>
                )}
              </div>
              <div className="w-8 h-8 self-end rounded-full bg-white flex items-center justify-center shadow-sm shrink-0">
                <Icon
                  className="h-4 w-4 text-ink-secondary group-hover:text-ink transition-colors duration-150"
                  aria-hidden="true"
                />
              </div>
            </div>
          </button>
        ))}
      </div>

      {/* Quick actions */}
      <div
        className="flex flex-col items-center gap-3 mt-7 md:mt-8 max-w-4xl w-full animate-message-in"
        style={{ animationDelay: "260ms", animationFillMode: "backwards" }}
      >
        <span className="text-[11px] text-ink-faded font-medium uppercase tracking-widest">
          Quick actions
        </span>
        <div className="flex flex-wrap justify-center gap-2">
          {QUICK_ACTIONS.map(({ icon: Icon, label, prompt, color }) => (
            <button
              key={label}
              type="button"
              onClick={() => onNewChat(prompt)}
              onPointerEnter={onPreload}
              onFocus={onPreload}
              disabled={isCreating}
              className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[44px] [@media(pointer:fine)]:min-h-[36px] bg-surface hover:bg-surface-hover rounded-full text-[13px] text-ink-secondary hover:text-ink border border-transparent hover:border-gray-200/80 transition-[background-color,border-color,color,transform] duration-150 cursor-pointer active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none"
            >
              <Icon className={`h-3.5 w-3.5 shrink-0 ${color}`} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {isCreating && (
        <div
          role="status"
          className="mt-6 flex items-center gap-2 text-sm text-ink-secondary animate-message-in"
        >
          <Loader2 className="w-4 h-4 animate-spin text-gray-500" aria-hidden="true" />
          Starting conversation…
        </div>
      )}
    </div>
  );
});
