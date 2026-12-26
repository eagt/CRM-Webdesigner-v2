import { adminStrings } from "./strings";

/** The three roles, in the words the screens use. Plain data, so a server page and a client form can both import it. */
export const ROLE_OPTIONS = [
  { value: "team", label: adminStrings.roles.team },
  { value: "client", label: adminStrings.roles.client },
  { value: "admin", label: adminStrings.roles.admin },
] as const;
