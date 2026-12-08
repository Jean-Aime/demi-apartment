import { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowDown, Expand } from 'lucide-react';
import PageHeader from '@/components/layout/PageHeader';
import GalleryLightbox from '@/components/home/GalleryLightbox';
import ReservationCta from '@/components/sections/ReservationCta';
import Reveal from '@/components/Reveal';
import SectionLabel from '@/components/ui/SectionLabel';
import GoldMarquee from '@/components/ui/GoldMarquee';
import { galleryCategories, galleryPhotos, type GalleryCategory } from '@/data/gallery';
import { media } from '@/data/media';
import { EASE } from '@/lib/motion';
import { fetchGalleryPhotos, toGalleryPhoto } from '@/lib/propertyGallery';
import { supabase } from '@/lib/supabase';

const galleryCardLayout = [
  'lg:col-span-6 lg:row-span-5',
  'lg:col-span-3 lg:row-span-3',
  'lg:col-span-3 lg:row-span-3',
  'lg:col-span-3 lg:row-span-3',
  'lg:col-span-3 lg:row-span-3',
  'lg:col-span-6 lg:row-span-4',
  'lg:col-span-3 lg:row-span-3',
  'lg:col-span-3 lg:row-span-3',
];

export default function GalleryPage() {
  const [category, setCategory] = useState<GalleryCategory>('All');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [allPhotos, setAllPhotos] = useState(galleryPhotos);
  const [galleryError, setGalleryError] = useState('');
  const [galleryLoading, setGalleryLoading] = useState(Boolean(supabase));
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    let active = true;
    fetchGalleryPhotos()
      .then((result) => {
        if (!active || result === null) return;
        setAllPhotos(result.map(toGalleryPhoto));
        setGalleryError('');
      })
      .catch((cause: unknown) => {
        if (active) setGalleryError(cause instanceof Error ? cause.message : 'Could not load gallery photographs.');
      })
      .finally(() => {
        if (active) setGalleryLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const photos = useMemo(
    () => (category === 'All' ? allPhotos : allPhotos.filter((photo) => photo.category === category)),
    [allPhotos, category],
  );
  const categoryCounts = useMemo(
    () => Object.fromEntries(galleryCategories.map((item) => [
      item,
      item === 'All' ? allPhotos.length : allPhotos.filter((photo) => photo.category === item).length,
    ])) as Record<GalleryCategory, number>,
    [allPhotos],
  );

  function selectCategory(next: GalleryCategory) {
    setCategory(next);
    setActiveIndex(null);
  }

  return (
    <main>
      <PageHeader
        eyebrow="The gallery"
        title={
          <>
            Light, material and <span className="italic text-gold-light">quiet detail.</span>
          </>
        }
        intro="A visual record of the private bedrooms and shared apartment environments photographed on the property in Kimironko."
        image={media.introWide}
        meta={`${allPhotos.length} photographs`}
      />

      <section id="gallery-top" className="scroll-mt-28 bg-paper py-16 md:py-24">
        <div className="mx-auto max-w-site px-5 sm:px-6 md:px-12 lg:px-16">
          <div className="grid gap-8 border-b border-ink-200/70 pb-8 md:grid-cols-12 md:items-end md:gap-x-8">
            <Reveal className="md:col-span-6">
              <SectionLabel index="01">A closer look at DEMI</SectionLabel>
              <h2 className="display mt-5 text-[clamp(2.2rem,3.8vw,3.4rem)] text-ink-900">
                Spaces made for <span className="italic text-gold-ink">living.</span>
              </h2>
            </Reveal>
            <div className="md:col-span-5 md:col-start-8">
              <p className="max-w-xl text-sm leading-[1.85] text-ink-500 md:justify-self-end">
                Explore the bedrooms, shared interiors and architecture of our Kimironko residence. Select a photograph
                to view it in detail.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-6 border-b border-ink-200/70 py-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter photographs by category">
                {galleryCategories.map((item) => {
                  const active = category === item;
                  return (
                    <button
                      key={item}
                      type="button"
                      aria-pressed={active}
                      onClick={() => selectCategory(item)}
                      className={`inline-flex items-center gap-2.5 px-4 py-2.5 font-sans text-[0.6rem] font-semibold uppercase tracking-[0.16em] transition-colors duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
                        active ? 'bg-ink-900 text-paper' : 'border border-ink-200 text-ink-500 hover:border-ink-900 hover:text-ink-900'
                      }`}
                    >
                      {item}
                      <span className={active ? 'text-gold-light' : 'text-ink-400'}>{String(categoryCounts[item]).padStart(2, '0')}</span>
                    </button>
                  );
                })}
            </div>
            <p className="font-sans text-[0.6rem] font-medium uppercase tracking-[0.2em] text-ink-400" aria-live="polite">
              Showing {photos.length} {photos.length === 1 ? 'photograph' : 'photographs'}
            </p>
          </div>

          {galleryError && (
            <p className="mt-6 border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
              {galleryError} Showing the built-in gallery instead.
            </p>
          )}

          <div className="mt-8">
            <motion.div
              key={category}
              initial={reduceMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.4, ease: EASE }}
              className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-5 lg:auto-rows-[4.25rem] lg:grid-flow-dense lg:grid-cols-12"
            >
              {photos.map((photo, index) => (
                <button
                  key={`${photo.src}-${photo.title}`}
                  type="button"
                  onClick={() => setActiveIndex(index)}
                  aria-label={`Open photograph: ${photo.title}`}
                  className={`group relative block w-full overflow-hidden bg-ink-900 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold ${galleryCardLayout[index % galleryCardLayout.length]}`}
                >
                  <span className="relative block aspect-[4/3] w-full overflow-hidden sm:aspect-[5/4] lg:h-full lg:aspect-auto">
                    <img
                      src={photo.src}
                      alt={photo.alt}
                      loading={index < 4 ? 'eager' : 'lazy'}
                      decoding="async"
                      className="h-full w-full object-cover transition-transform duration-[1.2s] ease-out group-hover:scale-[1.04]"
                    />
                    <span className="absolute inset-0 bg-gradient-to-t from-ink-900/85 via-ink-900/5 to-ink-900/15 transition-colors duration-500 group-hover:from-ink-900/90" aria-hidden="true" />
                    <span className="absolute left-4 top-4 flex items-center gap-2 text-[0.55rem] font-semibold uppercase tracking-[0.18em] text-paper/90 sm:left-5 sm:top-5">
                      <span className="h-px w-5 bg-gold-light" aria-hidden="true" />
                      {photo.category}
                    </span>
                    <span className="absolute bottom-4 left-4 right-16 text-paper sm:bottom-5 sm:left-5">
                      <span className="block font-display text-xl leading-tight sm:text-2xl">{photo.title}</span>
                      <span className="mt-2 block font-sans text-[0.55rem] uppercase tracking-[0.18em] text-paper/60">
                        Photograph {String(index + 1).padStart(2, '0')}
                      </span>
                    </span>
                    <span className="absolute bottom-4 right-4 flex h-10 w-10 items-center justify-center border border-paper/40 bg-ink-900/35 text-paper backdrop-blur-sm transition-colors duration-500 group-hover:border-gold-light group-hover:bg-gold-light group-hover:text-ink-900 sm:bottom-5 sm:right-5">
                      <Expand className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                    </span>
                  </span>
                </button>
              ))}
            </motion.div>
          </div>

          {galleryLoading && (
            <p className="mt-8 border border-ink-200 px-5 py-8 text-sm text-ink-500" role="status">
              Loading the latest gallery photographs…
            </p>
          )}

          {!galleryLoading && photos.length === 0 && (
            <p className="border border-ink-200 px-5 py-8 text-sm text-ink-500" role="status">
              No photographs are published in this category yet.
            </p>
          )}

          {photos.length > 8 && (
            <a href="#gallery-top" className="link-line mx-auto mt-10 w-fit text-ink-700">
              Back to the beginning
              <ArrowDown className="h-3.5 w-3.5 rotate-180" aria-hidden="true" />
            </a>
          )}
        </div>
      </section>

      <GoldMarquee
        items={['Photographed on the property', 'A1 — C2', 'Kimironko · Kigali', 'Eight private bedrooms']}
      />

      <section className="bg-paper-warm py-16 md:py-24">
        <div className="mx-auto grid max-w-site gap-10 px-5 sm:px-6 md:grid-cols-12 md:gap-x-8 md:px-12 lg:px-16">
          <Reveal className="md:col-span-6">
            <p className="display text-[clamp(1.8rem,3vw,2.75rem)] leading-[1.2] text-ink-800">
              “Photography is the most honest description of a residence. Ours is made on site, not borrowed from a
              stock library.”
            </p>
          </Reveal>
          <Reveal delay={120} className="md:col-span-4 md:col-start-8">
            <p className="text-[0.95rem] leading-[1.85] text-ink-500">
              Each apartment’s gallery is its own. When owner-approved photography changes, the website’s residence
              galleries change with it, managed from the property dashboard.
            </p>
            <a href="#gallery-top" className="link-line mt-6 text-ink-900">
              Back to the gallery
            </a>
          </Reveal>
        </div>
      </section>

      <ReservationCta
        eyebrow="See it in person"
        title="Stay a while."
        body="Choose a residence from the collection and check the dates you have in mind."
        image={media.architectureDetail}
      />

      {activeIndex !== null && (
        <GalleryLightbox
          photos={photos}
          index={activeIndex}
          onIndexChange={setActiveIndex}
          onClose={() => setActiveIndex(null)}
          label="Property gallery"
        />
      )}
    </main>
  );
}
