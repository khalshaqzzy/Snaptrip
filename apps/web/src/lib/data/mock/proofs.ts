import {
  addDays,
  maskConfirmationCode,
  type ExtractedBooking,
  type Proof,
  type TripDocument,
} from '@snaptrip/shared';

const MAX_BYTES = 10 * 1024 * 1024;

function hasKnownSignature(bytes: Uint8Array): boolean {
  const head = String.fromCharCode(...bytes.slice(0, 12));
  return (
    head.startsWith('%PDF-') ||
    head.startsWith('\x89PNG\r\n') ||
    head.startsWith('\xff\xd8\xff') ||
    (head.startsWith('RIFF') && head.slice(8) === 'WEBP')
  );
}

/**
 * Scripted extraction chosen by file name: `encrypted`, `unreadable`, `unknown-payment`, `foreign`
 * or, by default, a paid round trip matching the trip dates.
 */
export function extractProof(
  fileName: string,
  bytes: Uint8Array,
  doc: TripDocument,
): Pick<Proof, 'failure' | 'extraction'> {
  if (bytes.length > MAX_BYTES) return { failure: 'TOO_LARGE', extraction: null };
  if (!hasKnownSignature(bytes)) return { failure: 'UNSUPPORTED', extraction: null };
  if (fileName.includes('encrypted')) return { failure: 'ENCRYPTED', extraction: null };
  if (fileName.includes('unreadable')) return { failure: 'UNREADABLE', extraction: null };

  const startDate = doc.brief.dates.value?.startDate ?? '2027-02-12';
  const endDate = doc.brief.dates.value?.endDate ?? addDays(startDate, 3);
  const foreign = fileName.includes('foreign');
  const booking: ExtractedBooking = {
    category: 'flight',
    provider: 'Example Air',
    confirmationMasked: maskConfirmationCode('SAMPLE'),
    total: foreign ? 320 : 3_450_000,
    currency: foreign ? 'SGD' : 'IDR',
    paymentStatus: fileName.includes('unknown-payment') ? 'unknown' : 'paid',
    passengers: 2,
    segments: [
      {
        from: 'CGK',
        to: 'DPS',
        departDate: startDate,
        departTime: '09:10',
        arriveDate: startDate,
        arriveTime: '12:05',
        carrier: 'Example Air',
        number: 'XA101',
        sourcePage: 1,
      },
      {
        from: 'DPS',
        to: 'CGK',
        departDate: endDate,
        departTime: '18:30',
        arriveDate: endDate,
        arriveTime: '19:20',
        carrier: 'Example Air',
        number: 'XA102',
        sourcePage: 2,
      },
    ],
    stay: null,
    confidence: 0.96,
    lowConfidenceFields: [],
  };
  return { failure: null, extraction: { bookings: [booking] } };
}
