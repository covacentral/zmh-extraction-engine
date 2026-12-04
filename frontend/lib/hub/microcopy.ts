export const HUB_COPY = {
  catalogCta: 'Ver todo el catalogo',
  viewInCatalog: 'Ver en el catalogo',
  whatsapp: 'Escribir por WhatsApp',
  advisors: 'Asesores',
  links: 'Enlaces',
  website: 'Sitio web',
  news: 'Novedades',
  location: 'Donde estamos',
  directions: 'Como llegar',
  noImage: 'Sin imagen',
} as const;

export type HubCopyKey = keyof typeof HUB_COPY;

export const BANNED_COPY: readonly string[] = [
  'Concentrador oficial',
  'Abrir ficha compartible',
  'Buscar mas productos y ver asesores en 1-a.store',
  'Ver referencia en catalogo externo',
  'Atencion Directa & Asesores',
  'Chat Directo de WhatsApp',
  'Sitios & Navegacion Web',
  'Pagina Web Externa',
  'Canales de Novedades',
  'Desliza ->',
  'Desliza \u2192',
  'Ubicacion Central',
  'Abrir App',
  'Imagen referencial no disponible',
] as const;
