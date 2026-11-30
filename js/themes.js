// Couleurs de base proposées dans Réglages → Apparence.
// Les variables CSS correspondantes sont dans css/styles.css (:root[data-theme=…]).
export const THEMES = [
  { id: 'framboise', label: 'Framboise', a: '#f0457f', b: '#ff7a64', bg: '#fff6f3', bgDark: '#1f1226' },
  { id: 'lavande', label: 'Lavande', a: '#7c3aed', b: '#c06ce0', bg: '#f9f6ff', bgDark: '#18132a' },
  { id: 'ocean', label: 'Océan', a: '#0e7fa8', b: '#3b6fe0', bg: '#f3f9fc', bgDark: '#0e1820' },
  { id: 'menthe', label: 'Menthe', a: '#0b8a6d', b: '#22a374', bg: '#f3fbf7', bgDark: '#0e1a16' },
  { id: 'soleil', label: 'Soleil', a: '#e8590c', b: '#f08c00', bg: '#fff8f1', bgDark: '#1d150e' },
  { id: 'prune', label: 'Prune', a: '#8a3f6d', b: '#b5568f', bg: '#fbf6f3', bgDark: '#1d1720' },
];
export const THEME_IDS = THEMES.map((t) => t.id);
export const DEFAULT_THEME = 'framboise';
