import { createContext, useContext } from "react";
import type { SavedLook } from "../types";

export interface LooksApi {
  looks: SavedLook[];
  /** Open the "My Looks" sheet. `onPick` receives a selection id ("look:<id>") when the user imports or chooses one. */
  openLooks: (onPick: (selectionId: string) => void) => void;
}

export const LooksContext = createContext<LooksApi>({ looks: [], openLooks: () => {} });
export const useLooks = () => useContext(LooksContext);
