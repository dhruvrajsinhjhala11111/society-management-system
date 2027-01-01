export const API_ORIGIN = (
  import.meta.env.VITE_API_URL || 'https://society-management-system-jade.vercel.app'
).replace(/\/+$/, '');

export const API_BASE = `${API_ORIGIN}/api`;
