export interface WaChat {
  name?: string;
  role?: string;
  url?: string;
  phone?: string;
}

export interface BridgeProduct {
  handle: string;
  displayTitle: string;
  brand: string | null;
  modelRef: string | null;
  description: string | null;
  priceCop: number | null;
  wholesalePrice: number | null;
  wholesaleMin: number | null;
  availability: 'InStock' | 'OutOfStock' | null;
  imageUrl: string | null;
  sku: string | null;
  externalUrl: string;
}

export interface FeaturedBridgeLink {
  handle: string;
  displayTitle: string;
  priceCop: number | null;
}
