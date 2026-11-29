// Types for verse-art.js, which is plain JavaScript so the church app's build can use it too.
export type ArtSize = "slide" | "four3" | "square" | "story";
export interface ArtDesign { id: string; name: string; bg: string; type: "serif" | "sans" | "tall"; layout: string; ink: string; accent: string; bar?: string; band?: string }
export const ART_SIZES: Record<ArtSize, { label: string; w: number; h: number }>;
export const ART_DESIGNS: ArtDesign[];
export function artDesign(id: string): ArtDesign;
export interface VerseArt { text: string; reference: string; translation: string; design: string; size: ArtSize; url?: string }
export function drawVerseArt(canvas: HTMLCanvasElement, opts: VerseArt & { photo?: (CanvasImageSource & { width: number; height: number }) | null; scale?: number }): HTMLCanvasElement;
export function verseArtFonts(): Promise<void>;
export function encodeVerseArt(p: VerseArt): string;
export function decodeVerseArt(code: string): VerseArt | null;
