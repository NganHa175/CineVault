// seedImages.ts — deterministic image URLs matching frontend/src/mocks/images.ts

const SPECIAL_IMAGES: Record<string, string> = {
  ctaBg: "https://picsum.photos/seed/cv-cta/800/400",
  featuredHero: "https://picsum.photos/seed/cv-hero/800/450",
  featuredBanner: "https://picsum.photos/seed/cv-banner/800/450",
};

export function img(name: string): string {
  if (SPECIAL_IMAGES[name]) return SPECIAL_IMAGES[name];
  if (name.startsWith("cast")) {
    return `https://picsum.photos/seed/cv-${name}/300/300`;
  }
  if (name.startsWith("c")) {
    return `https://picsum.photos/seed/cv-${name}/400/400`;
  }
  return `https://picsum.photos/seed/cv-${name}/400/600`;
}
