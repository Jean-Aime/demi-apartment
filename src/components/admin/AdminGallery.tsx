import { useEffect, useState, type FormEvent } from 'react';
import { ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { uploadPropertyImage } from '@/lib/propertyContent';
import {
  deletePropertyGalleryStorageObject,
  fetchGalleryPhotos,
  getPropertyGalleryStoragePath,
  parseManagedGalleryPhoto,
  type ManagedGalleryPhoto,
} from '@/lib/propertyGallery';
import type { GalleryCategory } from '@/data/gallery';

const fieldClass = 'mt-2 w-full border border-ink-200 bg-paper px-3 py-2.5 text-sm text-ink-900 outline-none focus:border-gold';
const labelClass = 'block text-xs font-medium uppercase tracking-[0.12em] text-ink-500';

type PhotoCategory = Exclude<GalleryCategory, 'All'>;

export default function AdminGallery() {
  const [photos, setPhotos] = useState<ManagedGalleryPhoto[]>([]);
  const [title, setTitle] = useState('');
  const [alt, setAlt] = useState('');
  const [category, setCategory] = useState<PhotoCategory>('The residences');
  const [imageUrl, setImageUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [published, setPublished] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchGalleryPhotos(true)
      .then((result) => {
        if (!active) return;
        if (!result) throw new Error('Supabase is not configured.');
        setPhotos(result);
        setError('');
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not load gallery photographs.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refresh]);

  useEffect(() => {
    if (!file) {
      setPreviewUrl('');
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  async function addPhoto(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const client = supabase;
    if (!client) {
      setError('Gallery management is unavailable because Supabase is not configured.');
      return;
    }
    if (!file && !imageUrl.trim()) {
      setError('Choose an image file or enter a public image URL.');
      return;
    }
    if (!file) {
      try {
        const url = new URL(imageUrl.trim());
        if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error();
      } catch {
        setError('Enter a valid public HTTP or HTTPS image URL.');
        return;
      }
    }

    setSaving(true);
    setError('');
    setNotice('');
    let uploadedSrc = '';
    try {
      uploadedSrc = file ? await uploadPropertyImage(file, 'gallery') : imageUrl.trim();
      const { data, error: insertError } = await client
        .from('property_gallery_photos')
        .insert({
          src: uploadedSrc,
          alt: alt.trim(),
          title: title.trim(),
          category,
          display_order: photos.length + 1,
          published,
          storage_path: file ? getPropertyGalleryStoragePath(uploadedSrc) : null,
        })
        .select('id, src, alt, title, category, display_order, published, storage_path')
        .single();

      if (insertError) {
        if (file) {
          try {
            await deletePropertyGalleryStorageObject(getPropertyGalleryStoragePath(uploadedSrc));
          } catch (cleanupError) {
            const cleanupMessage = cleanupError instanceof Error ? ` ${cleanupError.message}` : '';
            throw new Error(`Could not save this gallery entry: ${insertError.message}.${cleanupMessage}`);
          }
        }
        throw new Error(`Could not save this gallery entry: ${insertError.message}`);
      }

      const savedPhoto = parseManagedGalleryPhoto(data);
      setPhotos((current) => [...current, savedPhoto]);
      setTitle('');
      setAlt('');
      setImageUrl('');
      setFile(null);
      setNotice(published ? 'Photograph added to the public gallery.' : 'Photograph saved as a draft.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add this photograph.');
    } finally {
      setSaving(false);
    }
  }

  async function deletePhoto(photo: ManagedGalleryPhoto) {
    const client = supabase;
    if (!client) {
      setError('Gallery management is unavailable because Supabase is not configured.');
      return;
    }
    if (!window.confirm(`Permanently remove "${photo.title}" from the gallery?`)) return;

    setDeletingId(photo.id);
    setError('');
    setNotice('');
    try {
      const { data, error: deleteError } = await client
        .from('property_gallery_photos')
        .delete()
        .eq('id', photo.id)
        .select('id')
        .maybeSingle();
      if (deleteError) {
        setError(`Could not remove "${photo.title}": ${deleteError.message}`);
      } else if (!data) {
        setError(`Could not remove "${photo.title}": no matching gallery photograph was deleted.`);
      } else {
        setPhotos((current) => current.filter((item) => item.id !== photo.id));
        try {
          await deletePropertyGalleryStorageObject(photo.storage_path);
          setNotice(`"${photo.title}" was removed from the gallery.`);
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : 'The gallery entry was removed, but its Storage image could not be deleted.');
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? `Could not remove "${photo.title}": ${cause.message}` : `Could not remove "${photo.title}".`);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-7">
      <header>
        <p className="eyebrow">Property content</p>
        <h1 className="display mt-2 text-3xl text-ink-900 md:text-4xl">Gallery photographs</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-500">
          Add photographs by uploading an image or using a publicly accessible image link. Published photos appear on the website gallery.
        </p>
      </header>

      {error && <p className="border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{error}</p>}
      {notice && <p className="border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{notice}</p>}

      <form onSubmit={(event) => void addPhoto(event)} className="grid gap-5 border border-ink-100 bg-paper p-5 md:grid-cols-2 lg:grid-cols-3">
        <label className={labelClass}>
          Photograph title
          <input required minLength={1} maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} className={fieldClass} />
        </label>
        <label className={labelClass}>
          Image description
          <input required minLength={3} maxLength={300} value={alt} onChange={(event) => setAlt(event.target.value)} className={fieldClass} />
        </label>
        <label className={labelClass}>
          Gallery category
          <select value={category} onChange={(event) => setCategory(event.target.value as PhotoCategory)} className={fieldClass}>
            <option value="The residences">The residences</option>
            <option value="Interiors">Interiors</option>
            <option value="Architecture">Architecture</option>
          </select>
        </label>
        <label className={labelClass}>
          Upload an image
          <input
            type="file"
            accept="image/*,.heic,.heif"
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setError('');
            }}
            className={`${fieldClass} file:mr-3 file:border-0 file:bg-paper-warm file:px-3 file:py-2 file:text-xs file:font-semibold file:uppercase file:tracking-[0.1em]`}
          />
          <span className="mt-1 block text-[0.7rem] font-normal normal-case tracking-normal text-ink-400">Maximum 5 MB. HEIC/HEIF are converted for web display.</span>
        </label>
        <label className={labelClass}>
          Or paste a public image URL
          <input
            type="url"
            value={imageUrl}
            onChange={(event) => {
              setImageUrl(event.target.value);
              if (event.target.value) setFile(null);
            }}
            placeholder="https://example.com/image.jpg"
            className={fieldClass}
          />
        </label>
        <label className="flex items-center gap-3 self-end pb-3 text-sm text-ink-700">
          <input type="checkbox" checked={published} onChange={(event) => setPublished(event.target.checked)} className="h-4 w-4 accent-[#B8954A]" />
          Publish immediately
        </label>

        {(previewUrl || imageUrl) && (
          <div className="border border-ink-100 bg-paper-warm p-2 md:col-span-2 lg:col-span-3">
            <img src={previewUrl || imageUrl} alt="Preview of the selected gallery image" className="max-h-64 w-full object-contain" />
          </div>
        )}

        <button type="submit" disabled={saving} className="btn-gold inline-flex w-fit items-center gap-2 px-5 py-3 text-xs uppercase tracking-[0.12em] disabled:opacity-50">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ImagePlus className="h-4 w-4" aria-hidden="true" />}
          {saving ? 'Saving photograph…' : 'Add photograph'}
        </button>
      </form>

      <section className="border border-ink-100 bg-paper">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 p-5">
          <div>
            <h2 className="font-serif text-2xl text-ink-900">Gallery collection</h2>
            <p className="mt-1 text-sm text-ink-500">{photos.length} photographs · remove an image to take it off the public page.</p>
          </div>
          <button type="button" onClick={() => setRefresh((value) => value + 1)} className="btn-outline px-3 py-2 text-xs uppercase tracking-[0.1em]">Refresh</button>
        </div>
        {loading ? <p className="p-8 text-sm text-ink-500">Loading gallery photographs…</p> : photos.length === 0 ? (
          <p className="p-8 text-sm text-ink-500">No gallery photographs have been added.</p>
        ) : (
          <ul className="grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-3">
            {photos.map((photo) => (
              <li key={photo.id} className="overflow-hidden border border-ink-100 bg-paper">
                <div className="relative aspect-[4/3] bg-paper-warm">
                  <img src={photo.src} alt={photo.alt} loading="lazy" className="h-full w-full object-cover" />
                  <span className={`absolute left-3 top-3 px-2.5 py-1.5 text-[0.58rem] font-semibold uppercase tracking-[0.12em] ${photo.published ? 'bg-emerald-50/95 text-emerald-800' : 'bg-paper/95 text-ink-500'}`}>
                    {photo.published ? 'Published' : 'Draft'}
                  </span>
                  <button
                    type="button"
                    disabled={deletingId === photo.id}
                    onClick={() => void deletePhoto(photo)}
                    aria-label={`Delete ${photo.title}`}
                    className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center border border-rose-200 bg-paper/95 text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-50"
                  >
                    {deletingId === photo.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Trash2 className="h-4 w-4" aria-hidden="true" />}
                  </button>
                </div>
                <div className="p-4">
                  <p className="eyebrow text-gold-ink">{photo.category}</p>
                  <h3 className="mt-2 font-display text-xl text-ink-900">{photo.title}</h3>
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-ink-500">{photo.alt}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
