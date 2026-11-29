/** The three roles, in the words the screens use. Plain data, so a server page and a client form can both import it. */
export const ROLE_OPTIONS = [
  { value: "team", label: "Team member" },
  { value: "client", label: "Client" },
  { value: "admin", label: "Administrator" },
] as const;
