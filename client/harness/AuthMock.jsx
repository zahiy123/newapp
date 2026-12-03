// the harness only: no login — the referee screen reads `user` only to save the report
export function useAuth() { return { user: null, userProfile: null }; }
export function AuthProvider({ children }) { return children; }
