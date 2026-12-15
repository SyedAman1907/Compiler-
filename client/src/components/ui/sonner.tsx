"use client";

import { Toaster, toast as sonnerToast } from "sonner";

export const ToastProvider = ({ children }: { children: React.ReactNode }) => {
  return <>{children}<Toaster position="bottom-right" richColors /></>;
};

export { sonnerToast as toast };
