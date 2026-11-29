/** What an admin form shows after its action ran (P5.6). Not in `actions.ts`: a server-action file may export only functions. */
export interface AdminFormState {
  status: "idle" | "saved" | "error";
  /** One plain sentence for the person, or `null`. */
  message: string | null;
  /** More detail (the provider form lists each problem). */
  issues: string[];
}

export const IDLE: AdminFormState = {
  status: "idle",
  message: null,
  issues: [],
};

export const NOT_ADMIN = "Only an administrator can do this.";
