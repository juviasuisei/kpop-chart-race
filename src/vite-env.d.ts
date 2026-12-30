/// <reference types="vite/client" />

declare module "virtual:artist-photo-files" {
  /** File names in public/assets/artists/, generated at build time. */
  const files: string[];
  export default files;
}
