import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Search, ShieldCheck } from 'lucide-react';
import PageHeader from '@/components/layout/PageHeader';
import Reveal from '@/components/Reveal';
import { media } from '@/data/media';
import { fetchBookingRequestStatus, formatIsoDate, type BookingRequestStatus } from '@/lib/bookings';
import {
  attachBookingPaymentProof,
  fetchPublicPaymentSettings,
  uploadBookingPaymentProof,
  validateBookingPaymentProof,
  type PublicPaymentSettings,
} from '@/lib/paymentSettings';

const statusLabels: Record<BookingRequestStatus['status'], string> = {
  pending: 'Under review',
  awaiting_payment: 'Awaiting payment',
  confirmed: 'Confirmed',
  cancelled: 'Cancelled',
  expired: 'Expired',
  checked_in: 'Checked in',
  checked_out: 'Checked out',
};

function statusDescription(request: BookingRequestStatus): string {
  if (request.status === 'pending' && request.payment_timing === 'pay_now') {
    return 'The property is reviewing your request. You chose to pay the current estimate directly; review the amount and instructions below. Payment does not confirm your stay or hold the dates.';
  }
  if (request.status === 'pending') {
    return 'The property has received your request and is reviewing room availability, guest capacity, and the final price. No payment is due while your request is under review.';
  }
  if (request.status === 'awaiting_payment') {
    return 'The property is waiting for payment. Follow the instructions below before the payment deadline. Your stay is not confirmed until the property verifies the payment.';
  }
  if (request.status === 'confirmed') {
    return 'Your stay is confirmed. Follow the property’s verified payment instructions; never send card details by email or through a form.';
  }
  if (request.status === 'cancelled') return 'This request was cancelled. Contact the property if you need help or would like to submit a new request.';
  if (request.status === 'expired' && request.payment_status === 'paid') return 'Your payment was verified, but the temporary hold expired. Contact the property to reconfirm availability before making further plans.';
  if (request.status === 'expired' && request.payment_status === 'processing') return 'The payment hold expired after your proof was submitted. The property is reviewing it; contact the team to resolve the payment and availability.';
  if (request.status === 'expired') return 'The temporary reservation hold has expired. Contact the property or start a new search to request these dates again.';
  if (request.status === 'checked_in') return 'Your reservation is marked as checked in. Contact the property team if you need assistance during your stay.';
  return 'Your reservation is marked as checked out. Contact the property team if you need help with your stay.';
}

export default function BookingRequestTrackerPage() {
  const [searchParams] = useSearchParams();
  const [reference, setReference] = useState(searchParams.get('reference')?.toUpperCase() ?? '');
  const [email, setEmail] = useState('');
  const [request, setRequest] = useState<BookingRequestStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [paymentSettings, setPaymentSettings] = useState<PublicPaymentSettings | null>(null);
  const [paymentSettingsError, setPaymentSettingsError] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [uploadedProofPath, setUploadedProofPath] = useState('');
  const [proofSubmitting, setProofSubmitting] = useState(false);
  const [proofError, setProofError] = useState('');
  const [proofNotice, setProofNotice] = useState('');

  async function checkRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError('');
    setRequest(null);
    setPaymentSettings(null);
    setPaymentSettingsError('');
    setProofFile(null);
    setUploadedProofPath('');
    setProofError('');
    setProofNotice('');
    try {
      const result = await fetchBookingRequestStatus(reference, email);
      if (!result) {
        setError('No request matched that reference and email. Check both details and try again.');
      } else {
        setRequest(result);
        if (result.payment_method) {
          try {
            setPaymentSettings(await fetchPublicPaymentSettings());
          } catch (cause) {
            setPaymentSettingsError(cause instanceof Error ? cause.message : 'Could not load the current payment details.');
          }
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not check the request status.');
    } finally {
      setLoading(false);
    }
  }

  async function submitPaymentProof(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!request?.payment_proof_upload_token || !proofFile) {
      setProofError('Choose a proof file before submitting.');
      return;
    }
    const validationError = validateBookingPaymentProof(proofFile);
    if (validationError) {
      setProofError(validationError);
      return;
    }

    setProofSubmitting(true);
    setProofError('');
    setProofNotice('');
    try {
      let path = uploadedProofPath;
      if (!path) {
        path = await uploadBookingPaymentProof(request.booking_reference, request.payment_proof_upload_token, proofFile);
        setUploadedProofPath(path);
      }
      await attachBookingPaymentProof(request.booking_reference, email, request.payment_proof_upload_token, path);
      setProofNotice('Your proof was submitted securely and is waiting for the property to verify the payment.');
      setProofFile(null);
      try {
        const refreshed = await fetchBookingRequestStatus(reference, email);
        if (refreshed) setRequest(refreshed);
        setUploadedProofPath('');
      } catch (cause) {
        setProofError(`The proof was submitted, but the latest status could not be refreshed: ${cause instanceof Error ? cause.message : 'Unexpected error.'}`);
      }
    } catch (cause) {
      setProofError(cause instanceof Error ? cause.message : 'Could not submit the payment proof.');
    } finally {
      setProofSubmitting(false);
    }
  }

  const contactPath = request
    ? `/contact?topic=payment&reference=${encodeURIComponent(request.booking_reference)}`
    : '/contact';

  return (
    <main>
      <PageHeader
        eyebrow="Reservation follow-up"
        title={<>Track your <span className="italic text-gold-light">request.</span></>}
        intro="Check the latest status with the booking reference and email address you used when submitting your request."
        image={media.finalCta}
        meta="Guest request status"
      />
      <section className="bg-paper py-16 md:py-24">
        <div className="mx-auto grid max-w-site gap-10 px-5 sm:px-6 md:grid-cols-12 md:gap-x-10 md:px-12 lg:px-16">
          <Reveal className="md:col-span-6">
            <div className="border border-ink-200/70 bg-paper p-6 sm:p-8">
              <div className="flex h-11 w-11 items-center justify-center bg-paper-warm text-gold-ink">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="display mt-5 text-3xl text-ink-900">Look up a request</h2>
              <p className="mt-3 text-sm leading-relaxed text-ink-500">
                Your email is checked with the reference. The matching request’s dates, payment status, property instructions, and proof-submission route are shown here.
              </p>

              <form onSubmit={(event) => void checkRequest(event)} className="mt-7 space-y-5">
                <label className="block text-xs font-medium uppercase tracking-[0.16em] text-ink-500">
                  Booking reference
                  <input
                    required
                    autoCapitalize="characters"
                    autoComplete="off"
                    value={reference}
                    onChange={(event) => setReference(event.target.value.toUpperCase())}
                    placeholder="DEMI-2026-C47479"
                    className="mt-2 w-full border border-ink-200 bg-paper px-4 py-3 font-mono text-sm text-ink-900 outline-none focus:border-gold"
                  />
                </label>
                <label className="block text-xs font-medium uppercase tracking-[0.16em] text-ink-500">
                  Booking email
                  <input
                    required
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className="mt-2 w-full border border-ink-200 bg-paper px-4 py-3 text-sm text-ink-900 outline-none focus:border-gold"
                  />
                </label>
                {error && <p className="border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{error}</p>}
                <button
                  type="submit"
                  disabled={loading}
                  className="btn-gold inline-flex items-center gap-2 px-5 py-3 text-xs uppercase tracking-[0.12em] disabled:opacity-60"
                >
                  <Search className="h-4 w-4" aria-hidden="true" />
                  {loading ? 'Checking request' : 'Check status'}
                </button>
              </form>
            </div>
          </Reveal>

          <Reveal delay={100} className="md:col-span-5 md:col-start-8">
            {request ? (
              <section className="border border-ink-200/70 bg-paper-warm p-6 sm:p-8" aria-live="polite">
                <p className="eyebrow text-gold-ink">Request status</p>
                <p className="mt-3 break-all font-mono text-sm text-ink-500">{request.booking_reference}</p>
                <h2 className="display mt-4 text-3xl text-ink-900">{statusLabels[request.status]}</h2>
                <p className="mt-3 text-sm leading-relaxed text-ink-600">{statusDescription(request)}</p>
                <dl className="mt-6 grid gap-4 border-t border-ink-200 pt-5 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="eyebrow text-ink-400">Residence</dt>
                    <dd className="mt-1 text-ink-900">{request.apartment_name}</dd>
                  </div>
                  <div>
                    <dt className="eyebrow text-ink-400">Guests</dt>
                    <dd className="mt-1 text-ink-900">{request.guests}</dd>
                  </div>
                  <div>
                    <dt className="eyebrow text-ink-400">Check-in</dt>
                    <dd className="mt-1 text-ink-900">{formatIsoDate(request.check_in)}</dd>
                  </div>
                  <div>
                    <dt className="eyebrow text-ink-400">Check-out</dt>
                    <dd className="mt-1 text-ink-900">{formatIsoDate(request.check_out)}</dd>
                  </div>
                </dl>
                {request.hold_expires_at && request.status === 'awaiting_payment' && (
                  <p className="mt-5 border-l-2 border-amber-500 bg-paper px-4 py-3 text-sm text-ink-700">
                    Payment deadline: <strong>{new Date(request.hold_expires_at).toLocaleString()}</strong>. The temporary hold expires then if payment is not recorded.
                  </p>
                )}
                {(request.payment_method || request.payment_instruction_message || request.payment_proof_upload_token || request.status === 'awaiting_payment') && (
                  <section className="mt-6 space-y-4 border-t border-ink-200 pt-5" aria-label="Payment details and instructions">
                    <div>
                      <p className="eyebrow text-gold-ink">Payment details</p>
                      <h3 className="mt-2 font-serif text-xl text-ink-900">Instructions from the property</h3>
                    </div>
                    <dl className="grid gap-3 text-sm sm:grid-cols-2">
                      <div>
                        <dt className="eyebrow text-ink-400">Payment status</dt>
                        <dd className="mt-1 capitalize text-ink-900">{request.payment_status.replace(/_/g, ' ')}</dd>
                      </div>
                      {request.payment_method && (
                        <div>
                          <dt className="eyebrow text-ink-400">Payment method</dt>
                          <dd className="mt-1 text-ink-900">{request.payment_method === 'bank_transfer' ? 'Bank transfer' : request.payment_method === 'mobile_money' ? 'Mobile money' : 'Other method'}</dd>
                        </div>
                      )}
                      {request.payment_amount !== null && request.currency && (
                        <div>
                          <dt className="eyebrow text-ink-400">Amount due</dt>
                          <dd className="mt-1 font-medium text-ink-900">{new Intl.NumberFormat('en', { style: 'currency', currency: request.currency }).format(request.payment_amount)}</dd>
                        </div>
                      )}
                    </dl>
                    {request.payment_instruction_message ? (
                      <div className="border-l-2 border-gold bg-paper px-4 py-3 text-sm leading-relaxed text-ink-700">
                        <p className="eyebrow text-ink-400">Message from the property</p>
                        <p className="mt-2 whitespace-pre-line">{request.payment_instruction_message}</p>
                      </div>
                    ) : request.status === 'awaiting_payment' ? (
                      <p className="text-sm text-ink-600">The property has not added a payment message yet. Contact the team before sending money.</p>
                    ) : null}
                    {request.payment_method === 'bank_transfer' && paymentSettings && (
                      <dl className="grid gap-3 border border-ink-100 bg-paper p-4 text-sm sm:grid-cols-2">
                        <div><dt className="eyebrow text-ink-400">Bank</dt><dd className="mt-1 text-ink-900">{paymentSettings.bankName || 'Not provided'}</dd></div>
                        <div><dt className="eyebrow text-ink-400">Account name</dt><dd className="mt-1 text-ink-900">{paymentSettings.bankAccountName || 'Not provided'}</dd></div>
                        <div><dt className="eyebrow text-ink-400">Account number</dt><dd className="mt-1 break-all font-mono text-ink-900">{paymentSettings.bankAccountNumber || 'Not provided'}</dd></div>
                        {paymentSettings.bankBranch && <div><dt className="eyebrow text-ink-400">Branch</dt><dd className="mt-1 text-ink-900">{paymentSettings.bankBranch}</dd></div>}
                        {paymentSettings.bankSwiftCode && <div><dt className="eyebrow text-ink-400">SWIFT / BIC</dt><dd className="mt-1 font-mono text-ink-900">{paymentSettings.bankSwiftCode}</dd></div>}
                      </dl>
                    )}
                    {request.payment_method === 'mobile_money' && paymentSettings && (
                      <dl className="grid gap-3 border border-ink-100 bg-paper p-4 text-sm sm:grid-cols-2">
                        <div><dt className="eyebrow text-ink-400">Network</dt><dd className="mt-1 text-ink-900">{paymentSettings.mobileMoneyProvider || 'Not provided'}</dd></div>
                        <div><dt className="eyebrow text-ink-400">Registered name</dt><dd className="mt-1 text-ink-900">{paymentSettings.mobileMoneyAccountName || 'Not provided'}</dd></div>
                        <div><dt className="eyebrow text-ink-400">Mobile money number</dt><dd className="mt-1 break-all font-mono text-ink-900">{paymentSettings.mobileMoneyNumber || 'Not provided'}</dd></div>
                        {paymentSettings.mobileMoneyMerchantCode && <div><dt className="eyebrow text-ink-400">Merchant code</dt><dd className="mt-1 font-mono text-ink-900">{paymentSettings.mobileMoneyMerchantCode}</dd></div>}
                      </dl>
                    )}
                    {request.payment_method === 'other' && paymentSettings && paymentSettings.otherPaymentName && (
                      <div className="border border-ink-100 bg-paper p-4 text-sm">
                        <p className="font-medium text-ink-900">{paymentSettings.otherPaymentName}</p>
                        {paymentSettings.otherPaymentRecipient && <p className="mt-2 text-ink-700">Recipient: {paymentSettings.otherPaymentRecipient}</p>}
                        {paymentSettings.otherPaymentDetails && <p className="mt-1 break-words font-mono text-ink-700">{paymentSettings.otherPaymentDetails}</p>}
                        {paymentSettings.otherPaymentInstructions && <p className="mt-2 whitespace-pre-line text-ink-600">{paymentSettings.otherPaymentInstructions}</p>}
                      </div>
                    )}
                    {paymentSettingsError && <p className="text-sm text-rose-700" role="alert">{paymentSettingsError}</p>}
                    {request.payment_status === 'processing' && (
                      <p className="border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="status">Your payment proof has been received and is waiting for admin verification.</p>
                    )}
                    {request.payment_status === 'paid' && (
                      <p className="border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900" role="status">The property has verified your payment.</p>
                    )}
                    {request.payment_proof_method === 'system_upload' && request.payment_proof_upload_token && (
                      <form onSubmit={(event) => void submitPaymentProof(event)} className="space-y-3 border border-ink-100 bg-paper p-4">
                        <p className="text-sm font-medium text-ink-900">Submit payment proof securely here</p>
                        <p className="text-xs leading-relaxed text-ink-500">Upload a JPG, PNG, WebP, HEIC, HEIF, or PDF file up to 5 MB. Include your request reference in the transfer details.</p>
                        <input
                          type="file"
                          required
                          accept=".jpg,.jpeg,.png,.webp,.heic,.heif,.pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
                          onChange={(event) => { setProofFile(event.target.files?.[0] ?? null); setUploadedProofPath(''); setProofError(''); setProofNotice(''); }}
                          className="block w-full text-sm text-ink-600 file:mr-3 file:border file:border-ink-200 file:bg-paper-warm file:px-3 file:py-2 file:text-xs file:font-semibold file:uppercase file:tracking-[0.1em] file:text-ink-800"
                        />
                        {proofFile && <p className="text-xs text-ink-500">Selected: {proofFile.name} ({(proofFile.size / 1024 / 1024).toFixed(2)} MB)</p>}
                        {proofError && <p className="text-sm text-rose-700" role="alert">{proofError}</p>}
                        {proofNotice && <p className="text-sm text-emerald-800" role="status">{proofNotice}</p>}
                        <button type="submit" disabled={proofSubmitting || !proofFile} className="btn-gold inline-flex items-center gap-2 px-4 py-3 text-xs uppercase tracking-[0.12em] disabled:opacity-50">
                          {proofSubmitting ? 'Submitting proof…' : 'Submit payment proof'}
                        </button>
                      </form>
                    )}
                    {request.payment_proof_method === 'whatsapp' && request.payment_proof_contact && ['awaiting_payment', 'expired'].includes(request.status) && ['awaiting_payment', 'expired'].includes(request.payment_status) && (
                      <div className="border border-ink-100 bg-paper p-4 text-sm">
                        <p className="font-medium text-ink-900">Send your proof by WhatsApp</p>
                        <p className="mt-1 break-all font-mono text-ink-700">{request.payment_proof_contact}</p>
                        <a
                          href={`https://wa.me/${request.payment_proof_contact.replace(/\D/g, '')}?text=${encodeURIComponent(`Payment proof for ${request.booking_reference}`)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="link-line mt-3 text-ink-900"
                        >
                          Open WhatsApp
                        </a>
                      </div>
                    )}
                    {request.payment_proof_method === 'email' && request.payment_proof_contact && ['awaiting_payment', 'expired'].includes(request.status) && ['awaiting_payment', 'expired'].includes(request.payment_status) && (
                      <div className="border border-ink-100 bg-paper p-4 text-sm">
                        <p className="font-medium text-ink-900">Email your proof</p>
                        <a href={`mailto:${request.payment_proof_contact}?subject=${encodeURIComponent(`Payment proof ${request.booking_reference}`)}`} className="mt-1 block break-all text-gold-deep underline">{request.payment_proof_contact}</a>
                        <p className="mt-2 text-xs text-ink-500">Include request reference {request.booking_reference} in the subject or message.</p>
                      </div>
                    )}
                    {request.payment_proof_method === 'system_upload' && request.status === 'awaiting_payment' && request.payment_status === 'awaiting_payment' && !request.payment_proof_upload_token && (
                      <p className="text-sm text-rose-700" role="alert">Secure proof upload is not available for this request yet. Contact the property before sending money.</p>
                    )}
                  </section>
                )}
                <Link to={contactPath} className="btn-outline mt-6 inline-flex items-center gap-2 px-4 py-3 text-xs uppercase tracking-[0.12em]">
                  Contact the property
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </section>
            ) : (
              <div className="border-l-2 border-gold bg-paper-warm p-6 sm:p-8">
                <p className="eyebrow text-gold-ink">Keep your reference</p>
                <h2 className="display mt-3 text-3xl text-ink-900">Follow up securely.</h2>
                <p className="mt-3 text-sm leading-relaxed text-ink-600">
                  Your reference is shown after you send a request. Use it with the same email address to check progress later. Do not send card numbers, security codes, or banking passwords.
                </p>
                <Link to="/booking" className="link-line mt-5 text-ink-900">
                  Start a new request
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            )}
          </Reveal>
        </div>
      </section>
    </main>
  );
}
