import { createContext, useContext } from "react";

/** Whether a control floats over the page, in its bar, where controls are glass. In the page itself they are flat. */
export const InBar = createContext(false);
export const useInBar = () => useContext(InBar);
