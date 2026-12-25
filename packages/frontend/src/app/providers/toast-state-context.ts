import { createContext, useContext } from "react";
import type { ToastType } from "../../components/feedback/Toast";

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
}

export const ToastStateContext = createContext<ToastItem[] | null>(null);

export function useToastState(): ToastItem[] {
  const context = useContext(ToastStateContext);
  if (!context) {
    throw new Error("useToastState must be used within ToastProvider");
  }
  return context;
}
