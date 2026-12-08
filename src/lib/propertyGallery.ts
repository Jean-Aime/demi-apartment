import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import type { GalleryCategory, GalleryPhoto } from '@/data/gallery';

export const galleryPhotoSchema = z.object({
  id: z.uuid(),
  src: z.string().min(1).max(2048),
  alt: z.string().min(3).max(300),
  title: z.string().min(1).max(120),
  category: z.enum(['The residences', 'Interiors', 'Architecture']),
  display_order: z.number().int(),
  published: z.boolean(),
  storage_path: z.string().nullable(),
});

export type ManagedGalleryPhoto = z.infer<typeof galleryPhotoSchema>;

const galleryFields = 'id, src, alt, title, category, display_order, published, storage_path';
const storagePathMarker = '__gallery_photo_path__';

export function parseManagedGalleryPhoto(data: unknown): ManagedGalleryPhoto {
  const parsed = galleryPhotoSchema.safeParse(data);
  if (!parsed.success) throw new Error('Gallery photograph returned an unexpected response.');
  return parsed.data;
}

export async function fetchGalleryPhotos(includeDrafts = false): Promise<ManagedGalleryPhoto[] | null> {
  if (!supabase) return null;

  let query = supabase
    .from('property_gallery_photos')
    .select(galleryFields)
    .order('display_order')
    .order('created_at');
  if (!includeDrafts) query = query.eq('published', true);

  const { data, error } = await query;
  if (error) throw new Error(`Could not load gallery photographs: ${error.message}`);
  const parsed = galleryPhotoSchema.array().safeParse(data);
  if (!parsed.success) throw new Error('Gallery photographs returned an unexpected response.');
  return parsed.data;
}

export interface NewGalleryPhoto {
  src: string;
  alt: string;
  title: string;
  category: Exclude<GalleryCategory, 'All'>;
  published: boolean;
}

export function getPropertyGalleryStoragePath(src: string): string | null {
  if (!supabase) return null;
  const sampleUrl = supabase.storage.from('property-media').getPublicUrl(storagePathMarker).data.publicUrl;
  const bucketPrefix = sampleUrl.slice(0, sampleUrl.lastIndexOf(storagePathMarker));
  if (!src.startsWith(bucketPrefix)) return null;
  const path = decodeURIComponent(src.slice(bucketPrefix.length));
  if (!path.startsWith('gallery/') || path.includes('..') || path.startsWith('/')) {
    throw new Error('The uploaded image returned an invalid gallery Storage path.');
  }
  return path;
}

export async function deletePropertyGalleryStorageObject(storagePath: string | null): Promise<void> {
  if (!supabase || !storagePath) return;
  if (!storagePath.startsWith('gallery/') || storagePath.includes('..') || storagePath.startsWith('/')) {
    throw new Error('This gallery image has an invalid Storage path and was not deleted.');
  }
  const { error } = await supabase.storage.from('property-media').remove([storagePath]);
  if (error) throw new Error(`The gallery entry was deleted, but its Storage image could not be removed: ${error.message}`);
}

export function toGalleryPhoto(photo: ManagedGalleryPhoto): GalleryPhoto {
  return {
    id: photo.id,
    src: photo.src,
    alt: photo.alt,
    title: photo.title,
    category: photo.category,
  };
}
