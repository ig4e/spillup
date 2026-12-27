declare module "virtual:glass-shaders" {
  export const surface: [vertex: string, fragment: string, mix: string];
  export const controls: [vertex: string, fragment: string];
  /** Has the kit ask for WebGL again where it found none. */
  export const lookAgain: () => void;
}
