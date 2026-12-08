import { ArrowDown, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { EASE } from '@/lib/motion';

export default function Hero() {
  const reduceMotion = useReducedMotion();

  return (
    <section className="relative isolate flex min-h-[100svh] flex-col justify-end overflow-hidden bg-ink-900 text-paper">
      <h1 className="sr-only">DEMI APARTMENT</h1>
      <motion.img
        src="/images/hero-section.png"
        alt="Demi Apartment exterior, with garden, balconies and guest entrance"
        initial={reduceMotion ? false : { scale: 1.12 }}
        animate={{ scale: 1 }}
        transition={{ duration: 3, ease: EASE }}
        className="absolute inset-0 -z-20 h-full w-full object-cover object-center"
      />
      <div className="relative mx-auto w-full max-w-site px-5 pb-10 pt-36 sm:px-6 md:px-12 md:pb-12 lg:px-16">
        <div className="mt-10 grid gap-8 md:mt-14 md:grid-cols-12 md:items-end md:gap-x-8">
          <div className="md:col-span-5">
            <div className="border-l-2 border-gold-light bg-ink-900/90 p-6 text-paper shadow-[0_20px_60px_-28px_rgba(0,0,0,0.8)] backdrop-blur-sm md:p-8">
              <motion.p
                initial={reduceMotion ? false : { opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.8, delay: 0.15, ease: EASE }}
                className="max-w-md text-[0.975rem] leading-[1.85] text-paper/95 md:text-[1.05rem]"
              >
                Eight private bedrooms in three shared apartment environments in Kimironko, shaped by light, material and quiet hospitality. A
                considered address for a stay that feels entirely your own.
              </motion.p>
              <motion.div
                initial={reduceMotion ? false : { opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.8, delay: 0.35, ease: EASE }}
                className="mt-6 flex flex-wrap items-center gap-x-7 gap-y-4"
              >
                <Link to="/apartments" className="btn-gold group">
                  Explore the residences
                  <ArrowRight className="h-4 w-4 transition-transform duration-500 group-hover:translate-x-1" aria-hidden="true" />
                </Link>
                <Link to="/experience" className="link-line text-paper/90 hover:text-gold-light">
                  The experience
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </motion.div>
            </div>
          </div>

          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.85, delay: 0.4, ease: EASE }}
            className="md:col-span-4 md:col-start-9"
          >
            <div className="surface-gold p-5 text-ink-900 md:p-6">
              <p className="eyebrow text-ink-900/60">The collection</p>
              <p className="mt-3 font-display text-[2rem] leading-none tracking-[-0.02em]">Eight bedrooms</p>
              <div className="mt-4 flex items-center justify-between border-t border-ink-900/20 pt-3">
                <span className="font-sans text-[0.6rem] font-semibold uppercase tracking-[0.24em]">A1 — C2</span>
                <Link
                  to="/apartments"
                  aria-label="View all eight private bedrooms"
                  className="flex h-9 w-9 items-center justify-center border border-ink-900/30 transition-colors hover:bg-ink-900 hover:text-gold-light"
                >
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </motion.div>
        </div>

        <div className="mt-8 flex items-center justify-between gap-6 text-[0.58rem] font-semibold uppercase tracking-[0.26em] text-paper/80 [text-shadow:0_1px_5px_rgba(0,0,0,0.75)]">
          <a href="#introduction" className="group inline-flex items-center gap-3 transition-colors hover:text-gold-light">
            <span className="flex h-8 w-8 items-center justify-center rounded-full border border-paper/50 transition-colors group-hover:border-gold-light">
              <ArrowDown className="h-3 w-3" aria-hidden="true" />
            </span>
            Scroll to discover
          </a>
          <span className="hidden md:block">Direct reservations</span>
        </div>
      </div>
    </section>
  );
}
