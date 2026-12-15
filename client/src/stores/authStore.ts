import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: string;
  status?: string;
  registrationNumber?: string | null;
  department?: string | null;
  year?: number | null;
  semester?: number | null;
  section?: string | null;
  collegeName?: string | null;
  emailVerified?: boolean;
  isSuspended?: boolean;
  createdAt?: string;
}

interface AuthState {
  user: User | null;
  token: string | null;
  setAuth: (user: User, token: string) => void;
  clearAuth: () => void;
  setUser: (user: Partial<User>) => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      token: null,
      setAuth: (user, token) => set({ user, token }),
      clearAuth: () => set({ user: null, token: null }),
      setUser: (partial) => set((state) => ({ user: state.user ? { ...state.user, ...partial } : null })),
    }),
    { name: "cynex-auth", storage: createJSONStorage(() => localStorage) }
  )
);
