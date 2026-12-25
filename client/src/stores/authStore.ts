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
  mustChangePassword?: boolean;
  createdAt?: string;
}

export interface StudentMeta {
  id?: string;
  registrationNumber: string;
  fullName: string;
  email?: string | null;
  mobileNumber?: string | null;
  year?: number | null;
  semester?: number | null;
  section?: string | null;
  group?: string | null;
  department?: string | null;
  academicYear?: string | null;
  batch?: string | null;
  dobConfigured?: boolean;
  profileCompleted: boolean;
}

interface AuthState {
  user: User | null;
  token: string | null;
  student: StudentMeta | null;
  setAuth: (user: User, token: string, student?: StudentMeta | null) => void;
  clearAuth: () => void;
  setUser: (user: Partial<User>) => void;
  setStudent: (student: StudentMeta | null) => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      token: null,
      student: null,
      setAuth: (user, token, student = null) => set({ user, token, student }),
      clearAuth: () => set({ user: null, token: null, student: null }),
      setUser: (partial) =>
        set((state) => ({
          user: state.user ? { ...state.user, ...partial } : null,
        })),
      setStudent: (student) => set({ student }),
    }),
    { name: "cynex-auth", storage: createJSONStorage(() => localStorage) }
  )
);
