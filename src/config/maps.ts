export const GOOGLE_MAPS_API_KEY: string =
  (import.meta.env?.VITE_GOOGLE_MAPS_API_KEY as string) ||
  (typeof process !== 'undefined' ? (process.env?.GOOGLE_MAPS_API_KEY as string) : '') ||
  'AIzaSyAFXYVzfWOr3N75q5M0WGUft5Fjnx2dsas';
