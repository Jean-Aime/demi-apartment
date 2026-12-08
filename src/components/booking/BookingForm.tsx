import { useEffect, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Clock3, Landmark, Loader2, Search, ShieldCheck, Smartphone } from 'lucide-react';
import type { Apartment } from '@/data/apartments';
import { getApartmentPath } from '@/lib/apartmentRoutes';
import DateRangeCalendar from '@/components/booking/DateRangeCalendar';
import BookingProgress from '@/components/booking/BookingProgress';
import { EASE } from '@/lib/motion';
import {
  MAX_GUESTS,
  bookingSchema,
  createReservationRequest,
  createReservationHold,
  fetchBookedRanges,
  formatIsoDate,
  overlapsBookedRange,
  type RequestPaymentMethod,
  type RequestPaymentTiming,
  type BookingData,
  type BookingInput,
} from '@/lib/bookings';
import {
  attachBookingPaymentProof,
  emptyPublicPaymentSettings,
  fetchPublicPaymentSettings,
  uploadBookingPaymentProof,
  validateBookingPaymentProof,
  type PublicPaymentSettings,
} from '@/lib/paymentSettings';
import {
  fetchPublicAmenities,
  fetchPublishedHouseRules,
  type PropertyAmenity,
  type PropertyHouseRule,
} from '@/lib/propertyContent';
import { subscribeToPropertyDataChanges } from '@/lib/propertyDataEvents';

type SearchResult = {
  apartment: Apartment;
  amenities: PropertyAmenity[];
  available: boolean;
  requestOnly: boolean;
  reason?: string;
};

const fieldClass = 'booking-field';
const labelClass = 'block text-xs font-medium uppercase tracking-[0.2em] text-ink-500';
function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>{label}</label>
      {children}
      {error && <p id={`${id}-error`} className="mt-2 text-sm text-[#D88A78]" role="alert">{error}</p>}
    </div>
  );
}

function priceLabel(amount: number, currency: string): string {
  if (currency !== 'USD' && currency !== 'EUR') return 'Rate to be confirmed';
  return new Intl.NumberFormat('en', { style: 'currency', currency }).format(amount);
}

function paymentMethodConfigured(settings: PublicPaymentSettings, method: RequestPaymentMethod): boolean {
  if (method === 'bank_transfer') return Boolean(settings.bankAccountName && settings.bankAccountNumber);
  if (method === 'mobile_money') return Boolean(settings.mobileMoneyAccountName && settings.mobileMoneyNumber);
  return Boolean(settings.otherPaymentName && (settings.otherPaymentDetails || settings.otherPaymentInstructions));
}

export default function BookingForm({
  apartments,
  initialApartmentSlug,
}: {
  apartments: Apartment[];
  initialApartmentSlug?: string;
}) {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [creating, setCreating] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [rootError, setRootError] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [publishedRules, setPublishedRules] = useState<PropertyHouseRule[]>([]);
  const [sharedAmenities, setSharedAmenities] = useState<PropertyAmenity[]>([]);
  const [submittedRequest, setSubmittedRequest] = useState<string | null>(null);
  const [paymentSettings, setPaymentSettings] = useState<PublicPaymentSettings>(emptyPublicPaymentSettings);
  const [paymentSettingsLoading, setPaymentSettingsLoading] = useState(true);
  const [paymentSettingsError, setPaymentSettingsError] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<RequestPaymentMethod>('bank_transfer');
  const [paymentTiming, setPaymentTiming] = useState<RequestPaymentTiming>('after_confirmation');
  const [paymentProofFile, setPaymentProofFile] = useState<File | null>(null);
  const [uploadedProofPath, setUploadedProofPath] = useState<string | null>(null);
  const [paymentUploadToken, setPaymentUploadToken] = useState<string | null>(null);
  const [rulesError, setRulesError] = useState('');
  const {
    register,
    trigger,
    watch,
    setValue,
    clearErrors,
    formState: { errors },
  } = useForm<BookingInput, unknown, BookingData>({
    resolver: zodResolver(bookingSchema),
    defaultValues: {
      apartmentSlug: initialApartmentSlug ?? '',
      checkIn: '',
      checkOut: '',
      adults: 2,
      children: 0,
      firstName: '',
      lastName: '',
      guestEmail: '',
      guestPhone: '',
      guestCountry: '',
      estimatedArrivalTime: '',
      notes: '',
    },
  });

  const checkIn = watch('checkIn');
  const checkOut = watch('checkOut');
  const adults = watch('adults') || 0;
  const children = watch('children') || 0;
  const apartmentSlug = watch('apartmentSlug');
  const selectedApartment = apartments.find((apartment) => apartment.slug === apartmentSlug);
  const requestOnly = Boolean(selectedApartment && !selectedApartment.bookingEnabled);
  const steps = requestOnly
    ? ['Dates', 'Residence', 'Your details', 'Review', 'Payment', 'Request sent']
    : ['Dates', 'Residence', 'Your details', 'Review', 'Payment'];
  const nights = checkIn && checkOut && checkOut > checkIn
    ? Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000)
    : 0;
  const guests = adults + children;
  const nightlyRate = selectedApartment?.startingPrice;
  const estimate =
    nightlyRate && nights > 0 && nightlyRate.amount > 0 && ['USD', 'EUR'].includes(nightlyRate.currency)
      ? Math.round(nightlyRate.amount * nights * 100) / 100
      : undefined;

  useEffect(() => {
    let active = true;
    const loadRules = async () => {
      try {
        const rules = await fetchPublishedHouseRules();
        if (active) {
          setPublishedRules(rules);
          setRulesError('');
        }
      } catch (cause: unknown) {
        if (!active) return;
        setRulesError(cause instanceof Error ? cause.message : 'Published house rules could not be loaded.');
      }
    };
    void loadRules();
    const unsubscribe = subscribeToPropertyDataChanges(() => { void loadRules(); });
    return () => { active = false; unsubscribe(); };
  }, []);

  useEffect(() => {
    let active = true;
    const loadPaymentSettings = async () => {
      setPaymentSettingsLoading(true);
      setPaymentSettingsError('');
      try {
        const settings = await fetchPublicPaymentSettings();
        if (!active) return;
        setPaymentSettings(settings);
        setPaymentMethod((current) => {
          if (paymentMethodConfigured(settings, current)) return current;
          if (paymentMethodConfigured(settings, 'bank_transfer')) return 'bank_transfer';
          if (paymentMethodConfigured(settings, 'mobile_money')) return 'mobile_money';
          if (paymentMethodConfigured(settings, 'other')) return 'other';
          return 'other';
        });
      } catch (cause) {
        if (active) setPaymentSettingsError(cause instanceof Error ? cause.message : 'Payment instructions could not be loaded.');
      } finally {
        if (active) setPaymentSettingsLoading(false);
      }
    };

    void loadPaymentSettings();
    const unsubscribe = subscribeToPropertyDataChanges(() => { void loadPaymentSettings(); });
    return () => { active = false; unsubscribe(); };
  }, []);

  async function searchAvailability() {
    setRootError('');
    setSearchError('');
    const valid = await trigger(['checkIn', 'checkOut', 'adults', 'children']);
    if (!valid) return;

    setSearching(true);
    try {
      const apartmentsToCheck = initialApartmentSlug
        ? apartments.filter((apartment) => apartment.slug === initialApartmentSlug)
        : apartments;
      const [availabilityByRoom, amenities] = await Promise.all([
        Promise.all(apartmentsToCheck
          .map(async (apartment) => [apartment.slug, await fetchBookedRanges(apartment.slug)] as const)),
        fetchPublicAmenities(),
      ]);
      const rangesByRoom = new Map(availabilityByRoom);
      const results = apartmentsToCheck.map((apartment): SearchResult => {
        const roomAmenities = amenities.filter((item) => item.scope === 'room' && item.apartment_slug === apartment.slug);
        const ranges = rangesByRoom.get(apartment.slug) ?? [];
        const available = !overlapsBookedRange(checkIn, checkOut, ranges);
        if (!available) return { apartment, amenities: roomAmenities, available: false, requestOnly: !apartment.bookingEnabled, reason: 'Dates are already booked, held, or blocked' };
        if (!apartment.bookingEnabled) {
          return { apartment, amenities: roomAmenities, available: true, requestOnly: true };
        }
        if (apartment.minimumStay && nights < apartment.minimumStay) {
          return { apartment, amenities: roomAmenities, available: false, requestOnly: false, reason: `Minimum stay: ${apartment.minimumStay} nights` };
        }
        if (!apartment.startingPrice || apartment.startingPrice.amount <= 0 ||
          !['USD', 'EUR'].includes(apartment.startingPrice.currency)) {
          return { apartment, amenities: roomAmenities, available: false, requestOnly: false, reason: 'A valid nightly rate is not configured' };
        }
        if (!apartment.maxOccupancy) {
          return { apartment, amenities: roomAmenities, available: false, requestOnly: false, reason: 'Maximum occupancy must be configured by the property' };
        }
        if (guests > apartment.maxOccupancy) {
          return { apartment, amenities: roomAmenities, available: false, requestOnly: false, reason: `Maximum occupancy: ${apartment.maxOccupancy}` };
        }
        return { apartment, amenities: roomAmenities, available: true, requestOnly: false };
      });

      setSearchResults(results);
      setSharedAmenities(amenities.filter((amenity) => amenity.scope === 'shared'));
      setStep(2);
      if (initialApartmentSlug && results.some((result) => result.apartment.slug === initialApartmentSlug)) {
        setValue('apartmentSlug', initialApartmentSlug);
      }
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : 'Availability could not be checked.');
    } finally {
      setSearching(false);
    }
  }

  async function continueToReview() {
    const valid = await trigger([
      'firstName',
      'lastName',
      'guestEmail',
      'guestPhone',
      'guestCountry',
      'estimatedArrivalTime',
      'notes',
    ]);
    if (!valid) return;
    clearErrors('root');
    setRootError('');
    setStep(4);
  }

  async function createHold() {
    if (!acceptedTerms) {
      setRootError('Please accept the terms, privacy and cancellation information before continuing.');
      return;
    }

    const valid = await trigger();
    if (!valid) {
      setRootError('Check the guest and stay details before continuing.');
      return;
    }

    setRootError('');
    if (requestOnly) {
      setStep(5);
      return;
    }

    setCreating(true);
    try {
      const values = bookingSchema.parse(watch());
      if (rulesError) {
        setRootError(`Published house rules could not be verified: ${rulesError}`);
        return;
      }
      const ruleVersions = publishedRules
        .map((rule) => ({ id: rule.id, revision: rule.revision }))
        .sort((left, right) => left.id.localeCompare(right.id));
      if (!selectedApartment) {
        setRootError('Choose a residence before continuing.');
        return;
      }
      const result = await createReservationHold(values, acceptedTerms, ruleVersions);
      if (!result.ok) {
        setRootError(result.message);
        if (result.reason === 'conflict') {
          setStep(1);
          setSearchResults([]);
        }
        return;
      }
      navigate(`/booking/checkout?token=${encodeURIComponent(result.reservation.checkout_token)}`);
    } catch (error) {
      setRootError(error instanceof Error ? error.message : 'Could not create the reservation hold.');
    } finally {
      setCreating(false);
    }
  }

  async function submitBookingRequest() {
    if (!selectedApartment || !requestOnly) {
      setRootError('Choose a request-only residence before sending your request.');
      return;
    }
    if (!acceptedTerms) {
      setRootError('Please accept the terms, privacy and cancellation information before continuing.');
      return;
    }
    if (paymentTiming === 'pay_now' && !paymentMethodConfigured(paymentSettings, paymentMethod)) {
      setRootError('The selected payment method does not have verified payment instructions yet.');
      return;
    }
    if (paymentTiming === 'pay_now' && (estimate === undefined || estimate <= 0)) {
      setRootError('A full payment estimate is not available. Choose to pay after the property confirms your request.');
      return;
    }
    if (paymentTiming === 'pay_now' && submittedRequest && !paymentProofFile && !uploadedProofPath) {
      setRootError('Upload a screenshot or PDF proof of the full estimated payment.');
      return;
    }
    if (paymentTiming === 'pay_now' && submittedRequest && paymentProofFile) {
      const proofError = validateBookingPaymentProof(paymentProofFile);
      if (proofError) {
        setRootError(proofError);
        return;
      }
    }

    setCreating(true);
    setRootError('');
    try {
      let reference = submittedRequest;
      let uploadToken = paymentUploadToken;
      let createdRequest = false;
      if (!reference) {
        const values = bookingSchema.parse(watch());
        if (rulesError) {
          setRootError(`Published house rules could not be verified: ${rulesError}`);
          return;
        }
        const ruleVersions = publishedRules
          .map((rule) => ({ id: rule.id, revision: rule.revision }))
          .sort((left, right) => left.id.localeCompare(right.id));
        const requestResult = await createReservationRequest(values, acceptedTerms, ruleVersions, {
          method: paymentMethod,
          timing: paymentTiming,
          acknowledgedAmount: paymentTiming === 'pay_now' ? estimate ?? null : null,
        });
        if (!requestResult.ok) {
          setRootError(requestResult.message);
          if (requestResult.reason === 'conflict') {
            setStep(1);
            setSearchResults([]);
          }
          return;
        }
        reference = requestResult.request.request_reference;
        uploadToken = requestResult.request.payment_upload_token;
        setSubmittedRequest(reference);
        setPaymentUploadToken(uploadToken);
        createdRequest = true;
      }

      if (paymentTiming === 'pay_now') {
        if (createdRequest) return;
        if (!uploadToken) {
          setRootError(`Request ${reference} was created, but its secure proof token is missing. Contact the property team with this reference.`);
          return;
        }
        let proofPath = uploadedProofPath;
        if (!proofPath) {
          if (!paymentProofFile) {
            setRootError(`Request ${reference} was created, but the payment proof file is no longer available. Contact the property team with this reference.`);
            return;
          }
          proofPath = await uploadBookingPaymentProof(reference, uploadToken, paymentProofFile);
          setUploadedProofPath(proofPath);
        }
        await attachBookingPaymentProof(reference, watch('guestEmail'), uploadToken, proofPath);
      }

      setStep(6);
    } catch (error) {
      setRootError(error instanceof Error ? error.message : 'The booking request could not be submitted.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="booking-form min-w-0 space-y-8" aria-label="Reservation">
      <BookingProgress steps={steps} step={step} />

        <motion.div
          key={step}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: EASE }}
          className="space-y-8"
        >
      {step === 1 && (
        <section className="space-y-8" aria-labelledby="stay-search-title">
          <div>
            <p className="eyebrow">Step 1 of {steps.length}</p>
            <h2 id="stay-search-title" className="display mt-2 text-[2rem] text-ink-900 md:text-[2.25rem]">
              {initialApartmentSlug
                ? `${apartments.find((room) => room.slug === initialApartmentSlug)?.bookingEnabled ? 'Book' : 'Request'} ${apartments.find((room) => room.slug === initialApartmentSlug)?.name ?? 'this room'}`
                : 'Search your stay'}
            </h2>
            <p className="mt-3 text-sm text-ink-500">
              {initialApartmentSlug
                ? `Choose dates and guest numbers for this room. We’ll check the website calendar before you ${requestOnly ? 'send a request' : 'continue with your booking'}.`
                : 'Choose dates and guest numbers. We check the live website calendar before showing available residences.'}
            </p>
          </div>
          <div>
            <p className={labelClass}>Check-in and check-out</p>
            <div className="mt-4 border border-ink-100 bg-paper p-4 sm:p-6">
              <DateRangeCalendar
                checkIn={checkIn}
                checkOut={checkOut}
                bookedRanges={[]}
                onChange={(nextCheckIn, nextCheckOut) => {
                  setValue('checkIn', nextCheckIn, { shouldDirty: true, shouldValidate: true });
                  setValue('checkOut', nextCheckOut, { shouldDirty: true, shouldValidate: true });
                }}
              />
            </div>
            <input type="hidden" {...register('checkIn')} />
            <input type="hidden" {...register('checkOut')} />
            {(errors.checkIn?.message || errors.checkOut?.message) && (
              <p className="mt-2 text-sm text-[#D88A78]" role="alert">{errors.checkIn?.message ?? errors.checkOut?.message}</p>
            )}
          </div>
          <div className="grid gap-8 sm:grid-cols-2">
            <Field id="adults" label="Adults" error={errors.adults?.message}>
              <input id="adults" type="number" min={1} max={MAX_GUESTS} inputMode="numeric" className={fieldClass} aria-invalid={Boolean(errors.adults)} aria-describedby={errors.adults ? 'adults-error' : undefined} {...register('adults', { valueAsNumber: true })} />
            </Field>
            <Field id="children" label="Children" error={errors.children?.message}>
              <input id="children" type="number" min={0} max={MAX_GUESTS - 1} inputMode="numeric" className={fieldClass} aria-invalid={Boolean(errors.children)} aria-describedby={errors.children ? 'children-error' : undefined} {...register('children', { valueAsNumber: true })} />
            </Field>
          </div>
          <p className="border-l-2 border-gold bg-paper-warm px-4 py-3 text-xs leading-relaxed text-ink-600">
            One residence per reservation. Airbnb and Booking.com calendars are not connected yet, so only this website’s bookings and active holds can be checked.
          </p>
          {searchError && <p className="text-sm text-rose-700" role="alert">Live availability check failed: {searchError}</p>}
          <button type="button" onClick={() => void searchAvailability()} disabled={searching} className="btn-gold inline-flex w-full items-center justify-center gap-3 px-8 py-4 text-xs font-medium uppercase tracking-[0.2em] disabled:opacity-60 sm:w-auto">
            {searching ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Search className="h-4 w-4" aria-hidden="true" />}
            {searching ? 'Checking dates' : initialApartmentSlug ? 'Check dates for this room' : 'Search available residences'}
          </button>
        </section>
      )}

      {step === 2 && (
        <section className="space-y-8" aria-labelledby="residence-results-title">
          <div className="flex items-start justify-between gap-5">
            <div>
              <p className="eyebrow">Step 2 of {steps.length}</p>
              <h2 id="residence-results-title" className="display mt-2 text-[2rem] text-ink-900 md:text-[2.25rem]">
                {initialApartmentSlug ? 'Your selected residence' : 'Choose your residence'}
              </h2>
              <p className="mt-3 text-sm text-ink-500">{formatIsoDate(checkIn)} – {formatIsoDate(checkOut)} · {nights} {nights === 1 ? 'night' : 'nights'} · {guests} {guests === 1 ? 'guest' : 'guests'}</p>
            </div>
            <button type="button" onClick={() => setStep(1)} className="link-line shrink-0 text-sm text-ink-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Edit search</button>
          </div>
          {initialApartmentSlug && (
            <p className="border-l-2 border-gold bg-paper-warm px-4 py-3 text-sm leading-relaxed text-ink-700">
              You selected this room. We’ll check the dates for this room only; you won’t be asked to choose another.
            </p>
          )}
          <div className="space-y-4">
            {searchResults.map(({ apartment, amenities, available, requestOnly: isRequestOnly, reason }) => (
              <article key={apartment.slug} className={`grid gap-5 border bg-paper p-4 transition-colors sm:grid-cols-[150px_1fr_auto] sm:items-center sm:p-5 ${available ? 'border-ink-200/80 hover:border-gold-bronze/50' : 'border-ink-200/60 opacity-70'}`}>
                <img src={apartment.photo.src} alt={apartment.photo.alt} loading="lazy" className="aspect-[4/3] w-full object-cover sm:aspect-auto sm:h-28" />
                <div>
                  <h3 className="display text-[1.6rem] text-ink-900">{apartment.name}</h3>
                  {apartment.apartmentGroup && <p className="mt-1 text-xs font-semibold uppercase tracking-[0.14em] text-gold-deep">Apartment {apartment.apartmentGroup} · Private bedroom</p>}
                  <p className="mt-2 text-sm text-ink-500">{apartment.summary}</p>
                  <p className="mt-2 text-xs text-ink-500">
                    {apartment.bedConfiguration ?? 'Bed details to be confirmed'}
                    {apartment.maxOccupancy ? ` · Up to ${apartment.maxOccupancy} guests` : ' · Guest capacity to be confirmed'}
                  </p>
                  {amenities.length > 0 && (
                    <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                      {amenities.slice(0, 3).map((amenity) => (
                        <li key={amenity.id} className="border border-ink-100 p-2 text-xs text-ink-600">
                          {amenity.photo_path && <img src={amenity.photo_path} alt={amenity.photo_alt} className="mb-2 h-20 w-full object-cover" loading="lazy" />}
                          <p className="font-medium text-ink-800">{amenity.name}</p>
                          {amenity.description && <p className="mt-1 leading-relaxed">{amenity.description}</p>}
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-3 text-sm font-medium text-ink-900">{priceLabel(apartment.startingPrice?.amount ?? 0, apartment.startingPrice?.currency ?? '')}<span className="font-normal text-ink-500"> / night</span></p>
                  {reason && <p className="mt-2 text-xs text-rose-700">{reason}</p>}
                  {isRequestOnly && available && (
                    <p className="mt-2 text-xs leading-relaxed text-ink-600">Request only: the property will verify availability, guest capacity, and room details before confirming. No dates are held and no payment is taken.</p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={!available}
                  onClick={() => {
                    setValue('apartmentSlug', apartment.slug);
                    setRootError('');
                    setStep(3);
                  }}
                  className="btn-outline inline-flex items-center justify-center gap-2 px-5 py-3 text-xs uppercase tracking-[0.12em] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {available ? isRequestOnly ? 'Request this room' : 'Choose room' : 'Unavailable'}
                  {available && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
                </button>
              </article>
            ))}
          </div>
          {sharedAmenities.length > 0 && (
            <section className="border-t border-ink-100 pt-6">
              <h3 className="font-serif text-xl text-ink-900">Verified shared facilities</h3>
              <ul className="mt-4 grid gap-4 sm:grid-cols-2">
                {sharedAmenities.map((amenity) => (
                  <li key={amenity.id} className="flex gap-3 border border-ink-100 p-3">
                    {amenity.photo_path && <img src={amenity.photo_path} alt={amenity.photo_alt} className="h-16 w-20 object-cover" loading="lazy" />}
                    <div><p className="text-sm font-medium text-ink-900">{amenity.name}</p>{amenity.description && <p className="mt-1 text-xs text-ink-500">{amenity.description}</p>}</div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {searchResults.length === 0 && <p className="border border-ink-100 p-6 text-sm text-ink-500">No residences were returned. Please try another date range.</p>}
          {!initialApartmentSlug && <p className="text-xs leading-relaxed text-ink-400">Requests are not confirmed bookings. The property will verify availability and room details before confirming.</p>}
        </section>
      )}

      {step === 3 && (
        <section className="space-y-8" aria-labelledby="guest-details-title">
          <div>
            <p className="eyebrow">Step 3 of {steps.length}</p>
            <h2 id="guest-details-title" className="display mt-2 text-[2rem] text-ink-900 md:text-[2.25rem]">Your details</h2>
            <p className="mt-3 text-sm text-ink-500">
              {requestOnly
                ? 'Share your details so the property can check your request and contact you.'
                : 'We need these details to create and manage your reservation.'}
            </p>
          </div>
          <div className="grid gap-8 sm:grid-cols-2">
            <Field id="firstName" label="First name" error={errors.firstName?.message}>
              <input id="firstName" autoComplete="given-name" className={fieldClass} aria-invalid={Boolean(errors.firstName)} aria-describedby={errors.firstName ? 'firstName-error' : undefined} {...register('firstName')} />
            </Field>
            <Field id="lastName" label="Last name" error={errors.lastName?.message}>
              <input id="lastName" autoComplete="family-name" className={fieldClass} aria-invalid={Boolean(errors.lastName)} aria-describedby={errors.lastName ? 'lastName-error' : undefined} {...register('lastName')} />
            </Field>
          </div>
          <Field id="guestEmail" label="Email address" error={errors.guestEmail?.message}>
            <input id="guestEmail" type="email" autoComplete="email" className={fieldClass} aria-invalid={Boolean(errors.guestEmail)} aria-describedby={errors.guestEmail ? 'guestEmail-error' : undefined} {...register('guestEmail')} />
          </Field>
          <div className="grid gap-8 sm:grid-cols-2">
            <Field id="guestPhone" label="Phone (include country code)" error={errors.guestPhone?.message}>
              <input id="guestPhone" type="tel" autoComplete="tel" placeholder="+250 ..." className={fieldClass} aria-invalid={Boolean(errors.guestPhone)} aria-describedby={errors.guestPhone ? 'guestPhone-error' : undefined} {...register('guestPhone')} />
            </Field>
            <Field id="guestCountry" label="Country of residence" error={errors.guestCountry?.message}>
              <input id="guestCountry" autoComplete="country-name" className={fieldClass} aria-invalid={Boolean(errors.guestCountry)} aria-describedby={errors.guestCountry ? 'guestCountry-error' : undefined} {...register('guestCountry')} />
            </Field>
          </div>
          <Field id="estimatedArrivalTime" label="Estimated arrival time (optional)" error={errors.estimatedArrivalTime?.message}>
            <input id="estimatedArrivalTime" type="time" className={fieldClass} aria-invalid={Boolean(errors.estimatedArrivalTime)} aria-describedby={errors.estimatedArrivalTime ? 'estimatedArrivalTime-error' : undefined} {...register('estimatedArrivalTime')} />
          </Field>
          <Field id="notes" label="Special requests (optional)" error={errors.notes?.message}>
            <textarea id="notes" rows={4} className={`${fieldClass} resize-none`} aria-invalid={Boolean(errors.notes)} aria-describedby={errors.notes ? 'notes-error' : undefined} {...register('notes')} />
          </Field>
          {rootError && <p className="text-sm text-rose-700" role="alert">{rootError}</p>}
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => setStep(2)} className="btn-outline inline-flex items-center gap-2 px-6 py-3 text-xs uppercase tracking-[0.12em]"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back</button>
            <button type="button" onClick={() => void continueToReview()} className="btn-gold inline-flex items-center gap-2 px-6 py-3 text-xs uppercase tracking-[0.12em]">{requestOnly ? 'Review request' : 'Review reservation'} <ArrowRight className="h-4 w-4" aria-hidden="true" /></button>
          </div>
        </section>
      )}

      {step === 4 && selectedApartment && (
        <section className="space-y-8" aria-labelledby="review-title">
          <div>
            <p className="eyebrow">Step 4 of {steps.length}</p>
            <h2 id="review-title" className="display mt-2 text-[2rem] text-ink-900 md:text-[2.25rem]">{requestOnly ? 'Review your room request' : 'Review your reservation'}</h2>
            <p className="mt-3 text-sm text-ink-500">
              {requestOnly
                ? 'Check your details before sending this request. The room is not held or confirmed.'
                : 'Check the dates, guest details and estimated price before placing a temporary hold.'}
            </p>
          </div>
          <div className="border border-ink-100 bg-paper p-5 sm:p-7">
            <div className="flex flex-col gap-5 sm:flex-row">
              <img src={selectedApartment.photo.src} alt={selectedApartment.photo.alt} className="h-40 w-full object-cover sm:w-52" />
              <div>
                <h3 className="display text-[1.6rem] text-ink-900">{selectedApartment.name}</h3>
                {selectedApartment.apartmentGroup && (
                  <p className="mt-2 text-sm text-gold-deep">
                    Private bedroom in Apartment {selectedApartment.apartmentGroup}
                  </p>
                )}
                <p className="mt-3 text-sm text-ink-600">{formatIsoDate(checkIn)} – {formatIsoDate(checkOut)} ({nights} {nights === 1 ? 'night' : 'nights'})</p>
                <p className="mt-2 text-sm text-ink-600">{adults} {adults === 1 ? 'adult' : 'adults'}{children > 0 ? `, ${children} ${children === 1 ? 'child' : 'children'}` : ''}</p>
              </div>
            </div>
            <dl className="mt-6 grid gap-4 border-t border-ink-100 pt-5 sm:grid-cols-2">
              <div><dt className="eyebrow">Guest</dt><dd className="mt-2 text-sm text-ink-900">{watch('firstName')} {watch('lastName')}</dd></div>
              <div><dt className="eyebrow">Email</dt><dd className="mt-2 break-all text-sm text-ink-900">{watch('guestEmail')}</dd></div>
              <div><dt className="eyebrow">Phone</dt><dd className="mt-2 text-sm text-ink-900">{watch('guestPhone')}</dd></div>
              <div><dt className="eyebrow">Country</dt><dd className="mt-2 text-sm text-ink-900">{watch('guestCountry')}</dd></div>
              {watch('estimatedArrivalTime') && <div><dt className="eyebrow">Estimated arrival</dt><dd className="mt-2 text-sm text-ink-900">{watch('estimatedArrivalTime')}</dd></div>}
            </dl>
            <div className="mt-6 border-t border-ink-100 pt-5">
              <div className="flex justify-between gap-4 text-sm text-ink-600">
                <span>{nights} nights × {priceLabel(nightlyRate?.amount ?? 0, nightlyRate?.currency ?? '')}</span>
                <span>{estimate !== undefined ? priceLabel(estimate, nightlyRate?.currency ?? '') : 'To be confirmed'}</span>
              </div>
              <div className="mt-4 flex justify-between gap-4 border-t border-ink-100 pt-4 font-medium text-ink-900">
                <span>{requestOnly ? 'Estimated stay total' : 'Estimated total'}</span>
                <span>{estimate !== undefined ? priceLabel(estimate, nightlyRate?.currency ?? '') : 'To be confirmed'}</span>
              </div>
              <p className="mt-3 text-xs text-ink-400">
                {requestOnly
                  ? 'This is an estimate only. The property will confirm the final price and availability. No payment is taken.'
                  : 'The database recalculates the total using the current residence rate. No taxes or additional fees are configured.'}
              </p>
            </div>
          </div>
          <div className="border border-ink-100 bg-paper p-5">
            <h3 className="font-serif text-xl text-ink-900">Published house rules</h3>
            {rulesError ? (
              <p className="mt-3 text-sm text-rose-700" role="alert">Rules could not be loaded: {rulesError}</p>
            ) : publishedRules.length ? (
              <ul className="mt-4 space-y-4">
                {publishedRules.map((rule) => (
                  <li key={rule.id} className="border-t border-ink-100 pt-3">
                    <p className="text-xs uppercase tracking-[0.12em] text-gold-deep">{rule.category}</p>
                    <h4 className="mt-1 text-sm font-medium text-ink-900">{rule.title}</h4>
                    <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-ink-600">{rule.details}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-ink-500">The property has not published any verified house rules yet.</p>
            )}
          </div>
          <label className="flex items-start gap-3 text-sm leading-relaxed text-ink-600">
            <input type="checkbox" checked={acceptedTerms} onChange={(event) => setAcceptedTerms(event.target.checked)} className="mt-1 h-4 w-4 accent-[#B49A62]" />
            <span>
              I have reviewed the <a className="underline hover:text-gold" href="/terms" target="_blank" rel="noreferrer">terms</a> and <a className="underline hover:text-gold" href="/privacy" target="_blank" rel="noreferrer">privacy information</a>, and accept the verified house rules listed above.
              {selectedApartment?.apartmentGroup && ` I understand that I am reserving ${selectedApartment.name}, a private bedroom in Apartment ${selectedApartment.apartmentGroup}, and that I share Apartment ${selectedApartment.apartmentGroup}'s living room and kitchen with other guests in that apartment.`}
              {requestOnly
                ? ' I understand this is a request only; my stay is not confirmed or held, and the property must verify the details and availability.'
                : ' I understand the draft cancellation policy must be confirmed by the property before payment.'}
            </span>
          </label>
          {rootError && <p className="text-sm text-rose-700" role="alert">{rootError}</p>}
          <p className="border-l-2 border-gold bg-paper-warm px-4 py-3 text-xs leading-relaxed text-ink-600">
            {requestOnly
              ? 'Your request will not reserve the room. You can choose to pay after confirmation or pay the full current estimate and send proof for admin review; payment does not guarantee room availability.'
              : 'Continuing creates a database-backed 15-minute hold. It does not charge you or confirm the stay. The payment gateway is not configured; do not enter card details.'}
          </p>
          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={creating} onClick={() => setStep(3)} className="btn-outline inline-flex items-center gap-2 px-6 py-3 text-xs uppercase tracking-[0.12em]"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back</button>
            <button type="button" disabled={creating} onClick={() => void createHold()} className="btn-gold inline-flex items-center gap-2 px-6 py-3 text-xs uppercase tracking-[0.12em] disabled:opacity-60">
              {creating ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : requestOnly ? <ArrowRight className="h-4 w-4" aria-hidden="true" /> : <Clock3 className="h-4 w-4" aria-hidden="true" />}
              {creating ? 'Continuing…' : requestOnly ? 'Choose payment option' : 'Continue to awaiting payment'}
            </button>
          </div>
        </section>
      )}
      {step === 5 && requestOnly && selectedApartment && (
        <section className="space-y-8" aria-labelledby="request-payment-title">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-paper-warm text-gold-deep">
            <Landmark className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <p className="eyebrow">Step 5 of 6 · Payment preference</p>
            <h2 id="request-payment-title" className="display mt-2 text-[2rem] text-ink-900 md:text-[2.25rem]">Choose how you plan to pay.</h2>
            <p className="mt-3 text-sm leading-relaxed text-ink-600">
              Choose a method and timing. You can pay after the property confirms your request, or pay the full current estimate now and attach your proof. Your request is not a confirmed booking and payment does not reserve the dates.
            </p>
          </div>

          {paymentSettingsLoading ? (
            <p className="border border-ink-100 bg-paper p-5 text-sm text-ink-500">Loading verified payment details…</p>
          ) : paymentSettingsError ? (
            <p className="border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert">{paymentSettingsError} You can still send a request and ask the team to arrange a method after confirmation.</p>
          ) : null}

          <fieldset className="space-y-4" disabled={Boolean(submittedRequest)}>
            <legend className="font-medium text-ink-900">Select a payment method</legend>
            <div className="grid gap-4 md:grid-cols-3">
              <label className={`border p-4 transition-colors ${paymentMethod === 'bank_transfer' ? 'border-gold-bronze bg-paper-warm' : 'border-ink-100'} ${!paymentMethodConfigured(paymentSettings, 'bank_transfer') ? 'opacity-65' : ''}`}>
                <span className="flex items-center gap-3">
                  <input type="radio" name="payment-method" value="bank_transfer" checked={paymentMethod === 'bank_transfer'} disabled={!paymentMethodConfigured(paymentSettings, 'bank_transfer')} onChange={() => setPaymentMethod('bank_transfer')} className="accent-[#B49A62]" />
                  <Landmark className="h-5 w-5 text-gold-deep" aria-hidden="true" />
                  <span className="text-sm font-medium text-ink-900">Bank transfer</span>
                </span>
                {paymentMethodConfigured(paymentSettings, 'bank_transfer') ? (
                  <dl className="mt-4 space-y-3 border-t border-ink-200 pt-4 text-sm">
                    <div><dt className="eyebrow">Bank</dt><dd className="mt-1 text-ink-700">{paymentSettings.bankName}</dd></div>
                    <div><dt className="eyebrow">Account name</dt><dd className="mt-1 text-ink-900">{paymentSettings.bankAccountName}</dd></div>
                    <div><dt className="eyebrow">Account number</dt><dd className="mt-1 break-all font-mono text-ink-900">{paymentSettings.bankAccountNumber}</dd></div>
                    {paymentSettings.bankBranch && <div><dt className="eyebrow">Branch</dt><dd className="mt-1 text-ink-700">{paymentSettings.bankBranch}</dd></div>}
                    {paymentSettings.bankSwiftCode && <div><dt className="eyebrow">SWIFT / BIC</dt><dd className="mt-1 font-mono text-ink-700">{paymentSettings.bankSwiftCode}</dd></div>}
                  </dl>
                ) : <p className="mt-3 text-xs text-ink-500">Bank details have not been added by the property yet.</p>}
              </label>

              <label className={`border p-4 transition-colors ${paymentMethod === 'mobile_money' ? 'border-gold-bronze bg-paper-warm' : 'border-ink-100'} ${!paymentMethodConfigured(paymentSettings, 'mobile_money') ? 'opacity-65' : ''}`}>
                <span className="flex items-center gap-3">
                  <input type="radio" name="payment-method" value="mobile_money" checked={paymentMethod === 'mobile_money'} disabled={!paymentMethodConfigured(paymentSettings, 'mobile_money')} onChange={() => setPaymentMethod('mobile_money')} className="accent-[#B49A62]" />
                  <Smartphone className="h-5 w-5 text-gold-deep" aria-hidden="true" />
                  <span className="text-sm font-medium text-ink-900">Mobile money</span>
                </span>
                {paymentMethodConfigured(paymentSettings, 'mobile_money') ? (
                  <dl className="mt-4 space-y-3 border-t border-ink-200 pt-4 text-sm">
                    {paymentSettings.mobileMoneyProvider && <div><dt className="eyebrow">Network</dt><dd className="mt-1 text-ink-700">{paymentSettings.mobileMoneyProvider}</dd></div>}
                    <div><dt className="eyebrow">Registered name</dt><dd className="mt-1 text-ink-900">{paymentSettings.mobileMoneyAccountName}</dd></div>
                    <div><dt className="eyebrow">Mobile money number</dt><dd className="mt-1 break-all font-mono text-ink-900">{paymentSettings.mobileMoneyNumber}</dd></div>
                    {paymentSettings.mobileMoneyMerchantCode && <div><dt className="eyebrow">Merchant code</dt><dd className="mt-1 font-mono text-ink-700">{paymentSettings.mobileMoneyMerchantCode}</dd></div>}
                  </dl>
                ) : <p className="mt-3 text-xs text-ink-500">Mobile money details have not been added by the property yet.</p>}
              </label>

              <label className={`border p-4 transition-colors ${paymentMethod === 'other' ? 'border-gold-bronze bg-paper-warm' : 'border-ink-100'}`}>
                <span className="flex items-center gap-3">
                  <input type="radio" name="payment-method" value="other" checked={paymentMethod === 'other'} onChange={() => setPaymentMethod('other')} className="accent-[#B49A62]" />
                  <ShieldCheck className="h-5 w-5 text-gold-deep" aria-hidden="true" />
                  <span className="text-sm font-medium text-ink-900">{paymentSettings.otherPaymentName || 'Another method'}</span>
                </span>
                {paymentMethodConfigured(paymentSettings, 'other') ? (
                  <dl className="mt-4 space-y-3 border-t border-ink-200 pt-4 text-sm">
                    {paymentSettings.otherPaymentRecipient && <div><dt className="eyebrow">Recipient</dt><dd className="mt-1 text-ink-900">{paymentSettings.otherPaymentRecipient}</dd></div>}
                    {paymentSettings.otherPaymentDetails && <div><dt className="eyebrow">Account / payment details</dt><dd className="mt-1 break-words font-mono text-ink-900">{paymentSettings.otherPaymentDetails}</dd></div>}
                    {paymentSettings.otherPaymentInstructions && <div><dt className="eyebrow">Instructions</dt><dd className="mt-1 whitespace-pre-line text-ink-700">{paymentSettings.otherPaymentInstructions}</dd></div>}
                  </dl>
                ) : <p className="mt-3 text-xs text-ink-500">Ask the Demi team to arrange another payment method after confirming your request.</p>}
              </label>
            </div>
          </fieldset>

          <fieldset className="space-y-4" disabled={Boolean(submittedRequest)}>
            <legend className="font-medium text-ink-900">When would you like to pay?</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={`flex items-start gap-3 border p-4 ${paymentTiming === 'after_confirmation' ? 'border-gold-bronze bg-paper-warm' : 'border-ink-100'}`}>
                <input type="radio" name="payment-timing" value="after_confirmation" checked={paymentTiming === 'after_confirmation'} onChange={() => { setPaymentTiming('after_confirmation'); setRootError(''); }} className="mt-1 accent-[#B49A62]" />
                <span><span className="block text-sm font-medium text-ink-900">After property confirmation</span><span className="mt-1 block text-xs leading-relaxed text-ink-500">Send your payment preference now; pay only after the team confirms availability and the final amount.</span></span>
              </label>
              <label className={`flex items-start gap-3 border p-4 ${paymentTiming === 'pay_now' ? 'border-gold-bronze bg-paper-warm' : 'border-ink-100'} ${(!paymentMethodConfigured(paymentSettings, paymentMethod) || estimate === undefined) ? 'opacity-60' : ''}`}>
                <input type="radio" name="payment-timing" value="pay_now" checked={paymentTiming === 'pay_now'} disabled={!paymentMethodConfigured(paymentSettings, paymentMethod) || estimate === undefined || estimate <= 0} onChange={() => { setPaymentTiming('pay_now'); setRootError(''); }} className="mt-1 accent-[#B49A62]" />
                <span><span className="block text-sm font-medium text-ink-900">Pay directly now</span><span className="mt-1 block text-xs leading-relaxed text-ink-500">Pay the full current estimate, then upload proof for the admin to review.</span></span>
              </label>
            </div>
          </fieldset>

          {paymentTiming === 'pay_now' && (
            <div className="space-y-4 border border-gold-bronze/40 bg-paper-warm p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <p className="text-sm font-medium text-ink-900">Full estimated amount</p>
                <p className="font-display text-2xl text-ink-900">{estimate !== undefined ? priceLabel(estimate, nightlyRate?.currency ?? '') : 'To be confirmed'}</p>
              </div>
              <p className="text-xs leading-relaxed text-ink-600">This is the current estimate, not a confirmed final price. First create your request reference; use it as the transfer reference, then upload proof. Payment does not reserve the room, and the property must verify availability and the final amount.</p>
              {submittedRequest ? (
                <>
                  <p className="border-l-2 border-gold bg-paper px-4 py-3 text-sm text-ink-800">Use this reference in your transfer details: <strong className="font-mono">{submittedRequest}</strong></p>
                  <label className="block text-xs font-medium uppercase tracking-[0.12em] text-ink-500">
                    Upload payment proof (JPG, PNG, WebP, HEIC, HEIF, or PDF · max 5 MB)
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,.heic,.heif,.pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
                      onChange={(event) => {
                        setPaymentProofFile(event.target.files?.[0] ?? null);
                        setRootError('');
                      }}
                      className="mt-2 block w-full text-sm text-ink-600 file:mr-4 file:border file:border-ink-200 file:bg-paper file:px-4 file:py-2 file:text-xs file:font-semibold file:uppercase file:tracking-[0.1em] file:text-ink-800"
                    />
                  </label>
                  {paymentProofFile && <p className="text-xs text-ink-600">Selected: {paymentProofFile.name} ({(paymentProofFile.size / 1024 / 1024).toFixed(2)} MB)</p>}
                </>
              ) : (
                <p className="border-l-2 border-gold bg-paper px-4 py-3 text-sm text-ink-700">Send your payment choice to create a request reference first. The transfer reference will appear here before you pay.</p>
              )}
            </div>
          )}

          {rootError && <p className="text-sm text-rose-700" role="alert">{rootError}</p>}
          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={creating || Boolean(submittedRequest)} onClick={() => setStep(4)} className="btn-outline inline-flex items-center gap-2 px-6 py-3 text-xs uppercase tracking-[0.12em] disabled:opacity-50"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to review</button>
            <button type="button" disabled={creating || paymentSettingsLoading || (Boolean(submittedRequest) && paymentTiming === 'pay_now' && !paymentProofFile && !uploadedProofPath)} onClick={() => void submitBookingRequest()} className="btn-gold inline-flex items-center gap-2 px-6 py-3 text-xs uppercase tracking-[0.12em] disabled:opacity-60">
              {creating ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ArrowRight className="h-4 w-4" aria-hidden="true" />}
              {creating ? submittedRequest ? 'Attaching proof…' : 'Creating request…' : submittedRequest ? 'Submit payment proof' : paymentTiming === 'pay_now' ? 'Create request reference' : 'Send booking request'}
            </button>
          </div>
        </section>
      )}
      {step === 6 && submittedRequest && selectedApartment && (
        <section className="space-y-6 border border-ink-100 bg-paper p-6 sm:p-8" aria-labelledby="request-sent-title">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-paper-warm text-gold-deep">
            <Check className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <p className="eyebrow">Step 6 of 6 · Request received</p>
            <h2 id="request-sent-title" className="display mt-2 text-[2rem] text-ink-900 md:text-[2.25rem]">Your request is with the property.</h2>
            <p className="mt-3 text-sm leading-relaxed text-ink-600">
              Your request for {selectedApartment.name} has been sent to the Demi team. It is not a confirmed booking and the dates are not held. The team will verify availability, capacity, room details, and the final price.
            </p>
          </div>
          <p className="border-l-2 border-gold bg-paper-warm px-4 py-3 text-sm text-ink-700">
            Request reference: <span className="font-semibold">{submittedRequest}</span>
          </p>
          <div className="border border-ink-100 p-4">
            <p className="text-sm font-medium text-ink-900">
              Payment preference: {paymentMethod === 'bank_transfer' ? 'Bank transfer' : paymentMethod === 'mobile_money' ? 'Mobile money' : paymentSettings.otherPaymentName || 'Another method'}
            </p>
            {paymentTiming === 'pay_now' ? (
              <>
                <p className="mt-2 text-sm text-ink-600">Amount submitted for review: {estimate !== undefined ? priceLabel(estimate, nightlyRate?.currency ?? '') : 'Estimate unavailable'}.</p>
                <p className="mt-2 text-sm leading-relaxed text-ink-600">Your payment proof is attached and is awaiting admin verification. Payment does not confirm or hold the requested dates; the Demi team will contact you if availability or the final amount differs.</p>
              </>
            ) : (
              <p className="mt-2 text-sm leading-relaxed text-ink-600">You asked to pay after confirmation. No payment proof was submitted or payment taken. The team will provide the final amount after checking availability.</p>
            )}
          </div>
          <p className="text-sm text-ink-500">Use your request reference and the same email address to track updates. Never send card numbers or security codes through this form.</p>
          <div className="flex flex-wrap gap-3">
            <Link to={`/booking/track?reference=${encodeURIComponent(submittedRequest)}`} className="btn-gold inline-flex items-center gap-2 px-5 py-3 text-xs uppercase tracking-[0.12em]">
              Track request status <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link to={getApartmentPath(selectedApartment)} className="btn-outline px-5 py-3 text-xs uppercase tracking-[0.12em]">Back to {selectedApartment.name}</Link>
          </div>
        </section>
      )}
        </motion.div>
    </div>
  );
}
